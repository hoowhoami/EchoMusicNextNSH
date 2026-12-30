import { signal, type Point, type MouseEvent, type PressEvent, type Bounds } from 'nsh'

// All coordinates belong to the resting target. Lift only its visual child.
export function rounded(point: Point, width: number, height: number, radius: number) {
  const { x, y } = point
  if (x < 0 || y < 0 || x >= width || y >= height) return false
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  const dx = Math.max(0, r - Math.min(x, width - x))
  const dy = Math.max(0, r - Math.min(y, height - y))
  return dx * dx + dy * dy <= r * r
}

export function hitArea(test: (point: Point, width: number, height: number) => boolean) {
  let width = 0,
    height = 0
  const hover = signal(false)
  const inside = (p: Point) => test(p, width, height)
  const move = (e: MouseEvent) => hover.set(inside(e.position))
  return {
    hover,
    inside,
    events: {
      onLayout: ({ bounds }: { bounds: Bounds }) => {
        width = bounds.size.width
        height = bounds.size.height
      },
      onMouseEnter: move,
      onMouseMove: move,
      onMouseLeave: () => hover.set(false),
    },
    press: (action: () => void) => (e: PressEvent) => {
      if (e.clickCount === 0 || inside(e.position)) action()
    },
  }
}
export function roundedArea(radius: number) {
  return hitArea((p, w, h) => rounded(p, w, h, radius))
}
