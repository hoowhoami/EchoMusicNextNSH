import { watchGuests } from './src/plugins/Guest'
import { mount, View, effect } from 'nsh'
import { Window } from 'nsh/desktop'
import { OfflineFixture } from 'noxus-native'
import { PluginManagement } from './src/plugins/Management'
import { bootPlugins } from './src/plugins/runtime'
import { applyControlTheme, palette } from './src/ui/theme'
import { song } from './src/music'
import { message } from './src/state'
import { Label } from './src/ui/controls'

// Exercise the production management page with a fixture track and a disposable test root.
OfflineFixture.reads()
applyControlTheme()
song.set({
  id: 1,
  title: '测试曲目',
  artist: '测试歌手',
  key: 'fixture',
  duration: 60,
  hash: '',
  cover: '',
  album: '',
  albumId: 0,
  artistId: 0,
})
mount(() => {
  effect(watchGuests)
  return (
    <Window id="main" title="Noxus" defaultSize={{ width: 920, height: 620 }}>
      <View class="flex-1" style={{ backgroundColor: palette().base }}>
        <PluginManagement />
        {!!message() && <Label text={message()} />}
      </View>
    </Window>
  )
})
void bootPlugins()
