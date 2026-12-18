import { effect, lifecycle, platform, type OS, type Point } from 'nsh'

// AppKit forwards presses from other applications to every open overlay.
// NSH represents them by a point beyond the root, with both coordinates
// negative. A panel opened in the background has no active session to end.
export function shouldDismissOutside(point: Point, wasActive: boolean, os: OS) {
  return os !== 'macos' || wasActive || point.x >= 0 || point.y >= 0
}

export function outsidePress(close: () => void) {
  let wasActive = false
  effect(() => {
    if (lifecycle() === 'active') wasActive = true
  })
  return ({ pagePosition }: { pagePosition: Point }) => {
    if (shouldDismissOutside(pagePosition, wasActive, platform.os)) close()
  }
}
