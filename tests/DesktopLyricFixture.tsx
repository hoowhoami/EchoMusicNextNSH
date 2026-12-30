import { mount, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { lines, position, playing } from '../src/music'
import { changeFloating, floatingStyle } from '../src/shell/coverStyle'
import { LyricsStrip } from '../src/shell/DesktopLyrics'
import { Button } from '../src/ui/controls'
const mixed = '星河 Next12 字形 أهلاً אב'
lines.set([
  {
    time: 0,
    duration: 4,
    text: mixed,
    words: [
      { text: '星河 ', time: 0, duration: 1 },
      { text: mixed.slice(3), time: 1, duration: 3 },
    ],
    translation: '混合排版',
    romanization: 'xing he',
  },
  { time: 4, text: '第二行', duration: 3 },
  { time: 7, text: '第三行' },
])
position.set(1.3)
function Fixture() {
  return (
    <View class="flex-1" style={{ backgroundColor: '#d4e3ef' }}>
      <View class="flex-1">
        <LyricsStrip />
      </View>
      <View class="flex-row h-10">
        <Button
          id="toggle"
          label="切换"
          press={() => changeFloating({ vertical: !floatingStyle().vertical })}
        />
        <Button
          id="shadow"
          label="阴影"
          press={() => changeFloating({ shadow: (floatingStyle().shadow + 1) % 4 })}
        />
        <Button id="unlock" label="解锁" press={() => changeFloating({ locked: false })} />
        <Button
          id="advance"
          label="换句"
          press={() => {
            position.set(4)
            playing.set(true)
          }}
        />
        <Button id="pause" label="暂停时钟" press={() => playing.set(false)} />
      </View>
    </View>
  )
}
mount(() => (
  <Window id="main" title="歌词排版" frame="none" defaultSize={{ width: 720, height: 240 }}>
    {Fixture}
  </Window>
))
