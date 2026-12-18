import { computed, linkedSignal, resource, signal, View, List, Video } from 'nsh'
import { cards, shortcuts, library } from '../layout'
import { cover, normalize, type Track, type RawTrack } from '../model'
import { current, go, refresh, revision, type Route } from '../state'
import { account, query, history, favorites, local, pick, playing, playPause } from '../music'
import { Button, Cover, Icon, Label, PageHeading } from '../ui/controls'
import { Options, Songs, Status } from '../ui/Library'
import { palette as c, metrics as m } from '../ui/theme'
import { fetchFeed } from './feed'

const kinds: Record<string, string> = {
  歌曲: 'song',
  歌词: 'lyric',
  歌手: 'author',
  专辑: 'album',
  歌单: 'special',
  MV: 'mv',
}
interface Entry {
  title?: string
  name?: string
  id?: number | string
  hash?: string
  cloud_list_id?: number
  global_id?: string
  creator?: string
  creator_name?: string
  description?: string
  cover_url?: string
  avatar_url?: string
  artists?: { name: string }[]
}
type Page<T> = { items: T[]; total?: number }
type Result = { tracks?: Track[]; entries?: Entry[]; kind?: string; video?: string; more?: boolean }
function rows(items: RawTrack[], cloud = false) {
  return { tracks: items.map((t) => normalize(t, cloud)) }
}
function pageTracks(page: Page<RawTrack>, n: number, cloud = false) {
  return { ...rows(page.items, cloud), more: (page.total ?? 0) > n * 30 }
}
async function load(route: Route, tab: string, n: number): Promise<Result> {
  const page = { page: n, page_size: 30 },
    id = Number(route.id)
  switch (route.key) {
    case 'search': {
      const kind = kinds[tab]
      if (kind === 'song' || kind === 'lyric') {
        const r = await query<{ page: Page<RawTrack> }>('search', { keyword: route.title, kind, ...page })
        return pageTracks(r.page, n)
      }
      const r = await query<{ page: Page<Entry> }>('search', { keyword: route.title, kind, ...page })
      return { entries: r.page.items, kind, more: (r.page.total ?? 0) > n * 30 }
    }
    case 'ranking':
      return { entries: await query<Entry[]>('rank_list'), kind: 'rank' }
    case 'rank':
      return rows((await query<{ songs: RawTrack[] }>('rank_audio', { rank_id: id })).songs)
    case 'artists':
      return {
        entries: (
          await query<{ groups: { artists: Entry[] }[] }>('artist_lists', {
            sex: 0,
            category: 0,
            musician: 0,
          })
        ).groups.flatMap((g) => g.artists),
        kind: 'author',
      }
    case 'explore':
      return { entries: await query<Entry[]>('top_playlist', { category_id: '660' }), kind: 'special' }
    case 'special':
      return pageTracks(await query('playlist_track_all', { global_id: route.id, ...page }), n)
    case 'author':
      return pageTracks(await query('artist_audios_new', { id, ...page }), n)
    case 'album':
      return pageTracks((await query<{ page: Page<RawTrack> }>('album_songs', { id, ...page })).page, n)
    case 'cloud':
      return pageTracks((await query<{ page: Page<RawTrack> }>('user_cloud', page)).page, n, true)
    case 'cloud-list':
      return pageTracks(
        (await query<{ page: Page<RawTrack> }>('playlist_track_all_new', { cloud_list_id: id, ...page }))
          .page,
        n,
      )
    case 'mv': {
      const result = await query<{ url: string }>('video_url', { hash: route.id })
      if (!result.url) throw Error('暂无可播放的视频')
      return { video: result.url }
    }
    default:
      return { tracks: (await fetchFeed(route.key)).songs }
  }
}
function EntryRow(p: { item: Entry; kind: string }) {
  const title = () => p.item.title || p.item.name || ''
  return (
    <View
      hoverStyle={{ backgroundColor: c().muted }}
      class="h-17.5 mb-0.5 flex-row gap-3.5 p-2 items-center cursor-pointer transition-colors duration-120"
      style={{ borderRadius: m.control }}
      onPress={() =>
        go({
          key: p.kind,
          title: title(),
          id: String(p.kind === 'mv' ? p.item.hash : p.item.global_id || p.item.id),
        })
      }
    >
      <Cover size={56} round={p.kind === 'author'} url={cover(p.item.cover_url || p.item.avatar_url)} />
      <View class="flex-1 gap-1">
        <Label text={title()} size={14} weight={600} />
        <Label
          text={
            p.item.creator ||
            p.item.creator_name ||
            p.item.description ||
            p.item.artists?.map((a) => a.name).join(' / ') ||
            ''
          }
          color={c().secondary}
          size={12}
        />
      </View>
      <Icon name="chevron-right" size={14} />
    </View>
  )
}
export function Catalog() {
  const tab = signal('歌曲'),
    page = signal(1)
  const route = current()
  const name = route.key
  const title =
    route.title || cards[name]?.label || shortcuts[name]?.label || library[name]?.label || '本地音乐'
  const localList = ({ favorites, history, local } as Partial<Record<string, typeof local>>)[name]
  const request = computed(() => (localList ? null : { page: page(), tab: tab(), revision: revision() }))
  const data = resource(request, async (params, { signal: abort }) => {
    const value = await load(route, params.tab, params.page)
    if (!abort.aborted && value.video && playing()) playPause()
    return value
  })
  // A different tab/page must never show the previous page while it loads.
  const result = () => (data.state() === 'ready' ? data() : undefined)
  const error = linkedSignal(() => {
    // Discard a local video playback error as soon as a new request starts.
    request()
    const cause = data.error()
    return cause instanceof Error ? cause.message : String(cause ?? '')
  })
  const tracks = () => (localList ? localList() : (result()?.tracks ?? []))
  return (
    <View class="flex-1">
      <PageHeading title={name === 'search' ? '搜索 “' + title + '”' : title}>
        {name === 'local' && <Button label="添加音乐" icon="folder-open" press={pick} />}
        {name === 'search' && (
          <Options
            labels={Object.keys(kinds)}
            value={tab()}
            change={(v) => {
              page.set(1)
              tab.set(v)
            }}
          />
        )}
      </PageHeading>
      {error() ? (
        <Status title={error()}>
          <Button
            label={error().includes('登录') ? '登录' : '重试'}
            press={() => (error().includes('登录') ? go('login') : refresh())}
          />
        </Status>
      ) : !localList && !result() ? (
        <Status title="正在加载…" />
      ) : result()?.video ? (
        <Video
          style={{ flex: 1 }}
          src={result()?.video || ''}
          controls
          onError={(e) => error.set(e.message)}
        />
      ) : tracks().length > 0 ? (
        <Songs items={tracks()} />
      ) : (result()?.entries?.length ?? 0) > 0 ? (
        <List each={result()?.entries ?? []} class="flex-1 mx-6">
          {(item) => <EntryRow item={item()} kind={result()?.kind || ''} />}
        </List>
      ) : (
        <Status
          title={name === 'history' ? '暂无播放历史' : name === 'favorites' ? '还没有喜欢的歌曲' : '暂无内容'}
        >
          {name === 'fm' && !account() && <Button label="登录" press={() => go('login')} />}
        </Status>
      )}
      {(page() > 1 || result()?.more) && (
        <View class="h-11 items-center justify-center flex-row gap-3">
          <Button label="上一页" small disabled={page() === 1} press={() => page.update((n) => n - 1)} />
          <Label text={String(page())} />
          <Button label="下一页" small disabled={!result()?.more} press={() => page.update((n) => n + 1)} />
        </View>
      )}
    </View>
  )
}
