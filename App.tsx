import {ResumeCard} from './src/shell/ResumeCard'
import {finishLogs} from './src/shell/diagnostics'
import {WallpaperWindows,wallpapersReady} from './src/shell/Wallpaper'
import { AddToDialog } from './src/playlists/AddToDialog'
import {nativeSurfaces} from './src/shell/menuLyrics'
import { windowBehaviorEvents } from './src/shell/windowBehavior'
import { watchGuests } from './src/plugins/Guest'
import { LyricDialogs } from './src/shell/LyricSource'
import { DesktopWindow } from './src/shell/DesktopLyrics'
import { listenForPlugins, dropPackages } from './src/plugins/open'
import { bootPlugins, shutdownPlugins, restartPluginSessions } from './src/plugins/runtime'
import { subscribers, analyze } from './src/plugins/spectrum'
import { lifecycle, untracked } from 'nsh'
import { AccountDialogs } from './src/account/AccountDialogs'
import { sheet } from './src/account/sessions'
import { Login } from './src/account/Login'
import { verificationQueue, VerificationDialog } from './src/account/Verification'
import { ThemeBackground } from './src/shell/ThemeCenter'
import { Lyrics } from './src/shell/Lyrics'
import { CoverActivity } from './src/ui/coverSource'
import { startup } from './src/shell/startup'
import { StartupPage } from './src/shell/StartupPage'
import { UserAgreement } from './src/shell/UserAgreement'
import { account, tick, checkpoint, playing, deadline, loop, position, speed } from './src/music'
import { mount, View, cleanup, effect, computed } from 'nsh'
import { preferenceKeys } from './src/shell/shortcuts'
import { Preferences } from './src/shell/Preferences'
import { Application, Window, currentWindow,type WindowPlacement } from 'nsh/desktop'
import { Sidebar } from './src/shell/Sidebar'
import { TitleBar, toggleMini } from './src/shell/TitleBar'
import { PlayerBar } from './src/shell/PlayerBar'
import { Pages } from './src/shell/Pages'
import { Label } from './src/ui/controls'
import { externalProfile,applyControlTheme, metrics as m, palette as c } from './src/ui/theme'
import {
  loginMode,
  playbackPage,
  agreementAccepted, rememberWindow, read, save,
  current,
  message,
  updateViewport,
  navigationOpen,
} from './src/state'
applyControlTheme()

function App() {
  effect(watchGuests)
  effect(() => {
    if (!playing() && !deadline()) return
    const timer = setInterval(tick, playing() ? 250 : 1000)
    return () => clearInterval(timer)
  })
  // Ask the engine for a fresh clock at B. A stalled clock waits for the
  // regular transport tick instead of repeatedly seeking on a timer.
  effect(() => {
    if (!playing() || !loop().enabled) return
    const delay = (loop().b - position() * 1000) / speed()
    if (delay > 250) return
    const timer = setTimeout(tick, Math.max(1, Math.ceil(delay)))
    return () => clearTimeout(timer)
  })
  const boot = startup()
  effect(()=>{
    if(!boot.presented())return
    let alive=true
    queueMicrotask(()=>{if(alive)wallpapersReady.set(true)})
    return ()=>{alive=false;wallpapersReady.set(false)}
  })
  const pluginAccount = computed(() => account()?.id)
  effect(() => {
    pluginAccount()
    untracked(restartPluginSessions)
  })
  effect(() => {
    if (!boot.presented() || !agreementAccepted()) return
    untracked(() => void bootPlugins())
    return listenForPlugins()
  })
  effect(() => {
    analyze(subscribers() > 0 && playing() && lifecycle() !== 'background')
    return () => analyze(false)
  })
  const agreement = () => boot.presented() && current().key === 'home' && !agreementAccepted()
  const prompt = verificationQueue()
  // Only mount a new dialog for a new event. Retries update the same input.
  const verificationId = computed(() => prompt()?.id ?? '')
  const authOpen = () => !!sheet() || !!loginMode() || !!verificationId()
  const blocked = () => !boot.presented() || agreement() || authOpen()
  cleanup(boot.stop)
  cleanup(
    Application.on('quit', () => {
      const entered = boot.entered()
      boot.stop()
      return Promise.all([finishLogs(),shutdownPlugins(), entered ? checkpoint() : Promise.resolve()]).then(() => {})
    }),
  )
  windowBehaviorEvents(boot.entered,nativeSurfaces(boot.entered,toggleMini))
  const win=currentWindow()
  let restored=false
  effect(()=>{
    if(!boot.entered()) return
    if(!restored && rememberWindow()) void read<WindowPlacement|null>('main-window',null).then(bounds=>{
      if(bounds?.bounds?.size?.width && rememberWindow())win.setPlacement(bounds)
    })
    restored=true
  })
  effect(() => {
    if (boot.entered() && agreementAccepted() && !authOpen()) return preferenceKeys(toggleMini)
  })
  effect(()=>{
    if(!boot.entered()||!rememberWindow()) return
    const placement=win.state()?.placement
    if(!placement)return
    const timer=setTimeout(()=>save('main-window',placement),320)
    return ()=>clearTimeout(timer)
  })
  boot.start()
  return (
    <View
      class="flex-1 flex-row"
      onFileDrop={e => { if (!blocked()) dropPackages(e.uris) }}
      style={{ backgroundColor: c().base, opacity:(externalProfile()?.opacity??100)/100 }}
      onLayout={(e) => updateViewport(e.bounds.size.width)}
    >
      {boot.entered() && <ThemeBackground/>}
      {boot.entered() && (
        <CoverActivity.Provider value={() => !playbackPage() && !loginMode()}>
          <View
            class="flex-1 flex-row"
            accessibilityElementsHidden={blocked() || !!playbackPage()}
            style={{ pointerEvents: blocked() || playbackPage() ? 'none' : 'auto' }}
          >
            <Sidebar />
            <View
              testID="workspace"
              class="flex-1 min-w-0 gap-2"
              accessibilityElementsHidden={navigationOpen()}
              style={{ pointerEvents: navigationOpen() ? 'none' : 'auto' }}
            >
              <View class="flex-1 min-h-0">
                <TitleBar />
                <ResumeCard/>
                <Pages onReady={() => boot.presented.set(true)} />
              </View>
              {playbackPage() ? <View style={{ height: m.player + 6 }} /> : <PlayerBar />}
            </View>
          </View>
        </CoverActivity.Provider>
      )}
      {!boot.presented() && <StartupPage startup={boot} />}
      {agreement() && <UserAgreement />}
      {!!playbackPage() && <Lyrics />}
      {boot.entered() && <LyricDialogs />}
      {boot.entered() && <Preferences/>}
      <AddToDialog />
      <AccountDialogs />
      {loginMode() === 'normal' && <Login />}
      {loginMode() === 'confirm' && <Login confirm />}
      {!!verificationId() && <VerificationDialog prompt={prompt} />}
      {!blocked() && !playbackPage() && !!message() && (
        <View class="absolute bottom-30 left-0 right-0 items-center" style={{ pointerEvents: 'none' }}>
          <View
            class="p-3"
            style={{
              backgroundColor: c().panel,
              borderRadius: m.card,
              boxShadow: '0 4px 16px rgba(0,0,0,.15)',
            }}
          >
            <Label text={message()} />
          </View>
        </View>
      )}
    </View>
  )
}
mount(() => (
  <>
    <Window
      id="main"
      transparent={(externalProfile()?.opacity??100)<100||!!externalProfile()?.frost}
      backdrop={externalProfile()?.frost?'window':'none'}
      closeOnPress={false}
      title="Noxus"
      defaultSize={m.window}
      minSize={m.minimum}
      resizable
      minimizable
      titleBar={{ style: 'hidden' }}
    >
      {App}
    </Window>
    <DesktopWindow />
    <WallpaperWindows />
  </>
))
