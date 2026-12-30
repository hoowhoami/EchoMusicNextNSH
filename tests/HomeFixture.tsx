import { mount, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { Home } from '../src/discovery/Home'
import { parseFeed } from '../src/discovery/feed'
import { current, layout } from '../src/state'
import { applyControlTheme } from '../src/ui/theme'
import { Label } from '../src/ui/controls'
applyControlTheme()
layout.cards.set(['3103', 'style', '3006', '3004'])

async function source(key: string, tags: string[] = []) {
  const songs = Array.from({ length: 12 }, (_, i) => ({
    title: key === 'style' ? '偏好' + tags.join('-') + '样例' + i : '样例' + i,
    id: String(i + 1),
    hash: '',
    album_id: '0',
    artists: [{ name: '歌手' }],
    metadata: { recommendation: { detail: '推荐理由' + i, curator: { name: '听众' + i } } },
  }))
  const groups =
    key === '3103'
      ? [0, 1, 2, 3].map((i) => ({
          id: 11 + i,
          title: '分组' + i,
          description: '简介' + i,
          start_index: i * 3,
          song_count: 3,
        }))
      : key === 'style' && !tags.length
        ? [
            {
              name: '曲风',
              child: [
                { id: 'a', name: '轻音乐', default: 1 },
                { id: 'b', name: '爵士' },
              ],
            },
            { name: '氛围', child: [{ id: 'c', name: '安静' }] },
          ]
        : []
  return parseFeed({ songs, groups })
}
mount(() => (
  <Window id="fixture" title="推荐">
    {() => (
      <View class="flex-1">
        <Label text={current().title || '首页'} />
        <Home source={source} />
      </View>
    )}
  </Window>
))
