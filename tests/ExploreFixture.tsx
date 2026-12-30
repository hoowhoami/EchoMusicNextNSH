import { mount, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { Explore } from '../src/discovery/Explore'
import { Directory } from '../src/discovery/Directory'
import { go, current, travel } from '../src/state'
import { Button, Label } from '../src/ui/controls'
import { applyControlTheme } from '../src/ui/theme'

applyControlTheme()
function cards(name: string, n = 10) {
  return Array.from({ length: n }, (_, i) => ({
    title: name + i,
    id: name.replace(/-$/, '') + '-' + i,
    creator: '创作者',
    song_count: i + 1,
    published_at: '2024-01-01',
  }))
}
async function source<T>(op: string, input?: unknown): Promise<T> {
  const params = input as { sex: number; category_id: string; category: number; musician: number }
  let data: unknown
  switch (op) {
    case 'top_ip':
      data = cards('精选')
      break
    case 'top_playlist':
      data = cards('分类' + params.category_id + '歌单', 36)
      break
    case 'top_album':
      data = { regions: { chn: cards('华语唱片'), eur: cards('欧美唱片') } }
      break
    case 'playlist_tags':
      data = [
        {
          name: '语种',
          children: [
            { id: '42', name: '华语' },
            { id: '69', name: '粤语' },
          ],
        },
        {
          name: '风格',
          children: [
            { id: '88', name: '摇滚' },
            { id: '89', name: '爵士' },
          ],
        },
      ]
      break
    case 'artist_lists':
      data = {
        sex_filters: [
          { id: '0', label: '全部' },
          { id: '1', label: '男' },
        ],
        type_filters: [
          { id: '0:0', label: '全部' },
          { id: '2:5', label: '乐队' },
        ],
        groups: ['A', '热门', 'B'].map((label) => ({
          label,
          artists: cards(label + '歌手' + params.sex + params.category + params.musician + '-', 30),
        })),
      }
      break
    default:
      throw Error(op)
  }
  return data as T
}
go('explore')
mount(() => (
  <Window id="fixture" title="发现" defaultSize={{ width: 920, height: 700 }}>
    {() => (
      <View class="flex-1">
        <View class="flex-row h-10">
          <Button label="返回" press={() => travel(-1)} />
          <Button label="歌手目录" press={() => go('artists')} />
        </View>
        {current().key === 'explore' ? (
          <Explore source={source} />
        ) : current().key === 'artists' ? (
          <Directory artists source={source} />
        ) : current().key === 'playlist-categories' ? (
          <Directory artists={false} source={source} />
        ) : (
          <Label text={current().key + '/' + current().id} />
        )}
      </View>
    )}
  </Window>
))
