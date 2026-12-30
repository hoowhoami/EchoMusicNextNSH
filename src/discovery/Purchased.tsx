import {PageMemory} from '../pageMemory'
import { cleanup, computed, effect, resource, signal, View } from 'nsh'
import { account, query } from '../music'
import { normalize, type RawTrack } from '../model'
import { current, revision, type Route } from '../state'
import { CardGrid } from '../ui/CardGrid'
import { cardSource, cardWriter, type CardSet } from '../ui/cardDataset'
import { ContentSkeleton, gridGeometry, type Entry } from '../ui/ContentCard'
import { Button, Field, Icon, Label } from '../ui/controls'
import { DetailTabs } from '../ui/DetailTabs'
import { LibraryPage } from '../ui/LibraryPage'
import type { Page } from '../ui/Page'
import { songWriter, type Snapshot } from '../ui/songDataset'
import { ThemedCover } from '../ui/ThemedCover'
import { metrics as m, palette as c } from '../ui/theme'
import { continuation, More } from './paging'

type Result<T> = { items: T[]; total?: number }
type Batch<T> = { owner: string; data: T; received: number; total: number; more: boolean }
const positions = new PageMemory<Route, { owner: string; tab: string; filter: string; key: Route }>()
function message(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause ?? '')
}
function pack<T>(owner: string, data: T, result: Result<unknown>, previous?: Batch<T>): Batch<T> {
  const received = (previous?.received ?? 0) + result.items.length
  return {
    owner,
    data,
    received,
    total: result.total ?? received,
    more:
      result.items.length > 0 &&
      (result.total != null ? received < result.total : result.items.length === 30),
  }
}

function Bag(p: { guest?: boolean }) {
  const size = p.guest ? 72 : 64
  return (
    <View
      testID="purchased-bag"
      class="items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: p.guest ? m.dialog : m.card,
        backgroundColor: c().accent + '1a',
      }}
    >
      <Icon name="shopping-bag" size={p.guest ? 32 : 28} color={c().accent} />
    </View>
  )
}
function Empty(p: { albums?: boolean; filtered?: boolean }) {
  const label = p.albums ? '专辑' : '单曲'
  return (
    <View
      testID="purchased-empty"
      class="h-80 items-center"
      classList={{ 'pt-14 mr-5': !!p.albums, 'justify-center': !p.albums }}
    >
      <Bag />
      <View class="mt-4 mb-2">
        <Label text={p.filtered ? '未找到匹配专辑' : '暂无已购' + label} size={18} weight={600} />
      </View>
      <Label
        text={p.filtered ? '试试其它搜索关键词' : '购买的' + label + '会展示在这里'}
        weight={500}
        color={c().secondary}
      />
    </View>
  )
}

export function Purchased(p: { source?: typeof query }) {
  const user = computed(() => account()?.id ?? '')
  return (
    <View testID="purchased-page" class="flex-1 min-h-0">
      {user() ? (
        <Collection owner={user()} source={p.source ?? query} />
      ) : (
        <View class="flex-1 items-center justify-center">
          <Bag guest />
          <View class="absolute left-0 right-0 items-center" style={{ top: '50%', marginTop: 58 }}>
            <Label id="purchased-guest" text="登录后查看已购音乐" size={22} weight={600} />
          </View>
        </View>
      )}
    </View>
  )
}

function Collection(p: { owner: string; source: typeof query }) {
  const route = current()
  const previous = positions.get(route)
  const saved = previous?.owner === p.owner ? previous : undefined
  const key = saved?.key ?? { ...route }
  const tab = signal(saved?.tab ?? '单曲'),
    filter = signal(saved?.filter ?? '')
  const isAlbum = () => tab() === '专辑'
  const height = signal(0),
    width = signal(920),
    grid = computed(() => gridGeometry(width()))
  cleanup(() => positions.set(route, { owner: p.owner, tab: tab(), filter: filter(), key }))

  const tracks = songWriter(),
    records = cardWriter('album')
  const request = computed(() => ({ owner: p.owner, revision: revision() }))
  async function songs(owner: string, page: number, previous?: Batch<Snapshot>) {
    const db = previous?.data.db ?? tracks.start()
    const result = await p.source<Result<RawTrack>>('user_purchased_songs', { user: owner, page })
    const data = await tracks.put(
      db,
      result.items.map((t) => normalize(t)),
      previous?.data,
    )
    return pack(owner, data, result, previous)
  }
  async function albums(owner: string, page: number, previous?: Batch<CardSet>) {
    const db = previous?.data.db ?? records.start()
    const result = await p.source<Result<Entry>>('user_purchased_albums', { user: owner, page })
    const data = await records.put(db, result.items, previous?.data.length)
    return pack(owner, data, result, previous)
  }
  const firstSongs = resource(request, ({ owner }) => songs(owner, 1))
  const firstAlbums = resource(request, ({ owner }) => albums(owner, 1))
  const singles = continuation(
    () => (firstSongs.state() === 'ready' ? firstSongs() : undefined),
    (page, prev) => songs(prev.owner, page, prev),
    (_, next) => next,
  )
  const releases = continuation(
    () => (firstAlbums.state() === 'ready' ? firstAlbums() : undefined),
    (page, prev) => albums(prev.owner, page, prev),
    (_, next) => next,
  )

  // Next reads singles to completion for sorting and batch actions. Album
  // pages follow the viewport, including an empty local filter result.
  effect(() => {
    const batch = singles.result(),
      run = singles.run()
    if (batch?.more && !run.busy && !run.error)
      queueMicrotask(() => {
        if (singles.run() === run) void singles.load()
      })
  })
  const songCount = () => singles.result()?.total ?? 0,
    albumCount = () => releases.result()?.total ?? 0
  const selection = computed(() => {
    const source = releases.result()?.data,
      text = filter().trim()
    return source && text ? { source, text } : null
  })
  const matches = resource(selection, async (req) => {
    const { db, length } = req.source
    const ids = await db.matches(length, req.text)
    return { req, source: cardSource(db, ids.length, 0, ids) }
  })
  const rows = computed(() =>
    selection() ? (matches()?.req === selection() ? matches()?.source : undefined) : releases.result()?.data,
  )
  const albumError = () => message(firstAlbums.error() || matches.error() || releases.run().error)
  const loading = () => firstAlbums.loading() || matches.loading()
  function retry() {
    if (firstAlbums.error()) firstAlbums.refetch()
    else if (matches.error()) matches.refetch()
    else void releases.load()
  }
  // EchoScrollLoadMore checks after layout as well as scrolling. A filter
  // can leave the first page with no visible matches and no scroll range.
  effect(() => {
    const batch = releases.result(),
      run = releases.run(),
      visible = rows()
    if (!isAlbum() || !height() || !batch?.more || !visible || loading() || run.busy || albumError()) return
    const extent =
      248 + Math.ceil(visible.length / grid().columns) * grid().stride + 48 + (visible.length ? 64 : 0)
    if (extent > height() + 240) return
    let pending = true
    queueMicrotask(() => {
      if (pending && releases.result() === batch) void releases.load()
    })
    return () => {
      pending = false
    }
  })
  const alternate = {
    filter: (page: Page) => (
      <View class="w-40">
        <Field
          id="purchased-album-filter"
          height={36}
          filter="standard"
          placeholder="搜索专辑..."
          value={filter()}
          change={(text) => {
            page.top()
            filter.set(text)
          }}
          submit={(text) => {
            filter.set(text)
            if (text.trim() && releases.result()?.more && !releases.run().busy) void releases.load(() => {})
          }}
        />
      </View>
    ),
    content: (page: Page) => (
      <View class="flex-1 min-h-0">
        {firstAlbums.loading() ? (
          <View class="flex-row flex-wrap gap-5 px-6" style={{ paddingTop: page.inset() + 16 }}>
            {Array.from({ length: grid().columns * 2 }, () => (
              <ContentSkeleton tile={grid().tile} />
            ))}
          </View>
        ) : (
          <CardGrid
            id="purchased-albums"
            prefix="purchased-album-"
            source={rows()}
            page={page}
            pages={releases}
            grid={grid()}
            kind="album"
            bottom={48}
            footer={
              albumError() ? (
                <View class="h-40 pt-6 items-center mr-5 gap-2">
                  <Label text={albumError()} color={c().secondary} lines={3} />
                  <Button id="purchased-album-retry" label="重试" press={retry} />
                </View>
              ) : !loading() && !rows()?.length && !releases.result()?.more ? (
                <Empty albums filtered={!!releases.result()?.data.length && !!filter().trim()} />
              ) : releases.result()?.more && rows()?.length ? (
                <View class="h-16" />
              ) : undefined
            }
          />
        )}
      </View>
    ),
  }
  return (
    <View
      class="flex-1 min-h-0"
      onLayout={(e) => {
        width.set(e.bounds.size.width)
        height.set(e.bounds.size.height)
      }}
    >
      <LibraryPage
        snapshot={singles.result()?.data}
        stateKey={key}
        route={route}
        busy={firstSongs.loading()}
        error={message(firstSongs.error())}
        retry={() => firstSongs.refetch()}
        pages={singles}
        cover={(size) => <ThemedCover size={size} icon="shopping-bag" />}
        metadataIcon="shopping-bag"
        metadata={albumCount() ? [albumCount() + ' 张专辑'] : []}
        detail={{
          title: '已购音乐',
          type: 'PURCHASED',
          artwork: '',
          items: [],
          previewTitle: '已购音乐',
          subtitle: '浏览您已购买的单曲和专辑，随时畅听。',
          count: songCount(),
        }}
        empty={() => <Empty />}
        preserveFilter
        alternate={isAlbum() ? alternate : undefined}
        tabs={(switchTab, top) => (
          <DetailTabs
            id="purchased-tabs"
            labels={['单曲', '专辑']}
            counts={{ 单曲: songCount(), 专辑: albumCount() }}
            value={tab()}
            top={top}
            change={(next) => {
              switchTab(tab(), next)
              tab.set(next)
            }}
          />
        )}
      />
      {!isAlbum() && !!singles.run().error && (
        <More pages={singles} count={singles.result()?.received ?? 0} total={songCount()} />
      )}
    </View>
  )
}
