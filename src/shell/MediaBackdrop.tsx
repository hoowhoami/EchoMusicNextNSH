import { portraitShade } from './backgroundMesh'
import { artworkPalette } from './artworkPalette'
import {
  ShaderEffect,
  shadersAvailable,
  linkedSignal,
  computed,
  effect,
  Image,
  Video,
  type VideoRef,
  View,
  windowSize,
  reduceMotion,
  signal,
  lifecycle,
  platform,
} from 'nsh'
import { Player } from 'noxus-native'
import { artwork, loading, playing, position, song, speed } from '../music'
import { IconButton, Label } from '../ui/controls'
import { lyricStyle } from './coverStyle'
import { type Clip, type PlaybackMedia, videoTime } from './playbackMedia'

export function PortraitNav(p: { media: PlaybackMedia; toggle: () => void }) {
  const m = p.media
  return (
    <>
      <View class="absolute" style={{ left: 20, top: 104 }}>
        <IconButton
          inverse
          size={36}
          glyph={16}
          label={m.collapsed() ? '展开歌词' : '收起歌词'}
          icon={m.collapsed() ? 'arrow-bar-to-up' : 'arrow-bar-down'}
          press={p.toggle}
        />
      </View>
      {m.urls().length > 1 && !m.collapsed() && (
        <View
          testID="portrait-nav"
          class="absolute self-center flex-row items-center gap-1"
          style={{ top: 104 }}
        >
          <IconButton
            inverse
            size={36}
            glyph={14}
            label="上一张写真"
            icon="chevron-left"
            press={() => m.step(-1)}
          />
          <Label
            text={m.index() + 1 + ' / ' + m.urls().length}
            size={12}
            weight={600}
            lineHeight={20}
            color="#ffffff"
          />
          <IconButton
            inverse
            size={36}
            glyph={14}
            label="下一张写真"
            icon="chevron-right"
            press={() => m.step(1)}
          />
        </View>
      )}
    </>
  )
}
export function PortraitBackdrop(p: { media: PlaybackMedia; ready: (ready: boolean) => void }) {
  const m = p.media
  const target = computed(() => m.source() || (lyricStyle().fallback ? artwork(1600) : ''))
  // Keep the decoded image on screen while the other slot loads. Late callbacks
  // from a superseded request may never promote their slot.
  const slots = [signal<string[]>([]), signal<string[]>([])]
  const front = signal(0)
  const decoded = ['', '']
  let owner = ''
  effect(() => {
    const next = target(),
      track = song()?.key ?? ''
    let active = true
    queueMicrotask(() => {
      if (!active) return
      if (!next || owner !== track) {
        owner = track
        p.ready(false)
        slots.forEach((slot, i) => {
          slot.set([])
          decoded[i] = ''
        })
        if (!next) return
      }
      const existing = decoded.indexOf(next)
      if (existing >= 0) {
        front.set(existing)
        return
      }
      const i = 1 - front()
      decoded[i] = ''
      slots[i].set([next])
    })
    return () => {
      active = false
    }
  })
  return (
    <ShaderEffect
      class="absolute inset-0"
      paused
      source={portraitShade}
      uniforms={{ brightness: lyricStyle().opacity / 100 }}
      style={{ opacity: shadersAvailable() ? 1 : lyricStyle().opacity / 100 }}
    >
      {!!m.source() && (
        <View class="absolute inset-0" style={{ backgroundColor: artworkPalette().background }} />
      )}
      {slots.map((src, i) => (
        <View
          class="absolute inset-0"
          style={{
            opacity: i === 0 || i === front() ? 1 : 0,
            transitionProperty: 'opacity',
            transitionDuration: reduceMotion() ? 0 : 220,
            transitionTimingFunction: 'cubic-bezier(.2,0,0,1)',
          }}
        >
          {src().map((url) => (
            <Image
              class="absolute inset-0"
              style={{ objectFit: 'cover' }}
              src={url}
              fadeDuration={0}
              onLoad={() => {
                if (src()[0] !== url) return
                decoded[i] = url
                if (url === target()) {
                  front.set(i)
                  p.ready(true)
                }
              }}
              onError={() => {
                if (src()[0] === url) m.failed(url)
              }}
            />
          ))}
        </View>
      ))}
      {!shadersAvailable() && (
        <View
          class="absolute inset-0"
          style={{ backgroundImage: 'linear-gradient(180deg,#00000000 40%,#0000007a)' }}
        />
      )}
    </ShaderEffect>
  )
}
let backdropToken = 0
function ClipPlayer(p: { clip: Clip; url: string; failed: () => void }) {
  let player: VideoRef | undefined,
    last = 0,
    lastSeek = -Infinity
  const loaded = signal<{ duration: number; size: { width: number; height: number } } | null>(null),
    buffering = signal(false)
  const target = computed(() =>
    videoTime(p.clip, position(), loaded()?.duration || Number(p.clip.duration_ms) / 1000),
  )
  const frame = computed(() => {
    const { width: w, height: h } = windowSize(),
      size = loaded()?.size
    const scale =
      size?.width && size.height
        ? (lyricStyle().fit ? Math.min : Math.max)(w / size.width, h / size.height)
        : 0
    const width = size && scale ? size.width * scale : w,
      height = size && scale ? size.height * scale : h
    return { width, height, left: (w - width) / 2, top: (h - height) / 2 }
  })
  const nativeMargins = computed(
    () =>
      platform.os === 'macos' &&
      lyricStyle().fit &&
      !!loaded() &&
      (frame().top > 0.5 || frame().left > 0.5) &&
      target() >= 0,
  )
  effect(() => {
    if (!nativeMargins()) return
    const token = ++backdropToken
    Player.videoBackdrop(token, p.url)
    return () => Player.videoBackdrop(token, '')
  })
  effect(() => {
    const t = target()
    if (t < 0 || !loaded() || buffering() || loading()) return
    const now = Date.now()
    if (
      Math.abs(last - t) > (playing() ? 0.45 : 0.04) &&
      (!playing() || now - lastSeek > 500 || Math.abs(last - t) > 2)
    ) {
      player?.seek(t)
      last = t
      lastSeek = now
    }
  })
  return (
    <View class="absolute inset-0" style={{ opacity: loaded() && target() >= 0 ? 1 : 0 }}>
      {/* The native layer paints into the empty part of the fitted rectangle. */}
      {platform.os !== 'macos' && lyricStyle().fit && !!artwork(800) && (
        <Image
          class="absolute inset-0"
          src={artwork(800)}
          blurRadius={36}
          style={{ objectFit: 'cover', opacity: 0.65 }}
        />
      )}
      <Video
        testID="ktv-video"
        class="absolute"
        style={lyricStyle().fit ? { left: 0, top: 0, right: 0, bottom: 0 } : frame()}
        ref={(v) => (player = v)}
        src={p.url}
        muted
        volume={0}
        rate={speed()}
        controls={false}
        repeat={!!p.clip.backup}
        paused={!playing() || loading() || target() < 0 || lifecycle() === 'background'}
        onBuffer={(e) => buffering.set(e.isBuffering)}
        onProgress={(e) => (last = e.currentTime)}
        onLoad={loaded.set}
        onError={p.failed}
      />
    </View>
  )
}
export function KtvBackdrop(p: { media: PlaybackMedia }) {
  const failed = linkedSignal(() => {
    p.media.clip()
    return 0
  })
  const current = computed(() => {
    const clip = p.media.clip(),
      url = clip?.urls[failed()]
    return clip && url ? [{ clip, url }] : []
  })
  return (
    <>
      {!!artwork(1600) && (
        <Image class="absolute inset-0" src={artwork(1600)} style={{ objectFit: 'cover', opacity: 0.42 }} />
      )}
      {current().map((item) => (
        <ClipPlayer
          clip={item.clip}
          url={item.url}
          failed={() => {
            if (current()[0] === item) failed.update((i) => i + 1)
          }}
        />
      ))}
      <View
        class="absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(180deg,#00000085,#00000020 28%,#00000038 53%,#000000ad 81%,#000000ed)',
        }}
      />
    </>
  )
}
