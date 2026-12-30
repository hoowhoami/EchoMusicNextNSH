import {PageMemory} from '../pageMemory'
import { PersonalFm, type FmSource } from './PersonalFm'
import { RecommendationSkeleton } from './RecommendationSkeleton'
import { scrollTheme, BackToTop } from '../ui/Page'
import { roundedArea } from '../ui/hit'
import { canOpenGroup, openGroup, geometry, RecommendationCarousel, StyleFilter } from './Recommendations'
import {
  cleanup,
  computed,
  resource,
  Scroll,
  signal,
  View,
  type Signal,
  type ViewRef,
  type ScrollRef,
} from 'nsh'
import { cards } from '../layout'
import { Button, Icon, IconButton, Label, PageHeading, InlineCount } from '../ui/controls'
import { SongCard } from '../ui/SongCard'
import { OrderEditor } from '../ui/OrderEditor'
import { metrics as m, palette as c, dark } from '../ui/theme'
import { current, type Route, layout, go, toggle, popup, revision } from '../state'
import { account } from '../music'
import { playPreview, previewsForPage, type Preview } from './preview'
import { fetchFeed, type StyleGroup } from './feed'

type Preference = { ids: string[]; groups: StyleGroup[] }
type Previews = ReturnType<typeof previewsForPage>
function SongPreviews(p: {
  name: string
  feed: Preview
  columns: number
  active: boolean
  open: () => void
}) {
  const rows = resource(
    () => p.feed,
    (feed) => feed.slides.read(0, Math.min(6, feed.length)),
  )
  return (
    <View testID={'song-previews-' + p.name} style={{ height: previewHeight(p.feed, p.columns) }}>
      <View class="flex-row flex-wrap -mr-3" style={{ display: p.active ? 'flex' : 'none' }}>
        {rows.error() ? (
          <Button label="重试" press={() => rows.refetch()} />
        ) : (
          rows()?.map(({ track, story }, i) => (
            <View class="pr-3 h-21" style={{ width: p.columns === 2 ? '50%' : '100%' }}>
              <SongCard
                id={'recommendation-' + p.name + '-' + i}
                track={track!}
                story={story}
                open={p.name === '3107' ? p.open : undefined}
                play={() => playPreview(p.feed, p.name, i, track)}
              />
            </View>
          ))
        )}
      </View>
    </View>
  )
}
function previewHeight(feed: Preview, columns: number) {
  return Math.ceil(Math.min(6, feed.length) / columns) * 84
}
function Section(p: {
  name: string
  place: (name: string, y: number, h: number) => void
  viewport: () => number
  resizing: () => boolean
  fmSource?: FmSource
  bottom: () => number
  previews: Previews
  positions: Map<string, number>
  preference: Signal<Preference | undefined>
}) {
  const title = cards[p.name].label
  const tags = () => (p.name === 'style' ? p.preference()?.ids : undefined)
  const width = signal(800)
  // A resize changes layout only. The mounted preview owns an async six-song
  // read, so the branch selecting its owner must not subscribe to every width.
  const columns = computed(() => (width() >= 652 ? 2 : 1))
  const area = roundedArea(m.card),
    hover = area.hover
  const height = signal(0)
  const top = signal(Infinity)
  const guest = () => p.name === 'fm' && !account()
  const demand = computed(() => top() < p.bottom())
  const active = computed(() => demand() && top() + height() > p.bottom() - p.viewport())
  // A switch from two columns to one adds at most three 84 pt rows.
  // Reuse an already visible preview through that displacement only. Never
  // start a read for the next section just because the window is resizing.
  const showSongs = computed<boolean>(
    (shown) => active() || (!!shown && p.resizing() && top() >= p.bottom() && top() - p.bottom() <= 3 * 84),
  )
  const requested = computed(() => demand() || showSongs())
  const feed = resource(
    () => (requested() && p.name !== 'fm' ? { generation: revision(), ids: tags() ?? [] } : null),
    ({ generation, ids }) => p.previews.request(p.name, ids, generation),
  )
  const error = () => {
    const cause = feed.error()
    return cause instanceof Error ? cause.message : String(cause ?? '')
  }
  function previewsRetry() {
    p.previews.remove(p.name)
    feed.refetch()
  }
  const length = () => feed()?.length ?? 0
  const groups = () => feed()?.groups ?? 0
  // Filtered responses may omit the option directory. Keep the directory
  // from the last explicit selection across both refresh and card reorder.
  const styles = () => (feed()?.styles.length ? feed()!.styles : (p.preference()?.groups ?? []))
  const selected = () =>
    tags() ?? styles().flatMap((group) => group.child.filter((tag) => tag.default === 1).map((tag) => tag.id))
  const open = () => {
    const group = feed()?.only
    if (group) openGroup(p.name, group)
    else if (p.name === 'style') go({ key: p.name, tags: selected() })
    else go(p.name)
  }
  const grouped = () => !!groups() || p.name === '3102' || p.name === '3103'
  const more = () => !grouped() || groups() === 1
  const info = ['daily', 'style', '3014'].includes(p.name)
  const titleWidth = signal(0),
    actionWidth = signal(0)
  const inline = computed(
    () => width() - (more() ? actionWidth() + 8 : 0) >= titleWidth() + 12 + (p.name === 'style' ? 168 : 120),
  )
  const subtitle = () =>
    feed()?.subtitle.trim() ||
    error() ||
    (!feed() ? '正在准备推荐' : feed()?.total ? feed()?.total + ' 首歌曲' : '暂无推荐内容')
  const groupIndex = signal(0)
  const information = () => (
    <View
      testID={'card-info-' + p.name}
      class="h-7 min-w-0 flex-row gap-1.5 items-center"
      style={{ flex: inline() ? 1 : undefined }}
    >
      {p.name === 'style' ? (
        <StyleFilter
          groupIndex={groupIndex}
          groups={styles()}
          selected={selected()}
          change={(ids) => p.preference.set({ ids, groups: styles() })}
        />
      ) : (
        <>
          <Icon name={p.name === 'daily' ? 'calendar' : 'music'} size={12} color={c().secondary} />
          <Label fill text={subtitle()} size={11} color={c().secondary} />
        </>
      )}
    </View>
  )
  return (
    <View
      testID={'card-' + p.name}
      {...area.events}
      onLayout={(e) => {
        area.events.onLayout(e)
        top.set(e.bounds.origin.y)
        height.set(e.bounds.size.height)
        p.place(p.name, e.bounds.origin.y + 108, e.bounds.size.height)
        width.set(Math.max(0, e.bounds.size.width - 32))
      }}
      class="p-4 gap-4"
      style={{ backgroundColor: dark() ? '#ffffff0f' : '#00000009', borderRadius: m.card }}
    >
      {p.name === 'fm' && !guest() ? (
        demand() ? (
          <PersonalFm width={width()} active={active()} source={p.fmSource} />
        ) : (
          <View class="h-[304px]" />
        )
      ) : (
        <>
          <View class="flex-row items-start gap-2" testID={'card-header-' + p.name}>
            <View class="flex-1 min-w-0 gap-2">
              <View class="h-7 flex-row items-center gap-3">
                <View
                  class="shrink flex-row items-center gap-[3px]"
                  onLayout={(e) => titleWidth.set(e.bounds.size.width)}
                >
                  <Label text={feed()?.title || title} size={15} weight={600} />
                  {p.name !== 'fm' && <InlineCount count={feed()?.total} />}
                  {p.name !== 'fm' && !grouped() && (
                    <View class="ml-[7px]">
                      <IconButton
                        id={'card-play-' + p.name}
                        icon="play"
                        label={'播放' + title}
                        disabled={!length()}
                        round
                        selected
                        previewPlay
                        size={28}
                        glyph={14}
                        press={() => feed() && playPreview(feed()!, p.name)}
                      />
                    </View>
                  )}
                </View>
                {info && inline() && information()}
              </View>
              {info && !inline() && information()}
            </View>
            {more() && (
              <View onLayout={(e) => actionWidth.set(e.bounds.size.width)}>
                <Button
                  id={'card-more-' + p.name}
                  disabled={groups() === 1 && !canOpenGroup(p.name, feed()!.only!)}
                  small
                  plain
                  trailing={p.name !== 'fm'}
                  label="更多"
                  icon="chevron-right"
                  after
                  press={open}
                />
              </View>
            )}
          </View>
          {guest() ? (
            <View class="h-24 items-center justify-center gap-2.5">
              <Label text="登录后，开启你的私人 FM" color={c().secondary} />
              <Button label="前往私人 FM" press={open} />
            </View>
          ) : length() > 0 && (groups() || p.name === '3004' || p.name === '3006') ? (
            !active() ? (
              <View style={{ height: geometry(width(), p.name === '3006').height }} />
            ) : (
              <RecommendationCarousel
                name={p.name}
                width={width()}
                feed={feed()!}
                hovered={hover()}
                positions={p.positions}
              />
            )
          ) : length() > 0 ? (
            showSongs() ? (
              <SongPreviews active={active()} feed={feed()!} columns={columns()} name={p.name} open={open} />
            ) : (
              <View style={{ height: previewHeight(feed()!, columns()) }} />
            )
          ) : error() || feed() ? (
            <View class="h-24 items-center justify-center gap-3">
              <Label center size={12} lines={2} text={error() || '暂时没有推荐内容'} color={c().secondary} />
              {!!error() && (
                <Button
                  label={error().includes('登录') ? '登录' : '重试'}
                  press={() => (error().includes('登录') ? go('login') : previewsRetry())}
                />
              )}
            </View>
          ) : (
            <RecommendationSkeleton active={active()} width={width()} name={p.name} />
          )}
        </>
      )}
    </View>
  )
}
type HomeState = {
  anchor?: { name: string; delta: number }
  positions: Map<string, number>
  preference?: Preference
}
const pages = new PageMemory<Route, HomeState>()
export function Home(p: { source?: typeof fetchFeed; fmSource?: FmSource }) {
  const route = current()
  const page: HomeState = pages.get(route) ?? { positions: new Map() }
  pages.set(route, page)
  const positions = page.positions
  const preference = signal<Preference | undefined>(page.preference)
  const previews = previewsForPage(p.source ?? fetchFeed)
  let anchor!: ViewRef, scroll: ScrollRef | undefined
  const viewport = signal(600),
    offset = signal(0)
  const resizing = signal(false)
  let lastWidth = 0
  let settle: ReturnType<typeof setTimeout> | undefined
  function measure(width: number, height: number) {
    if (lastWidth && (width !== lastWidth || height !== viewport())) {
      resizing.set(true)
      clearTimeout(settle)
      settle = setTimeout(() => resizing.set(false), 160)
    }
    lastWidth = width
    viewport.set(height)
  }

  // HomePage saves a card and its offset, not a pixel position. A preceding
  // section can gain three rows when the window changes to one column.
  const bounds = new Map<string, { y: number; height: number }>()
  let pending: number | undefined
  function place(name: string, y: number, height: number) {
    const last = bounds.get(name)
    bounds.set(name, { y, height })
    if (last?.y === y) return
    if (page.anchor?.name !== name) return
    cancelAnimationFrame(pending)
    pending = requestAnimationFrame(() => {
      if (page.anchor?.name === name && layout.cards().includes(name))
        scroll?.scrollTo({ y: Math.max(0, y + page.anchor.delta), animated: false })
    })
  }
  function capture(y: number) {
    if (y !== offset()) resizing.set(false)
    offset.set(y)
    const name =
      y > 0 &&
      layout.cards().find((key) => {
        const b = bounds.get(key)
        return b && b.y <= y + 33 && b.y + b.height > y + 1
      })
    page.anchor = name ? { name, delta: y - bounds.get(name)!.y } : undefined
  }
  cleanup(() => {
    cancelAnimationFrame(pending)
    clearTimeout(settle)
    page.preference = preference()
  })
  const greeting = () => homeGreeting(new Date().getHours(), account()?.nickname)
  return (
    <View class="flex-1">
      <Scroll
        ref={(v) => (scroll = v)}
        scrollbar={popup() === 'cards' ? false : scrollTheme()}
        testID="home"
        class="flex-1"
        contentStyle={{ paddingBottom: 24 }}
        onLayout={({ bounds }) => measure(bounds.size.width, bounds.size.height)}
        onScroll={(e) => capture(e.offset.y)}
      >
        <PageHeading title="歌曲推荐" subtitle={greeting() + '，发现下一首心动好歌'}>
          <View class="pr-3 -mr-3" ref={(v) => (anchor = v)}>
            <IconButton
              icon="plus"
              color={c().secondary}
              dashed
              label="管理推荐"
              id="manage"
              size={36}
              glyph={25}
              press={() => toggle('cards')}
            />
          </View>
          <OrderEditor name="cards" anchor={anchor} />
        </PageHeading>
        <View class="gap-8" style={{ paddingHorizontal: m.pageInset }}>
          {layout.cards().map((name) => (
            <Section
              name={name}
              place={place}
              previews={previews}
              preference={preference}
              positions={positions}
              viewport={viewport}
              resizing={resizing}
              fmSource={p.fmSource}
              bottom={() => viewport() + offset() - 108}
            />
          ))}
        </View>
      </Scroll>
      <BackToTop id="home" offset={offset()} press={() => scroll?.scrollTo({ y: 0, animated: false })} />
    </View>
  )
}

export function homeGreeting(hour: number, nickname?: string) {
  const part =
    hour < 6
      ? '凌晨好'
      : hour < 9
        ? '早上好'
        : hour < 12
          ? '上午好'
          : hour < 14
            ? '中午好'
            : hour < 18
              ? '下午好'
              : '晚上好'
  return nickname ? 'Hi, ' + nickname + ' ' + part : part
}
