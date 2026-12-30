import { mount, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { Catalog } from '../src/discovery/Catalog'
import { normalize } from '../src/model'
import { Daily } from '../src/discovery/Daily'
import { Ranking } from '../src/discovery/Ranking'
import { go, current, travel } from '../src/state'
import { Label, Button } from '../src/ui/controls'
import { applyControlTheme } from '../src/ui/theme'

applyControlTheme()
function tracks(name: string, n = 42) {
  return Array.from({ length: n }, (_, i) => ({
    title: name + (i + 1),
    id: String(i + 1),
    hash: '',
    album_id: '99',
    album_title: '专辑' + (i + 1),
    artists: [{ id: 7, name: '作者' + (i + 1) }],
    duration_ms: 1000 * (n - i),
    metadata: { videos: [{ hash: 'a'.repeat(32) }] },
  }))
}
const rank = (id: string, title: string) => ({
  id,
  title,
  description: '',
  publishedAt: '',
  frequency: '',
  coverUrl: '',
})
let failed = false
const service = {
  async rankDirectory(recommended: boolean) {
    return recommended
      ? [rank('3', '热播'), rank('3', '重复榜单'), rank('9', '快歌')]
      : [
          rank('1', '年度精选'),
          {
            ...rank('3', '热播目录'),
            description: '介绍第一行\n更新频率：每日\n第二行',
            publishedAt: '2026-12-23',
            frequency: '每日',
          },
        ]
  },
  async rankTracks(id: string) {
    if (id === '1' && !failed) {
      failed = true
      throw new Error('未能加载年度榜单')
    }
    return { songs: tracks('榜单' + id + '歌曲'), total: 100 }
  },
}
let release: (() => void) | undefined
async function daily<T>(op: string, args?: unknown): Promise<T> {
  const input = args as { mode: string; history_name: string }
  if (op === 'everyday_history' && input.mode === 'list')
    return { days: [{ date: '20261222', history_name: '旧目录' }] } as T
  if (op === 'everyday_history') return { songs: tracks(input.history_name) } as T
  if (op === 'everyday_more') {
    await new Promise<void>((resolve) => (release = resolve))
    return { songs: tracks('附加', 44) } as T
  }
  return { songs: tracks('今日'), date: '20261223' } as T
}
async function newSongs(_: unknown, tab: string) {
  if (tab === '华语') await new Promise<void>((resolve) => (release = resolve))
  const songs = tracks(tab).map((t) => normalize(t))
  return { tracks: songs, total: songs.length }
}
async function cloud(route: { id?: string }, _tab: string, page: number) {
  if (route.id === 'empty') return { tracks: [], total: 0 }
  return {
    tracks: tracks(page === 1 ? '云端' : '追加', 20).map((t, i) =>
      normalize({ ...t, id: String(i + 1 + 20 * (page - 1)) }, true),
    ),
    counters: page === 1 ? { max_size: 16 * 1024 ** 3, availble_size: 12 * 1024 ** 3 } : undefined,
    total: 40,
    more: page === 1,
  }
}
go('ranking')
mount(() => (
  <Window id="fixture" title="发现">
    {() => (
      <View class="flex-1">
        <View class="flex-row gap-2">
          <Button label="返回" press={() => travel(-1)} />
          <Button label="空云盘" press={() => go({ key: 'cloud', id: 'empty' })} />
          <Button label="切到云盘" press={() => go('cloud')} />
          <Button label="切到新歌" press={() => go('new')} />
          <Button label="切到每日" press={() => go('daily')} />
          <Button label="返回追加结果" press={() => release?.()} />
        </View>
        {current().key === 'cloud' ? (
          <Catalog source={cloud} />
        ) : current().key === 'new' ? (
          <Catalog source={newSongs} />
        ) : current().key === 'ranking' ? (
          <Ranking service={service} />
        ) : current().key === 'daily' ? (
          <Daily source={daily} />
        ) : (
          <Label text={current().key + '/' + (current().id || current().track?.title)} />
        )}
      </View>
    )}
  </Window>
))
