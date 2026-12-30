import { cleanup, effect, lifecycle, reduceMotion, signal } from 'nsh'
import { lyricClock, lyricReset, playing, loading, speed, combinedOffset, song } from '../music'

// Smooth telemetry drift over at least 250ms. A seek, track or display
// offset change is a discontinuity and always takes effect immediately.
export function clockSample(position: number, correction: number, elapsed: number, rate: number) {
  const duration = Math.max(250, (2000 * Math.max(0, correction)) / rate)
  return position + (Math.min(1000, elapsed) * rate) / 1000 + correction * Math.max(0, 1 - elapsed / duration)
}
export function renderClock(wallFps?: () => number) {
  const clock = signal(lyricClock())
  let last:
    { key?: string; offset: number; reset: number; position: number; at: (now: number) => number } | undefined
  effect(() => {
    const position = lyricClock(),
      rate = speed(),
      start = performance.now()
    const key = song()?.key,
      reset = lyricReset(),
      offset = combinedOffset()
    const running = playing() && !loading() && lifecycle() !== 'background'
    const fps = wallFps?.() ?? 0
    let due = start
    const continuous = last && last.key === key && last.offset === offset && last.reset === reset
    const before = continuous ? last!.at(start) : position
    const anchor = continuous && position === last!.position ? before : position
    const at = (now: number) => clockSample(anchor, before - anchor, Math.max(0, now - start), rate)
    last = running ? { key, offset, reset, position, at } : undefined
    let frame = 0,
      cancelled = false
    function tick() {
      if (cancelled) return
      const now = performance.now()
      if (now >= due) {
        clock.set(running ? at(now) : anchor)
        if (fps) due = Math.max(now, due + 1000 / fps)
      }
      if (running && now - start < Math.max(1000, (2000 * (before - anchor)) / rate))
        frame = requestAnimationFrame(tick)
    }
    queueMicrotask(tick)
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  })
  return { clock }
}
export function delayFor(first: number, index: number, focus: number) {
  let delay = 0,
    step = 50
  for (let i = first; i < index; i++) {
    delay += step
    if (i >= focus) step /= 1.05
  }
  return Math.round(delay)
}
type Pose = { x: number; v: number }
const rest = { x: 0, v: 0 }
// LyricSpring.cpp uses the critical response for overdamping. Absolute time
// keeps the response independent of display refresh and skipped frames.
export function sample(origin: Pose, t: number, interval: number, spring = true, scale = false): Pose {
  const ratio = Math.pow((800 - Math.max(100, Math.min(interval, 800))) / 700, 0.2)
  const k = scale ? 50 : interval <= 0 ? 100 : (170 + 50 * ratio) / 0.9
  let x, v
  if (!spring) {
    x = origin.x * Math.pow(Math.max(0, 1 - t / 0.5), 3)
    v = 0
  } else if (!scale && interval > 0) {
    const d = Math.sqrt(k),
      b = origin.v + d * origin.x,
      decay = Math.exp(-d * t)
    x = (origin.x + b * t) * decay
    v = b * decay - d * x
  } else {
    const d = scale ? 6.25 : 15 / 1.8,
      w = Math.sqrt(k - d * d),
      b = (origin.v + d * origin.x) / w
    const a = Math.sin(w * t),
      c = Math.cos(w * t),
      decay = Math.exp(-d * t)
    x = decay * (origin.x * c + b * a)
    v = -d * x + decay * w * (-origin.x * a + b * c)
  }
  return Math.abs(x) < 0.05 && Math.abs(v) < 0.5 ? rest : { x, v }
}
export function retarget(origin: Pose, delta: number, interval: number, delay: number, spring: boolean) {
  const switchPose = sample(origin, delay / 1000, interval, spring)
  const next = { x: switchPose.x + delta, v: switchPose.v }
  return (ms: number) => {
    if (ms >= delay) return sample(next, (ms - delay) / 1000, interval, spring)
    const old = sample(origin, ms / 1000, interval, spring)
    return { ...old, x: old.x + delta }
  }
}
// Move the existing viewport on fold/reveal, including mid-flight changes
// to the active block height and the transport's bottom inset.
export function portraitPlacement(target: () => number, spring: () => boolean) {
  const offset = signal(0)
  let pose = rest
  effect(() => {
    const end = target()
    if (reduceMotion() || lifecycle() === 'background') {
      pose = { x: end, v: 0 }
      let active = true
      queueMicrotask(() => {
        if (active) offset.set(end)
      })
      return () => {
        active = false
      }
    }
    if (pose.x === end && !pose.v) return
    const initial = { x: pose.x - end, v: pose.v }
    const start = performance.now(),
      enabled = spring()
    let frame = 0
    function advance() {
      const delta = sample(initial, (performance.now() - start) / 1000, 0, enabled)
      pose = { x: end + delta.x, v: delta.v }
      offset.set(pose.x)
      if (delta !== rest) frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  })
  return offset
}
export function rowMotion() {
  const heights = new Map<number, number>()
  type Row = { y: ReturnType<typeof retarget>; scale: (ms: number) => Pose; base: number }
  const rows = new Map<number, Row>()
  const time = signal(0, { equals: false })
  let start = 0,
    frame = 0,
    previous = -1
  function reset() {
    cancelAnimationFrame(frame)
    if (rows.size) queueMicrotask(() => time.update((t) => t + 1))
    rows.clear()
    previous = -1
  }
  cleanup(() => cancelAnimationFrame(frame))
  function move(
    focus: number,
    viewport: number,
    pitch: number,
    align: number,
    interval: number,
    spring: boolean,
    zoom: boolean,
    animate: boolean,
    stagger: boolean,
  ) {
    const from = previous
    if (!animate || from < 0 || Math.abs(from - focus) > 2) {
      reset()
      previous = focus
      return
    }
    if (from === focus) return
    previous = focus
    const h = (i: number) => heights.get(i) || pitch
    let delta = (h(focus) - h(from)) / 2
    for (let i = Math.min(from, focus); i < Math.max(from, focus); i++)
      delta += Math.sign(focus - from) * h(i)
    let first = focus,
      last = focus,
      top = viewport * align - h(focus) / 2,
      bottom = top + h(focus)
    while (first > 0 && top >= 0) top -= h(--first)
    while (bottom < viewport) bottom += h(++last)
    const now = performance.now(),
      elapsed = now - start,
      old = new Map(rows)
    rows.clear()
    for (let i = first; i <= last; i++) {
      const prior = old.get(i)
      const origin = prior?.y(elapsed) ?? rest
      const base = zoom && i !== focus ? 97 : 100
      const scaleOrigin = prior?.scale(elapsed) ?? rest
      const x = scaleOrigin.x + (prior?.base ?? (zoom && i !== from ? 97 : 100)) - base
      rows.set(i, {
        base,
        y: retarget(origin, delta, interval, stagger ? delayFor(first, i, focus) : 0, spring),
        scale: (ms) => (spring ? sample({ x, v: scaleOrigin.v }, ms / 1000, 0, true, true) : rest),
      })
    }
    cancelAnimationFrame(frame)
    start = now
    function tick() {
      const t = Math.round(performance.now() - start)
      for (const [i, r] of rows) if (r.y(t) === rest && r.scale(t) === rest) rows.delete(i)
      time.set(t)
      if (rows.size) frame = requestAnimationFrame(tick)
    }
    queueMicrotask(() => {
      if (start === now && rows.size) tick()
    })
  }
  return {
    reset,
    move,
    height: (i: number) => heights.get(i),
    measure: (i: number, h: number) => heights.set(i, h),
    offset: (i: number) => {
      const t = time()
      return rows.get(i)?.y(t).x ?? 0
    },
    scale: (i: number) => {
      const t = time()
      return (rows.get(i)?.scale(t).x ?? 0) / 100
    },
  }
}
