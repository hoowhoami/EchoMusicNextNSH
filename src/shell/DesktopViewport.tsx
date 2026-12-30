import { View, computed, signal, reduceMotion, effect, untracked } from 'nsh'
import { song, playing, lyricReset, combinedOffset } from '../music'
import { type Line, lyricIndex } from '../model'
import { visibleLyrics } from './lyricFilter'
import { renderClock, sample } from './lyricMotion'
import { floatingStyle as prefs, compactInk, secondaryLines } from './coverStyle'
import { CompactLyrics } from './CompactLyrics'
import { VerticalLyrics } from './VerticalLyrics'
import { curve } from './TimedLine'
import { rubyUnits } from './lyricSchedule'

export function desktopIndex(rows: Line[], time: number) {
  const i = lyricIndex(rows, time)
  if (i < 0) return rows.length ? 0 : -1
  const item = rows[i]
  return item.duration && item.duration > 0 && time >= item.time + item.duration && i + 1 < rows.length
    ? i + 1
    : i
}
export function desktopSize(vertical: boolean, extent: number, lines: number) {
  const ratio = vertical ? (extent - 120) / 400 : (extent - 140) / 220
  const base = Math.round(20 + Math.min(1, Math.max(0, ratio)) * (vertical ? 44 : 76))
  return !vertical && lines >= 3 ? Math.max(16, Math.round(base * 0.7)) : base
}
export const desktopShadows = [
  'none',
  'drop-shadow(0px 1px 8.4px rgba(0,0,0,.4))',
  'drop-shadow(0px 1px 4.2px rgba(0,0,0,.7))',
  'drop-shadow(0px 2px 4.2px rgba(0,0,0,.95))',
]
const resting = { scale: 1, highlight: 1, blur: 0 }
type Presentation = typeof resting
export function desktopFrame(
  ms: number,
  interval: number,
  timed: boolean,
  initial = resting,
  origin = { x: 1, v: 0 },
) {
  const arrival = sample(origin, ms / 1000, interval)
  const fade = curve(ms / 400, 0.25, 0.1, 0.25)
  return {
    arrival,
    current: {
      scale: 1 + sample({ x: -3, v: 0 }, ms / 1000, 0, true, true).x / 100,
      highlight: timed ? 1 : curve(ms / 300, 0, 0),
      blur: timed ? 0 : 1.6 * (1 - fade),
    },
    old: {
      scale: 0.97 + sample({ x: initial.scale * 100 - 97, v: 0 }, ms / 1000, 0, true, true).x / 100,
      highlight: initial.highlight * (1 - curve(ms / 450, 0, 0)),
      blur: initial.blur + (1.6 - initial.blur) * fade,
    },
  }
}
function describe(rows: Line[], index: number, width: number, height: number) {
  const item = rows[index]
  const vertical = prefs().vertical
  const ruby =
    !vertical &&
    !!item &&
    secondaryLines().romanization &&
    secondaryLines().ruby &&
    rubyUnits(item).length > 0
  const sub = item
    ? [
        secondaryLines().romanization && !ruby && item.romanization,
        secondaryLines().translation && item.translation,
      ]
        .filter(Boolean)
        .join('\n')
    : song()?.artist || ''
  const preview = !ruby && !sub && prefs().preview ? rows[index + 1] : undefined
  const count = 1 + Number(ruby) + (sub ? sub.split('\n').length : Number(!!preview))
  const em = desktopSize(vertical, vertical ? width : height, count)
  const align = prefs().desktopAlign === 3 ? (index % 2 === 1 ? 2 : 0) : prefs().desktopAlign
  const timed = !!item?.words?.some((w) => w.duration > 0)
  const onset = item ? Math.max(item.time, timed ? item.words![0].time : item.time) : 0
  return {
    index,
    item,
    sub,
    preview,
    em,
    align,
    timed,
    onset,
    rows,
    vertical,
    reset: lyricReset(),
    offset: combinedOffset(),
    toggles: secondaryLines(),
  }
}
type Content = ReturnType<typeof describe>
function Layer(p: {
  data: Content
  clock: () => number
  pose: Presentation
  move: number
  alpha: number
  old?: boolean
  width: number
  height: number
}) {
  const ink = computed(() => compactInk('desktop', '#ffffff'))
  const text = computed(() => p.data.item ?? { text: song()?.title || '未在播放', time: 0 })
  const amount = () =>
    !p.data.item || p.data.rows.length < 2 || p.clock() >= p.data.onset ? p.pose.highlight : 0
  const preview = () => !p.old && p.data.preview
  const half = () => Math.max(0, p.width / 2 - 6)
  return (
    <View
      class="absolute inset-0"
      testID={p.old ? 'desktop-departing' : 'desktop-current'}
      style={{
        opacity: p.alpha,
        transformOrigin: p.data.align === 2 ? 'right center' : p.data.align === 1 ? 'center' : 'left center',
        transform: [
          p.data.vertical ? { translateX: p.move } : { translateY: p.move },
          { scale: p.pose.scale },
        ],
        filter: desktopShadows[prefs().shadow],
      }}
    >
      <View class="flex-1" style={{ filter: p.pose.blur > 0.01 ? 'blur(' + p.pose.blur + 'px)' : 'none' }}>
        {p.data.vertical ? (
          <View class="flex-1 flex-row justify-end">
            {(p.data.sub || preview()) && (
              <View class="absolute left-0 top-0">
                <VerticalLyrics
                  item={p.data.sub ? { text: p.data.sub, time: 0 } : p.data.preview!}
                  em={Math.round(p.data.em * (p.data.sub ? 0.64 : 0.8))}
                  width={p.data.sub ? half() : p.width / 2}
                  height={p.height}
                  align={p.data.sub ? p.data.align : prefs().desktopAlign === 3 && p.data.align === 0 ? 2 : 0}
                  clock={p.clock}
                  played={ink().subtitle}
                  unplayed={p.data.sub ? ink().subtitle : ink().unplayed}
                  amount={0}
                />
              </View>
            )}
            <VerticalLyrics
              primary
              item={text()}
              em={p.data.em}
              width={p.data.sub || p.data.preview ? half() : p.width}
              height={p.height}
              align={p.data.align}
              clock={p.clock}
              amount={amount()}
              played={ink().played}
              unplayed={ink().unplayed}
            />
          </View>
        ) : (
          <CompactLyrics
            desktop={{
              index: p.data.index,
              item: p.data.item,
              clock: p.clock,
              amount: amount(),
              em: p.data.em,
              departing: !!p.old,
            }}
          />
        )}
      </View>
    </View>
  )
}
export function DesktopViewport(p: { width: number; height: number }) {
  const { clock } = renderClock()
  const index = computed(() => desktopIndex(visibleLyrics(), clock()))
  const data = computed(() => describe(visibleLyrics(), index(), p.width, p.height))
  const frame = signal<ReturnType<typeof desktopFrame> | null>(null)
  const old = signal<{ data: Content; clock: () => number } | null>(null)
  let previous: Content | undefined,
    pose = resting,
    arrival = { x: 0, v: 0 }
  effect(() => {
    const next = data(),
      from = previous
    previous = next
    const animate =
      playing() &&
      !reduceMotion() &&
      from &&
      from.rows === next.rows &&
      from.index + 1 === next.index &&
      from.vertical === next.vertical &&
      from.reset === next.reset &&
      from.offset === next.offset &&
      from.toggles === next.toggles
    const start = performance.now(),
      time = untracked(clock)
    const interval = ((next.item?.time ?? 0) - (from?.item?.time ?? 0)) * 1000
    const initial = pose,
      origin = { x: arrival.x + 1, v: arrival.v }
    let id = 0,
      live = true
    function tick() {
      if (!live) return
      const f = animate
        ? desktopFrame(Math.round(performance.now() - start), interval, next.timed, initial, origin)
        : null
      arrival = f?.arrival ?? { x: 0, v: 0 }
      pose = f?.current ?? resting
      frame.set(f)
      if (!f || (!arrival.x && !arrival.v)) old.set(null)
      if (f && (arrival.x || arrival.v || pose.scale !== 1 || pose.blur || pose.highlight !== 1))
        id = requestAnimationFrame(tick)
    }
    queueMicrotask(() => {
      if (!live) return
      if (animate && from) old.set({ data: from, clock: () => time })
      tick()
    })
    return () => {
      live = false
      cancelAnimationFrame(id)
    }
  })
  const arrivalX = () => frame()?.arrival.x ?? 0
  const width = () => Math.max(0, p.width - (prefs().vertical ? 78 : 48)),
    height = () => Math.max(0, p.height - (prefs().vertical ? 36 : 76))
  return (
    <>
      {!!old() && (
        <Layer
          old
          data={old()!.data}
          clock={old()!.clock}
          pose={frame()?.old ?? resting}
          alpha={Math.max(0, Math.min(1, arrivalX()))}
          move={-data().em * 1.24 * (1 - arrivalX())}
          width={width()}
          height={height()}
        />
      )}
      <Layer
        data={data()}
        clock={clock}
        pose={frame()?.current ?? resting}
        alpha={1}
        move={data().em * 1.24 * arrivalX()}
        width={width()}
        height={height()}
      />
    </>
  )
}
