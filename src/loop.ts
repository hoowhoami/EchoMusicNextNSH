// Store endpoints in integral milliseconds, including the last possible A before EOF.
export type Segment = { a: number; b: number; enabled: boolean }
export const emptyLoop: Segment = { a: -1, b: -1, enabled: false }
export function validLoop({ a, b }: Segment) {
  return a >= 0 && b > a
}
export function editPoint(loop: Segment, point: 'a' | 'b', ms: number | null, length: number) {
  const max = length - (point === 'a' ? 1 : 0)
  const value = ms === null ? -1 : Math.max(0, Math.min(max, Math.round(ms)))
  const next = { ...loop, [point]: value }
  return { ...next, enabled: loop.enabled && validLoop(next) }
}
