import {Glass} from '../ui/Glass'
import {
  cleanup,
  effect,
  keymap,
  createAnimatedValue,
  reduceMotion,
  signal,
  Scroll,
  View,
  type ScrollRef,
  type ViewRef,
} from 'nsh'
import { Label, InlineCount } from './controls'
import { palette as c } from './theme'

// Counts have their own four-digit slot. Only the title determines the
// underline's center. Re-measure after font, scale or language changes.
export function DetailTabs(p: {
  id: string
  labels: string[]
  value: string
  count?: number
  counts?: Record<string, number | undefined>
  change: (v: string) => void
  top?: () => void
  measure?: (width: number) => void
}) {
  const hovered = signal(-1),
    focused = signal(-1)
  effect(() => {
    const i = focused(),
      n = p.labels.length
    if (i < 0 || !n) return
    const choose = (index: number) => {
      refs[index]?.focus()
      select(index)
    }
    return keymap.bind(
      {
        left: () => choose((i + n - 1) % n),
        right: () => choose((i + 1) % n),
        home: () => choose(0),
        end: () => choose(n - 1),
      },
      { forFocus: true, when: 'notEditing', repeat: true },
    )
  })
  // Both edges follow one eased clock. The extra width per edge is
  // t * (1 - t) * travel, capped at half a tab height as in EchoDetailTabs.
  const progress = createAnimatedValue(1)
  const origin = createAnimatedValue(0),
    distance = createAnimatedValue(0)
  const initialScale = createAnimatedValue(1),
    extension = createAnimatedValue(0)
  const remaining = progress.mul(-1).add(1)
  const x = origin.add(distance.mul(progress))
  const stretch = initialScale.mul(remaining).add(progress).add(extension.mul(progress).mul(remaining))
  const starts: number[] = [],
    widths: number[] = [],
    refs: ViewRef[] = []
  const color = (i: number) => (i === selected() || hovered() === i ? c().text : c().secondary)
  const selected = () => p.labels.indexOf(p.value)
  let strip: ScrollRef | undefined,
    viewport = 0,
    left = 0
  const ends: number[] = []
  function reveal(i: number) {
    if (!strip || !viewport || ends[i] == null) return
    const to = Math.max(0, Math.min(starts[i], Math.max(left, ends[i] - viewport)))
    if (to !== left) strip.scrollTo({ x: to, animated: false })
  }
  let start = 0,
    end = 0,
    scale = 1,
    extra = 0,
    version = 0,
    running = false
  cleanup(() => {
    version++
  })
  function align(i: number, animate = false) {
    if (starts[i] == null || widths[i] == null) return
    reveal(i)
    const dest = starts[i] + widths[i] / 2 - 8
    const token = ++version
    if (!animate || reduceMotion()) {
      running = false
      start = end = dest
      origin.set(dest)
      distance.set(0)
      progress.set(1)
      return
    }
    function begin(t: number) {
      if (token !== version) return
      // Preserve the displayed contour on a second click mid-transition.
      start += (end - start) * t
      scale = 1 + (scale - 1 + extra * t) * (1 - t)
      end = dest
      const halfGrowth = (scale - 1) * 8
      extra = Math.min(72, Math.abs(end - start + halfGrowth), Math.abs(end - start - halfGrowth)) / 8
      origin.set(start)
      distance.set(end - start)
      initialScale.set(scale)
      extension.set(extra)
      progress.set(0)
      running = true
      void progress.timing(1, { duration: 240, easing: [0.2, 0, 0, 1] }).then(() => {
        if (token === version) running = false
      })
    }
    if (running) void progress.stop().then(({ value }) => begin(value))
    else begin(1)
  }
  function select(i: number) {
    if (i === selected()) return
    p.change(p.labels[i])
  }
  effect(() => align(selected(), true))
  return (
    <Scroll
      horizontal
      scrollbar={false}
      class="h-14 shrink min-w-0"
      classList={{ 'flex-1': !!p.measure }}
      ref={(v) => {
        strip = v
      }}
      onScroll={(e) => {
        left = e.offset.x
      }}
      onLayout={(e) => {
        viewport = e.bounds.size.width
        reveal(selected())
      }}
    >
      <View
        role="tablist"
        onLayout={(e) => p.measure?.(e.bounds.size.width)}
        testID={p.id}
        class="h-14 flex-row items-center gap-1.5"
      >
        {p.labels.map((label, i) => (
          <View
            role="tab"
            ref={(v) => (refs[i] = v)}
            testID={p.id + '-' + i}
            focusable
            accessibilityLabel={label}
            accessibilityState={{ selected: i === selected() }}
            class="h-9 shrink-0 justify-end cursor-pointer pb-1"
            onLayout={(e) => {
              starts[i] = e.bounds.origin.x
              ends[i] = starts[i] + e.bounds.size.width
              if (i === selected()) align(i)
            }}
            onMouseEnter={() => hovered.set(i)}
            onMouseLeave={() => hovered.set(-1)}
            onFocusIn={() => focused.set(i)}
            onFocusOut={() => {
              if (focused() === i) focused.set(-1)
            }}
            onPress={(e) => {
              refs[i]?.focus()
              if (i === selected() && e.clickCount === 2) p.top?.()
              else select(i)
            }}
          >
      <Glass/>
            <View class="shrink-0 flex-row items-center gap-[3px]">
              <View
                testID={p.id + '-label-' + i}
                onLayout={(e) => {
                  widths[i] = e.bounds.size.width
                  if (i === selected()) align(i)
                }}
              >
                <Label text={label} size={16} weight={700} lineHeight={24} color={color(i)} animateColor />
              </View>
              <InlineCount
                id={p.id + '-count-' + i}
                color={color(i)}
                animateColor
                count={p.counts?.[label] ?? (i === selected() ? p.count : undefined)}
              />
            </View>
          </View>
        ))}
        <View
          testID={p.id + '-indicator'}
          class="absolute bottom-2.5 left-0 w-4 h-[3px] rounded-full"
          style={{
            pointerEvents: 'none',
            backgroundColor: c().accent,
            transform: [{ translateX: x }, { scaleX: stretch }],
          }}
        />
      </View>
    </Scroll>
  )
}
