import { coverSource, readPalette } from './artworkPalette'
import { coverUrl } from '../ui/coverSource'
import { fullAlbum, finishScene, meshShader, meshPoints, preprocess, softShader } from './backgroundMesh'
import { meshCapture as subscribe, bassEnergy } from '../plugins/spectrum'
import { KtvBackdrop, PortraitBackdrop } from './MediaBackdrop'
import type { PlaybackMedia } from './playbackMedia'
import { landscape } from './landscape'
import {
  cleanup,
  computed,
  Image,
  signal,
  linkedSignal,
  ShaderEffect,
  shadersAvailable,
  pixelRatio,
  createAnimatedValue,
  effect,
  lifecycle,
  reduceMotion,
  resource,
  View,
  windowSize,
} from 'nsh'
import { activeQueue, artwork, playFromQueue, playing, lyricOptions } from '../music'
import { localSource } from '../ui/trackSource'
import { Cover } from '../ui/controls'
import { skin, lyricStyle, background } from './coverStyle'

function PhotoWall(p: { wallpaper: boolean }) {
  const queue = resource(activeQueue, async (q) => {
    const start = Math.max(0, Math.min(q.index - 12, q.count - 30))
    const source = localSource(
      { shelf: 'queue/' + q.source.key, generation: q.generation, text: '', sort: 0 },
      q.count,
    )
    const items = q.count ? await source.read(start, Math.min(30, q.count)) : []
    return { items, start, q }
  })
  const tile = computed(() =>
    Math.max(110, Math.min(300, (windowSize().width * 0.185 * lyricStyle().wallScale) / 100)),
  )
  const drift = createAnimatedValue(0)
  effect(() => {
    const speed = lyricStyle().wallSpeed
    if (!speed || reduceMotion() || lifecycle() === 'background' || (p.wallpaper && !playing())) return
    void drift.keyframes([0, -tile()], {
      duration: 1800000 / speed,
      iterations: 'infinite',
      direction: 'alternate',
      easing: 'linear',
    })
    return () => {
      drift.set(0)
    }
  })
  const grid = computed(() => {
    const { width, height } = windowSize(),
      cols = Math.ceil(width / tile()) + 1,
      rows = Math.ceil(height / tile()) + 1
    const page = queue()
    return Array.from({ length: rows * cols }, (_, i) => {
      const j = page?.items.length ? i % page.items.length : -1
      const track = page?.items[j]?.track
      return { x: (i % cols) * tile(), y: Math.floor(i / cols) * tile() - tile() * 0.4, track, page, j }
    })
  })
  return (
    <View testID="photo-wall" class="absolute inset-0" style={{ transform: [{ translateX: drift }] }}>
      {grid().map((v) => (
        <View
          class="absolute rounded-md cursor-pointer"
          style={{
            left: v.x,
            top: v.y,
            opacity: 0.38,
            transitionProperty: 'transform, opacity',
            transitionDuration: reduceMotion() ? 0 : 180,
          }}
          hoverStyle={{ opacity: 0.88, transform: [{ translateY: reduceMotion() ? 0 : -lyricStyle().lift }] }}
          accessibilityLabel={v.track?.title}
          onPress={() => {
            if (v.page && v.track && v.page.q === activeQueue()) playFromQueue(v.page.q, v.page.start + v.j)
          }}
        >
          <Cover size={tile() - 6} url={v.track?.cover || artwork(800)} />
        </View>
      ))}
    </View>
  )
}
const scenes = ['sand', 'aurora', 'water', 'galaxy', 'dunes', 'flow']
export const dynamic = () => scenes.includes(background())
function CoverPass(p: {
  index: number
  resolution: number
  url: string
  ready: () => void
  failed: () => void
}) {
  return (
    <ShaderEffect
      class="absolute inset-0"
      paused
      source={preprocess}
      uniforms={{
        grade: p.index === 0 ? (p.resolution === 32 ? 1 : 2) : 0,
        axis: p.index % 2 ? [1 / p.resolution, 0] : [0, 1 / p.resolution],
      }}
    >
      {p.index > 0 ? (
        <CoverPass
          index={p.index - 1}
          resolution={p.resolution}
          url={p.url}
          ready={p.ready}
          failed={p.failed}
        />
      ) : (
        <Image
          class="absolute inset-0"
          fadeDuration={0}
          onLoad={p.ready}
          onError={p.failed}
          src={p.url}
          style={{ objectFit: 'fill' }}
        />
      )}
    </ShaderEffect>
  )
}
function MotionBackdrop(p: { full: boolean; wallFps?: number }) {
  const phase = signal(0)
  const mesh = computed(() => background() === 'flow' || background() === 'mesh')
  const soft = () => background() === 'soft'
  const resolution = () => (soft() ? 128 : 32)
  const side = () => resolution() / pixelRatio()
  // PlaybackBlurredBackground caps the longer texture edge in physical pixels.
  const surface = computed(() => {
    const { width, height } = windowSize()
    const limit = mesh() ? 192 : 640
    const scale = Math.max(1, (Math.max(width, height) * pixelRatio()) / limit)
    return {
      width: width / scale,
      height: height / scale,
      transformOrigin: 'left top',
      transform: [{ scale }],
    }
  })
  const paused = computed(
    () =>
      !dynamic() ||
      reduceMotion() ||
      lifecycle() === 'background' ||
      ((p.wallFps !== undefined || lyricOptions().freeze) && !playing()),
  )
  effect(() => {
    if (paused()) return
    const fps = p.wallFps ?? lyricOptions().fps
    let frame = 0,
      last = performance.now(),
      due = last
    function tick() {
      const now = performance.now()
      if (now >= due) {
        phase.update((t) => t + Math.min(0.12, (now - last) / 1000))
        last = now
        if (fps) due = Math.max(now, due + 1000 / fps)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })
  const listen = computed(() => background() === 'flow' && playing() && !paused() && lyricOptions().bass)
  const pulse = linkedSignal(() => {
    listen()
    return 0
  })
  effect(() => {
    if (!listen()) return
    let live = true,
      timer: number | undefined,
      strength = 0
    async function sample() {
      if (!live) return
      const energy = await bassEnergy().catch(() => 0)
      if (!live) return
      strength += (energy - strength) * (energy > strength ? 0.45 : 0.14)
      pulse.set(0.1 + 0.24 * strength)
      timer = setTimeout(sample, 33)
    }
    void subscribe(true).then(sample)
    return () => {
      live = false
      clearTimeout(timer)
      void subscribe(false)
    }
  })
  // A style change starts a new graph. A new cover retains the last
  // decoded scene until the replacement finishes its 500 ms transition.
  const current = computed(() => (p.full ? coverUrl(artwork(1600), 1600) : coverSource()))
  type Layer = {
    url: string
    shown: ReturnType<typeof signal<boolean>>
    started: number
    info: ReturnType<typeof signal<Awaited<ReturnType<typeof readPalette>> | null>>
  }
  const layers = signal<Layer[]>([])
  let timer: number | undefined,
    frame = 0
  let live = true
  cleanup(() => {
    live = false
    clearTimeout(timer)
    cancelAnimationFrame(frame)
  })
  effect(() => {
    const url = current()
    let active = true
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    queueMicrotask(() => {
      if (!active || !live) return
      const last = layers()
        .filter((x, i) => x.shown() && (!i || performance.now() - x.started >= 250))
        .at(-1)
      if (last?.url === url) {
        layers.set([last])
        return
      }
      const incoming: Layer = {
        url,
        shown: signal(!last),
        started: 0,
        info: signal<Awaited<ReturnType<typeof readPalette>> | null>(null),
      }
      layers.set(last ? [last, incoming] : [incoming])
    })
    return () => {
      active = false
    }
  })
  function render(layer: ReturnType<typeof layers>[number]) {
    const url = layer.url
    const points = mesh() ? meshPoints(url) : null
    function valid() {
      return live && layers().at(-1) === layer && current() === url
    }
    let pending = false
    function ready() {
      if (pending || !valid()) return
      pending = true
      void readPalette(url)
        .catch(() => null)
        .then((info) => {
          if (!valid()) return
          layer.info.set(info)
          if (layer.shown()) return
          frame = requestAnimationFrame(() => {
            if (!valid()) return
            layer.started = performance.now()
            layer.shown.set(true)
            timer = setTimeout(
              () => {
                if (valid()) layers.set([layer])
              },
              reduceMotion() ? 0 : 500,
            )
          })
        })
    }
    const aspect = () => layer.info()?.aspect ?? 1
    const inset = () =>
      lyricStyle().autoTrim ? [layer.info()?.insetX ?? 0, layer.info()?.insetY ?? 0] : [0, 0]
    function failed() {
      if (valid()) layers.set([])
    }
    return (
      <View
        class="absolute inset-0"
        style={{
          opacity: layer.shown() ? 1 : 0,
          transitionProperty: 'opacity',
          transitionDuration: reduceMotion() ? 0 : 500,
          transitionTimingFunction: 'cubic-bezier(.37,0,.63,1)',
        }}
      >
        {background() !== 'solid' && (
          <View class="absolute" style={surface()}>
            <ShaderEffect
              class="absolute inset-0"
              source={mesh() ? meshShader : soft() ? softShader : landscape}
              paused
              uniforms={
                mesh()
                  ? {
                      ...points,
                      phase: dynamic() ? phase() * 4 : 0,
                      pulse: pulse(),
                      brightness: dynamic() ? 1 : 0.5,
                    }
                  : soft()
                    ? { albumAspect: aspect() }
                    : { mode: scenes.indexOf(background()), phase: phase() }
              }
            >
              <View
                class="absolute"
                style={{
                  width: side(),
                  height: side(),
                  transformOrigin: 'left top',
                  transform: [{ scaleX: surface().width / side() }, { scaleY: surface().height / side() }],
                }}
              >
                {mesh() || soft() ? (
                  <CoverPass index={8} resolution={resolution()} url={url} ready={ready} failed={failed} />
                ) : (
                  <Image
                    class="absolute inset-0"
                    fadeDuration={0}
                    src={url}
                    onLoad={ready}
                    onError={failed}
                    style={{ objectFit: 'fill' }}
                  />
                )}
              </View>
            </ShaderEffect>
          </View>
        )}
        {p.full && (
          <ShaderEffect
            testID="playback-wall"
            paused
            class="absolute"
            style={{ left: 0, top: 0, width: '60%', height: '100%' }}
            source={fullAlbum}
            uniforms={{ aspect: aspect(), inset: inset() }}
          >
            <Image
              testID="playback-wall-image"
              class="absolute inset-0"
              style={{ objectFit: 'fill' }}
              src={url}
              onLoad={ready}
              onError={failed}
              fadeDuration={0}
            />
          </ShaderEffect>
        )}
      </View>
    )
  }
  return (
    <>
      {layers().map((layer) =>
        background() === 'solid' ? (
          render(layer)
        ) : (
          <ShaderEffect class="absolute inset-0" paused source={finishScene}>
            {render(layer)}
          </ShaderEffect>
        ),
      )}
    </>
  )
}
export function PlaybackBackground(p: { wallFps?: number; full: boolean; media: PlaybackMedia }) {
  const portraitReady = linkedSignal(() => {
    skin()
    return false
  })
  const styleKey = computed(() => [background()])
  const scene = () => skin() !== 'ktv' && (skin() !== 'portrait' || !portraitReady())
  const blur = () => background() !== 'solid' && !shadersAvailable()
  return (
    <>
      {skin() === 'ktv' && <KtvBackdrop media={p.media} />}
      {scene() && (background() !== 'solid' || p.full) && (
        <View testID={dynamic() ? 'motion-background' : 'static-background'} class="absolute inset-0">
          {shadersAvailable() &&
            !!artwork(800) &&
            styleKey().map(() => <MotionBackdrop full={p.full} wallFps={p.wallFps} />)}
        </View>
      )}
      {scene() && blur() && !!artwork(1600) && (
        <Image
          class="absolute inset-0"
          src={artwork(1600)}
          blurRadius={background() === 'soft' ? 16 : 48}
          style={{
            objectFit: 'cover',
            opacity: 0.5,
            transform: [{ scale: background() === 'soft' ? 1.16 : 1.5 }],
          }}
        />
      )}
      {skin() === 'portrait' && <PortraitBackdrop media={p.media} ready={portraitReady.set} />}
      {p.full && !shadersAvailable() && (
        <View class="absolute inset-0" style={{ maskImage: 'linear-gradient(90deg,#000 8%,#00000000 60%)' }}>
          <Cover
            id="playback-wall"
            size={windowSize().width * 0.6}
            height={windowSize().height}
            fixed={1600}
            url={artwork(1600)}
          />
          <View
            class="absolute inset-0"
            style={{
              backgroundImage: 'linear-gradient(180deg,#00000042,#00000000 18%,#00000000 69%,#0000008f)',
            }}
          />
        </View>
      )}
      {skin() === 'photoWall' && <PhotoWall wallpaper={!!p.media.wallpaper} />}
    </>
  )
}
