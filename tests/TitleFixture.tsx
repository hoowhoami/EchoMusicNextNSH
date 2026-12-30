import { mount, signal, View, setFontScale } from 'nsh'
import { Window } from 'nsh/desktop'
import { DetailTabs } from '../src/ui/DetailTabs'
import { DetailTitle } from '../src/ui/DetailTitle'
import { applyControlTheme, palette, setScheme } from '../src/ui/theme'
import { Button } from '../src/ui/controls'
applyControlTheme()
setScheme('light')
function Fixture() {
  const count = signal<number | undefined>(undefined),
    tab = signal('歌曲')
  const labels = ['歌曲', '专辑', '评论', 'MV', '歌单']
  return (
    <View class="flex-1 p-6 gap-4" style={{ backgroundColor: palette().base }}>
      <DetailTitle id="short" text="私人 FM" type="FM" progress={0} />
      <DetailTitle
        id="long"
        text={'来自朋友的推荐 · 测试长歌单标题 '.repeat(5)}
        type="PLAYLIST"
        progress={0}
      />
      <DetailTabs
        id="tabs"
        labels={labels}
        value={tab()}
        change={(v) => tab.set(v)}
        counts={{ 歌曲: count(), 专辑: 0, 评论: 8888, MV: 123456, 歌单: 42 }}
      />
      <View class="flex-row gap-3">
        <Button id="load" label="加载数量" press={() => count.set(16)} />
        <Button id="dark" label="深色" press={() => setScheme('dark')} />
        <Button id="scale" label="放大" press={() => setFontScale(1.25)} />
      </View>
    </View>
  )
}
mount(() => (
  <Window id="main" title="页头检查" defaultSize={{ width: 660, height: 280 }} titleBar={{ style: 'hidden' }}>
    {Fixture}
  </Window>
))
