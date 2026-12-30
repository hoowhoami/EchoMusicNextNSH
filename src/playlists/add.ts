import { cleanup, computed, signal } from 'nsh'
import { Music, Queues, type QueueSource } from 'noxus-native'
import { account, activeQueue, applyPrepared, drawerQueues } from '../music'
import { hiddenEntries, read, save, toast } from '../state'
import { everything, type TrackSource, type Choice, arraySource } from '../ui/trackSource'
import type { Track } from '../model'
import { library, snapshot, message, refresh, defaultKey, displayPlaylists, type Playlist } from './model'

export type Section = 'queues' | 'playlists'
export type Target = {
  key: string
  title: string
  count: number
  queue?: QueueSource
  cloud?: string
  liked?: boolean
}
type Result = { text: string; failed?: number[] | 'all' }
export type AddSession = { token: string; count: number; owner: ReturnType<typeof account> }
export const prepared = signal<AddSession | null>(null)
export const adding = signal(false)
let epoch = 0
const release = (token: string) => void Queues.discardPrepared(token).catch(() => {})
export function dismissAdd() {
  const job = prepared()
  if (!job) return
  prepared.set(null)
  if (!adding()) release(job.token)
}
export function addSong(t: Track) {
  void prepareAdd(arraySource([t]))
}
export async function prepareAdd(source: TrackSource, choice: Choice = everything) {
  if (adding() || prepared() || !source.length) return
  const owner = account(),
    id = ++epoch,
    token = Date.now() + '-' + id
  try {
    const result = await source.transfer(
      { destination: 'prepare', source: { key: token, title: '' }, index: 0 },
      choice,
    )
    if (id !== epoch || owner !== account() || !result.added) {
      release(token)
      return
    }
    prepared.set({ token, owner, count: result.added })
  } catch (e) {
    if (id === epoch && owner === account()) toast(message(e))
  }
}

function cloudTargets(items: Playlist[], owner: string) {
  const rows = items.filter(
    (row) =>
      row.kind === 'owned' &&
      row.source_code === 1 &&
      row.creator_id === owner &&
      !!row.cloud_list_id &&
      row.cloud_list_id !== '0' &&
      !row.deleted &&
      !row.dropped,
  )
  const liked =
    rows.find((row) => row.default_kind === 2) ??
    rows.find((row) => row.title.trim() === '我喜欢的音乐') ??
    rows.find((row) => row.title.includes('喜欢')) ??
    rows.find((row) => row.default_kind === 1) ??
    rows.find((row) => row.title.trim() === '默认收藏')
  return displayPlaylists(rows)
    .filter((row) => !hiddenEntries().includes(defaultKey(row)))
    .map((row) => ({
      key: 'playlist/' + row.cloud_list_id,
      cloud: row.cloud_list_id,
      title: row.title,
      count: row.song_count ?? 0,
      liked: row === liked,
    }))
}
function queues(): Target[] {
  const catalog = drawerQueues()
  return (catalog.includes(activeQueue()) ? catalog : [activeQueue(), ...catalog])
    .filter((q) => q.source.key !== 'fm' && !q.source.key.startsWith('fm/'))
    .map((q) => ({ key: 'queue/' + q.source.key, queue: q.source, title: q.source.title, count: q.count }))
}
const foldKey = 'addToSections'
const range = (start: number, n: number) => Array.from({ length: n }, (_, i) => i + start)
export function addModel(job: AddSession) {
  const fallback = signal<Playlist[]>([])
  const targets = computed(() => {
    const items = queues()
    if (job.owner) {
      const data = library()
      items.push(...cloudTargets(data?.owner === job.owner.id ? data.items : fallback(), job.owner.id))
    }
    return items
  })
  const multiple = signal(false),
    chosen = signal(new Set<string>()),
    results = signal(new Map<string, Result>())
  const selected = computed(
    () =>
      new Set(
        targets()
          .filter((t) => chosen().has(t.key))
          .map((t) => t.key),
      ),
  )
  const collapsed = signal<Section[]>([]),
    notice = signal('')
  let timer: number | undefined
  cleanup(() => clearTimeout(timer))
  function warn(text: string) {
    clearTimeout(timer)
    notice.set(text)
    timer = setTimeout(() => notice.set(''), 3200)
  }
  const current = () => prepared() === job && job.owner === account()
  let touched = false
  void read<Section[]>(foldKey, []).then((value) => {
    if (current() && !touched && Array.isArray(value)) collapsed.set(value)
  })
  function fold(section: Section) {
    touched = true
    const next = collapsed().includes(section)
      ? collapsed().filter((v) => v !== section)
      : [...collapsed(), section]
    collapsed.set(next)
    void save(foldKey, next)
  }
  if (job.owner && library()?.owner !== job.owner.id) {
    void snapshot()
      .then((data) => {
        if (current()) fallback.set(data.items)
      })
      .catch((e) => {
        if (current()) warn(message(e))
      })
  }
  const failures = computed(() => targets().some((t) => results().get(t.key)?.failed?.length))
  const locked = () => adding() || failures()
  function setMultiple(on: boolean) {
    if (locked()) return
    multiple.set(on)
    chosen.set(new Set())
    results.set(new Map())
  }
  function choose(t: Target) {
    if (!current() || adding()) return
    if (!multiple()) {
      chosen.set(new Set([t.key]))
      void submit()
    } else if (!failures()) {
      const next = new Set(selected())
      if (next.has(t.key)) next.delete(t.key)
      else next.add(t.key)
      chosen.set(next)
    }
  }
  function selectAll(on: boolean) {
    if (!locked()) chosen.set(new Set(on ? targets().map((v) => v.key) : []))
  }
  function record(t: Target, result: Result) {
    results.update((old) => new Map(old).set(t.key, result))
  }
  function finish() {
    adding.set(false)
    if (!current()) release(job.token)
  }
  async function enqueue(first: boolean) {
    if (locked() || !current()) return
    adding.set(true)
    try {
      await applyPrepared(job.token, first ? 'next' : 'pending', undefined, [], job.owner)
      if (current()) dismissAdd()
    } catch (e) {
      if (current()) warn(message(e))
    } finally {
      finish()
    }
  }
  async function submit() {
    if (!current() || adding() || !selected().size) return
    const previous = results()
    const pending = targets().filter(
      (t) => selected().has(t.key) && (!multiple() || !failures() || previous.get(t.key)?.failed?.length),
    )
    if (!pending.length) return
    if (!multiple()) results.set(new Map())
    adding.set(true)
    notice.set('')
    let changed = false
    let mirrorError = ''
    try {
      for (const target of pending) {
        if (account() !== job.owner) return
        const prior = previous.get(target.key)?.failed
        const retry = prior === 'all' ? undefined : prior
        const count = retry?.length ?? job.count
        const failed: number[] = []
        let start = 0
        record(target, { text: '添加中…' })
        try {
          if (target.queue) {
            await applyPrepared(job.token, 'named', target.queue, [], job.owner)
          } else {
            while (start < count) {
              if (account() !== job.owner) return
              const slots = retry
                ? retry.slice(start, start + 300)
                : range(start, Math.min(count - start, 300))
              const reply = (await Music.playlistAction(job.owner!.id, {
                action: 'add_tracks',
                cloud: target.cloud,
                token: job.token,
                slots,
              })) as { failed: number[] }
              if (account() !== job.owner) return
              const rejected = new Set(reply.failed)
              const accepted = slots.filter((slot, i) => {
                if (!rejected.has(i)) return true
                failed.push(slot)
                return false
              })
              start += slots.length
              if (accepted.length) {
                changed = true
                if (target.liked) {
                  // A failed local refresh must never replay an acknowledged cloud write.
                  try {
                    await applyPrepared(job.token, 'favorites', undefined, accepted, job.owner)
                  } catch (e) {
                    mirrorError = '本地收藏同步失败，' + message(e)
                  }
                }
              }
            }
          }
        } catch (e) {
          if (account() !== job.owner) return
          const remaining =
            !start && !retry ? 'all' : failed.concat(retry ? retry.slice(start) : range(start, count - start))
          record(target, { text: '添加失败', failed: remaining })
          // Keep the original retry subset for targets not attempted this time.
          for (const later of pending.slice(pending.indexOf(target) + 1)) {
            record(later, {
              text: '尚未添加',
              failed: previous.get(later.key)?.failed ?? 'all',
            })
          }
          if (current()) warn(message(e))
          else toast(message(e))
          return
        }
        record(target, {
          text: failed.length ? failed.length + ' 首添加失败' : '添加成功',
          failed,
        })
      }
      if (account() !== job.owner) return
      const n = targets().reduce((sum, t) => {
        const failed = results().get(t.key)?.failed
        return sum + (failed === 'all' ? job.count : (failed?.length ?? 0))
      }, 0)
      if (n && current()) warn('添加完成，' + n + ' 首添加失败')
      else {
        if (current()) dismissAdd()
        toast(n ? '添加完成，' + n + ' 首添加失败' : mirrorError || '添加成功')
      }
    } finally {
      if (changed && account() === job.owner) refresh()
      finish()
    }
  }
  return {
    multiple,
    selected,
    targets,
    collapsed,
    results,
    notice,
    locked,
    failures,
    setMultiple,
    selectAll,
    choose,
    fold,
    enqueue,
    submit,
  }
}
