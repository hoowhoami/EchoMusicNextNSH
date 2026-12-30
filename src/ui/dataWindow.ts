import { coverRange } from './coverSource'
import { cleanup, effect, signal, untracked, type ReadonlyListSource } from 'nsh'
import { toast } from '../state'

export type RangeSource<T> = {
  length: number
  // Only append-only views may carry the same identity across snapshots.
  series?: object
  read: (start: number, size: number) => Promise<T[]>
}
export function listSlots(length: number): ReadonlyListSource<{ index: number }> {
  return { length, at: (index: number) => ({ index }) }
}

// NSH recycles the cells and reports the viewport (including partial rows).
// Keep a viewport on either side for those cells, plus a short runway in
// the direction of travel. Only a *different query* invalidates a read.
export function dataWindow<T>(
  source: () => RangeSource<T> | undefined,
  {
    initial = 0,
    span = 10,
    report,
    columns,
    horizontal,
  }: {
    initial?: number
    span?: number
    report?: (size: number) => void
    columns?: () => number
    horizontal?: boolean
  } = {},
) {
  let first = initial,
    end = initial + span,
    direction = 0
  type Gap = { from: number; to: number }
  type Window = { source: RangeSource<T>; rows: Map<number, T>; pending: Set<Gap> }
  let current: Window | undefined
  const version = signal(0)

  function demand(length: number) {
    const start = Math.min(first, length - 1)
    const stop = Math.min(end, length)
    // Measure grid prefetch in complete rows. Slides need only a small
    // neighbour buffer plus room for the next snap or reversed gesture.
    const cols = columns ? untracked(columns) : 0
    const margin = horizontal ? 2 : cols ? 2 * cols : Math.max(10, Math.min(16, stop - start))
    const ahead = horizontal ? 2 : cols || 6
    const size = Math.max(horizontal || cols ? 1 : 36, stop - start + 2 * margin + ahead)
    const from = Math.max(0, Math.min(length - size, start - margin - (direction < 0 ? ahead : 0)))
    const to = Math.min(length, from + size)
    return { from, to, start, stop, margin }
  }

  function missing(w: Window) {
    const { from, to, start, stop, margin } = demand(w.source.length)
    const low = direction < 0 ? Math.max(from, start - margin + 1) : start
    const high = direction > 0 ? Math.min(to, stop + margin - 1) : stop
    for (let i = low; i < high; i++) {
      if (w.rows.has(i)) continue
      let left = i,
        right = i + 1
      while (left > from && !w.rows.has(left - 1) && right - left < 128) left--
      while (right < to && !w.rows.has(right) && right - left < 128) right++
      return { from: left, to: right }
    }
  }

  function overlaps(a: Gap, b: Gap) {
    return a.from < b.to && b.from < a.to
  }

  async function pump(w: Window) {
    // Coalesce adjacent wheel updates. Allow one disjoint jump to pass
    // a slow read, without queuing every intermediate scrollbar position.
    if (!w.source.length || w.pending.size >= 2) return
    const gap = missing(w)
    if (!gap) return
    for (const task of w.pending) if (overlaps(task, gap)) return
    w.pending.add(gap)
    try {
      const size = gap.to - gap.from
      const rows = await w.source.read(gap.from, size)
      if (current !== w) return
      // The viewport may have moved several times while SQLite worked.
      const wanted = demand(w.source.length)
      if (overlaps(gap, wanted)) {
        if (rows.length !== size) throw Error('列表数据不完整')
        const { from, to } = wanted
        const next = new Map<number, T>()
        for (const [index, row] of w.rows) if (index >= from && index < to) next.set(index, row)
        for (let i = Math.max(gap.from, from); i < Math.min(gap.to, to); i++) next.set(i, rows[i - gap.from])
        w.rows = next
        version.update((n) => n + 1)
        report?.(next.size)
      }
    } catch (error) {
      if (current === w && overlaps(gap, demand(w.source.length))) {
        toast(String(error))
        return
      }
    } finally {
      w.pending.delete(gap)
    }
    if (current === w) void pump(w)
  }

  cleanup(() => {
    current = undefined
  })
  effect(() => {
    const view = source()
    if (
      current &&
      view?.series &&
      current.source.series === view.series &&
      view.length >= current.source.length
    ) {
      current.source = view
    } else {
      current = view ? { source: view, rows: new Map(), pending: new Set() } : undefined
    }
    if (current) void pump(current)
  })
  const images = coverRange(columns ?? (() => (horizontal ? 1 : 2)))
  function visible(items: { index: number }[]) {
    const range = images.visible(items)
    if (!range) return
    const { first: a, end: b } = range
    direction = Math.sign(a - first || (a > 0 ? b - end : 0)) || direction
    first = a
    end = b
    if (current) {
      const { from, to } = demand(current.source.length)
      if (current.rows.size > to - from) {
        for (const i of current.rows.keys()) if (i < from || i >= to) current.rows.delete(i)
        version.update((n) => n + 1)
      }
      void pump(current)
    }
  }
  function row(index: number) {
    version()
    const view = source()
    if (current && (view === current.source || (view?.series && view.series === current.source.series)))
      return current.rows.get(index)
  }
  return { visible, row, imageActive: images.active }
}
