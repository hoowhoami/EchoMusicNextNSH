import {PageMemory} from '../pageMemory'
import { cleanup, computed, resource, Scroll, signal, View, type JSX } from 'nsh'
import { query } from '../music'
import { current, type Route, revision } from '../state'
import { CardGrid } from '../ui/CardGrid'
import { cardWriter } from '../ui/cardDataset'
import { ContentSkeleton, gridGeometry, type Entry } from '../ui/ContentCard'
import { Button, Label } from '../ui/controls'
import { OptionPicker, type Option } from '../ui/OptionPicker'
import { PageHeader, stickyPage } from '../ui/Page'
import { metrics, palette } from '../ui/theme'

interface DirectoryData {
  groups: { label: string; artists: Entry[] }[]
  sex_filters: Option[]
  type_filters: Option[]
}
interface Category {
  id: string
  name: string
  children: Category[]
}
const positions = new PageMemory<
  Route,
  { sex: string; type: string; category: string; letter: string; y: number }
>()
export function Directory(p: { artists: boolean; source?: typeof query }) {
  const fetch = p.source ?? query
  const width = signal(920)
  const grid = computed(() => {
    const g = gridGeometry(width())
    return p.artists ? { ...g, stride: g.tile + 64 } : g
  })
  const cards = cardWriter()
  const route = current(),
    saved = positions.get(route)
  const sex = signal(saved?.sex ?? '0'),
    type = signal(saved?.type ?? '0:0'),
    category = signal(saved?.category ?? ''),
    letter = signal(saved?.letter ?? '')
  const data = resource(
    () => (p.artists ? { sex: sex(), type: type(), revision: revision() } : null),
    async (params, { signal: abort }) => {
      const [category, musician] = params.type.split(':').map(Number)
      const { groups, ...filters } = await fetch<DirectoryData>('artist_lists', {
        sex: Number(params.sex),
        category,
        musician,
      })
      if (abort.aborted) throw Error('目录已切换')
      const db = cards.start()
      return {
        sex: params.sex,
        type: params.type,
        ...filters,
        ...(await cards.sections(
          db,
          groups.map((g) => ({ label: g.label, items: g.artists })),
        )),
      }
    },
  )
  const artists = () => (data()?.sex === sex() && data()?.type === type() ? data() : undefined)
  const groups = () => artists()?.groups ?? []
  const active = computed(() => {
    if (letter() === '全部' || groups().some((g) => g.label === letter())) return letter()
    return (groups().find((g) => g.label.length > 1) ?? groups()[0])?.label ?? '全部'
  })
  const tags = resource(
    () => (p.artists ? null : { revision: revision() }),
    () => fetch<Category[]>('playlist_tags'),
  )
  const options = computed(() =>
    (tags() ?? []).map((g) => ({
      heading: g.name,
      items: g.children.map((t) => ({ id: t.id, label: t.name })),
    })),
  )
  const chosen = computed(() =>
    options().flatMap((g) => g.items.map((t) => ({ id: t.id, label: g.heading + ' - ' + t.label }))),
  )
  const selected = () => chosen().find((t) => t.id === category()) ?? chosen()[0]
  // A failed tag directory still allows the default playlist request.
  const playlistId = () => selected()?.id ?? '0'
  const playlists = resource(
    () => (p.artists || (!tags() && !tags.error()) ? null : { id: playlistId(), rev: revision() }),
    async ({ id }, { signal: abort }) => {
      const rows = await fetch<Entry[]>('top_playlist', { category_id: id })
      if (abort.aborted) throw Error('分类已切换')
      return { id, cards: await cards.put(cards.start(), rows) }
    },
  )
  const items = computed(() =>
    p.artists
      ? active() === '全部'
        ? artists()?.all
        : groups().find((g) => g.label === active())?.source
      : playlists()?.id === playlistId()
        ? playlists()?.cards
        : undefined,
  )
  const error = () => data.error() || playlists.error() || tags.error()
  const loading = () => (p.artists ? data.loading() : tags.loading() || playlists.loading())
  const showWarning = () => !p.artists && !!error() && !!items()?.length
  const headingHeight = () => (p.artists ? 136 : showWarning() ? 144 : 96)
  const page = stickyPage(
    () => headingHeight() + 16,
    headingHeight,
    () => 0,
    saved?.y,
  )
  cleanup(() => {
    positions.set(route, {
      sex: sex(),
      type: type(),
      letter: letter(),
      category: category(),
      y: page.offset(),
    })
  })
  function retry() {
    if (p.artists) data.refetch()
    else if (tags.error() && !playlists.error()) tags.refetch()
    else playlists.refetch()
  }
  function letters(): JSX.Element {
    return (
      <Scroll horizontal scrollbar={false} testID="artist-letters" class="h-9 mr-5">
        <View class="flex-row items-start gap-0.5">
          {['全部', ...groups().map((g) => g.label)].map((v) => (
            <Button
              id={'letter-' + v}
              label={v}
              small
              selected={v === active()}
              press={() => {
                if (v === active()) return
                page.top()
                letter.set(v)
              }}
            />
          ))}
        </View>
      </Scroll>
    )
  }
  const filters = (id: string, name: string, items: Option[], value: string, change: (v: string) => void) => (
    <OptionPicker
      id={id}
      title={name + '筛选'}
      width={360}
      label={name + ': ' + (items.find((t) => t.id === value)?.label ?? '全部')}
      choices={[{ items }]}
      value={value}
      change={(v) => {
        if (v === value) return
        page.top()
        change(v)
      }}
    />
  )
  const empty = () =>
    error()
      ? String(error()).replace(/^Error: /, '')
      : !p.artists
        ? '暂时没有歌单'
        : sex() !== '0' || type() !== '0:0' || !!groups().length
          ? '当前筛选下暂无歌手'
          : '暂无歌手'
  const retryButton = () => <Button id="directory-retry" label="重试" press={retry} />
  return (
    <View class="flex-1 overflow-hidden" onLayout={(e) => width.set(e.bounds.size.width)}>
      {loading() && !items()?.length ? (
        <View
          class="flex-row flex-wrap gap-5"
          style={{ paddingTop: page.inset() + 16, paddingHorizontal: metrics.pageInset }}
        >
          {Array.from({ length: grid().columns * 2 }, () => (
            <ContentSkeleton tile={grid().tile} artist={p.artists} />
          ))}
        </View>
      ) : (
        <CardGrid
          id="directory-grid"
          prefix="directory-card-"
          page={page}
          grid={grid()}
          source={items()}
          directory={p.artists}
          kind={p.artists ? 'author' : 'special'}
          bottom={p.artists ? 40 : 32}
          header={p.artists ? letters : undefined}
          footer={
            !items()?.length ? (
              <View class="items-center justify-center mr-5 gap-2" style={{ height: p.artists ? 220 : 180 }}>
                <Label text={empty()} color={palette().secondary} size={13} />
                {!!error() && retryButton()}
              </View>
            ) : undefined
          }
        />
      )}
      <PageHeader page={page} id="directory">
        <View class="justify-end" style={{ height: page.height() }}>
          <View style={{ height: headingHeight() }}>
            <View class="grow items-start justify-center">
              <Label
                id="directory-heading"
                text={p.artists ? '歌手推荐' : '分类歌单'}
                size={24}
                lineHeight={29}
                weight={600}
                spacing={-0.6}
              />
            </View>
            <View style={{ height: p.artists ? 16 : 12 }} />
            <View class="grow justify-center">
              <View
                testID="directory-filters"
                class="flex-row items-center"
                style={{ gap: p.artists ? 12 : 5 }}
              >
                {p.artists ? (
                  <>
                    {filters('sex', '性别', data()?.sex_filters ?? [], sex(), sex.set)}
                    {filters('artist-type', '类型', data()?.type_filters ?? [], type(), type.set)}
                  </>
                ) : (
                  <>
                    <Label
                      text="按喜欢的分类发现歌单"
                      size={12}
                      lineHeight={15}
                      color={palette().secondary}
                      fill
                    />
                    <OptionPicker
                      id="playlist-category"
                      title="歌单分类"
                      label={selected()?.label ?? '全部'}
                      choices={options()}
                      value={selected()?.id ?? '0'}
                      change={(v) => {
                        if (v === playlistId()) return
                        page.top()
                        category.set(v)
                      }}
                    />
                  </>
                )}
              </View>
            </View>
            {showWarning() && (
              <View class="h-12 pt-3 flex-row items-center gap-2">
                <Label text={empty()} fill color={palette().secondary} />
                {retryButton()}
              </View>
            )}
          </View>
        </View>
      </PageHeader>
    </View>
  )
}
