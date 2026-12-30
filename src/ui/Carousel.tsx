import { CoverActivity } from './coverSource'
import {
  cleanup,
  createAnimatedValue,
  type PanEvent,
  computed,
  List,
  reduceMotion,
  signal,
  untracked,
  View,
  type ListRef,
  type JSX,
} from 'nsh'
import { palette as c } from './theme'
import { IconButton } from './controls'
import { dataWindow, listSlots, type RangeSource } from './dataWindow'
export function Carousel<T>(p: {
  name: string
  source: RangeSource<T>
  report?: (size: number) => void
  width: number
  item: number
  gap: number
  height: number
  positions: Map<string, number>
  hovered: boolean
  render: (index: () => number, item: () => T | undefined) => JSX.Element
}) {
  const count = () => p.source.length,
    width = () => p.item
  const stride = () => width() + p.gap
  const end = () => Math.max(0, count() * stride() - p.gap - p.width)
  const initial = untracked(() => Math.max(0, Math.min(count() - 1, p.positions.get(p.name) ?? 0)))
  const indices = computed(() => listSlots(count()))
  const window = dataWindow(() => p.source, {
    horizontal: true,
    initial,
    span: untracked(() => Math.max(1, Math.ceil(p.width / stride()))),
    report: p.report,
  })
  const offset = signal(Math.min(end(), initial * stride()))
  const gutter = signal(false)
  const focused = signal(false)
  const controls = computed(() => p.hovered || gutter() || focused())
  const previous = computed(() => controls() && offset() > 0.5)
  const next = computed(() => controls() && offset() < end() - 0.5)
  let list: ListRef | undefined
  const drag = createAnimatedValue(0)
  const slide = createAnimatedValue(0)
  let origin = 0,
    frame: number | undefined,
    generation = 0
  let target: number | undefined
  const clamp = (x: number) => Math.min(end(), Math.max(0, x))
  function stopMotion() {
    generation++
    cancelAnimationFrame(frame)
    frame = undefined
    target = undefined
  }
  cleanup(stopMotion)
  function scroll(x: number) {
    list?.scrollToOffset({ offset: clamp(x), animated: false })
  }
  // Sample only while moving. Scroll the virtual list itself so that the hit
  // boxes and recycled cells follow both the pointer and the easing curve.
  function follow(value: typeof drag, token: number, dragging = false) {
    frame = requestAnimationFrame(async () => {
      const x = await value.getValue()
      if (token !== generation) return
      scroll(dragging ? origin - x : x)
      follow(value, token, dragging)
    })
  }
  function remember(x: number) {
    offset.set(x)
    p.positions.set(p.name, Math.max(0, Math.round(x / stride())))
  }
  function settle(x: number) {
    stopMotion()
    const dest = clamp(x)
    const token = generation
    const finish = () => {
      if (token !== generation) return
      stopMotion()
      scroll(dest)
      remember(dest)
    }
    if (reduceMotion() || Math.abs(offset() - dest) < 1) return finish()
    target = dest
    slide.set(offset())
    follow(slide, token)
    void slide.timing(dest, { duration: 240, easing: [0.2, 0, 0, 1] }).then(finish)
  }
  function move(step: number) {
    const from = target ?? offset()
    const i = step > 0 ? Math.floor((from + 0.5) / stride()) + 1 : Math.ceil((from - 0.5) / stride()) - 1
    settle(i * stride())
  }
  function begin() {
    stopMotion()
    origin = offset()
    follow(drag, generation, true)
  }
  function release(e: PanEvent) {
    const delta = e.translation.x
    const projected =
      origin - delta - Math.sign(e.velocity.x) * Math.min(stride() * 0.35, Math.abs(e.velocity.x) * 0.08)
    const snap = Math.round(projected / stride()) * stride()
    settle(e.cancelled ? origin : projected >= end() ? end() : snap)
  }
  return (
    <View class="-mx-12 px-12" onMouseEnter={() => gutter.set(true)} onMouseLeave={() => gutter.set(false)}>
      <View
        testID={'carousel-' + p.name}
        class="justify-center"
        style={{ height: p.height }}
        focusable
        onFocusIn={() => focused.set(true)}
        onFocusOut={() => focused.set(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'left') move(-1)
          else if (e.key === 'ArrowRight' || e.key === 'right') move(1)
        }}
      >
        <List
          horizontal
          class="flex-1"
          testID={'slides-' + p.name}
          scrollbar={false}
          bounces={false}
          each={indices()}
          keyExtractor={(slot) => String(slot.index)}
          onViewableItemsChange={(e) => window.visible(e.viewableItems)}
          initialScrollIndex={initial}
          ref={(v) => (list = v)}
          estimatedItemSize={stride()}
          snapToInterval={stride()}
          decelerationRate="fast"
          onWheel={stopMotion}
          pan={end() > 0 ? { x: drag } : undefined}
          panActivation={{ activeOffsetX: 6, failOffsetY: 8 }}
          onPanStart={begin}
          onPanEnd={release}
          onScroll={(e) => offset.set(e.offset.x)}
          onScrollEnd={(e) => {
            if (frame === undefined) remember(e.offset.x)
          }}
        >
          {(slot) => {
            const index = () => slot().index
            const loaded = computed(() => window.row(index()))
            const ready = computed(() => !!loaded())
            return (
              <View style={{ width: width() + (index() === count() - 1 ? 0 : p.gap), height: p.height }}>
                {ready() ? (
                  <CoverActivity.Provider value={() => window.imageActive(index())}>
                    {p.render(index, loaded)}
                  </CoverActivity.Provider>
                ) : (
                  <View
                    style={{ width: width(), height: p.height, borderRadius: 8, backgroundColor: c().muted }}
                  />
                )}
              </View>
            )
          }}
        </List>
        {previous() && (
          <View class="absolute -left-11 h-12 justify-center">
            <IconButton
              id={'prev-' + p.name}
              label="上一组"
              icon="chevron-left"
              glyph={28}
              size={48}
              width={40}
              color={c().text}
              hoverColor={c().accent}
              feedback="plain"
              press={() => move(-1)}
            />
          </View>
        )}
        {next() && (
          <View class="absolute -right-11 h-12 justify-center">
            <IconButton
              id={'next-' + p.name}
              label="下一组"
              icon="chevron-right"
              glyph={28}
              size={48}
              width={40}
              color={c().text}
              hoverColor={c().accent}
              feedback="plain"
              press={() => move(1)}
            />
          </View>
        )}
      </View>
    </View>
  )
}
