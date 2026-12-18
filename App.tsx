import { initMusic, tick, checkpoint, playing, deadline } from './src/music'
import { mount, View, cleanup, effect } from 'nsh'
import { Application, Window } from 'nsh/desktop'
import { Sidebar } from './src/shell/Sidebar'
import { TitleBar } from './src/shell/TitleBar'
import { PlayerBar } from './src/shell/PlayerBar'
import { Pages } from './src/shell/Pages'
import { Label } from './src/ui/controls'
import { applyControlTheme, metrics as m, palette as c } from './src/ui/theme'
import { ready, restore, message } from './src/state'
applyControlTheme()

function App() {
  effect(() => {
    if (!playing() && !deadline()) return
    const timer = setInterval(tick, playing() ? 250 : 1000)
    return () => clearInterval(timer)
  })
  cleanup(Application.on('quit', () => (ready() ? checkpoint() : Promise.resolve())))
  Promise.all([restore(), initMusic()]).finally(() => ready.set(true))
  return (
    <View class="flex-1 flex-row" style={{ backgroundColor: c().base }}>
      <Sidebar />
      <View testID="workspace" class="flex-1 gap-2">
        <View class="flex-1 min-h-0">
          <TitleBar />
          {ready() && <Pages />}
        </View>
        <PlayerBar />
      </View>
      {!!message() && (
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
  <Window id="main" title="Noxus" defaultSize={m.window} minSize={m.minimum} titleBar={{ style: 'hidden' }}>
    {App}
  </Window>
))
