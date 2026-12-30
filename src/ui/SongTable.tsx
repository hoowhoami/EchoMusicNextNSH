import { songQuery, type Snapshot, type SongRow } from './songDataset'
import { emptyTrack, listSlots, localQuery, songWindow, arraySource } from './trackSource'
import type { ReadonlyListSource } from 'nsh'
import { rowFullyVisible, type Page } from './Page'
import { display } from '../discovery/searchModel'
import type { Paging } from '../discovery/paging'
import { songMenu } from './songMenu'
import {
  computed,
  List,
  signal,
  untracked,
  View,
  reduceMotion,
  type ListRef,
  type Point,
  type ViewRef,
} from 'nsh'
import { type Track, clock } from '../model'
import { Skeleton } from 'shadcn-nsh/skeleton'
import { Spinner } from './Spinner'
import { current as currentRoute, go, toast, type Route } from '../state'
import { historyKey } from '../history'
import {
  loading,
  song,
  playing,
  playPause,
  playContext,
  playSingle,
  singleSelection,
  playSource,
} from '../music'
import { Cover, Icon, IconButton, Label, Tag } from './controls'
import { Like } from './SongRow'
import { palette as c, metrics } from './theme'

const songHeight = 60
const columns = ['#', '歌曲', '歌手', '专辑', '时长']
export function songTable(
  source: () => Track[],
  searchPage = false,
  saved?: { filter: string; sort: number },
  database?: () => Snapshot | undefined,
  local?: { shelf: string; revision: () => number },
) {
  const search = signal(saved?.filter ?? '')
  const sort = signal(saved?.sort ?? 0)
  const currentIdentity = computed(() => (song() ? historyKey(song()!) : ''))
  const stored = local
    ? localQuery(() => local.shelf, local.revision, search, sort, currentIdentity)
    : undefined
  const size = () => stored?.info()?.total ?? database?.()?.slots.length ?? source().length
  const width = signal(872),
    digit = signal(0)
  const showAlbum = () => !searchPage || width() + 2 * metrics.pageInset >= 768
  const geometry = computed(() => {
    const index = Math.max(40, Math.ceil(digit() * String(Math.max(1, size())).length) + 8)
    const album = showAlbum() && width() >= index + 500 ? 142 : 0
    const duration = width() >= index + 320 ? 68 : 0
    return { index, album, duration, tight: width() - index - album - duration < 400 }
  })
  const remote = database ? songQuery(database, search, sort) : undefined
  const view = computed(() => stored?.source() ?? remote?.selection())
  const slots = computed(() => listSlots(view()?.length ?? 0))
  const indexed = () => !!stored || !!database?.()
  const rows = computed(() => {
    const term = search().trim().toLowerCase()
    const result = source()
      .map((track, index) => ({ track, index }))
      .filter(
        ({ track: t }) =>
          !term ||
          [t.title, t.artist, t.album, display(t, 'title')?.text, display(t, 'auxiliary')?.text].some((s) =>
            s?.toLowerCase().includes(term),
          ),
      )
    const column = Math.abs(sort())
    if (!column) return result
    const direction = Math.sign(sort())
    return result.sort((a, b) => {
      if (column === 1) return direction * (a.index - b.index)
      if (column === 5) return direction * (a.track.duration - b.track.duration)
      const field = column === 2 ? 'title' : column === 3 ? 'artist' : 'album'
      return direction * (a.track[field] || '').localeCompare(b.track[field] || '')
    })
  })
  const items = computed(() => rows().map((row) => row.track))
  const currentIndex = computed(() => {
    const current = song()
    if (!current) return -1
    const key = historyKey(current)
    const selection = view()
    if (selection) return selection.find(key)
    return items().findIndex((item) => historyKey(item) === key)
  })
  let list: ListRef | undefined,
    page: Page | undefined,
    viewportHeight = 0
  return {
    measure: () => size() >= 1000,
    selection: view,
    stored,
    favorites: local?.shelf === 'favorites',
    size,
    count: () => (indexed() ? slots().length : items().length),
    resolve: () =>
      stored
        ? Promise.resolve(view())
        : database?.()
          ? remote!.resolve()
          : Promise.resolve(arraySource(items())),
    materialize: () => (database?.() ? remote!.materialize() : Promise.resolve(items())),
    data: (): ReadonlyListSource<SongRow> | readonly SongRow[] => (indexed() ? slots() : rows()),
    width,
    digit,
    geometry,
    showAlbum,
    rows,
    items,
    search,
    sort,
    currentIndex,
    locate() {
      const index = currentIndex()
      if (!list || !page || index < 0 || viewportHeight <= page.occlusion()) return
      // Cached cells may be behind the sticky toolbar. Next leaves a fully
      // visible row alone, and positions an obscured one without animation.
      const top = page.inset() + index * songHeight - page.offset()
      if (rowFullyVisible(top, songHeight, viewportHeight, page.occlusion())) return
      page.interrupt()
      list.scrollToIndex({ index, animated: false, viewPosition: 0.5 })
    },
    layout: (owner: Page, height: number) => {
      page = owner
      viewportHeight = height
      owner.ready()
    },
    bind: (ref: ListRef) => {
      list = ref
    },
    filter: (text: string) => {
      search.set(text)
      list?.scrollToOffset({ offset: 0, animated: false })
    },
    order: (field: number) => {
      sort.set(sort() === field ? -field : sort() === -field ? 0 : field)
      list?.scrollToOffset({ offset: 0, animated: false })
    },
  }
}
type Table = ReturnType<typeof songTable>

function SortChoice(p: { field: number; table: Table }) {
  const hovered = signal(false)
  const active = () => Math.abs(p.table.sort()) === p.field
  const highlighted = () => active() || hovered()
  const label = columns[p.field - 1]
  return (
    <View
      role="button"
      focusable
      testID={'sort-' + (p.field - 1)}
      accessibilityLabel={'按' + ['序号', '歌曲名', '歌手', '专辑', '时长'][p.field - 1] + '排序'}
      class="flex-row items-center gap-[3px] h-8 cursor-pointer"
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      onFocusIn={() => hovered.set(true)}
      onFocusOut={() => hovered.set(false)}
      onPress={() => p.table.order(p.field)}
    >
      <Label text={label} size={12} weight={700} color={highlighted() ? c().accent : c().secondary} />
      <Icon
        name={active() ? (p.table.sort() > 0 ? 'arrow-narrow-up' : 'arrow-narrow-down') : 'switch-vertical'}
        size={14}
        color={highlighted() ? c().accent : c().icon}
      />
    </View>
  )
}
export function SongColumns(p: { table: Table }) {
  const g = p.table.geometry
  return (
    <View
      testID="song-columns"
      class="flex-row h-11 items-center"
      onLayout={(e) => p.table.width.set(e.bounds.size.width)}
      style={{ borderBottomWidth: 1, borderColor: c().border }}
    >
      {p.table.measure() && (
        <View
          class="absolute opacity-0 flex-row"
          accessibilityElementsHidden
          style={{ pointerEvents: 'none' }}
        >
          {Array.from('0123456789', (digit) => (
            <View onLayout={(e) => p.table.digit.update((old) => Math.max(old, e.bounds.size.width))}>
              <Label text={digit} size={12} />
            </View>
          ))}
        </View>
      )}
      <View class="pl-2 items-start" style={{ width: g().index }}>
        <SortChoice table={p.table} field={1} />
      </View>
      <View class="flex-1 flex-row items-center gap-1.5 min-w-0">
        {p.table.width() >= 400 && <View class="w-[52px]" />}
        <SortChoice table={p.table} field={2} />
        <Label text="/" size={12} color={c().secondary} />
        <SortChoice table={p.table} field={3} />
      </View>
      {p.table.showAlbum() && (
        <View class="items-start" style={{ width: g().album || 52 }}>
          <SortChoice table={p.table} field={4} />
        </View>
      )}
      <View class="pl-2 items-start" style={{ width: g().duration || 52 }}>
        <SortChoice table={p.table} field={5} />
      </View>
    </View>
  )
}

// As in SongListGeometry.qml, the skeleton, header and virtual rows use
// the same column widths, including the space for long ordinals.
function SongSkeletonRow(p: { table: Table; index?: number }) {
  const g = p.table.geometry
  const bone = (width: number | `${number}%`, height: number) => {
    const style = { width, height, borderRadius: height === 46 ? 8 : 6, backgroundColor: c().muted }
    // As in CatalogSongList, don't run a shimmer for each recycled row.
    return p.index !== undefined ? <View style={style} /> : <Skeleton style={style} />
  }
  return (
    <View
      class="flex-row h-15 items-center"
      testID={p.index === undefined ? undefined : 'song-skeleton-row-' + p.index}
    >
      <View class="pl-2" style={{ width: g().index }}>
        {bone(18, 12)}
      </View>
      <View class="flex-1 flex-row items-center" style={{ gap: g().tight ? 6 : 12 }}>
        {bone(46, 46)}
        <View class="flex-1 gap-2">
          {bone('64%', 13)}
          {bone('38%', 11)}
        </View>
      </View>
      {!!g().album && <View style={{ width: g().album }}>{bone(98, 12)}</View>}
      {!!g().duration && (
        <View class="pl-2" style={{ width: g().duration }}>
          {bone(38, 12)}
        </View>
      )}
    </View>
  )
}
export function SongSkeleton(p: { table: Table; top: number }) {
  return (
    <View testID="song-skeleton" class="flex-1 overflow-hidden px-6" style={{ paddingTop: p.top }}>
      {Array.from({ length: 14 }, () => (
        <SongSkeletonRow table={p.table} />
      ))}
    </View>
  )
}
export function SongTable(p: {
  onWindow?: (rows: number) => void
  table: Table
  query?: string
  pages?: Paging
  page: Page
  playlistRemove?: (t: Track) => void
  remove?: (track: Track) => void
  route?: Route
}) {
  const active = computed(() => (song() ? historyKey(song()!) : ''))
  const g = p.table.geometry
  const playingTrack = (t: Track) => active() === historyKey(t)
  const pending = (t: Track) => playingTrack(t) && loading()
  // Start both NSH and SQLite at the saved row. Page.ready restores
  // the exact fractional offset after the list has measured its inset.
  const initial = untracked(() => Math.max(0, Math.floor((p.page.offset() - p.page.inset()) / songHeight)))
  const window = songWindow(() => p.table.selection(), p.onWindow, initial)
  function play(i: number, toggle = false) {
    const selection = p.table.selection()
    const t = selection ? window.track(i) : p.table.items()[i]
    if (!t || pending(t)) return
    if (toggle && playingTrack(t)) return playPause()
    if (!selection) return playContext(p.table.items(), i, p.route)
    const route = p.route ?? currentRoute()
    if (singleSelection() && route.key !== 'fm') return playSingle(t, route)
    return playSource(selection, i, route)
  }
  const hover = signal(''),
    focus = signal(''),
    context = signal('')
  function menu(t: Track, at: Point) {
    const key = historyKey(t)
    context.set(key)
    void songMenu(
      t,
      at,
      p.remove
        ? { label: '从播放历史中移除', run: p.remove }
        : p.playlistRemove
          ? { label: '从歌单移除', run: p.playlistRemove }
          : undefined,
      p.query ? playSingle : undefined,
    ).finally(() => {
      if (context() === key) context.set('')
    })
  }
  return (
    <List
      testID="song-table"
      ref={(v) => {
        p.table.bind(v)
        p.page.bind(v)
      }}
      onLayout={(e) => p.table.layout(p.page, e.bounds.size.height)}
      onWheel={p.page.interrupt}
      onTouchStartCapture={p.page.interrupt}
      scrollbar={false}
      each={p.table.data()}
      onViewableItemsChange={(e) => window.visible(e.viewableItems)}
      class="flex-1"
      contentStyle={{ paddingTop: p.page.inset(), paddingHorizontal: metrics.pageInset, paddingBottom: 16 }}
      initialScrollIndex={initial || undefined}
      estimatedItemSize={songHeight}
      keyExtractor={(row) => (row.track ? historyKey(row.track) + ':' + row.index : String(row.index))}
      onScroll={(e) => {
        p.page.scroll(e)
        p.pages?.scroll(e)
      }}
    >
      {(row, i) => {
        const loaded = computed(() => row().track ?? window.track(row().index))
        const ready = computed(() => !!loaded())
        const t = () => loaded() ?? emptyTrack,
          key = computed(() => historyKey(t())),
          current = computed(() => playingTrack(t()))
        const reveal = computed(() => hover() === key() || focus() === key())
        const aux = () => (p.query ? display(t(), 'auxiliary') : undefined)
        const mv = computed(() => !!(t().videoHash || t().versionId || (!t().cloud && t().id > 0)))
        const visible = computed(() => reveal() || current())
        let ref: ViewRef
        return (
          <>
            {!ready() ? (
              <SongSkeletonRow table={p.table} index={i()} />
            ) : (
              <View
                testID={'song-row-' + i()}
                focusable
                ref={(v) => (ref = v)}
                accessibilityLabel={[i() + 1, t().title, t().artist].join(' ')}
                accessibilityState={{ selected: current() }}
                class="h-15 flex-row items-center rounded-[6px]"
                style={{
                  backgroundColor:
                    context() === key()
                      ? c().hover
                      : current()
                        ? c().selected
                        : reveal()
                          ? c().muted
                          : 'transparent',
                  transitionProperty: 'colors',
                  transitionDuration: reduceMotion() ? 0 : 120,
                  transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
                }}
                onMouseEnter={() => hover.set(key())}
                onMouseLeave={() => hover.set('')}
                onFocusIn={() => focus.set(key())}
                onFocusOut={() => focus.set('')}
                onContextMenu={(e) => menu(t(), e.pagePosition)}
                onKeyDown={(e) => {
                  if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.modifiers.shift)) return
                  const track = t()
                  void ref.measure().then((b) => {
                    if (b)
                      menu(track, {
                        x: b.pagePosition.x + b.bounds.size.width,
                        y: b.pagePosition.y + b.bounds.size.height,
                      })
                  })
                }}
                onPress={(e) => {
                  if (e.clickCount === 2 || e.clickCount === 0) void play(i())
                }}
              >
                <View class="justify-center" style={{ width: g().index }}>
                  {visible() ? (
                    <View class="ml-px w-[30px] h-[30px] items-center justify-center">
                      {pending(t()) ? (
                        <Spinner
                          id={'row-play-' + i() + '-spinner'}
                          kind="playback"
                          diameter={14}
                          tint={c().accent}
                        />
                      ) : (
                        <IconButton
                          id={'row-play-' + i()}
                          label={(current() && playing() ? '暂停 ' : '播放 ') + t().title}
                          size={30}
                          glyph={14}
                          feedback="plain"
                          scaleFeedback
                          color={current() ? c().accent : c().icon}
                          hoverColor={c().accent}
                          icon={current() && playing() ? 'pause' : 'play'}
                          press={() => play(i(), true)}
                        />
                      )}
                    </View>
                  ) : (
                    <View style={{ width: Math.max(32, g().index - 8) }}>
                      <Label center text={String(i() + 1)} size={12} color={c().secondary} />
                    </View>
                  )}
                </View>
                <View class="flex-1 flex-row items-center min-w-0" style={{ gap: g().tight ? 6 : 12 }}>
                  <Cover
                    id={'song-cover-' + i()}
                    size={46}
                    active={window.imageActive(i())}
                    url={t().artwork || t().cover}
                  />
                  <View class="flex-1 gap-0.5 min-w-0">
                    <View class="flex-row gap-1 items-center" testID={'song-title-' + i()}>
                      <Label
                        text={(p.query && display(t(), 'title')?.text) || t().title}
                        marks={p.query ? display(t(), 'title')?.highlights : undefined}
                        match={p.query}
                        lineHeight={20}
                        weight={600}
                        spacing={-0.2}
                        color={current() ? c().accent : c().text}
                      />
                      {!g().tight && t().vip && <Tag text="VIP" color="#e39026" />}
                      {!g().tight && t().lossless && <Tag text="SQ" color="#06b6d4" />}
                    </View>
                    <View class="flex-row items-center gap-2 min-w-0" testID={'song-artist-' + i()}>
                      <TrackLink compact current={current()} query={p.query} track={t()} artist />
                      {!!aux()?.text && (
                        <Label text={aux()!.text} marks={aux()?.highlights} size={11} color={c().secondary} />
                      )}
                    </View>
                  </View>
                  <View
                    class="flex-row items-center"
                    testID={'song-actions-' + i()}
                    style={{ gap: g().tight ? 0 : 6, marginRight: g().tight ? 0 : 10 }}
                  >
                    {mv() && (
                      <View class="w-7 h-7">
                        {reveal() && (
                          <IconButton
                            id={'row-mv-' + i()}
                            label="播放 MV"
                            icon="brand-youtube"
                            feedback="plain"
                            scaleFeedback
                            size={28}
                            glyph={16}
                            color={c().secondary}
                            hoverColor={c().accent}
                            press={() => go({ key: 'mv', title: t().title, id: t().videoHash, track: t() })}
                          />
                        )}
                      </View>
                    )}
                    <View class="w-7 h-7">
                      {reveal() && (
                        <IconButton
                          id={'row-comments-' + i()}
                          label="评论"
                          icon="message-circle"
                          feedback="plain"
                          scaleFeedback
                          size={28}
                          glyph={16}
                          color={c().secondary}
                          hoverColor={c().accent}
                          press={() => go({ key: 'song-comments', title: t().title, track: t() })}
                        />
                      )}
                    </View>
                    <Like track={t()} compact favorite={p.table.favorites} />
                    {p.remove && (
                      <IconButton
                        id={'remove-record-' + i()}
                        label="从播放历史中移除"
                        feedback="plain"
                        scaleFeedback
                        icon="x"
                        size={28}
                        glyph={16}
                        press={() => p.remove?.(t())}
                      />
                    )}
                  </View>
                </View>
                {!!g().album && (
                  <View class="pr-3" testID={'song-album-' + i()} style={{ width: g().album }}>
                    <TrackLink query={p.query} compact current={current()} track={t()} />
                  </View>
                )}
                {!!g().duration && (
                  <View class="pl-2" testID={'song-duration-' + i()} style={{ width: g().duration }}>
                    <Label
                      text={clock(t().duration)}
                      size={12}
                      color={current() ? c().accent : c().secondary}
                    />
                  </View>
                )}
              </View>
            )}
          </>
        )
      }}
    </List>
  )
}

export function TrackLink(p: {
  inverse?: boolean
  track: Track
  artist?: boolean
  query?: string
  compact?: boolean
  current?: boolean
}) {
  const field = () => (p.query ? display(p.track, p.artist ? 'artist' : 'album') : undefined)
  const label = () => field()?.text || (p.artist ? p.track.artist : p.track.album)
  const id = () => (p.artist ? p.track.artistId : p.track.albumId)
  const hover = signal(false)
  return (
    <View
      class="shrink min-w-0"
      classList={{ 'cursor-pointer': !!id() }}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      onPress={
        id()
          ? () =>
              go({
                key: p.artist ? 'author' : 'album',
                title: label(),
                id: String(id()),
                artwork: p.artist ? undefined : p.track.artwork || p.track.cover,
              })
          : undefined
      }
    >
      <Label
        marks={field()?.highlights}
        match={p.query}
        text={label() || (p.artist ? '未知歌手' : p.compact ? '-' : '未知专辑')}
        size={p.compact && p.artist ? 12 : 13}
        weight={p.compact && p.artist ? 500 : 400}
        lineHeight={p.compact ? 18 : undefined}
        color={
          p.current || (id() && hover())
            ? p.inverse
              ? '#79baff'
              : c().accent
            : p.inverse
              ? '#ffffffb3'
              : c().secondary
        }
      />
    </View>
  )
}
