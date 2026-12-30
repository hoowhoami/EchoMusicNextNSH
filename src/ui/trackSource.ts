import { Library, Queues, type LibraryView, type QueueState, type QueueTarget } from 'noxus-native'
import { computed, resource } from 'nsh'
import { dataWindow } from './dataWindow'
export { listSlots } from './dataWindow'
import type { Track } from '../model'

export type Choice = { inverted: boolean; indices: number[] }
export const everything: Choice = { inverted: true, indices: [] }
// A recycled cell's bindings may run once while its old subtree is
// being removed. Keep that pass free of stale text and cover requests.
export const emptyTrack: Track = {
  key: '',
  id: 0,
  title: '',
  artist: '',
  album: '',
  albumId: 0,
  duration: 0,
  cover: '',
  hash: '',
}
export type LoadedRow = { track: Track; ordinal: number; priority?: number | null }
export type TrackSource = {
  length: number
  view?: LibraryView
  // Resolve a selection against the original session, independent of the recycled rows.
  selectedKeys?: (db: object, choice: Choice) => string[]
  find: (identity: string) => number
  read: (start: number, size: number) => Promise<LoadedRow[]>
  transfer: (target: QueueTarget, choice?: Choice) => Promise<QueueState>
}

export function selected<T>(items: T[], choice: Choice) {
  if (!choice.indices.length) return choice.inverted ? items : []
  const set = new Set(choice.indices)
  return items.filter((_, i) => choice.inverted !== set.has(i))
}
export function arraySource(items: Track[]): TrackSource {
  return {
    length: items.length,
    find: () => -1,
    read: async (start, n) =>
      items.slice(start, start + n).map((track, i) => ({ track, ordinal: start + i })),
    transfer: (target, choice = everything) => Queues.transfer(selected(items, choice), target),
  }
}
export function localSource(
  view: LibraryView,
  length: number,
  find: TrackSource['find'] = () => -1,
): TrackSource {
  return {
    length,
    view,
    find,
    read: async (start, size) => (await Library.rows(view, start, size)) as LoadedRow[],
    transfer: (target, choice = everything) => Queues.transferSelection({ view, ...choice }, target),
  }
}
export function localQuery(
  shelf: () => string,
  revision: () => number,
  text: () => string,
  sort: () => number,
  current: () => string,
) {
  const request = computed(() => ({
    shelf: shelf(),
    revision: revision(),
    text: text().trim(),
    sort: sort(),
  }))
  // Locating another playing song doesn't change the row order. Keep the
  // list and scroll position while only that lookup is being refreshed.
  const result = resource(
    () => ({ req: request(), identity: current() }),
    async ({ req, identity }) => {
      const view = { shelf: req.shelf, text: req.text, sort: req.sort, generation: 0 }
      const info = await Library.summary(view, identity)
      view.generation = info.generation
      return { req, info, identity, view }
    },
  )
  const latest = () => (result()?.req === request() ? result() : undefined)
  const source = computed<TrackSource | undefined>((previous) => {
    const record = latest()
    if (!record) return
    const { info, view } = record
    const old = previous?.view
    if (
      old &&
      old.shelf === view.shelf &&
      old.generation === view.generation &&
      old.text === view.text &&
      old.sort === view.sort
    )
      return previous
    return localSource(view, info.length, (key) => {
      const item = latest()
      return item?.identity === key ? item.info.playing : -1
    })
  })
  return {
    source,
    info: () => latest()?.info,
    loading: computed(() => result.loading() && !source()),
    error: result.error,
    retry: result.refetch,
  }
}
export function songWindow(
  source: () => TrackSource | undefined,
  report?: (size: number) => void,
  initial = 0,
) {
  const window = dataWindow(source, { initial, report })
  return { ...window, track: (i: number) => window.row(i)?.track }
}
