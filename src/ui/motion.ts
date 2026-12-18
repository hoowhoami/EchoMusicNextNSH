import { LayoutAnimation, reduceMotion, type TimingConfig } from 'nsh'

// Theme.qml easing curves. Native transforms leave the hit boxes in place.
export const standard: TimingConfig = { duration: 180, easing: [0.2, 0, 0, 1] }
export const lift: TimingConfig = { duration: 120, easing: [0.16, 1, 0.3, 1] }
export function changeLayout(duration = 200) {
  if (reduceMotion()) return
  LayoutAnimation.configureNext({
    duration,
    update: { type: 'bezier', bezier: [0.2, 0, 0, 1] },
    create: { type: 'easeOut', property: 'opacity', duration: 180 },
    delete: { type: 'easeIn', property: 'opacity', duration: 120 },
  })
}
