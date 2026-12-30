import { cards, library, shortcuts, move } from './layout'
import type { Route } from './state'
import { nextIndex, type Track } from './model'

export function sameTrack(a: Track, b: Track) {
  return (
    a.key === b.key ||
    (!!a.path && a.path === b.path) ||
    (!!a.hash && a.hash.toLowerCase() === b.hash?.toLowerCase())
  )
}

// Physical order also matters when the user leaves shuffle mode.
// Move an existing entry with its original metadata and keep the current object.
export function schedule(list: Track[], index: number, priorities: string[], track: Track, first: boolean) {
  const current = list[index]
  if (current && sameTrack(current, track)) return { list, index, priorities }
  const next = list.slice()
  const existing = next.findIndex((t) => sameTrack(t, track))
  const item = existing < 0 ? track : next.splice(existing, 1)[0]
  const at = current ? next.indexOf(current) : -1
  let insert = at + 1
  const pending = priorities.filter((key) => key !== item.key)
  if (!first) {
    const keys = new Set(pending)
    while (insert < next.length && keys.has(next[insert].key)) insert++
  }
  next.splice(insert, 0, item)
  if (first) pending.unshift(item.key)
  else pending.push(item.key)
  return { list: next, index: Math.max(0, at), priorities: current ? pending : [] }
}

export function queueStep(
  list: Track[],
  index: number,
  priorities: string[],
  mode: number,
  step: number,
  auto: boolean,
  shuffle?: ReturnType<typeof shuffleCycle>,
) {
  if (mode === 2) return (shuffle ?? shuffleCycle()).next(list, index, priorities, step)
  if (step > 0 && !(auto && mode === 1)) {
    for (const key of priorities) {
      const i = list.findIndex((t) => t.key === key)
      if (i >= 0 && i !== index) return i
    }
  }
  if (mode === 3 && step > 0 && index === list.length - 1) return -1
  return nextIndex(index, list.length, mode, step, auto)
}

export type Source = { key: string; title: string; created: number }
export type SavedQueue = { source: Source; items: Track[]; index: number; priorities: string[] }
export type QueueBook = { active: Source; history: SavedQueue[] }
export const defaultSource: Source = { key: 'default', title: '播放队列', created: 0 }
export const manualKey = 'queue:manual'

export function sourceFor(route: Route) {
  const { key, title, id } = route
  if (key === 'search') return { key: 'search/' + title, title: title || '搜索结果' }
  if (route.kind === 'audiobook') return { key: 'audiobook/' + id, title: title || '有声' }
  const label =
    title ||
    library[key]?.label ||
    cards[key]?.label ||
    shortcuts[key]?.label ||
    (key === 'local' ? '本地音乐' : '播放队列')
  return { key: id ? key + '/' + id : key, title: label }
}

// Drawer order is most recently used. The four-entry limit instead evicts by
// creation order, protecting the materialized default and the outgoing source.
function trim(history: SavedQueue[], limit: number, protectedKey?: string) {
  while (history.length > limit) {
    let victim = -1
    history.forEach(({ source }, i) => {
      if (source.key === 'default' || source.key === protectedKey) return
      if (victim < 0 || source.created < history[victim].source.created) victim = i
    })
    if (victim < 0) break
    history.splice(victim, 1)
  }
  return history
}
function validSource(source: Source) {
  return (
    typeof source?.key === 'string' &&
    !!source.key &&
    typeof source.title === 'string' &&
    Number.isFinite(source.created)
  )
}
export function restoreBook(book: QueueBook): QueueBook {
  const active = validSource(book?.active) ? book.active : defaultSource
  const seen = new Set([active.key])
  const history: SavedQueue[] = []
  for (const q of Array.isArray(book?.history) ? book.history : []) {
    if (
      !validSource(q?.source) ||
      seen.has(q.source.key) ||
      !Array.isArray(q.items) ||
      !q.items.length ||
      !q.items.every((t: Track) => typeof t?.key === 'string' && typeof t.title === 'string')
    )
      continue
    seen.add(q.source.key)
    const index = Number.isInteger(q.index) && q.items[q.index] ? q.index : 0
    const keys = new Set(q.items.map((t: Track) => t.key))
    keys.delete(q.items[index].key)
    history.push({
      ...q,
      index,
      priorities: Array.isArray(q.priorities) ? q.priorities.filter((key: string) => keys.has(key)) : [],
    })
  }
  return { active, history: trim(history, 3) }
}
export function activate(
  current: SavedQueue,
  history: SavedQueue[],
  next: Omit<Source, 'created'>,
): QueueBook {
  const existing = current.source.key === next.key ? current : history.find((q) => q.source.key === next.key)
  const created =
    existing?.source.created ?? Math.max(current.source.created, ...history.map((q) => q.source.created)) + 1
  const remaining = history.filter((q) => q.source.key !== next.key)
  if (current.items.length && current.source.key !== next.key && current.source.key !== 'fm')
    remaining.unshift(current)
  return { active: { ...next, created }, history: trim(remaining, 3, current.source.key) }
}
export function orderedQueues(current: SavedQueue, history: SavedQueue[]) {
  const manual = history.filter((q) => q.source.key === manualKey)
  return [
    ...(current.items.length ? [current] : []),
    ...manual,
    ...history.filter((q) => q.source.key !== manualKey),
  ]
}
export function editQueue(q: SavedQueue, from: number, to?: number) {
  if (!q.items[from]) return q
  const items = to === undefined ? q.items.filter((_, i) => i !== from) : move(q.items, from, to)
  if (items === q.items) return q
  const kept = items.indexOf(q.items[q.index])
  const index = kept < 0 ? Math.min(q.index, items.length - 1) : kept
  const priorities =
    to === undefined
      ? q.priorities.filter((k) => k !== q.items[from].key && k !== items[index]?.key)
      : q.priorities
  return { ...q, items, index, priorities }
}

// Keep a deck for the current source. Appends join the unplayed tail.
// Explicit priorities win, and previous walks actual playback history.
export function shuffleCycle() {
  let ids: string[] = [],
    remaining: string[] = [],
    previous: string[] = []
  const played = new Set<string>()
  function reset() {
    ids = []
    remaining = []
    previous = []
    played.clear()
  }
  function shuffled(values: string[]) {
    for (let i = values.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[values[i], values[j]] = [values[j], values[i]]
    }
    return values
  }
  function next(list: Track[], index: number, priorities: string[], step: number): number {
    if (!list.length) return -1
    const keys = list.map((t) => t.key)
    if (ids.some((key, i) => keys[i] !== key)) {
      remaining = []
      played.clear()
    }
    ids = keys
    if (step < 0) {
      while (previous.length) {
        const i = ids.indexOf(previous.pop()!)
        if (i >= 0) return i
      }
      return (index - 1 + ids.length) % ids.length
    }
    const current = ids[index]
    played.add(current)
    previous.push(current)
    if (previous.length > 100) previous.shift()
    remaining = remaining.filter((k) => k !== current)
    const queued = new Set(remaining)
    remaining.push(...shuffled(ids.filter((k) => !played.has(k) && !queued.has(k))))
    if (!remaining.length) {
      played.clear()
      played.add(current)
      remaining = shuffled(ids.filter((k) => k !== current))
    }
    const priority = priorities.find((k) => k !== current && ids.includes(k))
    const key = priority ?? remaining.shift() ?? current
    played.add(key)
    return ids.indexOf(key)
  }
  return { next, reset }
}
