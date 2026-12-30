import { View, Text, computed, signal } from 'nsh'
import { palette, fontFamily } from '../ui/theme'
import { song, seek, playPause, playing } from '../music'
import { lyricIndex, type Line } from '../model'
import { visibleLyrics } from './lyricFilter'
import { renderClock } from './lyricMotion'
import { compactInk, secondaryLines, floatingStyle as prefs } from './coverStyle'
import { rubyUnits } from './lyricSchedule'
import { lyricInk, split, measureFont, TimedLine, RubyLine, revealDistance } from './TimedLine'

// Keep a single horizontal line in a small window. Reading positions use
// the same timestamps as the page, including the lead-in and timing gaps.
function resolveLyricFamily(name:string){return name==='system-ui'?'':name||fontFamily()}
export function CompactLyrics(p: {
  mini?: boolean
  desktop?: {
    index: number
    item?: Line
    em: number
    clock: () => number
    amount: number
    departing: boolean
  }
}) {
  const clock = p.mini ? renderClock().clock : () => p.desktop!.clock()
  const width = signal(0)
  const index = computed(() => p.desktop?.index ?? lyricIndex(visibleLyrics(), clock()))
  const row = computed(() => p.desktop?.item ?? visibleLyrics()[index()])
  const units = computed(() => {
    const item = row()
    return item && secondaryLines().ruby && secondaryLines().romanization ? rubyUnits(item) : []
  })
  const secondary = computed(() => {
    if (!p.mini && !row()) return song()?.artist || ''
    const toggles = secondaryLines()
    return [
      toggles.romanization && !units().length && row()?.romanization,
      toggles.translation && row()?.translation,
    ]
      .filter(Boolean)
      .join('\n')
  })
  const preview = computed(() =>
    !p.mini && !p.desktop?.departing && prefs().preview && row() && !units().length && !secondary()
      ? visibleLyrics()[index() + 1]?.text
      : '',
  )
  const size = computed(() => p.desktop?.em ?? prefs().size)
  const amount = () => p.desktop?.amount ?? 1
  const gap = () => (p.mini ? prefs().gap : 8 + Math.min(8, Math.max(3, Math.round(size() * 0.1))))
  const secondarySize = () => (p.mini ? prefs().secondary : Math.round(size() * (preview() ? 0.8 : 0.72)))
  const face = computed(() => ({
    family: resolveLyricFamily(p.mini ? prefs().miniFamily : prefs().desktopFamily),
    weight: p.mini ? prefs().weight : prefs().bold ? 700 : 400,
  }))
  const alignment = computed<'center' | 'left' | 'right'>(() => {
    const a = p.mini ? prefs().miniAlign : prefs().desktopAlign
    return a === 1 ? 'center' : a === 2 || (a === 3 && index() % 2 === 1) ? 'right' : 'left'
  })
  const ink = computed(() => compactInk(p.mini ? 'mini' : 'desktop', palette().text))
  const layout = computed(() => {
    const item = row()
    if (!item) return null
    const em = size()
    const base = measureFont(em, face()),
      read = measureFont(Math.round(em * 0.75), face())
    const groups = units().length ? units() : [{ ...item, ruby: '' }]
    const words = item.words ?? []
    let total = 0
    const widths: number[] = []
    const fragments: { origin: number; x: number; rtl: boolean; w: number }[] = []
    for (const group of groups) {
      const extent = Math.ceil(
        Math.max(base(group.text), read(group.ruby)) + (units().length ? Math.max(2, em * 0.2) : 1),
      )
      const line = split(
        [
          {
            text: group.text,
            bounds: { origin: { x: total, y: 0 }, size: { width: extent, height: em * 1.2 } },
          },
        ],
        group.words ?? [],
        em,
        false,
        face(),
      )
      for (const f of line.fragments) fragments.push({ ...f, origin: total + f.origin })
      widths.push(...line.widths)
      total += extent
    }
    return { words, total, widths, fragments }
  })
  const offset = computed(() => {
    const data = layout()
    if (!data || !data.fragments.length || data.total <= width()) return 0
    const edge = revealDistance(data.words, data.widths, size() * 0.6, clock())
    const cell = data.fragments.find((f) => f.origin + f.w >= edge) ?? data.fragments.at(-1)!
    const step = Math.max(0, Math.min(cell.w, edge - cell.origin))
    const x = cell.x + (cell.rtl ? cell.w - step : step)
    return Math.max(0, Math.min(data.total - width(), x - width() * (cell.rtl ? 0.4 : 0.6)))
  })
  const style = () => ({
    fontWeight: face().weight,
    fontFamily: face().family || undefined,
    textAlign: alignment(),
  })
  async function jump() {
    const item = row(),
      track = song()
    if (item && (await seek(item.time)) && track === song() && !playing()) void playPause()
  }
  return (
    <View
      class="self-stretch overflow-hidden"
      classList={{ 'justify-center': !!p.mini }}
      testID={p.mini ? 'mini-lines' : 'desktop-lines'}
      onLayout={(e) => width.set(e.bounds.size.width)}
      onPress={(e) => {
        if (p.mini && e.clickCount === 2) void jump()
      }}
    >
      <View
        style={{
          minHeight: p.mini ? undefined : size() * 1.24,
          width: Math.max(width(), layout()?.total ?? 0),
          transform: [{ translateX: -offset() }],
        }}
      >
        {layout()?.words.some((w) => w.duration > 0) ? (
          units().length ? (
            <RubyLine
              item={row()!}
              size={size()}
              center={alignment() === 'center'}
              right={alignment() === 'right'}
              face={face()}
              units={units()}
              clock={clock}
              amount={amount()}
              colors={ink()}
            />
          ) : (
            <TimedLine
              item={row()!}
              size={size()}
              center={alignment() === 'center'}
              right={alignment() === 'right'}
              face={face()}
              clock={clock}
              amount={amount()}
              colors={ink()}
            />
          )
        ) : (
          <Text
            style={{
              ...style(),
              numberOfLines: 1,
              fontSize: size(),
              lineHeight: p.mini ? undefined : size() * 1.2,
              color: row()
                ? lyricInk(ink().played, ink().unplayed, amount()).light
                : p.mini
                  ? palette().secondary
                  : ink().played,
            }}
          >
            {row()?.text || (p.mini ? song()?.artist : song()?.title) || '未在播放'}
          </Text>
        )}
      </View>
      {!!(secondary() || preview()) && (
        <View style={{ marginTop: gap() }}>
          {(secondary() || preview() || '')
            .split('\n')
            .slice(0, p.mini ? 1 : 2)
            .map((text) => {
              const em = secondarySize()
              const overflow =
                p.mini || preview() ? 0 : Math.max(0, Math.ceil(measureFont(em, face())(text)) - width())
              const progress = () =>
                row()?.duration ? Math.min(1, Math.max(0, (clock() - row()!.time) / row()!.duration!)) : 0
              return (
                <View class="overflow-hidden" style={{ height: p.mini ? undefined : em * 1.24 + gap() }}>
                  <Text
                    testID={preview() ? 'desktop-preview' : 'compact-secondary'}
                    style={{
                      ...style(),
                      numberOfLines: 1,
                      width: overflow ? width() + overflow : undefined,
                      transform: overflow ? [{ translateX: -overflow * progress() }] : undefined,
                      textAlign:
                        preview() && prefs().desktopAlign === 3
                          ? alignment() === 'left'
                            ? 'right'
                            : 'left'
                          : alignment(),
                      fontSize: em,
                      lineHeight: p.mini ? undefined : em * 1.24,
                      color: ink().subtitle,
                    }}
                  >
                    {text}
                  </Text>
                </View>
              )
            })}
        </View>
      )}
    </View>
  )
}
