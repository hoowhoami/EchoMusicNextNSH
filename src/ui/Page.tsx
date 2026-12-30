import { pageWheel } from './pageWheel'
import {
  cleanup,
  computed,
  reduceMotion,
  signal,
  View,
  type JSX,
  type ListRef,
  type ScrollRef,
  type WheelEvent,
} from 'nsh'
import { metrics, palette as c } from './theme'

import { fadePresence } from './Surface'
import { IconButton } from './controls'
import { ScrollBar } from './ScrollBar'
export { ScrollBar, scrollTheme } from './ScrollBar'

// EchoListPositioning uses the visible viewport, including sticky occlusion.
// Allow for roundoff at fractional display scales.
export function rowFullyVisible(y: number, height: number, bottom: number, top = 0) {
  return y + 0.001 >= top && y + height <= bottom + 0.001
}

export function BackToTop(p: { id: string; offset: number; press: () => void }) {
  const down = signal(false)
  const phase = fadePresence(() => p.offset > 300, 120, 120)
  return (
    <>
      {phase.mounted() && (
        <View
          class="absolute right-3 bottom-4"
          onLayout={phase.ready}
          onTouchStartCapture={() => down.set(true)}
          onTouchCancelCapture={() => down.set(false)}
          onTouchEndCapture={() => down.set(false)}
          accessibilityElementsHidden={!phase.visible()}
          style={{
            opacity: phase.opacity,
            transform: [{ scale: down() && !reduceMotion() ? 0.96 : 1 }],
            transitionProperty: 'transform',
            transitionDuration: reduceMotion() ? 0 : 120,
            transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
            pointerEvents: phase.visible() ? 'auto' : 'none',
            borderRadius: metrics.control,
            boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
            backgroundColor: c().panel,
          }}
        >
          <IconButton
            id={phase.visible() ? p.id + '-top' : undefined}
            size={36}
            glyph={16}
            icon="arrow-up"
            label="回到顶部"
            press={p.press}
          />
          <View
            class="absolute inset-0 border"
            style={{ pointerEvents: 'none', borderColor: c().text + '38', borderRadius: metrics.control }}
          />
        </View>
      )}
    </>
  )
}

// Only the list scrolls. The title and toolbar share its scroll position,
// and the scrollbar stays above both, aligned to the page edge.
export function stickyPage(
  expanded: () => number,
  collapsed: () => number,
  toolbar: () => number,
  initial = 0,
) {
  const offset = signal(initial)
  let restore = initial
  const target = signal<ListRef | ScrollRef | undefined>(undefined)
  let view: ListRef | ScrollRef | undefined
  const inset = () => expanded() + toolbar()
  const distance = () => Math.max(0, expanded() - collapsed())
  const progress = computed(() => Math.min(1, Math.max(0, offset()) / Math.max(distance(), 1)))
  const height = computed(() => expanded() - distance() * progress())
  const motion = pageWheel((y) => view?.scrollTo({ y, animated: false }))
  motion.reset(initial)
  cleanup(motion.cancel)
  function wheel(e: WheelEvent) {
    if (!view || e.modifiers.control || Math.abs(e.delta.x) > Math.abs(e.delta.y)) return
    const lines = e.deltaMode === 'lines'
    motion.move(e.delta.y * (lines ? 24 : 1), lines && !reduceMotion())
  }
  function top(animated = false) {
    motion.reset()
    restore = 0
    if (!animated) offset.set(0)
    view?.scrollTo({ y: 0, animated: animated && !reduceMotion() })
  }
  return {
    offset,
    target,
    inset,
    occlusion: () => height() + toolbar(),
    height,
    progress,
    wheel,
    interrupt: motion.cancel,
    top,
    // Consume the offset on the next list layout, after its resource is ready.
    restoreOnLayout: (y: number) => {
      motion.reset(y)
      restore = y
      offset.set(y)
    },
    bind: (v: ListRef | ScrollRef) => {
      if (view !== v) motion.reset(restore)
      view = v
    },
    ready: () => {
      target.set(view)
      if (view && restore > 0) {
        view.scrollTo({ y: restore, animated: false })
        restore = 0
      }
    },
    scroll: (e: { offset: { y: number }; contentSize: { height: number }; size: { height: number } }) => {
      motion.observe(e.offset.y, e.contentSize.height - e.size.height)
      offset.set(Math.max(0, e.offset.y))
    },
  }
}
export type Page = ReturnType<typeof stickyPage>
export function PageHeader(p: { page: Page; id: string; children: JSX.Element }) {
  return (
    <>
      <View
        testID={p.id + '-sticky'}
        class="absolute left-0 top-0 right-0 overflow-hidden"
        style={{ backgroundColor: c().base, paddingHorizontal: metrics.pageInset }}
        onTouchStartCapture={p.page.interrupt}
        onWheel={p.page.wheel}
      >
        {p.children}
      </View>
      <BackToTop id={p.id} offset={p.page.offset()} press={() => p.page.top()} />
      <ScrollBar id={p.id + '-scrollbar'} target={p.page.target()} />
    </>
  )
}
