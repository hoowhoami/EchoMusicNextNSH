import { signal, cleanup, effect, computed, Image, View, Shader, shadersAvailable, reduceMotion } from 'nsh'
import { PluginStore } from 'noxus-native'
import type { Installation } from './policy'
import type { Theme, Sprite } from './echomod'
import { defaultProfile, profiles, type Profile } from '../ui/theme'
import { action, text } from './Forms'
const flow = `
struct Uniforms { speed:f32 }
fn shade(uv:vec2f)->vec4f{
 var p=(2.*uv-vec2f(1.))*nsh.size*1.5/max(nsh.size.x,nsh.size.y);
 let t=(1.-cos(nsh.time*uniforms.speed*.174532925+1.570796327))*1.26;
 for(var i=1;i<10;i++){
 let n=f32(i);let old=p;
 p.x=old.x+1.+.6/n*sin(n*(old.y+.3)+t);
 p.y=old.y-1.4+.6/n*sin(n*old.x+t+(n+10.)*.3);
 }
 return vec4f(clamp(vec3f(sin(p.x*3.)*.5+.5,sin(p.y*2.)*.5+.5,sin(p.x+p.y)),vec3f(0.),vec3f(1.)),1.);
}`
const ribbon = `
struct Uniforms { speed:f32 }
fn shade(uv:vec2f)->vec4f{
 var p=(uv-vec2f(.5))*nsh.size*10./min(nsh.size.x,nsh.size.y);
 let a=4.4*sin(nsh.time*uniforms.speed*.20943951);
 let drift=vec2f(cos(a),sin(a));
 var d=0.;
 for(var i=0;i<6;i++){
 let old=p; d+=.01+length(old);
 let wave=cos(d)+f32(i)*2.6179938316;
 p=old+drift+vec2f(cos(wave+old.y),-sin(wave+old.x));
 }
 let r=pow(sin(d*.1)*.5+.5,128.);
 return vec4f(r,pow(max(r-.75,0.)*4.,2.),pow(max(r-.875,0.)*8.,4.),1.);
}`
export type Config = Profile & {
  enabled: boolean
  speed: number
  opacity: number
  frost: boolean
  floatingFrost: boolean
}
function validSprite(v: Sprite) {
  return (
    v &&
    ['rotate', 'translate', 'skew', 'static'].includes(v.mode) &&
    Array.isArray(v.crop) &&
    v.crop.length === 4 &&
    v.crop[2] > 0 &&
    v.crop[3] > 0 &&
    Array.isArray(v.pivot) &&
    v.pivot.length === 2 &&
    Array.isArray(v.travel) &&
    v.travel.length === 2 &&
    [v.x, v.y, v.start, v.end, v.duration, ...v.crop, ...v.pivot, ...v.travel].every(
      (x) => Number.isFinite(x) && Math.abs(x) <= 500000,
    ) &&
    v.duration >= 0
  )
}
function valid(t: Theme) {
  const path = (k: string) => text(k) && /^assets\/[\w./-]+$/.test(k) && !k.includes('..')
  const s = t.scene
  return (
    t &&
    action(t.id) &&
    text(t.title) &&
    text(t.description) &&
    (!t.accent || /^#[\da-f]{6}$/i.test(t.accent)) &&
    (!t.preview || path(t.preview)) &&
    (!t.background || path(t.background)) &&
    (!s ||
      ('effect' in s
        ? ['flow', 'ribbon'].includes(s.effect)
        : 'particle' in s
          ? path(s.particle)
          : path(s.atlas) &&
            Array.isArray(s.layers) &&
            s.layers.length <= 48 &&
            s.layers.every(validSprite) &&
            s.width > 0 &&
            s.height > 0 &&
            s.width <= 8192 &&
            s.height <= 8192))
  )
}
export function themeContributions(item: Installation, themes: Theme[] | undefined, token: string) {
  if (themes === undefined) return []
  if (
    !item.requires.includes('themes') ||
    !Array.isArray(themes) ||
    themes.length > 16 ||
    !themes.every(valid) ||
    new Set(themes.map((t) => t.id)).size !== themes.length
  )
    throw Error('主题声明无效')
  return themes.map((t) => {
    const key = item.id + '/' + t.id
    const init = (): Config => ({
      ...(t.material === 'liquidGlass' ? profiles().echo : defaultProfile()),
      enabled: true,
      speed: 1,
      opacity: 100,
      frost: false,
      floatingFrost: false,
      ...(t.material === 'liquidGlass'
        ? {}
        : {
            mode: t.dark ? 'dark' : 'light',
            shade: Number.isFinite(t.shade) ? Math.min(100, Math.max(0, t.shade!)) : 0,
            accent: t.accent ?? '#0071e3',
          }),
    })
    const config = signal(init())
    function restore(raw: string) {
      const v = JSON.parse(raw),
        base = init()
      if (!v || typeof v !== 'object') return
      for (const key of ['enabled', 'frost', 'floatingFrost', 'atmosphere'] as const)
        if (typeof v[key] === 'boolean') base[key] = v[key]
      for (const key of ['shade', 'player', 'speed', 'opacity'] as const) {
        if (!Number.isFinite(v[key])) continue
        base[key] =
          key === 'speed'
            ? Math.min(2, Math.max(0.5, v[key]))
            : Math.min(100, Math.max(key === 'opacity' ? 35 : 0, v[key]))
      }
      if (['dark', 'light', 'system', 'inherit', 'default'].includes(v.mode)) base.mode = v.mode
      if (typeof v.accent === 'string' && /^#[0-9a-f]{6}$/i.test(v.accent)) base.accent = v.accent
      config.set(base)
    }
    let revision = 0,
      writes = Promise.resolve()
    const dataKey = 'theme.' + t.id
    void PluginStore.dataRead(item.owner, dataKey)
      .then((raw) => {
        if (raw && !revision) restore(raw)
      })
      .catch(() => {})
    function patch(next: Partial<Config>) {
      revision++
      config.set({ ...config(), ...next })
      const raw = JSON.stringify(config())
      writes = writes.then(() => PluginStore.dataWrite(item.owner, dataKey, raw)).catch(() => {})
    }
    function Picture(p: { src: string }) {
      const src = signal('')
      let alive = true
      cleanup(() => {
        alive = false
      })
      void PluginStore.asset(token, p.src)
        .then((v) => {
          if (alive) src.set(v)
        })
        .catch(() => {})
      return <>{!!src() && <Image class="absolute inset-0" style={{ objectFit: 'cover' }} src={src()} />}</>
    }
    const Preview = () =>
      t.preview ? (
        <Picture src={t.preview} />
      ) : (
        <View class="absolute inset-0 items-center justify-center" style={{ backgroundColor: '#748ca8' }}>
          <View
            class="w-32 h-12 rounded-full"
            style={{ backgroundColor: '#ffffff44', borderWidth: 1, borderColor: '#ffffff88' }}
          />
        </View>
      )
    function Background() {
      const scene = t.scene
      const speed = () => (config().enabled && !reduceMotion() ? config().speed : 0)
      const gpu = () => !!scene && 'effect' in scene && shadersAvailable()
      return (
        <View class="absolute inset-0 overflow-hidden">
          {!gpu() && !!(t.background || t.preview) && <Picture src={(t.background || t.preview)!} />}
          {scene &&
            ('effect' in scene ? (
              gpu() && (
                <Shader
                  source={scene.effect === 'flow' ? flow : ribbon}
                  uniforms={{ speed: speed() }}
                  paused={!speed()}
                  class="absolute inset-0"
                />
              )
            ) : (
              <Sprites scene={scene} token={token} speed={speed()} />
            ))}
          <View
            class="absolute inset-0"
            style={{
              backgroundColor: config().mode === 'dark' ? '#000000' : '#ffffff',
              opacity: config().shade / 100,
            }}
          />
        </View>
      )
    }
    return {
      key,
      owner: item.id,
      name: t.title,
      description: t.description,
      material: t.material,
      animated: !!t.scene,
      config,
      patch,
      init,
      Background,
      Preview,
    }
  })
}
export type Registered = ReturnType<typeof themeContributions>[number]
function Sprites(p: {
  scene: Exclude<NonNullable<Theme['scene']>, { effect: string }>
  token: string
  speed: number
}) {
  const src = signal(''),
    time = signal(0),
    size = signal({ width: 1, height: 1 })
  const s = p.scene
  let live = true
  cleanup(() => {
    live = false
  })
  void PluginStore.asset(p.token, 'atlas' in s ? s.atlas : s.particle)
    .then((data) => {
      if (live) src.set(data)
    })
    .catch(() => {})
  effect(() => {
    const speed = p.speed
    if (!speed || !src()) return
    let frame = 0,
      stamp = Date.now()
    function tick() {
      const now = Date.now()
      time.update((t) => t + (now - stamp) * speed)
      stamp = now
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })
  function leaf(i: number) {
    const age = () => (time() / 16000 + i / 8) % 1,
      w = 43 * (1.2 + (0.8 * i) / 7)
    return (
      <Image
        class="absolute"
        src={src()}
        style={{
          width: w,
          height: (w * 44) / 43,
          left:
            size().width * ((i * 0.137 + 0.08) % 1) -
            size().width * 0.25 * age() +
            22 * Math.sin(age() * Math.PI * 2 + i),
          top: -90 + ((size().height + 180) * age()) / 0.9375,
          opacity: Math.min(0.9, age() * 7.5, Math.max(0, (0.9375 - age()) * 8)),
          transform: [{ rotate: age() * (i % 2 ? 360 : -280) + 'deg' }],
        }}
      />
    )
  }
  function sprite(v: Sprite) {
    if (!('atlas' in s)) return null
    const [x, y, w, h] = v.crop
    const phase = computed(() => (v.duration ? (time() / (v.duration * (v.linear ? 1 : 2))) % 1 : 0))
    const progress = () => (v.linear ? phase() : 0.5 - 0.5 * Math.cos(phase() * Math.PI * 2))
    const angle = () => v.start + (v.end - v.start) * progress() + 'deg'
    return (
      <View
        class="absolute overflow-hidden"
        style={{
          width: w,
          height: h,
          left: v.x + (v.mode === 'translate' ? v.travel[0] * progress() : 0),
          top: v.y + (v.mode === 'translate' ? v.travel[1] * progress() : 0),
          transformOrigin: v.pivot[0] + 'px ' + v.pivot[1] + 'px',
          transform:
            v.mode === 'rotate' ? [{ rotate: angle() }] : v.mode === 'skew' ? [{ skewX: angle() }] : [],
        }}
      >
        <Image class="absolute" src={src()} style={{ left: -x, top: -y, width: s.width, height: s.height }} />
      </View>
    )
  }
  return (
    <View class="absolute inset-0 overflow-hidden" onLayout={(e) => size.set(e.bounds.size)}>
      {!!src() &&
        ('atlas' in s ? (
          <View
            class="absolute"
            style={{
              width: 1380,
              height: 780,
              left: (size().width - 1380) / 2,
              top: (size().height - 780) / 2,
              transform: [{ scale: Math.max(size().width / 1380, size().height / 780) }],
            }}
          >
            {s.layers.map(sprite)}
          </View>
        ) : (
          Array.from({ length: 8 }, (_, i) => leaf(i))
        ))}
    </View>
  )
}
