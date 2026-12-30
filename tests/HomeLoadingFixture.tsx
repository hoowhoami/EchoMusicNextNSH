import { mount, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { Home } from '../src/discovery/Home'
import { parseFeed } from '../src/discovery/feed'
import { current, travel, layout } from '../src/state'
import { Button } from '../src/ui/controls'
import { applyControlTheme } from '../src/ui/theme'
applyControlTheme()
layout.cards.set(['daily', '3102', '3006', '3004'])
let release!: () => void
const waiting = new Promise<void>((done) => {
  release = done
})
async function source(key: string) {
  await waiting
  const songs = Array.from({ length: 6 }, (_, i) => ({
    id: String(i),
    hash: '',
    album_id: '0',
    title: '加载完成' + i,
  }))
  return parseFeed({
    songs,
    groups: key === '3102' ? [{ title: '分组', description: '描述', start_index: 0, song_count: 6 }] : [],
  })
}
mount(() => (
  <Window id="fixture" title="推荐加载">
    {() => (
      <View class="flex-1">
        <Button label="完成加载" press={release} />
        {current().key === 'home' ? (
          <Home source={source} />
        ) : (
          <Button label="返回首页" press={() => travel(-1)} />
        )}
      </View>
    )}
  </Window>
))
