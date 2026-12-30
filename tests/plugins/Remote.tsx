import { mount, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { PluginStore } from 'noxus-native'
import { CastOutputs } from '../../src/plugins/Providers'
import {
  outputs,
  connection,
  remoteLoad,
  remoteCommand,
  outputEvent,
  publishDevices,
} from '../../src/plugins/remote'
import { Label, Button } from '../../src/ui/controls'
import { applyControlTheme } from '../../src/ui/theme'
const track = {
  id: 1,
  key: 'test',
  artist: '',
  title: 'Test',
  cover: '',
  album: '',
  albumId: 0,
  artistId: 0,
  duration: 120,
  hash: '',
}
applyControlTheme()
function publish(direct: boolean, maxQuality: 0 | 1 = 1) {
  publishDevices({
    token: 'test-provider',
    name: '测试投放',
    direct: true,
    devices: [
      {
        id: '1',
        title: '客厅',
        address: '192.168.2.6',
        detail: direct ? '公网直链' : '局域网中转',
        maxQuality,
        direct,
      },
    ],
  })
}
publish(true)
async function feedback() {
  const [data] = await PluginStore.helper('test-provider', 'poll', '')
  if (data) outputEvent('test-provider', JSON.parse(data))
}
mount(() => (
  <Window id="main" title="投放模拟" defaultSize={{ width: 800, height: 600 }}>
    <View class="gap-2 p-4">
      <CastOutputs />
      <Label text={connection() ? '已连接' : '未连接'} />
      <Button label="反馈连接" press={() => void feedback()} />
      <Button label="降低音质" press={() => publish(true, 0)} />
      <Button label="切换中转" press={() => publish(false)} />
      <Button label="播放测试曲目" press={() => void remoteLoad(track, 0, 'flac')} />
      <Button label="定位播放进度" press={() => void remoteLoad(track, 12, 'flac')} />
      <Button label="暂停设备" press={() => void remoteCommand('pause')} />
      <Button label="撤销设备" press={() => publishDevices({ ...outputs()[0], devices: [] })} />
    </View>
  </Window>
))
