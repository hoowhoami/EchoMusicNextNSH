import { mount, View, signal, keymap } from 'nsh'
import { Window } from 'nsh/desktop'
import { lines, position } from '../src/music'
import { skin, skins, type Skin } from '../src/shell/coverStyle'
import { wallDefaults, wallStyle } from '../src/shell/surfaceSettings'
import { WallpaperScene } from '../src/shell/Wallpaper'
import { Button } from '../src/ui/controls'
wallStyle.set({ ...wallDefaults, follow: 0, palette: 2, opaque: 1, dust: 30 })
lines.set(
  [
    '远山浮起一层雾',
    '窗前的光慢慢亮了',
    '在风中听见回声',
    '星河与晚风',
    '天边露出一抹蓝',
    '光影落在纸上',
    '沿着河畔继续走',
    '黎明悄然到来',
  ].map((text, i) => ({ text, time: 4 * i, duration: 4 })),
)
position.set(12.5)
function Fixture() {
  const tools = signal(true)
  keymap.bind('t', () => tools.set(!tools()))
  return (
    <View class="flex-1">
      <WallpaperScene fps={60} />
      {tools() && (
        <View class="absolute top-0 flex-row">
          {(Object.keys(skins) as Skin[]).map((k) => (
            <Button
              id={'switch-' + k}
              label={k}
              press={() => {
                skin.set(k)
                wallStyle.set({ ...wallStyle(), follow: 1 })
              }}
            />
          ))}
        </View>
      )}
    </View>
  )
}
mount(() => (
  <Window id="main" frame="none" defaultSize={{ width: 1200, height: 800 }}>
    {Fixture}
  </Window>
))
