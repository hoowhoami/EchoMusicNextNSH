import { artworkPalette } from './artworkPalette'
import { Surfaces } from '../plugins/Surfaces'
import { visibleLyrics } from './lyricFilter'
import { interlude, scheduleLyrics, rubyUnits } from './lyricSchedule'
import { TimedLine, RubyLine, highlightMotion, measureFont } from './TimedLine'
import { renderClock, rowMotion, portraitPlacement } from './lyricMotion'
import { scrollTheme } from '../ui/Page'
import { rounded } from '../ui/hit'
import {
  cleanup,
  Overlay,
  Scroll,
  lifecycle,
  windowSize,
  platform,
  untracked,
  computed,
  effect,
  List,
  reduceMotion,
  signal,
  Text,
  View,
  type ListRef,
  type Signal,
  type MouseEvent,
} from 'nsh'
import { SkinDrawer } from './SkinDrawer'
import { playbackMedia } from './playbackMedia'
import { PortraitNav } from './MediaBackdrop'
import { PlaybackBackground } from './PlaybackBackground'
import { Fullscreen } from './TitleBar'
import { PlayerBar } from './PlayerBar'
import { dismissPlayback } from './shortcuts'
import { playbackStage } from './playbackStage'
import { lyricStyle, secondaryLines, toggleSecondary, skin, idleControls, coverStyle } from './coverStyle'
import { TitleBar } from 'nsh/base'
import {
  artwork,
  adjustLyrics,
  lyricOffset,
  lyricOptions,
  duration,
  lines,
  lyricStatus,
  seek,
  song,
  playPause,
  playing,
} from '../music'
import { close, popup, toggle, playbackPage, message } from '../state'
import { Button, Cover, IconButton, Label } from '../ui/controls'

import { fontFamily, metrics } from '../ui/theme'
import { lyricIndex, type Line } from '../model'

// Keep the hit target still. Only the inner artwork and reflected light move.
function Artwork(p: { size: number; moving: boolean }) {
  const pointer = signal<{ x: number; y: number } | null>(null)
  const down = signal(false)
  const tilt = () => (down() ? 12 : 7)
  function move(event: MouseEvent) {
    if (p.moving || popup() || skin() !== 'cover' || !coverStyle().interactive || reduceMotion()) return
    if (!rounded(event.position, p.size, p.size, 6)) return leave()
    pointer.set({ x: event.position.x / p.size, y: event.position.y / p.size })
  }
  function leave() {
    pointer.set(null)
    down.set(false)
  }
  const transform = computed(() => {
    const at = !p.moving && !popup() && skin() === 'cover' && coverStyle().interactive ? pointer() : null
    const x = at ? (at.x * 2 - 1) * tilt() : 0,
      y = at ? (at.y * 2 - 1) * tilt() : 0
    const scale = at ? (down() ? 0.965 : 0.97) : 1
    return `perspective(900px) rotateX(${-y}deg) rotateY(${x}deg) scale(${scale})`
  })
  return (
    <View
      testID="playback-cover"
      style={{ width: p.size, height: p.size }}
      onMouseEnter={move}
      onMouseMove={move}
      onMouseLeave={leave}
      onTouchStart={(e) =>
        down.set(coverStyle().interactive && rounded({ x: e.locationX, y: e.locationY }, p.size, p.size, 6))
      }
      onTouchEnd={() => down.set(false)}
      onTouchCancel={leave}
    >
      <View
        class="rounded-md overflow-hidden"
        style={{
          pointerEvents: 'none',
          transform: transform(),
          transitionProperty: 'transform',
          transitionDuration: reduceMotion() ? 0 : pointer() ? (down() ? 300 : 120) : 320,
          transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
          boxShadow: down() ? '0 12px 32px rgba(0,0,0,0.24)' : '0 24px 64px rgba(0,0,0,0.30)',
        }}
      >
        {p.moving && (
          <View class="absolute inset-0">
            <Cover fixed={800} size={p.size} url={artwork(800)} />
          </View>
        )}
        <Cover fixed={1600} size={p.size} url={artwork(1600)} />
        <View
          testID="cover-reflection"
          class="absolute inset-0 rounded-md"
          style={{
            borderWidth: 1,
            borderColor: '#ffffff44',
            backgroundImage:
              'radial-gradient(circle at ' +
              (pointer()?.x ?? 0.5) * 100 +
              '% ' +
              (pointer()?.y ?? 0.5) * 100 +
              '%, #ffffff55, #ffffff0c 42%, #ffffff00 76%), linear-gradient(135deg,#ffffff24, #ffffff00 50%, #00000025)',
            opacity:
              !p.moving && !popup() && skin() === 'cover' && coverStyle().interactive && pointer() ? 1 : 0,
            transitionProperty: 'opacity',
            transitionDuration: reduceMotion() ? 0 : 300,
          }}
        />
      </View>
    </View>
  )
}

function wantsRuby(item: Line) {
  const style = secondaryLines()
  return skin() !== 'ktv' && style.romanization && style.ruby && !!item?.romanization
}
type WallpaperInk = { played: string; unplayed: string; subtitle: string }
function LyricText(p: {
  colors?: WallpaperInk
  clock: () => number
  item: Line
  active: boolean
  size: number
  center: boolean
}) {
  const amount = highlightMotion(() => p.active)
  const units = computed(() => (wantsRuby(p.item) ? rubyUnits(p.item) : []))
  return (
    <>
      {units().length ? (
        <RubyLine
          colors={p.colors}
          units={units()}
          amount={amount()}
          clock={p.clock}
          item={p.item}
          size={p.size}
          center={p.center}
        />
      ) : (p.active || amount() > 0.001) && p.item.words?.some((w) => w.duration > 0) ? (
        <TimedLine
          colors={p.colors}
          clock={p.clock}
          amount={amount()}
          item={p.item}
          size={p.size}
          center={p.center}
        />
      ) : (
        <Text
          style={{
            fontFamily: lyricOptions().family || fontFamily() || undefined,
            fontSize: p.size,
            lineHeight: p.size * 1.2,
            textAlign: p.center ? 'center' : 'left',
            fontWeight: lyricStyle().weight,
            color: p.active ? (p.colors ?? lyricStyle()).played : (p.colors ?? lyricStyle()).unplayed,
            transitionProperty: 'color',
            transitionTimingFunction: 'cubic-bezier(0,0,.58,1)',
            transitionDuration: reduceMotion() ? 0 : p.active ? 300 : 450,
          }}
        >
          {p.item.text}
        </Text>
      )}
    </>
  )
}

const interludeHeight = (font: number) =>
  Math.max(font * 0.5, Math.min(windowSize().height * 0.01, font * 3)) + font * 1.6
function Interlude(p: {
  color?: string
  size: number
  center: boolean
  clock: () => number
  start: number
  end: number
  intro: boolean
}) {
  const frame = computed(() => interlude(p.start, p.end, p.clock(), p.intro))
  return (
    <View
      testID="lyric-interlude"
      style={{
        height: interludeHeight(p.size),
        width: p.size * 3.26,
        alignSelf: p.center ? 'center' : 'flex-start',
        justifyContent: 'center',
        opacity: frame().opacity,
        transform: [{ scale: reduceMotion() ? 1 : frame().scale }],
      }}
    >
      {[0, 1, 2].map((i) => (
        <View
          class="absolute rounded-full"
          style={{
            left: p.size * (1 + i * 0.48),
            width: p.size * 0.3,
            height: p.size * 0.3,
            backgroundColor: p.color ?? lyricStyle().played,
            opacity: reduceMotion() ? 0.9 : frame().dots[i],
          }}
        />
      ))}
    </View>
  )
}

function Ktv(p: { font: number; wallFps?: () => number }) {
  const { clock } = renderClock(p.wallFps)
  const index = computed(() => lyricIndex(visibleLyrics(), clock()))
  const current = computed(() => visibleLyrics()[index()])
  const next = computed(() => visibleLyrics()[index() + 1])
  const finish = computed(() =>
    current() ? current().time + (current().duration ?? (next()?.time ?? duration()) - current().time) : 0,
  )
  const waiting = computed(() => !!next() && next().time - finish() >= 7 && clock() >= finish())
  const inset = () => Math.max(64, Math.min(140, windowSize().width * 0.06))
  const previewHeight = signal(0)
  const previewInset = () => previewHeight() + Math.min(22, windowSize().height * 0.022)
  const defaultInset = () => Math.max(previewHeight() + 12, Math.min(320, windowSize().height * 0.145))
  const gap = () =>
    next() && !waiting()
      ? previewInset() + (Math.max(4, defaultInset() - previewInset()) * lyricStyle().spacing) / 100
      : defaultInset()
  function row(i: number) {
    const item = computed(() => (i ? next() : current()))
    const width = () =>
      Math.max(
        1,
        Math.min(i ? 1200 : 1400, windowSize().width * (i ? 0.68 : 0.74), windowSize().width - 2 * inset()),
      )
    const font = () => p.font * (i ? 0.8 : 1)
    const advance = computed(() => Math.max(1, Math.ceil(measureFont(font())(item()?.text ?? ''))))
    const fit = () => Math.min(1, width() / advance())
    const outline = (color: string) =>
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].map(([x, y]) => ({ x, y, color }))
    const caption = computed(() =>
      [
        secondaryLines().romanization && item()?.romanization,
        secondaryLines().translation && item()?.translation,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    const right = () => !!((index() + (waiting() ? 1 : i)) % 2)
    const timed = computed(() => {
      const l = item()
      if (i || !l || l.words?.some((w) => w.duration > 0) || finish() <= l.time) return l
      return { ...l, words: [{ text: l.text, time: l.time, duration: finish() - l.time }] }
    })
    return (
      <View
        class="absolute cursor-pointer"
        testID={i ? 'ktv-preview' : 'ktv-current'}
        style={{
          width: width(),
          left: right() ? undefined : inset(),
          right: right() ? inset() : undefined,
          alignItems: right() ? 'flex-end' : 'flex-start',
          bottom: i ? Math.min(22, windowSize().height * 0.022) : gap(),
        }}
        onLayout={(e) => {
          if (i) previewHeight.set(e.bounds.size.height)
        }}
        onPress={(e) => {
          if (item() && (e.clickCount === 2 || !e.clickCount)) void seek(item().time)
        }}
      >
        {!i && waiting() ? (
          <View class="flex-row" style={{ gap: p.font * 0.26 }}>
            {[0, 1, 2].map((j) => (
              <View
                class="rounded-full"
                style={{
                  width: p.font * 0.34,
                  height: p.font * 0.34,
                  borderWidth: 1,
                  borderColor: '#ffffff',
                  backgroundColor:
                    clock() >= finish() + ((next().time - finish()) * j) / 3
                      ? lyricStyle().played
                      : lyricStyle().unplayed,
                }}
              />
            ))}
          </View>
        ) : (
          !!item() && (
            <>
              <View style={{ width: advance() * fit(), height: Math.ceil(font() * 1.2 * fit()) }}>
                <View
                  class="absolute"
                  style={{ width: advance(), transformOrigin: 'left top', transform: [{ scale: fit() }] }}
                >
                  <Text
                    style={{
                      numberOfLines: 1,
                      fontFamily: lyricOptions().family || fontFamily() || undefined,
                      fontSize: font(),
                      lineHeight: font() * 1.2,
                      fontWeight: lyricStyle().weight,
                      color: lyricStyle().unplayed,
                      textShadow: outline(i ? '#000000b0' : '#ffffffed'),
                    }}
                  >
                    {item().text}
                  </Text>
                  {!i && !!timed().words?.some((w) => w.duration > 0) && (
                    <View class="absolute inset-0">
                      <TimedLine clock={clock} item={timed()} size={font()} center={false} />
                    </View>
                  )}
                </View>
              </View>
              {!i && !!caption() && (
                <Text
                  style={{
                    marginTop: (Math.round(p.font * 0.13) * lyricStyle().secondary) / 100,
                    fontFamily: lyricOptions().family || fontFamily() || undefined,
                    fontSize: Math.max(12, p.font * 0.43),
                    color: lyricStyle().subtitle,
                    textShadow: outline('#00000088'),
                    fontWeight: 500,
                    numberOfLines: 2,
                    textAlign: right() ? 'right' : 'left',
                  }}
                >
                  {caption()}
                </Text>
              )}
            </>
          )
        )}
      </View>
    )
  }
  return (
    <View class="flex-1" testID="ktv-lines">
      {row(0)}
      {row(1)}
    </View>
  )
}

function LyricList(p: {
  colors?: WallpaperInk
  wallFps?: () => number
  font: number
  center: boolean
  inset: number
  browsing: Signal<boolean>
  onFocusHeight: (h: number) => void
  compact: boolean
  expand: () => void
}) {
  const viewportWidth = signal(windowSize().width)
  const { clock } = renderClock(p.wallFps)
  const schedule = computed(() => scheduleLyrics(visibleLyrics()))
  const state = computed(() => schedule().at(clock()))
  const line = computed(() => state().focus)
  const active = (i: number) =>
    visibleLyrics().length === 1 || (state().highlighted && i >= line() && i <= state().latest)
  const motion = rowMotion()
  const presentation = () =>
    !reduceMotion() && (playing() || (skin() !== 'portrait' && skin() !== 'photoWall'))
  let lastLines: Line[] | undefined
  let list: ListRef | undefined, timer: number | undefined
  const browsing = p.browsing,
    height = signal(0)
  function follow() {
    clearTimeout(timer)
    browsing.set(false)
  }
  function hold() {
    if (p.compact) p.expand()
    clearTimeout(timer)
    browsing.set(true)
  }
  function browse() {
    if (p.compact) p.expand()
    browsing.set(true)
    clearTimeout(timer)
    timer = setTimeout(follow, 3000)
  }
  cleanup(() => {
    clearTimeout(timer)
    browsing.set(false)
  })
  const padding = () => (p.font * 0.4 * lyricStyle().spacing) / 100
  const pitch = () => p.font * 1.2 + 2 * padding()
  function secondary(item: Line) {
    const prefs = secondaryLines()
    return [
      prefs.romanization && !(wantsRuby(item) && rubyUnits(item).length) && item.romanization,
      prefs.translation && item.translation,
    ]
      .filter(Boolean)
      .join('\n')
  }
  const measurements = signal(0)
  const margin = (align: number) =>
    Math.max(0, Math.min(height() * align, height() - Math.min(height() / 2, p.font + padding())))
  const intermission = () => state().gap !== undefined && !p.compact
  const edge = computed(() =>
    p.compact
      ? 0
      : skin() === 'portrait'
        ? p.font * 1.8
        : skin() === 'photoWall'
          ? Math.min(34, height() * 0.12)
          : skin() === 'fullCover'
            ? 36
            : 0,
  )
  async function jump(time: number) {
    const track = song()
    hold()
    const ok = await seek(time)
    if (ok && track === song() && !playing()) void playPause()
    follow()
  }
  effect(() => {
    if (!height() || browsing()) {
      motion.reset()
      return
    }
    const step = pitch(),
      align = p.colors?.played ? 0.5 : lyricStyle().align / 100,
      spring = lyricStyle().spring
    secondaryLines()
    const i = Math.max(0, line()),
      items = schedule().rows
    if (i >= items.length) return
    measurements()
    if (skin() === 'portrait') {
      queueMicrotask(() => {
        if (items === schedule().rows && i === Math.max(0, line())) p.onFocusHeight(motion.height(i) ?? step)
      })
    }
    const interval = i ? (schedule().starts[i] - schedule().starts[i - 1]) * 1000 : 0
    motion.move(
      i,
      height(),
      step,
      align,
      intermission() ? 0 : interval,
      spring,
      playing() && lyricStyle().zoom,
      lastLines === items && presentation(),
      skin() !== 'portrait' || spring,
    )
    lastLines = items
    // Next aligns the centre of the measured block, not a fraction of
    // its height. During a break the dots are a distinct focus target.
    const h = motion.height(i) ?? step
    const gap = intermission() ? interludeHeight(p.font) : 0
    const shift = gap ? (h - gap) * 0.5 - padding() : 0
    list?.scrollToIndex({
      index: i,
      animated: false,
      viewPosition: 0.5,
      viewOffset: height() * (align - 0.5) + shift,
    })
  })
  return (
    <View
      class="flex-1 min-h-0"
      onWheel={browse}
      onLayout={(e) => {
        height.set(e.bounds.size.height)
        viewportWidth.set(e.bounds.size.width)
      }}
    >
      <List
        scrollbar={p.wallFps ? false : scrollTheme()}
        testID="lyric-list"
        style={{
          maskImage: edge()
            ? 'linear-gradient(180deg,#00000000,#000000 ' +
              edge() +
              'px,#000000 ' +
              Math.max(edge(), height() - edge()) +
              'px,#00000000)'
            : undefined,
        }}
        each={schedule().rows}
        ref={(v) => (list = v)}
        class="flex-1"
        contentStyle={{
          paddingTop: margin(p.colors?.played ? 0.5 : lyricStyle().align / 100),
          paddingBottom: margin(1 - (p.colors?.played ? 0.5 : lyricStyle().align / 100)),
          paddingRight: p.inset,
        }}

        estimatedItemSize={pitch()}
        onScrollDragStart={hold}
        onScrollDragEnd={browse}
        onScrollEnd={() => {
          if (browsing()) browse()
        }}
      >
        {(item, i) => (
          <View
            testID={'lyric-row-' + i()}
            class="justify-center rounded-lg cursor-pointer transition-colors duration-120"
            onLayout={(e) => {
              const h = e.bounds.size.height
              if (motion.height(i()) !== h && h > 0) {
                motion.measure(i(), h)
                if (i() <= line()) measurements.update((n) => n + 1)
              }
              if (skin() === 'portrait' && i() === Math.max(0, line())) p.onFocusHeight(h)
            }}
            style={{
              paddingVertical: padding(),
              minHeight: pitch(),
              transform: [{ translateY: motion.offset(i()) }],
            }}
            hoverStyle={p.compact ? undefined : { backgroundColor: '#ffffff12' }}
            activeStyle={p.compact ? undefined : { backgroundColor: '#ffffff08' }}
            role="button"
            focusable={!p.wallFps}
            onPress={(e) => {
              if (p.compact) p.expand()
              else if (e.clickCount === 2 || e.clickCount === 0) void jump(item().time)
            }}
          >
            {intermission() && i() === line() && (
              <Interlude
                color={p.colors?.played}
                size={p.font}
                center={p.center}
                clock={clock}
                start={state().time}
                end={state().gap!}
                intro={i() === 0}
              />
            )}
            <View
              style={{
                pointerEvents: 'none',
                transformOrigin: p.center ? 'center' : 'left center',
                transform: [
                  {
                    scale: (!playing() || !lyricStyle().zoom || active(i()) ? 1 : 0.97) + motion.scale(i()),
                  },
                ],
                opacity:
                  p.compact && i() !== Math.max(0, line())
                    ? 0
                    : active(i())
                      ? 0.85
                      : lyricStyle().hide && playing() && !browsing() && i() < line()
                        ? 0
                        : 1,
                filter:
                  lyricStyle().blur && !browsing() && line() >= 0 && !active(i())
                    ? 'blur(' +
                      Math.min(
                        5,
                        (1 +
                          Math.abs(i() - (i() < line() ? line() : state().latest)) +
                          Number(i() < line())) *
                          (viewportWidth() <= 1024 ? 0.8 : 1),
                      ) +
                      'px)'
                    : 'none',
                transitionProperty: 'opacity, filter',
                transitionDuration: presentation() ? 400 : 0,
                transitionTimingFunction: 'cubic-bezier(.25,.1,.25,1)',
              }}
            >
              <LyricText
                colors={p.colors}
                clock={clock}
                item={item()}
                active={active(i())}
                size={p.font}
                center={p.center}
              />
              {!!secondary(item()) && (
                <View style={{ marginTop: (p.font * 0.3 * lyricStyle().secondary) / 100 }}>
                  <Label
                    text={secondary(item())}
                    size={Math.max(10, p.font * 0.5)}
                    lines={0}
                    weight={600}
                    center={p.center}
                    color={p.colors?.subtitle ?? lyricStyle().subtitle}
                  />
                </View>
              )}
            </View>
          </View>
        )}
      </List>
      {browsing() && (
        <View class="absolute bottom-2 self-center">
          <Button small selected label="回到当前歌词" press={follow} />
        </View>
      )}
    </View>
  )
}

function Tools() {
  return (
    <>
      <Scroll class="absolute right-4 w-9" testID="lyric-tools" style={{ top: 104, bottom: 112 }}>
        <View class="gap-2">
          <IconButton
            inverse
            label="选择歌词"
            disabled={!song()}
            size={36}
            glyph={14}
            icon="list"
            press={() => toggle('lyric-source')}
          />
          {!!lines().length && (
            <>
              <IconButton
                inverse
                label={'歌词后退 ' + (lyricOptions().step / 1000).toFixed(1) + ' 秒'}
                size={36}
                glyph={15}
                icon="rotate-2"
                press={() => adjustLyrics(-1)}
              />
              <IconButton
                inverse
                label={'歌词前进 ' + (lyricOptions().step / 1000).toFixed(1) + ' 秒'}
                size={36}
                glyph={15}
                icon="rotate-clockwise-2"
                press={() => adjustLyrics(1)}
              />
              <View class="h-9">
                {!!lyricOffset() && (
                  <IconButton
                    inverse
                    label="重置单曲偏移"
                    size={36}
                    glyph={14}
                    icon="refresh"
                    press={() => adjustLyrics(0)}
                  />
                )}
              </View>
              <View class="h-2" />
              {(['translation', 'romanization'] as const).map(
                (key) =>
                  lines().some((l) => l[key]) && (
                    <View
                      class="size-9 rounded-md items-center justify-center cursor-pointer"
                      role="checkbox"
                      focusable
                      accessibilityLabel={key === 'translation' ? '翻译' : '音译'}
                      accessibilityState={{ checked: secondaryLines()[key] }}
                      hoverStyle={{ backgroundColor: '#ffffff1a' }}
                      onPress={() => toggleSecondary(key)}
                    >
                      <Label
                        size={12}
                        weight={700}
                        text={key === 'translation' ? '译' : '音'}
                        color={secondaryLines()[key] ? '#79baff' : '#ffffffcc'}
                      />
                    </View>
                  ),
              )}
              <IconButton
                inverse
                label="复制歌词"
                size={36}
                glyph={14}
                icon="copy"

                press={() => toggle('copy-lyrics')}
              />
            </>
          )}
        </View>
      </Scroll>
    </>
  )
}
export function Lyrics() {
  dismissPlayback.set(dismiss)
  cleanup(() => dismissPlayback.set(null))
  const media = playbackMedia()
  const browsing = signal(false),
    focusHeight = signal(0)
  const controls = idleControls({ ...media, browsing })
  const width = () => windowSize().width,
    height = () => windowSize().height
  const empty = () => !!song() && !lines().length && lyricStatus() === '暂无歌词'
  const stage = computed(() => playbackStage(width(), height(), empty(), skin(), !!artwork(1600)))
  const compactOffset = computed(() => {
    if (!stage().portrait || !media.collapsed()) return 0
    const viewport = height() - stage().lyricTop - stage().bottom
    const block = focusHeight() || stage().font * 2
    const inset = 24 + (controls.hidden() ? 0 : 88)
    return Math.max(0, viewport * (1 - lyricStyle().align / 100) - block / 2 + stage().bottom - inset)
  })
  const placement = portraitPlacement(compactOffset, () => lyricStyle().spring)
  const source = untracked(playbackPage)!
  const openedAt = untracked(height)
  const opening = signal(!reduceMotion()),
    closing = signal(false),
    shown = signal(reduceMotion())
  let timer: number | undefined, frame: number | undefined
  const active = () => lifecycle() !== 'background'
  function start() {
    if (!opening() || frame !== undefined) return
    frame = requestAnimationFrame(() => {
      if (closing()) return
      shown.set(true)
      timer = setTimeout(() => opening.set(false), stage().showCover ? 460 : 400)
    })
  }
  function dismiss() {
    if (closing()) return
    if (popup()) {
      close()
      return
    }
    clearTimeout(timer)
    closing.set(true)
    shown.set(false)
    if (reduceMotion()) playbackPage.set(null)
    else timer = setTimeout(() => playbackPage.set(null), stage().showCover ? 360 : 400)
  }
  cleanup(() => {
    clearTimeout(timer)
    if (frame !== undefined) cancelAnimationFrame(frame)
  })
  const moving = () => opening() || closing()
  const curve = (): `cubic-bezier(${string})` =>
    closing() ? 'cubic-bezier(.4,0,.2,1)' : 'cubic-bezier(.22,1,.36,1)'
  const host = () => ({
    opacity: shown() ? 1 : 0,
    transitionProperty: 'opacity',
    transitionDuration: reduceMotion() ? 0 : !stage().showCover ? 400 : closing() ? 220 : 200,
    transitionTimingFunction: curve(),
  })
  const incoming = () => ({
    opacity: shown() ? 1 : 0,
    transform: [{ translateY: !shown() && !closing() && stage().showCover ? 20 : 0 }],
    transitionProperty: 'transform, opacity',
    transitionTimingFunction: curve(),
    transitionDelay: !closing() && stage().showCover && !reduceMotion() ? 70 : 0,
    transitionDuration: reduceMotion() ? 0 : closing() ? 220 : stage().showCover ? 360 : 400,
  })
  // Animate a single surface on the compositor. Its layout stays at the final
  // size, so the shadow, press target and lyric column never drive a relayout.
  const flight = () => {
    const { size, cx, top } = stage()
    const dx = source.x + source.size / 2 - cx
    const dy = source.y + height() - openedAt + source.size / 2 - top - size / 2
    return {
      left: cx - size / 2,
      top,
      width: size,
      height: size,
      transform: [
        { translateX: shown() ? 0 : dx },
        { translateY: shown() ? 0 : dy },
        { scale: shown() ? 1 : source.size / size },
      ],
      transitionProperty: 'transform',
      transitionTimingFunction: curve(),
      transitionDuration: reduceMotion() || !moving() ? 0 : closing() ? 360 : 460,
    }
  }
  return (
    <Overlay class="absolute inset-0" onCancel={dismiss} testID="playback-page" onLayout={start}>
      <View
        class="flex-1"
        onMouseMove={controls.move}
        onWheel={controls.active() ? controls.reveal : undefined}
        onTouchStartCapture={controls.down}
        onTouchEndCapture={controls.up}
        onTouchCancelCapture={controls.up}
      >
        <View
          class="absolute inset-0 overflow-hidden"
          style={{ ...host(), pointerEvents: stage().wall ? 'auto' : 'none' }}
        >
          <View
            class="absolute inset-0"
            style={{
              backgroundColor: artworkPalette().background,
              transitionProperty: 'background-color',
              transitionDuration: reduceMotion() ? 0 : 500,
            }}
          />
          <PlaybackBackground media={media} full={stage().full} />
        </View>
        {stage().portrait && media.collapsed() && (
          <View class="absolute inset-0 cursor-pointer" onPress={() => media.collapsed.set(false)} />
        )}
        {stage().showCover && (
          <View class="absolute" testID="cover-flight" style={flight()}>
            <Artwork moving={moving()} size={stage().size} />
          </View>
        )}
        <SongMetadata stage={stage} incoming={incoming} />
        {!stage().centered && (
          <View
            testID="playback-viewport"
            class="absolute justify-center"
            style={{
              ...incoming(),
              top: stage().lyricTop,
              left: stage().left,
              right: stage().right,
              bottom: stage().bottom,
              ...(stage().portrait
                ? {
                    transform: [{ translateY: placement() }],
                    transitionProperty: 'opacity',
                    transitionDuration: reduceMotion() ? 0 : 400,
                  }
                : {}),
            }}
          >
            {active() &&
              (visibleLyrics().length ? (
                stage().ktv ? (
                  <Ktv font={(stage().font * lyricStyle().scale) / 100} />
                ) : (
                  <LyricList
                    browsing={browsing}
                    onFocusHeight={focusHeight.set}
                    compact={stage().portrait && media.collapsed()}
                    expand={() => media.collapsed.set(false)}
                    center={stage().simple}
                    font={(stage().font * lyricStyle().scale) / 100}
                    inset={stage().textInset}
                  />
                )
              ) : (
                <Label
                  center
                  text={lines().length ? '暂无歌词' : lyricStatus() || '开始播放后显示歌词'}
                  color="#ffffffb3"
                />
              ))}
          </View>
        )}
        <View style={host()}>
          <TitleBar style={{ height: metrics.title }}>
            <View
              class="flex-1 flex-row items-center"
              style={{ paddingLeft: platform.os === 'macos' ? 8 : 16 }}
            >
              <IconButton inverse label="收起播放页" icon="chevron-down" press={dismiss} />
              <View class="flex-1 h-full" desktop={{ windowDrag: true }} />
              <Fullscreen inverse />
            </View>
          </TitleBar>
        </View>
        <View class="absolute inset-0" style={{ ...host(), pointerEvents: 'box-none' }}>
          <Tools />
          {stage().portrait && (
            <PortraitNav
              media={media}
              toggle={() => {
                browsing.set(false)
                media.toggleLyrics()
              }}
            />
          )}
        </View>
        <View class="absolute left-0 right-0 bottom-24 h-[150px]" style={{ pointerEvents: 'none' }}>
          <Surfaces slot="lyrics.aboveControls" />
        </View>
        <View class="absolute left-0 right-0 bottom-0" testID="playback-transport" style={incoming()}>
          <PlayerBar full hidden={controls.hidden()} />
        </View>
        <SkinDrawer />
        {!!message() && (
          <View
            class="absolute bottom-28 self-center px-4 py-2 rounded-md"
            style={{ backgroundColor: '#000000aa', pointerEvents: 'none' }}
          >
            <Label text={message()} color="#ffffff" />
          </View>
        )}
      </View>
    </Overlay>
  )
}

type Stage = ReturnType<typeof playbackStage>
function SongMetadata(p: { stage: () => Stage; incoming: () => { opacity: number } }) {
  const { stage, incoming } = p
  const center = () => !stage().classic || stage().centered
  return (
    <>
      {stage().showCover && stage().metadata && (
        <View
          class="absolute gap-1.5"
          testID="playback-metadata"
          style={{
            ...incoming(),
            left: stage().cx - stage().metadataWidth / 2,
            top: stage().top + stage().size + 24,
            width: stage().metadataWidth,
          }}
        >
          <Label
            text={song()?.title || '未在播放'}
            size={22}
            lineHeight={33}
            center={center()}
            weight={700}
            color="#ffffff"
          />
          <Label
            text={song()?.artist || ''}
            size={14}
            lineHeight={21}
            center={center()}
            weight={500}
            color="#ffffffb3"
          />
        </View>
      )}
      {stage().full && (
        <View
          class="absolute gap-1 right-16"
          style={{ ...incoming(), left: stage().left + stage().font, top: 96 }}
        >
          <Label text={song()?.title || ''} size={28} weight={700} lineHeight={38} color="#ffffff" />
          <Label text={song()?.artist || ''} size={16} weight={500} lineHeight={24} color="#ffffffb3" />
        </View>
      )}
    </>
  )
}
export function WallpaperLyrics(p: { color: string; fps: number }) {
  const width = () => Math.min(windowSize().width, Math.max(640, windowSize().width * 0.62))
  const height = () => windowSize().height * 0.9
  const font = () =>
    ((width() <= 768 ? Math.max(12, width() * 0.08) : Math.max(12, height() * 0.05, width() * 0.025)) *
      lyricStyle().scale) /
    100
  const browsing = signal(false)
  return (
    <View
      testID="wallpaper-lyrics"
      class="absolute"
      style={{
        width: width(),
        height: height(),
        left: (windowSize().width - width()) / 2,
        top: windowSize().height * 0.05,
      }}
    >
      {!!visibleLyrics().length && (
        <LyricList
          wallFps={() => p.fps}
          colors={{ played: p.color, unplayed: p.color + '73', subtitle: p.color + 'a6' }}
          font={font()}
          center
          inset={0}
          browsing={browsing}
          compact={false}
          onFocusHeight={() => {}}
          expand={() => {}}
        />
      )}
    </View>
  )
}
export function WallpaperPlayback(p: { fps: number }) {
  const media = playbackMedia(true)
  const browsing = signal(false)
  const stage = computed(() =>
    playbackStage(
      windowSize().width,
      windowSize().height,
      !!song() && !lines().length && lyricStatus() === '暂无歌词',
      skin(),
      !!artwork(1600),
      true,
    ),
  )
  const font = () => (stage().font * lyricStyle().scale) / 100
  return (
    <View testID="wallpaper-playback" class="absolute inset-0">
      <PlaybackBackground full={stage().full} media={media} wallFps={p.fps} />
      {stage().showCover && (
        <View class="absolute" style={{ left: stage().cx - stage().size / 2, top: stage().top }}>
          <Artwork moving={false} size={stage().size} />
        </View>
      )}
      <SongMetadata stage={stage} incoming={() => ({ opacity: 1 })} />
      {!stage().centered && !!visibleLyrics().length && (
        <View
          class="absolute justify-center"
          testID="wallpaper-viewport"
          style={{ top: stage().lyricTop, bottom: stage().bottom, left: stage().left, right: stage().right }}
        >
          {stage().ktv ? (
            <Ktv font={font()} wallFps={() => p.fps} />
          ) : (
            <LyricList
              font={font()}
              wallFps={() => p.fps}
              center={stage().simple}
              inset={stage().textInset}
              browsing={browsing}
              compact={false}
              expand={() => {}}
              onFocusHeight={() => {}}
            />
          )}
        </View>
      )}
    </View>
  )
}
