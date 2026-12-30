import { mount, signal, untracked, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { Sidebar } from '../src/shell/Sidebar'
import { account } from '../src/music'
import { layout } from '../src/state'
import { coverRequest, CoverPicture } from '../src/ui/coverSource'
import { Label, Button } from '../src/ui/controls'
import { applyControlTheme } from '../src/ui/theme'

applyControlTheme()
account.set({ id: 'fixture', nickname: '离屏账号', avatar_url: '' })
layout.groups.set(['owned'])
function Fixture() {
  const size = signal(46),
    name = signal('a'),
    active = signal(true)
  const request = coverRequest(() => 'https://example.invalid/{size}/' + name() + '.jpg', size, size, active)
  const first = untracked(request.image)!
  return (
    <View class="flex-1 flex-row">
      <Sidebar />
      <View class="flex-1 gap-1">
        <Label text={request.src() || '已释放'} />
        <Label text={request.loaded() ? '就绪' : '未就绪'} />
        <View class="h-12 w-12">
          <CoverPicture request={request} id="probe" />
        </View>
        <Button label="放大" press={() => size.set(430)} />
        <Button label="缩小" press={() => size.set(46)} />
        <Button label="显隐" press={() => active.update((v) => !v)} />
        <Button label="换图" press={() => name.update((v) => (v === 'a' ? 'b' : 'a'))} />
        <Button label="首图迟到" press={() => request.complete(first, true)} />
        <Button label="加载完成" press={() => request.complete(request.image()!, true)} />
      </View>
    </View>
  )
}
mount(() => (
  <Window id="fixture" title="封面资源">
    {Fixture}
  </Window>
))
