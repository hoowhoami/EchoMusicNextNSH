import { lifecycle, computed, signal, View, windowSize, platform, reduceMotion, effect } from 'nsh'
import { displays, Window, type Display } from 'nsh/desktop'
import { AppData, SystemShell } from 'noxus-native'
import { playing } from '../music'
import { agreementAccepted, toast } from '../state'
import { changeWall, wallBackend, wallAvailable, wallStyle, effectiveFps } from './surfaceSettings'
import { artworkPalette } from './artworkPalette'
import { WallpaperLyrics, WallpaperPlayback } from './Lyrics'

export const wallpapersReady = signal(false)
export const wallInks = ['#ffffff', '#ffe2bc', '#c2eaff', '#d4ffd9']
export function dustParticle(i: number, w: number, h: number, seconds: number) {
  const size = 2 + (i % 4)
  return {
    width: size,
    height: size,
    borderRadius: size / 2,
    opacity: 0.1 + (i % 7) * 0.035,
    left: ((i * 0.618034) % 1) * w,
    top: h - ((i * 0.381966 * h + seconds * (5 + (i % 15))) % Math.max(1, h)),
  }
}
function Dust(p: { color: string; fps: number }) {
  const elapsed = signal(0)
  effect(() => {
    if (!playing() || lifecycle() === 'background') return
    let frame = 0,
      last = performance.now()
    const interval = p.fps ? 1000 / p.fps : 0
    let due = last
    function tick() {
      const now = performance.now()
      if (now >= due) {
        elapsed.update((t) => t + Math.min(0.12, (now - last) / 1000))
        last = now
        due = Math.max(now, due + interval)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })
  const ids = computed(() => Array.from({ length: wallStyle().dust }, (_, i) => i))
  return (
    <View class="absolute inset-0 overflow-hidden">
      {ids().map((i) => (
        <View
          class="absolute"
          testID={'wall-particle-' + i}
          style={{
            ...dustParticle(i, windowSize().width, windowSize().height, elapsed()),
            backgroundColor: p.color,
          }}
        />
      ))}
    </View>
  )
}
export function WallpaperScene(p: { fps: number }) {
  const ink = () => wallInks[wallStyle().palette]
  return (
    <View
      testID="wallpaper"
      class="flex-1 overflow-hidden"
      style={{
        pointerEvents: 'none',
        backgroundColor:
          wallStyle().follow || wallStyle().opaque ? artworkPalette().background : 'transparent',
      }}
    >
      {wallStyle().follow ? (
        <WallpaperPlayback fps={p.fps} />
      ) : (
        <>
          <View
            testID="wallpaper-dim"
            class="absolute inset-0"
            style={{ backgroundColor: '#000000', opacity: wallStyle().dim / 100 }}
          />
          {!reduceMotion() && wallStyle().dust > 0 && <Dust color={ink()} fps={p.fps} />}
          <WallpaperLyrics color={ink()} fps={p.fps} />
        </>
      )}
    </View>
  )
}
function Wallpaper(p: { screen: Display }) {
  const id = p.screen.id
  const config = () => wallStyle().displays[id]
  const title = '动态歌词壁纸 · ' + id
  const fps = computed(() => effectiveFps(config()?.fps ?? 60, p.screen.refreshRate))
  function content() {
    const covered=signal(false)
    // The platform fits regular windows to the work area. Place the passive
    // wallpaper in full display coordinates once its native window exists.
    effect(() => {
      const { origin, size } = p.screen.bounds
      windowSize()
      if (AppData.isolatedHost()) return
      let active=true, timer=0, failures=0, mounted=false
      async function place() {
        if (!active) return
        if (platform.os==='macos') {
          SystemShell.mountWall(title,origin.x,origin.y,size.width,size.height)
          return
        }
        const result=await SystemShell.placeWall(title,mounted).catch(()=>0)
        if(!active)return
        covered.set(result===2)
        if(result){mounted=true;failures=0}
        else if(++failures>=4){
          changeWall({enabled:false})
          toast('无法挂载动态歌词壁纸，请检查桌面环境后重试')
          return
        }
        if(!result||platform.os==='windows')timer=setTimeout(place,result?1000:failures*200)
      }
      const frame=requestAnimationFrame(()=>void place())
      return ()=>{active=false;cancelAnimationFrame(frame);clearTimeout(timer)}
    })
    return <View class="flex-1">{!covered()&&<WallpaperScene fps={fps()} />}</View>
  }
  return (
    <Window
      id={'wallpaper-' + id}
      title={title}
      open={config()?.enabled !== false && (playing() || !wallStyle().hidePaused)}
      display={id}
      defaultPosition={p.screen.bounds.origin}
      defaultSize={p.screen.bounds.size}
      frame="none"
      workspaces="all"
      level="desktopIcon"
      focusable={false}
      activate={false}
      resizable={false}
      movable={false}
      taskbar={false}
      shadow={false}
      transparent
      pointerEvents="none"
    >
      {content}
    </Window>
  )
}
export function WallpaperWindows() {
  effect(()=>{
    if(platform.os!=='linux'||!wallpapersReady())return
    if(AppData.isolatedHost()){wallBackend.set(1);return}
    let active=true
    void SystemShell.wallpaperBackend().catch(()=>0).then(value=>{
      if(active)wallBackend.set(value||-1)
    })
    return ()=>{active=false}
  })
  return (
    <>
      {wallAvailable() &&
        wallpapersReady() &&
        agreementAccepted() &&
        wallStyle().enabled &&
        displays().map((screen) => <Wallpaper screen={screen} />)}
    </>
  )
}
