import {
  cleanup,
  createAnimatedValue,
  reduceMotion,
  signal,
  type PanEvent,
  type ScrollRef,
  type TimingConfig,
} from 'nsh'
import { lift, standard } from './motion'

export interface Viewport {
  ref?: Pick<ScrollRef, 'measure' | 'scrollTo'>
  offset: number
}

export function displacement(from: number, to: number, row: number) {
  if (row > from && row <= to) return -1
  if (row < from && row >= to) return 1
  return 0
}

// EchoListReorder uses a floating row, a destination slot and displaced
// siblings. Hold the original order until the landing animation completes.
export function reorder(
  count: number | (() => number),
  stride: number,
  commit: (from: number, to: number) => void,
  viewport?: Viewport,
  axis: 'x' | 'y' = 'y',
) {
  const from = signal(-1),
    target = signal(-1)
  const slot = createAnimatedValue(0)
  // Virtual lists share a single floating row. Only mounted cells compute
  // their displacement, regardless of the number of tracks in the queue.
  const virtual = typeof count === 'function'
  const size = () => (typeof count === 'function' ? count() : count)
  const rows = Array.from({ length: virtual ? 1 : size() }, () => ({
    offset: createAnimatedValue(0),
    scale: createAnimatedValue(1),
    scroll: createAnimatedValue(0),
  }))
  let disposed = false,
    generation = 0,
    frame: number | undefined,
    settling = false
  let lastScroll = 0,
    initialScroll = 0,
    top = 0,
    height = 0,
    origin = 0,
    edge = 0,
    entered = 0,
    previous = 0

  function animate(node: typeof slot, value: number, config: TimingConfig = standard) {
    if (reduceMotion()) {
      node.set(value)
      return Promise.resolve()
    }
    return node.timing(value, config)
  }

  function preview(to: number) {
    const source = from(),
      old = target()
    if (old === to) return
    target.set(to)
    void animate(slot, to * stride)
    if (virtual) return
    rows.forEach((row, i) => {
      const delta = displacement(source, to, i)
      if (delta !== displacement(source, old, i)) void animate(row.offset, delta * stride)
    })
  }
  function destination(y: number) {
    return Math.max(0, Math.min(size() - 1, from() + Math.round(y / stride)))
  }
  function scrollEdge(y: number, time: number) {
    if (!viewport?.ref || height <= 0) return
    const pointer = origin + y - top,
      band = Math.min(36, height / 4)
    const direction =
      pointer < 0 || pointer > height ? 0 : pointer < band ? -1 : pointer > height - band ? 1 : 0
    if (direction !== edge) {
      edge = direction
      entered = time
    }
    if (edge && time - entered > 180) {
      const depth = 1 - (edge < 0 ? pointer : height - pointer) / band
      const dy = (edge * 180 * depth * depth * Math.min(50, time - previous)) / 1000
      viewport.ref.scrollTo({ y: Math.max(0, viewport.offset + dy), animated: false })
    }
    previous = time
  }
  // NSH's native pan drives the row directly. Sample only during the
  // gesture to update the destination and scroll near the viewport edges.
  function sample(token: number, index: number) {
    frame = requestAnimationFrame(async (time) => {
      const y = await rows[virtual ? 0 : index].offset.getValue()
      if (token !== generation || settling) return
      scrollEdge(y, time)
      const scroll = (viewport?.offset ?? 0) - initialScroll
      if (scroll !== lastScroll) {
        rows[virtual ? 0 : index].scroll.set(scroll)
        lastScroll = scroll
      }
      preview(destination(y + scroll))
      sample(token, index)
    })
  }
  function begin(i: number, event: PanEvent) {
    if (disposed || from() !== -1) return
    const token = ++generation
    origin = event.origin.y
    lastScroll = 0
    initialScroll = viewport?.offset ?? 0
    height = edge = 0
    viewport?.ref?.measure().then((bounds) => {
      if (token !== generation || !bounds) return
      top = bounds.pagePosition.y
      height = bounds.bounds.size.height
    })
    slot.set(i * stride)
    target.set(i)
    from.set(i)
    void animate(rows[virtual ? 0 : i].scale, 1.015, lift)
    sample(token, i)
  }
  async function end(i: number, event: PanEvent) {
    if (disposed || i < 0 || i !== from() || settling) return
    settling = true
    const token = ++generation
    cancelAnimationFrame(frame)
    const row = rows[virtual ? 0 : i],
      scroll = (viewport?.offset ?? 0) - initialScroll
    const delta = event.translation[axis] + scroll
    const outside =
      axis === 'x' &&
      (Math.abs(event.translation.y) > 17 ||
        i * stride + delta < -stride / 2 ||
        i * stride + delta >= (size() - 0.5) * stride)
    const to = event.cancelled || outside ? i : destination(delta)
    preview(to)
    row.scroll.set(scroll)
    await Promise.all([animate(row.offset, (to - i) * stride - scroll), animate(row.scale, 1)])
    if (token !== generation) return
    if (i !== to) commit(i, to)
    if (virtual || i === to) {
      row.scroll.set(0)
      row.offset.set(0)
    }
    from.set(-1)
    target.set(-1)
    settling = false
  }
  cleanup(() => {
    disposed = true
    generation++
    cancelAnimationFrame(frame)
  })
  return { from, target, slot, rows, begin, end }
}
