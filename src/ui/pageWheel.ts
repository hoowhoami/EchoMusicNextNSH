// Header and list are siblings. Keep the outstanding destination independent
// of scroll notifications, which can arrive a frame behind input.
const frames = {
  now: () => Date.now(),
  schedule: (callback: () => void) => requestAnimationFrame(callback),
  cancel: (id: number) => cancelAnimationFrame(id),
}
export function pageWheel(write: (y: number) => void, clock = frames) {
  let current = 0,
    limit = Infinity,
    destination = 0,
    issued = 0,
    from = 0,
    start = 0
  let pending = false,
    frame: number | undefined
  function cancel() {
    if (frame !== undefined) clock.cancel(frame)
    frame = undefined
    pending = false
  }
  function bound(y: number) {
    return Math.max(0, Math.min(limit, y))
  }
  function send(y: number) {
    pending = true
    issued = bound(y)
    write(issued)
  }
  function tick() {
    const t = Math.min(1, Math.max(0, (clock.now() - start) / 120))
    frame = t === 1 ? undefined : clock.schedule(tick)
    send(destination + (from - destination) * (1 - t) ** 3)
  }
  function move(delta: number, animate: boolean) {
    if (!Number.isFinite(delta) || !delta) return
    // A reversed notch cancels untravelled motion. A precision delta uses
    // the last issued position, even when the native list hasn't echoed it.
    const position = pending ? issued : current
    const base =
      animate && frame !== undefined && (destination - position) * delta > 0 ? destination : position
    destination = bound(base + delta)
    if (!animate || position === destination) {
      cancel()
      return send(destination)
    }
    // A burst of notches can arrive before a single paint. Retarget the
    // existing callback without dropping its outstanding native position.
    start = clock.now()
    from = position
    frame ??= clock.schedule(tick)
  }
  return {
    move,
    cancel,
    reset(y = 0) {
      cancel()
      limit = Infinity
      current = y
    },
    observe(y: number, max: number) {
      limit = Math.max(0, max)
      current = bound(y)
      destination = bound(destination)
      issued = bound(issued)
      // Preserve fractional input when the native layout rounds to whole points.
      if (Math.abs(issued - current) < 0.001) pending = false
    },
  }
}
