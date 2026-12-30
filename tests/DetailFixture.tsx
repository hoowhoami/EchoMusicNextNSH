import { mount, signal, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { CoverPreviewButton } from '../src/ui/ImagePreview'
import { applyControlTheme } from '../src/ui/theme'

applyControlTheme()
const round = signal(false)
// NSH's headless runner never finishes image loads. Mount the same action
// that DetailArtwork creates after the thumbnail has loaded.
mount(() => (
  <Window id="fixture" title="详情测试">
    {() => (
      <View>
        <View style={{ width: 150, height: 150 }}>
          <CoverPreviewButton
            round={round()}
            title={round() ? '歌手头像' : '专辑封面'}
            size={150}
            source="https://example.invalid/{size}/cover.png"
          />
        </View>
        <View class="h-10 w-10" testID="switch-round" onPress={() => round.set(true)} />
      </View>
    )}
  </Window>
))
