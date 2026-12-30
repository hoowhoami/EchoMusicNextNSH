import { splitLyrics } from './lyricShape'
import type { rubyUnits } from './lyricSchedule'
import {
  effect,
  lifecycle,
  OffscreenCanvas,
  computed,
  signal,
  Text,
  View,
  reduceMotion,
  type TextLayoutLine,
} from 'nsh'
import { lyricOptions, playing } from '../music'
import type { Line } from '../model'
import { fontFamily } from '../ui/theme'
import { lyricStyle, skin } from './coverStyle'

type Word = NonNullable<Line['words']>[number]
const unit = (n: number) => Math.min(1, Math.max(0, n))
export function curve(x: number, x1: number, y1: number, x2 = 0.58) {
  if (x <= 0 || x >= 1) return unit(x)
  let a = 0,
    b = 1
  for (let i = 0; i < 20; i++) {
    const t = (a + b) / 2,
      u = 1 - t
    if (3 * t * u * (u * x1 + t * x2) + t * t * t < x) a = t
    else b = t
  }
  const t = (a + b) / 2,
    u = 1 - t
  return 3 * t * u * (u * y1 + t) + t * t * t
}
export function revealDistance(words: Word[], widths: number[], fade: number, t: number) {
  let edge = -1.5 * fade
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    const travel = widths[i] + (i === 0 ? 1.5 * fade : 0) + (i === words.length - 1 ? 0.5 * fade : 0)
    edge += travel * (w.duration > 0 ? unit((t - w.time) / w.duration) : Number(t >= w.time))
  }
  return edge
}
export function sweepEdge(words: Word[], widths: number[], fade: number, t: number, highlight: number) {
  return highlight > 0 ? revealDistance(words, widths, fade, t) : -2 * fade
}
type Face = { family: string; weight: number }
function pageFace() {
  return { family: lyricOptions().family==='system-ui'?'':lyricOptions().family || fontFamily(), weight: lyricStyle().weight }
}
export function measureFont(size: number, face = pageFace()) {
  const ctx = new OffscreenCanvas(1, 1).getContext('2d')
  ctx.font = face.weight + ' ' + size + 'px ' + (face.family || 'system-ui')
  return (text: string) => ctx.measureText(text).width
}
export function split(
  rows: Pick<TextLayoutLine, 'bounds' | 'text'>[],
  words: Word[],
  size: number,
  animate: boolean,
  face = pageFace(),
) {
  return splitLyrics(rows, words, size, animate, face.family, face.weight, measureFont(size, face))
}
type Fragment = ReturnType<typeof split>['fragments'][number]
export function wordPose(
  f: Pick<Fragment, 'word' | 'last' | 'emphasis' | 'count' | 'j'>,
  t: number,
  em: number,
  highlight = 1,
) {
  const elapsed = t - f.word.time,
    d = Math.max(1, f.word.duration),
    length = d * (f.last ? 1.2 : 1)
  if (!f.emphasis)
    return { lift: -em * 0.05 * curve(unit(elapsed / d), 0, 0) * highlight, scale: 1, push: 0, halo: 0 }
  const dt = elapsed - ((length / 2.5) * f.j) / f.count
  const phase = unit(dt / length)
  const envelope = phase < 0.5 ? curve(phase * 2, 0.2, 0.4) : 1 - curve((phase - 0.5) * 2, 0.3, 0)
  const intensity = (x: number) => (x < 1 ? x * x * x : Math.sqrt(x))
  const amount =
    Math.min(1.2, intensity(f.word.duration / 2) * 0.6 * (f.last ? 1.6 : 1)) * envelope * highlight
  const scale = 1 + 0.1 * amount
  return {
    scale,
    push: -em * 0.03 * amount * (f.count / 2 - f.j) * scale,
    lift:
      -em *
      (0.05 * Math.sin(unit((dt + 0.4) / (length * 1.4)) * Math.PI) * highlight + 0.025 * amount * scale),
    halo: Math.min(0.8, intensity(f.word.duration / 3) * 0.5 * (f.last ? 1.5 : 1)) * envelope * highlight,
  }
}
// Use the native glyph as the ink mask. Keep glow on a separate plane:
// replacing a moving text layer with a ShaderEffect can lose its first frame.
function channels(color: string) {
  return [1, 3, 5, 7].map((i) => parseInt(color.slice(i, i + 2) || 'ff', 16) / 255)
}
function mix(a: number[], b: number[], x: number) {
  return a.map((n, i) => n + (b[i] - n) * unit(x))
}
function hex(color: number[]) {
  return (
    '#' +
    color
      .map((v) =>
        Math.round(unit(v) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
export function lyricInk(played: string, unplayed: string, amount: number) {
  const base = channels(unplayed),
    bright = mix(base, channels(played), amount)
  const dim = base.slice()
  dim[3] = Math.min(1, dim[3] * (1 + amount))
  return { bright, dim, light: hex(bright), dark: hex(dim) }
}
export function highlightMotion(active: () => boolean) {
  let value = Number(active())
  const amount = signal(value)
  effect(() => {
    const target = Number(active()),
      initial = value
    if (target === initial) return
    const start = performance.now(),
      duration = reduceMotion() || lifecycle() === 'background' ? 0 : target ? 300 : 450
    let frame = 0
    function tick() {
      const phase = duration ? unit((performance.now() - start) / duration) : 1
      value = phase === 1 ? target : initial + (target - initial) * curve(phase, 0, 0)
      amount.set(value)
      if (phase < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })
  return amount
}

type TextInkProps = {
  item: Line
  size: number
  center: boolean
  clock: () => number
  amount?: number
  ruby?: string
  colors?: { played: string; unplayed: string }
  face?: Face
  right?: boolean
}
export function TimedLine(p: TextInkProps) {
  const layout = signal<TextLayoutLine[]>([]),
    annotation = signal<TextLayoutLine[]>([])
  const animate = () =>
    !reduceMotion() &&
    (p.face
      ? playing()
      : (lyricStyle().zoom || !!p.ruby) &&
        skin() !== 'ktv' &&
        (playing() || (skin() !== 'portrait' && skin() !== 'photoWall')))
  const data = computed(() => split(layout(), p.item.words ?? [], p.size, animate(), p.face))
  const fade = () => Math.max(1, (p.size * 1.2 * (p.face ? 50 : lyricStyle().fade)) / 100)
  const amount = () => p.amount ?? 1
  const edge = computed(() => sweepEdge(p.item.words ?? [], data().widths, fade(), p.clock(), amount()))
  const ink = computed(() =>
    lyricInk(p.colors?.played ?? lyricStyle().played, p.colors?.unplayed ?? lyricStyle().unplayed, amount()),
  )
  const rubySize = () => Math.max(1, Math.round(p.size * 0.75))
  const font = (ruby = false) => ({
    fontFamily: (p.face ?? pageFace()).family || undefined,
    fontSize: ruby ? rubySize() : p.size,
    lineHeight: (ruby ? rubySize() : p.size) * 1.2,
    fontWeight: (p.face ?? pageFace()).weight,
  })
  const readings = computed(() => {
    const width = annotation().reduce((n, row) => n + row.bounds.size.width, 0)
    const base = data().widths.reduce((a, b) => a + b, 0)
    if (!base || !width) return []
    return split(
      annotation(),
      [{ time: 0, duration: 0, text: p.ruby ?? '' }],
      rubySize(),
      false,
      p.face,
    ).fragments.map((f) => ({ ...f, ratio: width / base }))
  })
  function fragment(f: Fragment | ReturnType<typeof readings>[number]) {
    const ruby = 'ratio' in f
    const pad = Math.ceil(p.size * 0.42)
    const leftPad = f.clip < 0.01 ? pad : 0
    const rightPad = f.clip + f.w >= f.lineWidth - 0.01 ? pad : 0
    const w = f.w + leftPad + rightPad
    const lineWidth = f.lineWidth + 1
    const glyph = () => ({
      ...font(ruby),
      top: pad,
      left: leftPad - f.clip,
      width: lineWidth,
      numberOfLines: 1,
      textAlign: 'left' as const,
      writingDirection: f.baseRTL ? ('rtl' as const) : ('ltr' as const),
    })
    const cursor = computed(() => {
      if (amount() <= 0) return -2 * fade()
      const pos =
        'ratio' in f
          ? revealDistance(p.item.words ?? [], data().widths, fade() / f.ratio, p.clock()) * f.ratio
          : edge()
      return pos - f.origin
    })
    const movement = computed(() => {
      if (!animate()) return null
      if ('ratio' in f) {
        if (data().fragments.some((part) => part.emphasis)) return null
        return {
          lift:
            -p.size *
            0.05 *
            amount() *
            curve(unit((p.clock() - p.item.time) / Math.max(1, p.item.duration ?? 0)), 0, 0),
          scale: 1,
          push: 0,
          halo: 0,
        }
      }
      return wordPose(f, p.clock(), p.size, amount())
    })
    const halo = () => movement()?.halo ?? 0
    const transform = () => {
      const a = movement()
      return a ? [{ translateX: a.push }, { translateY: a.lift }, { scale: a.scale }] : undefined
    }
    const partial = () => cursor() > -0.5 * fade() && cursor() < f.w + 0.5 * fade()
    const mask = () => {
      if (!partial()) return { color: cursor() < 0 ? ink().dark : ink().light }
      // Keep the ramp's physical width when either stop lies outside the glyph.
      const left = cursor() + (f.rtl ? lineWidth - f.clip - f.w : f.clip) - fade() * 0.5,
        right = left + fade(),
        width = lineWidth
      const stop = (x: number) =>
        hex(mix(ink().dim, ink().bright, (right - x) / fade())) + ' ' + (100 * x) / width + '%'
      return {
        color: 'transparent',
        backgroundClip: 'text' as const,
        backgroundImage:
          'linear-gradient(' +
          (f.rtl ? 270 : 90) +
          'deg,' +
          stop(Math.max(0, left)) +
          ',' +
          stop(Math.min(width, right)) +
          ')',
      }
    }
    return (
      <View
        class="absolute"
        style={{
          left: f.x - leftPad,
          overflow: 'hidden',
          top: f.y - pad,
          width: w,
          height: font(ruby).lineHeight + 2 * pad,
          transform: transform(),
        }}
      >
        {halo() > 0.005 && (
          <Text
            accessible={false}
            class="absolute"
            style={{
              ...glyph(),
              color: ink().light,
              opacity: halo(),
              filter: 'blur(' + p.size * 0.1 + 'px)',
            }}
          >
            {f.label}
          </Text>
        )}
        <Text accessible={false} class="absolute" style={{ ...glyph(), ...mask() }}>
          {f.label}
        </Text>
      </View>
    )
  }
  function remember(prev: TextLayoutLine[], rows: TextLayoutLine[]) {
    return (
      prev.length !== rows.length ||
      rows.some(
        (l, i) =>
          l.text !== prev[i].text ||
          l.bounds.origin.x !== prev[i].bounds.origin.x ||
          l.bounds.origin.y !== prev[i].bounds.origin.y ||
          l.bounds.size.width !== prev[i].bounds.size.width,
      )
    )
  }
  return (
    <View>
      {!!p.ruby && (
        <View style={{ marginBottom: p.size * 0.08 }}>
          <Text
            testID="ruby-reading"
            onTextLayout={(e) => {
              if (remember(annotation(), e.lines)) annotation.set(e.lines)
            }}
            style={{
              ...font(true),
              textAlign: 'center',
              color: readings().length ? 'transparent' : ink().dark,
            }}
          >
            {p.ruby}
          </Text>
          {readings().map((f) => fragment(f))}
        </View>
      )}
      <View>
        <Text
          testID="lyric-word-fill"
          onTextLayout={(e) => {
            if (remember(layout(), e.lines)) layout.set(e.lines)
          }}
          style={{
            ...font(),
            textAlign: p.center ? 'center' : p.right ? 'right' : 'left',
            color: data().fragments.length ? 'transparent' : ink().dark,
          }}
        >
          {p.item.text}
        </Text>
        {data().fragments.map((f) => fragment(f))}
      </View>
    </View>
  )
}

export function RubyLine(p: TextInkProps & { units: ReturnType<typeof rubyUnits> }) {
  const cells = computed(() => {
    const base = measureFont(p.size, p.face),
      reading = measureFont(Math.max(1, Math.round(p.size * 0.75)), p.face)
    return p.units.map((unit) => ({
      unit,
      width: Math.ceil(Math.max(base(unit.text), reading(unit.ruby)) + Math.max(2, p.size * 0.2)),
    }))
  })
  return (
    <View
      testID="lyric-ruby"
      class="flex-row flex-wrap"
      style={{ justifyContent: p.center ? 'center' : p.right ? 'flex-end' : 'flex-start' }}
    >
      {cells().map(({ unit, width }) => (
        <View style={{ width, maxWidth: '100%' }}>
          {(p.amount ?? 1) > 0.001 ? (
            <TimedLine
              item={unit}
              ruby={unit.ruby}
              clock={p.clock}
              size={p.size}
              amount={p.amount}
              colors={p.colors}
              face={p.face}
              center
            />
          ) : (
            <View>
              <Text
                style={{
                  fontFamily: (p.face ?? pageFace()).family || undefined,
                  fontSize: Math.round(p.size * 0.75),
                  fontWeight: (p.face ?? pageFace()).weight,
                  lineHeight: Math.round(p.size * 0.75) * 1.2,
                  textAlign: 'center',
                  color: p.colors?.unplayed ?? lyricStyle().unplayed,
                  marginBottom: p.size * 0.08,
                }}
              >
                {unit.ruby}
              </Text>
              <Text
                style={{
                  fontFamily: (p.face ?? pageFace()).family || undefined,
                  fontSize: p.size,
                  fontWeight: (p.face ?? pageFace()).weight,
                  lineHeight: p.size * 1.2,
                  textAlign: 'center',
                  color: p.colors?.unplayed ?? lyricStyle().unplayed,
                }}
              >
                {unit.text}
              </Text>
            </View>
          )}
        </View>
      ))}
    </View>
  )
}
