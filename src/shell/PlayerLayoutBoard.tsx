import {
  View,
  Scroll,
  windowSize,
  signal,
  cleanup,
  createAnimatedValue,
  reduceMotion,
  type ViewRef,
  type PanEvent,
  type Point,
} from 'nsh'
import { Label, Icon, Hint } from '../ui/controls'
import { floatingPalette as c } from '../ui/theme'
import type { Glyph } from '../icons'
import { arrangement, place, zones, hiddenBadges, setBadge, type Action, type Zone } from './playerLayout'

const captions = { left: '歌曲信息', center: '播放控制', right: '功能按钮', more: '更多' }
const badges: Action[] = ['quality', 'effects', 'ab-loop', 'strip', 'queue', 'accompaniment', 'wallpaper', 'taskbar-lyric']
type Bounds = { x: number; y: number; width: number; height: number }
type Destination = { zone: Zone; index: number }
function Preview(p: { zone: Zone }) {
  const tone = () => c().secondary
  return (
    <View class="h-[42px] flex-row gap-[9px] items-center justify-center px-2">
      {p.zone === 'left' ? (
        <>
          <View class="size-[34px] rounded-md" style={{ backgroundColor: tone() + '2e' }} />
          <View class="flex-1 gap-1.5">
            <View class="w-[76%] h-[5px] rounded-full" style={{ backgroundColor: tone() + '29' }} />
            <View class="w-[48%] h-[5px] rounded-full" style={{ backgroundColor: tone() + '29' }} />
          </View>
        </>
      ) : p.zone === 'center' ? (
        <View class="flex-1 mx-2.5 gap-[9px]">
          <View class="flex-row justify-center gap-4 items-center">
            <View class="size-4 rounded-full" style={{ backgroundColor: tone() + '2b' }} />
            <View class="size-7 rounded-full" style={{ backgroundColor: c().accent + '29' }} />
            <View class="size-4 rounded-full" style={{ backgroundColor: tone() + '2b' }} />
          </View>
          <View class="h-1 rounded-full" style={{ backgroundColor: tone() + '26' }}>
            <View class="w-[38%] h-1 rounded-full" style={{ backgroundColor: c().accent + '47' }} />
          </View>
        </View>
      ) : (
        <View class="flex-1 flex-row justify-end gap-[9px]">
          {[0, 1, 2].map(() => (
            <View class="size-5 rounded-full" style={{ backgroundColor: tone() + '26' }} />
          ))}
        </View>
      )}
    </View>
  )
}
export function PlayerLayoutBoard(p: {
  visible: (k: Action) => boolean
  glyph: (k: Action) => Glyph
  label: (k: Action) => string
  disabled: (k: Action) => boolean
}) {
  const refs = {} as Record<Zone, ViewRef>
  const offsets: Record<Zone, number> = { left: 0, center: 0, right: 0, more: 0 }
  const dragging = signal<Action | null>(null)
  let board!: ViewRef
  // Draw the travelling chip above the four independently clipped viewports.
  type Axis = ReturnType<typeof createAnimatedValue>
  const lift = signal<{ key: Action; left: number; top: number; x: Axis; y: Axis } | null>(null)
  const dest = signal<Destination | null>(null)
  const narrow = () => windowSize().width <= 640
  let frame = 0,
    version = 0
  cleanup(() => {
    version++
    cancelAnimationFrame(frame)
  })
  const items = (z: Zone) => arrangement()[z].filter(p.visible)
  function insert(key: Action, z: Zone, index: number) {
    const all = arrangement()[z].filter((k) => k !== key)
    const before = all.filter(p.visible)[index]
    place(key, z, before ? all.indexOf(before) : all.length)
  }
  function zone(z: Zone, keys: Action[]) {
    const more = z === 'more'
    return (
      <View testID={'zone-' + z} class="p-2 rounded-md" style={{ backgroundColor: c().panel }}>
        {!more && (
          <View class="h-[18px]">
            <Label text={captions[z]} size={12} color={c().secondary} />
          </View>
        )}
        <Scroll
          horizontal
          ref={(v) => (refs[z] = v)}
          testID={'chips-' + z}
          class="h-16"
          onScroll={(e) => (offsets[z] = e.offset.x)}
        >
          <View class="flex-row gap-1.5">
            {keys.map((key, index) => {
              const x = createAnimatedValue(0),
                y = createAnimatedValue(0)
              const hover = signal(false),
                focus = signal(false)
              const checked = () => !hiddenBadges().includes(key)
              const held = () => dragging() === key
              const shift = () => {
                const source = dragging()
                if (!source || held()) return 0
                const gap = dest()
                const compact = index - (keys.indexOf(source) >= 0 && keys.indexOf(source) < index ? 1 : 0)
                return 40 * (compact + (gap?.zone === z && gap.index <= compact ? 1 : 0) - index)
              }
              let bounds: Promise<Bounds[]>
              function position(origin: Point, dx: number, dy: number, rects: Bounds[]) {
                const px = origin.x + dx,
                  py = origin.y + dy
                const hit = rects.findIndex(
                  (r) => px >= r.x - 8 && px < r.x + r.width + 8 && py >= r.y - 18 && py < r.y + r.height + 8,
                )
                if (hit < 0) return null
                const target = zones[hit],
                  left = rects[hit].x - offsets[target]
                const to = Math.round((px - left - 17) / 40)
                return {
                  zone: target,
                  index: Math.max(0, Math.min(items(target).filter((k) => k !== key).length, to)),
                }
              }
              function begin(e: PanEvent) {
                const id = ++version
                dragging.set(key)
                board.measure().then((b) => {
                  if (id === version && b)
                    lift.set({
                      key,
                      left: e.origin.x - b.pagePosition.x - 17,
                      top: e.origin.y - b.pagePosition.y - 17,
                      x,
                      y,
                    })
                })
                dest.set({ zone: z, index })
                bounds = Promise.all(
                  zones.map(async (name) => {
                    const b = await refs[name].measure()
                    return b
                      ? { ...b.pagePosition, ...b.bounds.size }
                      : { x: -100, y: -100, width: 0, height: 0 }
                  }),
                )
                function sample() {
                  frame = requestAnimationFrame(async () => {
                    const [dx, dy, rects] = await Promise.all([x.getValue(), y.getValue(), bounds])
                    if (version !== id) return
                    const hit = position(e.origin, dx, dy, rects)
                    if (hit?.zone !== dest()?.zone || hit?.index !== dest()?.index) dest.set(hit)
                    sample()
                  })
                }
                sample()
              }
              async function end(e: PanEvent) {
                cancelAnimationFrame(frame)
                const id = ++version
                const hit = e.cancelled
                  ? null
                  : position(e.origin, e.translation.x, e.translation.y, await bounds)
                if (id !== version) return
                dest.set(null)
                lift.set(null)
                dragging.set(null)
                x.set(0)
                y.set(0)
                if (hit && (hit.zone !== z || hit.index !== index)) insert(key, hit.zone, hit.index)
              }
              return (
                <View
                  class="w-[34px] h-16 items-center justify-end"
                  style={{
                    zIndex: held() ? 2 : 0,
                    transform: [{ translateX: shift() }],
                    transitionProperty: 'transform',
                    transitionDuration: reduceMotion() ? 0 : 180,
                  }}
                >
                  {badges.includes(key) && (
                    <View
                      role="checkbox"
                      focusable
                      testID={'badge-' + key}
                      class="absolute top-0.5 size-6 items-center justify-center cursor-pointer rounded-md"
                      hoverStyle={{ backgroundColor: c().hover }}
                      accessibilityState={{ checked: checked() }}
                      accessibilityLabel={(checked() ? '隐藏' : '显示') + p.label(key) + '徽标'}
                      onPress={() => setBadge(key, !checked())}
                    >
                      <View
                        class="size-3.5 rounded-[3px] justify-center items-center"
                        style={{
                          backgroundColor: checked() ? c().accent : c().muted,
                          borderWidth: 1,
                          borderColor: checked() ? c().accent : c().secondary,
                        }}
                      >
                        {checked() && <Icon name="check" size={11} color="#ffffff" />}
                      </View>
                    </View>
                  )}
                  <View
                    testID={'layout-' + key}
                    role="button"
                    accessibilityLabel={p.label(key)}
                    focusable
                    class="size-[34px] rounded-md justify-center items-center cursor-grab"
                    tooltip={dragging() ? undefined : <Hint label={p.label(key)} />}
                    captureKeys={['alt+up', 'alt+down', 'alt+left', 'alt+right']}
                    onMouseEnter={() => hover.set(true)}
                    onMouseLeave={() => hover.set(false)}
                    onFocusIn={() => focus.set(true)}
                    onFocusOut={() => focus.set(false)}
                    pan={{ x, y }}
                    onPanStart={begin}
                    onPanEnd={end}
                    onKeyDown={(e) => {
                      if (!e.modifiers.alt) return
                      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') insert(key, z, Math.max(0, index - 1))
                      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') insert(key, z, index + 1)
                    }}
                    style={{
                      backgroundColor: held()
                        ? c().accent + '14'
                        : hover() || focus()
                          ? c().hover
                          : c().muted,
                      opacity: held() && lift() ? 0 : 1,
                      transform: [{ translateX: x }, { translateY: y }, { scale: held() ? 1.08 : 1 }],
                    }}
                  >
                    <View style={{ opacity: p.disabled(key) ? 0.56 : 1, pointerEvents: 'none' }}>
                      <Icon
                        id={'layout-icon-' + key}
                        name={p.glyph(key)}
                        size={18}
                        color={hover() || focus() ? c().accent : c().text}
                      />
                    </View>
                  </View>
                </View>
              )
            })}
            {(!keys.length || dest()?.zone === z) && (
              <View
                class="absolute top-[30px] size-8 rounded-md"
                style={{
                  pointerEvents: 'none',
                  left: (dest()?.zone === z ? dest()!.index : 0) * 40,
                  borderStyle: 'dashed',
                  borderWidth: 1,
                  borderColor: c().border,
                }}
              />
            )}
          </View>
        </Scroll>
      </View>
    )
  }
  return (
    <Scroll style={{ maxHeight: Math.min(525, windowSize().height - 210) }}>
      <View
        class="p-2.5 gap-[9px] rounded-[10px]"
        style={{ backgroundColor: c().muted }}
        testID="player-layout-board"
        ref={(v) => (board = v)}
      >
        <View
          class="rounded-[10px]"
          style={{
            gap: narrow() ? 8 : 12,
            paddingHorizontal: narrow() ? 8 : 12,
            paddingVertical: narrow() ? 8 : 9,
            backgroundColor: c().panel + '94',
            flexDirection: narrow() ? 'column' : 'row',
          }}
        >
          {(['left', 'center', 'right'] as const).map((z) => (
            <View class="gap-[7px] min-w-0" style={{ flex: narrow() ? undefined : z === 'center' ? 1.4 : 1 }}>
              {!narrow() && <Preview zone={z} />}
              {zone(z, items(z))}
            </View>
          ))}
        </View>
        <View class="px-2.5 py-2 rounded-[10px]" style={{ backgroundColor: c().text + '07' }}>
          <View class="h-4 pl-[3px]">
            <Label text="更多" size={11} weight={800} color={c().secondary} />
          </View>
          {zone('more', items('more'))}
        </View>
        {lift() && (
          <View
            testID="player-layout-drag"
            class="absolute size-[34px] items-center justify-center rounded-md"
            style={{
              pointerEvents: 'none',
              backgroundColor: c().panel,
              boxShadow: c().shadow,
              left: lift()!.left,
              top: lift()!.top,
              transform: [{ translateX: lift()!.x }, { translateY: lift()!.y }, { scale: 1.08 }],
            }}
          >
            <Icon name={p.glyph(lift()!.key)} size={18} color={c().accent} />
          </View>
        )}
      </View>
    </Scroll>
  )
}
