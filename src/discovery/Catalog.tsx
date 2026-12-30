import {PageMemory} from '../pageMemory'
import {engine} from '../shell/enginePreferences'
import { songWriter, type Snapshot } from '../ui/songDataset'
import { CloudCapacity, type CloudCounters } from '../ui/CloudCapacity'
import { ThemedCover } from '../ui/ThemedCover'
import { groupTracks } from './Recommendations'
import { Music } from 'noxus-native'
import { stickyPage, PageHeader } from '../ui/Page'
import { CardGrid } from '../ui/CardGrid'
import { cardWriter, type CardSet } from '../ui/cardDataset'
import { type Entry, gridGeometry } from '../ui/ContentCard'
import { DetailTabs } from '../ui/DetailTabs'
import { searchTrack } from './searchModel'
import { songTable, SongTable, SongColumns, SongSkeleton } from '../ui/SongTable'
import { CatalogActions } from '../ui/Library'
import { Field, SongLocateButton } from '../ui/controls'
import { continuation, More } from './paging'
import { LibraryPage } from '../ui/LibraryPage'
import { cleanup, computed, linkedSignal, resource, signal, View, Video } from 'nsh'
import { cards, shortcuts, library } from '../layout'
import { normalize, type Track, type RawTrack } from '../model'
import { current, go, refresh, revision, type Route } from '../state'
import { query, playing, playPause, song } from '../music'
import { Button, Label, PageHeading } from '../ui/controls'
import { Songs, Status } from '../ui/Library'
import { fetchFeed } from './feed'

const kinds: Record<string, string> = {
  单曲: 'song',
  歌单: 'special',
  专辑: 'album',
  有声: 'audiobook',
  歌手: 'author',
  MV: 'mv',
}
type Page<T> = { items: T[]; total?: number; page_size?: number }
function hasMore<T>(page: Page<T>, n: number) {
  const size = page.page_size || 30
  return page.items.length > 0 && (page.total == null ? page.items.length === size : page.total > n * size)
}
const newSongRanks: Record<string, number> = { 全部: 0, 华语: 21608, 欧美: 28, 韩国: 24045, 日本: 24047 }
const regions = Object.keys(newSongRanks)
export type Result = {
  counters?: CloudCounters
  title?: string
  subtitle?: string
  total?: number
  snapshot?: Snapshot
  tracks?: Track[]
  cards?: CardSet
  kind?: string
  video?: string
  more?: boolean
}
function rows(items: RawTrack[], cloud = false) {
  return { tracks: items.map((t) => normalize(t, cloud)) }
}
function pageTracks(page: Page<RawTrack>, n: number, cloud = false) {
  return { ...rows(page.items, cloud), total: page.total, more: hasMore(page, n) }
}
export function mergeResults(prev: Result, next: Result): Result {
  const total = next.total ?? prev.total
  if (prev.cards && next.cards)
    return { ...prev, cards: next.cards, total, more: next.more && next.cards.length > prev.cards.length }
  if (prev.snapshot && next.snapshot)
    return {
      ...prev,
      snapshot: next.snapshot,
      total,
      counters: next.counters?.max_size != null ? next.counters : prev.counters,
      more: next.more && next.snapshot.slots.length > prev.snapshot.slots.length,
    }
  if (prev.tracks) {
    const seen = new Set(prev.tracks.map((t) => t.key))
    const added = (next.tracks ?? []).filter((t) => !seen.has(t.key) && seen.add(t.key))
    return {
      ...prev,
      counters: next.counters?.max_size != null ? next.counters : prev.counters,
      total,
      tracks: [...prev.tracks, ...added],
      more: next.more && added.length > 0,
    }
  }
  return { ...prev, total, more: false }
}
async function load(route: Route, tab: string, n: number): Promise<Result & { entries?: Entry[] }> {
  const page = { page: n, page_size: 30 },
    id = Number(route.id)
  switch (route.key) {
    case 'search': {
      const kind = kinds[tab]
      if (kind === 'song') {
        const r = await query<{ page: Page<RawTrack> }>('search', { keyword: route.title, kind, ...page })
        return { tracks: r.page.items.map(searchTrack), total: r.page.total, more: hasMore(r.page, n) }
      }
      const r = await query<{ page: Page<Entry> }>('search', { keyword: route.title, kind, ...page })
      return { entries: r.page.items, kind, more: hasMore(r.page, n), total: r.page.total }
    }
    case 'new': {
      const result = await query<{ songs: RawTrack[]; total?: number }>('top_song', {
        rank_id: newSongRanks[tab],
        page: n,
      })
      const total = result.total
      return {
        ...rows(result.songs),
        total,
        more: result.songs.length > 0 && (total == null ? result.songs.length === 100 : total > 100 * n),
      }
    }
    case 'cloud': {
      const result = await query<{ page: Page<RawTrack>; counters?: CloudCounters }>('user_cloud', page)
      return { ...pageTracks(result.page, n, true), counters: result.counters }
    }
    case 'mv': {
      const hash = route.id || (await Music.songMv(route.track?.versionId || String(route.track?.id || ''),engine().mvResolution))
      const result = await query<{ url: string } | null>('video_url', { hash })
      if (!result?.url) throw Error('暂无可播放的视频')
      return { video: result.url }
    }
    default: {
      const feed = await fetchFeed(route.key, route.tags, route.id)
      const group =
        route.key !== '3103' && route.id
          ? feed.groups.find((g) => String(g.id ?? g.title) === route.id)
          : undefined
      if (group)
        return { tracks: groupTracks(feed.songs, group), title: group.title, subtitle: group.description }
      return { tracks: feed.songs, title: feed.title, subtitle: feed.subtitle, total: feed.total }
    }
  }
}
const positions = new PageMemory<Route, { tab: string; filter: string; sort: number; y: number }>()
export function Catalog(p: { source?: typeof load }) {
  const fetchPage = p.source ?? load
  const route = current()
  const name = route.key
  const saved = positions.get(route)
  const newSongs = name === 'new'
  const recommendation = !!cards[name] && !['fm', 'daily'].includes(name)
  const tab = signal(saved?.tab ?? (newSongs ? '全部' : '单曲'))
  const title =
    route.title || cards[name]?.label || shortcuts[name]?.label || library[name]?.label || '本地音乐'
  const detail = (
    {
      cloud: { type: 'CLOUD', previewTitle: '音乐云盘' },
    } as Record<string, { type: string; previewTitle: string }>
  )[name]
  const counts = signal<Record<string, number>>({})
  const request = computed(() => ({ tab: tab(), revision: revision() }))
  const writer = songWriter()
  const cardStore = cardWriter('search')
  async function fetch(t: string, n: number, prev?: Result): Promise<Result> {
    const indexed = (name === 'search' && t === '单曲') || !!detail || recommendation
    const db = indexed ? (prev?.snapshot?.db ?? writer.start()) : undefined
    const gridDb = name === 'search' && !indexed ? (prev?.cards?.db ?? cardStore.start()) : undefined
    if (!gridDb) cardStore.clear()
    const { entries, ...value } = await fetchPage(route, t, n)
    if (gridDb && entries) {
      return { ...value, cards: await cardStore.put(gridDb, entries, prev?.cards?.length) }
    }
    if (!db || !value.tracks) return value
    const { tracks, ...meta } = value
    return { ...meta, snapshot: await writer.put(db, tracks, prev?.snapshot) }
  }
  const data = resource(request, async (params, { signal: abort }) => {
    const value = await fetch(params.tab, 1)
    if (!abort.aborted && newSongs && value.total != null) {
      const total = value.total
      counts.update((old) => ({ ...old, [params.tab]: total }))
    }
    if (!abort.aborted && value.video && playing()) playPause()
    return value
  })
  const pages = continuation(
    () => (data.state() === 'ready' ? data() : undefined),
    (n, prev) => fetch(tab(), n, prev),
    mergeResults,
  )
  const result = pages.result
  const pending = computed(() => !result())
  const video = computed(() => result()?.video)
  const showGrid = computed(() => !!result()?.cards?.length)
  const error = linkedSignal(() => {
    // Discard a local video playback error as soon as a new request starts.
    request()
    const cause = data.error()
    return cause instanceof Error ? cause.message : String(cause ?? '')
  })
  const tracks = () => result()?.tracks ?? []
  const snapshot = () => result()?.snapshot
  const size = () => snapshot()?.slots.length ?? tracks().length
  const table = songTable(tracks, name === 'search', saved, name === 'search' ? snapshot : undefined)
  const width = signal(860)
  const tabsWidth = signal(0)
  const compactResults = () => width() - 48 < 380
  const filterWidth = () => Math.min(180, Math.max(112, width() - 48 - tabsWidth() - 36 - 16))
  const grid = computed(() => gridGeometry(width(), tab() === 'MV', tab() === '歌手'))
  const singles = () => name === 'search' && tab() === '单曲'
  const page = stickyPage(
    () => (singles() ? 64 : 56),
    () => (singles() ? 56 : 0),
    () => (singles() ? 100 : 56),
    saved?.y,
  )
  const search = name === 'search'
  if (search || newSongs)
    cleanup(() => {
      positions.set(route, { tab: tab(), filter: table.search(), sort: table.sort(), y: page.offset() })
    })
  return (
    <View class="flex-1 overflow-hidden" onLayout={(e) => width.set(e.bounds.size.width)}>
      {!recommendation && !search && (!detail || !result() || !!error()) && <PageHeading title={title} />}
      {recommendation ? (
        <LibraryPage
          snapshot={snapshot()}
          pages={pages}
          busy={data.loading()}
          retry={() => data.refetch()}
          error={error()}
          showSort={false}
          route={
            newSongs ? { ...route, id: String(newSongRanks[tab()]), title: title + ' · ' + tab() } : route
          }
          detail={{
            type: 'RECOMMEND',
            title: result()?.title || title,
            subtitle: result()?.subtitle || route.subtitle,
            count: result()?.total,
            items: tracks(),
            artwork: '',
            previewTitle: title,
          }}
          cover={(size) => <ThemedCover size={size} icon="gift" />}
          tabs={
            newSongs
              ? (switchTab, top) => (
                  <DetailTabs
                    id="new-song-tabs"
                    labels={regions}
                    value={tab()}
                    counts={counts()}
                    top={top}
                    change={(next) => {
                      switchTab(tab(), next)
                      tab.set(next)
                    }}
                  />
                )
              : undefined
          }
        />
      ) : error() ? (
        <Status title={error()}>
          <Button
            label={error().includes('登录') ? '登录' : '重试'}
            press={() => (error().includes('登录') ? go('login') : refresh())}
          />
        </Status>
      ) : pending() ? (
        singles() ? (
          <SongSkeleton table={table} top={page.inset()} />
        ) : (
          <Status busy title="正在加载…" />
        )
      ) : detail ? (
        <LibraryPage
          snapshot={snapshot()}
          pages={pages}
          cover={name === 'cloud' ? (size) => <ThemedCover size={size} icon="cloud" /> : undefined}
          secondary={name === 'cloud' ? () => <CloudCapacity counters={result()?.counters} /> : undefined}
          detail={{
            ...detail,
            title,
            subtitle: route.subtitle,
            items: tracks(),
            count: result()?.total || size(),
            artwork: route.artwork || (name === 'album' ? tracks()[0]?.artwork : '') || '',
            round: name === 'author',
          }}
        />
      ) : video() ? (
        <Video
          style={{ flex: 1 }}
          src={result()?.video || ''}
          controls
          onError={(e) => error.set(e.message)}
        />
      ) : singles() ? (
        table.count() ? (
          <SongTable query={title} table={table} pages={pages} page={page} />
        ) : (
          <Status title={size() ? '未找到匹配歌曲' : '暂无搜索结果'} />
        )
      ) : showGrid() ? (
        <CardGrid
          id="result-grid"
          prefix="result-card-"
          page={page}
          pages={pages}
          grid={grid()}
          source={result()?.cards}
          kind={result()?.kind || ''}
        />
      ) : tracks().length > 0 ? (
        <Songs items={tracks()} pages={pages} />
      ) : (
        <Status title="暂无内容" />
      )}
      {search && (
        <PageHeader page={page} id="search">
          <View
            testID="search-heading"
            class="flex-row gap-3 items-center overflow-hidden"
            style={{ height: page.height() }}
          >
            <Label text={'搜索「' + title + '」'} fill weight={600} size={22} />
            {singles() && (
              <CatalogActions
                table={table}
                search
                compact={width() < 460}
                pinned={page.progress() === 1}
                items={table.items()}
                pages={pages}
              />
            )}
          </View>
          <View testID="search-toolbar" class="flex-row h-14 gap-2 items-center">
            <DetailTabs
              id="search-tabs"
              measure={tabsWidth.set}
              labels={Object.keys(kinds)}
              value={tab()}
              count={result()?.total}
              top={() => page.top(true)}
              change={(v) => {
                page.top()
                table.filter('')
                table.sort.set(0)
                tab.set(v)
              }}
            />
            {singles() && (
              <>
                <View style={{ width: filterWidth() }}>
                  <Field
                    height={36}
                    id="result-filter"
                    filter={compactResults() ? 'narrowResults' : 'results'}
                    placeholder={compactResults() ? '筛选' : '筛选当前结果'}
                    value={table.search()}
                    change={table.filter}
                    submit={(v) => {
                      table.filter(v)
                      if (v.trim() && result()?.more) void pages.load(() => table.filter(table.search()))
                    }}
                  />
                </View>
                <SongLocateButton disabled={!song() || !table.count()} press={table.locate} />
              </>
            )}
          </View>
          {singles() && <SongColumns table={table} />}
        </PageHeader>
      )}
      {result()?.more && (
        <More pages={pages} count={result()?.cards?.length ?? size()} total={result()?.total} />
      )}
    </View>
  )
}
