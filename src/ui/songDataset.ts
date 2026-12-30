import { selected, everything, type TrackSource } from './trackSource'
import { SongDataset } from 'noxus-native'
import { cleanup, computed, effect, resource } from 'nsh'
import { historyKey } from '../history'
import { marksOf, restoreMarks } from '../discovery/searchModel'
import type { Track } from '../model'
import { toast } from '../state'

type Payload = { track: Track; marks?: ReturnType<typeof marksOf>; rank?: number }
export type Snapshot = {
  db: SongDataset
  identities: string[]
  keys: Set<string>
  slots: number[]
  excluded?: Set<number>
}
export type SongRow = { index: number; track?: Track }
export function songWriter({ keepDuplicates = false } = {}) {
  let live: SongDataset | undefined,
    closed = false
  cleanup(() => {
    closed = true
    live?.dispose()
    live = undefined
  })
  function start() {
    if (closed) throw Error('列表已关闭')
    live?.dispose()
    live = new SongDataset()
    return live
  }
  async function put(
    db: SongDataset,
    tracks: Track[],
    previous?: Snapshot,
    ranks?: Map<string, number>,
  ): Promise<Snapshot> {
    if (closed || db !== live) throw Error('列表已切换')
    const identities = previous?.identities.slice() ?? []
    const keys = new Set(previous?.keys)
    const values: Payload[] = []
    for (const track of tracks) {
      if (!keepDuplicates && keys.has(track.key)) continue
      keys.add(track.key)
      identities.push(historyKey(track))
      values.push({ track, marks: marksOf(track), rank: ranks?.get(track.key) })
    }
    const start = previous?.slots.length ?? 0
    await db.put(start, values)
    const slots = ranks
      ? await db.select(identities.length, '', 0)
      : Array.from({ length: identities.length }, (_, i) => i)
    return { db, identities, keys, slots }
  }
  function release(db: SongDataset) {
    if (live !== db) return
    live = undefined
    db.dispose()
  }
  return { start, put, release }
}

async function loadRows(db: SongDataset, ids: number[]) {
  const result: Track[] = []
  for (let i = 0; i < ids.length; i += 256) {
    const rows = (await db.read(ids.slice(i, i + 256))) as Payload[]
    for (const { track, marks } of rows) {
      if (marks) restoreMarks(track, marks)
      result.push(track)
    }
  }
  return result
}
export function sessionSource(snapshot: Snapshot, ids: number[]): TrackSource {
  return {
    length: ids.length,
    selectedKeys: (db, choice) => {
      if (db !== snapshot.db || snapshot.keys.size !== snapshot.identities.length)
        throw Error('歌单已变更，请刷新后重试')
      const keys = [...snapshot.keys]
      return selected(ids, choice).map((slot) => keys[slot])
    },
    find: (identity) => ids.findIndex((slot) => snapshot.identities[slot] === identity),
    read: async (start, size) =>
      (await loadRows(snapshot.db, ids.slice(start, start + size))).map((track, i) => ({
        track,
        ordinal: start + i,
      })),
    transfer: (target, choice = everything) => snapshot.db.transfer(selected(ids, choice), target),
  }
}
export function songQuery(source: () => Snapshot | undefined, term: () => string, sort: () => number) {
  const request = computed(() => {
    const snapshot = source()
    return snapshot && (term().trim() || sort()) ? { snapshot, text: term(), order: sort() } : null
  })
  async function query(snapshot: Snapshot, text: string, order: number) {
    const ids = await snapshot.db.select(snapshot.identities.length, text, order)
    const excluded = snapshot.excluded
    return excluded ? ids.filter((id) => !excluded.has(id)) : ids
  }
  const filtered = resource(request, async (req) => ({
    req,
    ids: await query(req.snapshot, req.text, req.order),
  }))
  const selection = computed(() => {
    const snapshot = source()
    if (!snapshot) return
    if (!request()) return sessionSource(snapshot, snapshot.slots)
    const result = filtered()
    if (result?.req === request() && result) return sessionSource(snapshot, result.ids)
  })
  let alive = true
  cleanup(() => (alive = false))
  // A load-all command can finish before the last async filter has resolved.
  async function resolve() {
    const live = selection(),
      q = request()
    if (live || !q) return live
    const ids = await query(q.snapshot, q.text, q.order)
    if (alive && request() === q) return sessionSource(q.snapshot, ids)
  }
  async function materialize() {
    const snapshot = source()
    if (!snapshot) return []
    const rows = await loadRows(snapshot.db, snapshot.slots)
    return alive && source() === snapshot ? rows : []
  }
  effect(() => {
    const failure = filtered.error()
    if (failure)
      queueMicrotask(() => {
        if (alive && filtered.error() === failure) toast(String(failure))
      })
  })
  return { selection, resolve, materialize }
}
