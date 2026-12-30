import { coverRange } from '../ui/coverSource'
import { List, View, computed, signal, type JSX } from 'nsh'
import { PageHeader } from '../ui/Page'
import { DetailTabs } from '../ui/DetailTabs'
import { SongColumns, SongTable, SongSkeleton } from '../ui/SongTable'
import { Button, Field, SongLocateButton, Label } from '../ui/controls'
import { Status } from '../ui/Library'
import { CardGrid } from '../ui/CardGrid'
import { gridGeometry } from '../ui/ContentCard'
import { Comment } from '../discovery/SongDetail'
import { More } from '../discovery/paging'
import { mix, palette as c } from '../ui/theme'
import { details, type Detail } from './data'
import { type DetailService, type Word, message } from './model'
import { DetailHeader } from './Header'
import { DetailDialogs, commands } from './Dialogs'

function Section(p: {
  error?: unknown
  loading: boolean
  empty?: string
  top: number
  retry: () => void
  children: JSX.Element
}) {
  return (
    <>
      {p.loading || p.error || p.empty ? (
        <View class="flex-1" style={{ paddingTop: p.top }}>
          <Status
            title={p.loading ? '正在加载…' : message(p.error) || p.empty || ''}
            busy={p.loading}
            spinnerSize={18}
          >
            {!!p.error && <Button label="重新加载" press={p.retry} />}
          </Status>
        </View>
      ) : (
        p.children
      )}
    </>
  )
}
function Albums(p: { d: Detail }) {
  const d = p.d
  const grid = computed(() => gridGeometry(d.width()))
  const page = d.page,
    pages = d.albumPages
  return (
    <Section
      top={page.inset()}
      error={d.albumFirst.error() || d.albumMatches.error()}
      loading={d.albumFirst.loading() || d.albumMatches.loading()}
      empty={!d.albumRows()?.length ? (d.albumFilter() ? '未找到匹配专辑' : '暂无专辑') : undefined}
      retry={() => (d.albumMatches.error() ? d.albumMatches.refetch() : d.albumFirst.refetch())}
    >
      <CardGrid
        id="artist-albums"
        prefix="artist-album-"
        page={page}
        pages={pages}
        grid={grid()}
        source={d.albumRows()}
        kind="album"
        bottom={48}
      />
    </Section>
  )
}
function Discussion(p: { d: Detail }) {
  const d = p.d
  const page = d.page,
    pages = d.commentPages
  const items = () => pages.result()?.comments ?? []
  const images = coverRange()
  return (
    <Section
      top={page.inset()}
      error={d.commentFirst.error()}
      loading={d.commentFirst.loading()}
      empty={!items().length ? '暂无评论' : undefined}
      retry={() => d.commentFirst.refetch()}
    >
      <List
        class="flex-1"
        testID="detail-comments"
        ref={page.bind}
        onLayout={page.ready}
        onWheel={page.interrupt}
        onTouchStartCapture={page.interrupt}
        scrollbar={false}
        contentStyle={{ paddingHorizontal: 24, paddingTop: page.inset(), paddingBottom: 32 }}
        onViewableItemsChange={(e) => images.visible(e.viewableItems)}
        each={items()}
        keyExtractor={(item, i) => item.id + ':' + i}
        onScroll={(e) => {
          page.scroll(e)
          pages.scroll(e)
        }}
      >
        {(item, i) => <Comment item={item()} active={images.active(i())} />}
      </List>
    </Section>
  )
}

// ArtistWordCloud distributes the high-frequency words around the centre.
// Keep their original indices and never move a word when it becomes active.
function groups(items: Word[], columns: number) {
  const entries = items
    .map((w, source) => ({ ...w, source, count: w.frequency ?? 0 }))
    .sort((a, b) => b.count - a.count)
  const low = entries[entries.length - 1]?.count ?? 0,
    range = (entries[0]?.count ?? 0) - low
  const centre = Math.floor(columns / 2)
  const result = Array.from(
    { length: columns },
    () => [] as ((typeof entries)[number] & { weight: number })[],
  )
  entries.forEach((e, i) => {
    const slot = i % columns,
      step = Math.ceil(slot / 2)
    const distance = i < columns ? step : step * 2 > centre ? columns - step * 2 : step * 2
    const offset = slot % 2 === 1 ? -distance : distance,
      column = result[centre + offset]
    const entry = { ...e, weight: range ? (e.count - low) / range : 0.4 }
    if (offset > 0) column.unshift(entry)
    else column.push(entry)
  })
  return result.filter((g) => g.length)
}
function Cloud(p: { d: Detail }) {
  const d = p.d
  const columns = () => (d.width() - 48 >= 740 ? 7 : d.width() - 48 >= 510 ? 5 : 3)
  const layout = computed(() => groups(d.directory() ?? [], columns()))
  const selected = () => d.wordPages.result()?.total
  const visible = () => Math.max(0, d.wordHeight() - Math.max(0, d.page.offset() - 120))
  const wordWidth = signal(0)
  const corner = () => (d.width() - 48 - 36 - wordWidth()) / 2 - 8
  const separate = () => corner() < 108
  const hover = signal(-1)
  return (
    <View class="overflow-hidden" style={{ height: visible() }} testID="artist-word-slot">
      <View
        class="absolute bottom-0 left-0 right-0 items-center"
        testID="artist-words"
        onLayout={(e) => d.wordHeight.set(e.bounds.size.height)}
      >
        {layout().length > 0 && (
          <View
            class="w-full items-center px-[18px] mt-3 py-3.5 rounded-[10px]"
            style={{ backgroundColor: c().muted }}
          >
            <View
              class="absolute right-[18px] top-3.5"
              style={{ maxWidth: separate() ? Math.max(0, d.width() - 84) : corner() }}
            >
              <Label
                size={12}
                weight={500}
                color={c().secondary}
                text={selected() != null ? '“' + d.word() + '” 匹配 ' + selected() + ' 首' : ''}
              />
            </View>
            <View
              class="flex-row items-center max-w-full"
              onLayout={(e) => wordWidth.set(e.bounds.size.width)}
              style={{
                gap: columns() === 7 ? 14 : 8,
                paddingVertical: separate() ? 24 : 0,
              }}
            >
              {layout().map((group) => (
                <View class="gap-2 items-center shrink min-w-0">
                  {group.map((item) => (
                    <View
                      role="button"
                      focusable
                      testID={'artist-word-' + item.source}
                      accessibilityState={{ selected: item.word === d.word() }}
                      class="flex-row items-center gap-1.5 cursor-pointer rounded-full py-1.5 min-h-8 max-w-full transition-colors duration-120"
                      onMouseEnter={() => hover.set(item.source)}
                      onMouseLeave={() => hover.set(-1)}
                      style={{
                        paddingHorizontal: d.width() < 358 ? 8 : 14,
                        backgroundColor:
                          item.word === d.word()
                            ? c().accent
                            : hover() === item.source
                              ? c().selected
                              : c().accent +
                                Math.round(255 * (0.055 + 0.065 * item.weight))
                                  .toString(16)
                                  .padStart(2, '0'),
                      }}
                      onPress={() => d.selectWord(item.word)}
                    >
                      <Label
                        text={item.word}
                        weight={item.weight >= 0.5 ? 700 : 600}
                        size={Math.round(13 + 7 * item.weight)}
                        color={
                          item.word === d.word()
                            ? '#ffffff'
                            : hover() === item.source
                              ? c().accent
                              : mix(c().text, c().accent, 0.25 + item.weight * 0.55)
                        }
                      />
                      {d.width() >= 358 && item.frequency != null && (
                        <Label
                          text={String(item.frequency)}
                          size={11}
                          weight={500}
                          color={item.word === d.word() ? '#ffffff' : c().secondary}
                        />
                      )}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </View>
        )}
      </View>
    </View>
  )
}
function Toolbar(p: { d: Detail }) {
  const d = p.d
  const small = () => d.artist && d.width() < 740
  const tabWidth = signal(0)
  const fieldWidth = () => {
    if (!d.artist) return d.width() < 410 ? 112 : 160
    if (d.albums()) return 160
    const available = d.width() - 48 - tabWidth() - 36 - (small() ? 8 : 16)
    return Math.max(small() ? 64 : 80, Math.min(160, available))
  }
  const counts = () =>
    small()
      ? {}
      : {
          [d.songLabel]: d.total(),
          专辑: d.albumPages.result()?.total ?? d.info().album_count,
          热词: d.wordPages.result()?.total,
          评论: d.commentPages.result()?.total ?? undefined,
        }
  const table = d.activeTable,
    pages = d.currentPages
  function filter(v: string) {
    d.page.top()
    if (d.albums()) d.albumFilter.set(v)
    else table().filter(v)
  }
  return (
    <View testID="detail-toolbar" class="flex-row items-center h-14" style={{ gap: small() ? 4 : 8 }}>
      <View
        class="absolute left-0 bottom-0 right-0 h-px"
        style={{ backgroundColor: c().border, pointerEvents: 'none' }}
      />
      <DetailTabs
        id="detail-tabs"
        measure={tabWidth.set}
        labels={d.labels}
        counts={counts()}
        value={d.tab()}
        change={d.switchTab}
        top={() => d.page.top(true)}
      />
      {!d.comments() && (
        <View style={{ width: fieldWidth() }}>
          <Field
            height={36}
            id="detail-filter"
            filter="standard"
            placeholder={
              d.albums()
                ? '搜索专辑...'
                : small() || (d.artist && fieldWidth() < 120)
                  ? '搜索'
                  : '搜索歌曲...'
            }
            value={d.albums() ? d.albumFilter() : table().search()}
            change={filter}
            submit={(v) => {
              filter(v)
              if (v.trim()) void (d.albums() ? d.albumPages : pages()).load(() => {})
            }}
          />
        </View>
      )}
      {d.songTab() && <SongLocateButton press={() => table().locate()} />}
    </View>
  )
}
export function DetailPage(p: { service?: DetailService; signedIn?: () => boolean }) {
  const d = details(p.service, p.signedIn),
    actions = commands(d)
  const loading = () => (d.words() ? d.directory.loading() || d.wordFirst.loading() : d.first.loading())
  const error = () => (d.words() ? d.directory.error() || d.wordFirst.error() : d.first.error())
  const pages = () => (d.albums() ? d.albumPages : d.comments() ? d.commentPages : d.currentPages())
  const count = () =>
    d.albums()
      ? d.albumPages.result()?.cards.length
      : d.comments()
        ? d.commentPages.result()?.comments.length
        : d.currentPages().result()?.snapshot.slots.length
  function retry() {
    if (d.words()) {
      if (d.directory.error()) d.directory.refetch()
      else d.wordFirst.refetch()
    } else d.reload()
  }
  return (
    <View
      class="flex-1 min-h-0 overflow-hidden"
      testID="detail-page"
      onLayout={(e) => d.width.set(e.bounds.size.width)}
    >
      {d.comments() ? (
        <Discussion d={d} />
      ) : d.albums() ? (
        <Albums d={d} />
      ) : loading() ? (
        <SongSkeleton table={d.activeTable()} top={d.page.inset()} />
      ) : error() || !d.activeTable().count() ? (
        <View class="flex-1" style={{ paddingTop: d.page.inset() }}>
          <Status
            title={
              message(error()) ||
              (d.activeTable().search()
                ? '未找到匹配歌曲'
                : d.words()
                  ? '暂无热词歌曲'
                  : d.book
                    ? '暂无节目'
                    : '暂无歌曲')
            }
          >
            {!!error() && <Button label="重新加载" press={retry} />}
          </Status>
        </View>
      ) : (
        <SongTable
          page={d.page}
          table={d.activeTable()}
          route={d.activeRoute()}
          pages={d.currentPages()}
          playlistRemove={d.canRemove() && !actions.busy() ? actions.remove : undefined}
        />
      )}
      <PageHeader id="detail" page={d.page}>
        <DetailHeader d={d} actions={actions} />
        <Toolbar d={d} />
        {d.words() && <Cloud d={d} />}
        {d.songTab() && <SongColumns table={d.activeTable()} />}
      </PageHeader>
      {pages().result()?.more && (
        <More pages={pages()} count={count() ?? 0} total={pages().result()?.total} />
      )}
      <DetailDialogs d={d} actions={actions} />
    </View>
  )
}
