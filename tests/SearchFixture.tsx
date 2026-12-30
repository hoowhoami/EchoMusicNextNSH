import { mount, View } from 'nsh'
import { PlayerBar } from '../src/shell/PlayerBar'
import { volume, singleSelection } from '../src/music'
import { Window } from 'nsh/desktop'
import { SearchBox } from '../src/discovery/SearchBox'
import { Catalog } from '../src/discovery/Catalog'
import { searchTrack } from '../src/discovery/searchModel'
import { Button, Label } from '../src/ui/controls'
import { applyControlTheme } from '../src/ui/theme'
import { current, defaultSearch, searches, travel } from '../src/state'
applyControlTheme()
volume.set(0)
defaultSearch.set(true)
searches.set(['上次搜索', '更早搜索'])
let respond: (() => void) | undefined
const service = {
  async searchHot() {
    return [
      {
        title: '热门榜单',
        terms: [
          { text: '热门一', reason: '新' },
          { text: '热门二', reason: '' },
        ],
      },
    ]
  },
  async searchDefaults() {
    return { keyword: '默认词', promotions: ['推荐词'] }
  },
  async searchSuggestions(text: string) {
    if (text === 'A')
      await new Promise<void>((resolve) => {
        respond = resolve
      })
    if (text === 'AB') setTimeout(() => respond?.(), 40)
    return [{ title: '单曲', terms: [1, 2, 3].map((n) => ({ text: text + '建议' + n, reason: '' })) }]
  },
}
async function source(route: { title?: string }, tab: string, page = 1) {
  if (route.title === '分页卡片' && tab === '专辑') {
    const start = (page - 1) * 39
    return {
      kind: 'album',
      entries: Array.from({ length: 40 }, (_, i) => ({ id: start + i + 1, title: '专辑号' + (start + i) })),
      total: 118,
      more: page < 3,
    }
  }
  if (tab !== '单曲')
    return {
      entries: [
        {
          id: 1,
          hash: 'fixture',
          global_id: 'fixture',
          title: tab + '结果',
          name: '示例',
          creator_name: '创建者',
          song_count: 21,
          album_count: 3,
          published_at: '2026-01-01',
          artists: [{ name: '艺人' }],
          duration_ms: 123000,
        },
      ],
      kind:
        ({ 歌手: 'author', MV: 'mv', 歌单: 'special', 有声: 'audiobook' } as Record<string, string>)[tab] ??
        'album',
      total: 1,
    }
  const field = (text: string) => ({ text, highlights: [{ start: 0, length: 1 }] })
  // Three distinct local path identities backed by the same muted synthetic fixture.
  return {
    tracks: Array.from({ length: route.title === '长列表' ? 60 : 3 }, (_, i) => i + 1)
      .map((n) =>
        searchTrack({
          title: '原始' + n,
          hash: '',
          album_id: '2',
          id: String(n),
          artists: [{ name: '作者' + n }],
          album_title: '唱片' + n,
          search_presentation: {
            title: field('标题' + n),
            suffix: field('版本'),
            auxiliary: field('说明' + n),
            album: field('唱片' + n),
            artists: [field('作者' + n)],
          },
        }),
      )
      .map((track) => {
        track.path =
          './'.repeat(track.id) + 'ext/echo/crates/echo-audio/tests/fixtures/embedded-metadata.flac'
        return track
      }),
    total: route.title === '长列表' ? 60 : 3,
  }
}
mount(() => (
  <Window id="fixture" title="搜索">
    {() => (
      <View class="flex-1">
        <View class="h-12 flex-row items-center">
          <Button label="返回" press={() => travel(-1)} />
          <SearchBox service={service} />
          <Button label="仅当前歌曲" press={() => singleSelection.set(true)} />
          <Button
            label="填充历史"
            press={() => searches.set(Array.from({ length: 20 }, (_, i) => '历史关键词编号' + i))}
          />
        </View>
        {current().key === 'search' ? <Catalog source={source} /> : <Label text="首页" />}
        <PlayerBar hidden={false} />
      </View>
    )}
  </Window>
))
