import {PageMemory} from '../pageMemory'
import { Select } from '../ui/Select'
import { cleanup, computed, resource, signal, Scroll, View, type JSX, type ScrollRef } from 'nsh'
import { query } from '../music'
import { go, revision, current, type Route } from '../state'
import { Button, Label, PageHeading } from '../ui/controls'
import { OptionPicker } from '../ui/OptionPicker'
import { cardWriter, type CardSet } from '../ui/cardDataset'
import { Carousel } from '../ui/Carousel'
import { ContentCard, ContentSkeleton, type Entry } from '../ui/ContentCard'
import { roundedArea } from '../ui/hit'
import { dark, metrics, palette } from '../ui/theme'
import { scrollTheme, BackToTop } from '../ui/Page'

const regions = [
  { id: 'all', label: '全部' },
  { id: 'chn', label: '华语' },
  { id: 'eur', label: '欧美' },
  { id: 'jpn', label: '日本' },
  { id: 'kor', label: '韩国' },
]
const types = [
  { id: '0', label: '推荐' },
  { id: '11292', label: 'Hi-Res' },
]
const positions = new PageMemory<
  Route,
  { slides: Map<string, number>; category: string; region: string; y: number }
>()

function Collection(p: {
  id: string
  name: string
  items?: CardSet
  top: () => number
  bottom: () => number
  error?: unknown
  retry: () => void
  positions: Map<string, number>
  action?: JSX.Element
  album?: boolean
}) {
  const width = signal(0)
  const area = roundedArea(metrics.card)
  const columns = () => Math.max(1, Math.floor((width() + 20) / 200))
  const tile = () => Math.max(1, Math.floor((width() + 20) / columns()) - 20)
  const y = signal(Infinity),
    height = signal(0)
  const active = computed(() => y() < p.bottom() && y() + height() > p.top())
  return (
    <View
      testID={'collection-' + p.id}
      {...area.events}
      onLayout={(e) => {
        area.events.onLayout(e)
        y.set(e.bounds.origin.y)
        height.set(e.bounds.size.height)
        width.set(e.bounds.size.width - 32)
      }}
      class="p-4 gap-4"
      style={{ borderRadius: metrics.card, backgroundColor: dark() ? '#ffffff0f' : '#00000009' }}
    >
      <View class="flex-row items-center h-9">
        <Label text={p.name} fill weight={600} size={15} />
        {p.action}
      </View>
      {width() > 0 &&
        (!active() ? (
          <View style={{ height: p.error || p.items?.length === 0 ? 130 : tile() + 70 }} />
        ) : !p.items && !p.error ? (
          <View class="flex-row gap-5" style={{ height: tile() + 70 }}>
            {Array.from({ length: columns() }, () => (
              <ContentSkeleton tile={tile()} />
            ))}
          </View>
        ) : p.items?.length ? (
          <Carousel
            name={p.id}
            source={p.items!}
            width={width()}
            item={tile()}
            height={tile() + 70}
            gap={20}
            positions={p.positions}
            hovered={area.hover()}
            render={(i, item) => (
              <ContentCard
                id={p.id + '-card-' + i()}
                item={item() ?? {}}
                tile={tile()}
                kind={p.album ? 'album' : 'special'}
                horizontal
              />
            )}
          />
        ) : (
          <View class="h-[130px] justify-center items-center gap-2">
            <Label size={12} text={p.error ? String(p.error) : '暂时没有内容'} color={palette().secondary} />
            {!!p.error && <Button label="重试" press={p.retry} />}
          </View>
        ))}
    </View>
  )
}
export function Explore(p: { source?: typeof query }) {
  const fetch = p.source ?? query
  const route = current()
  const previous = positions.get(route)
  const saved = previous?.slides ?? new Map<string, number>()
  const category = signal(previous?.category ?? '0'),
    region = signal(previous?.region ?? 'all')
  const playlists = cardWriter(),
    curated = cardWriter(),
    records = cardWriter()
  const recommended = resource(
    () => [category(), revision()] as const,
    async ([id], { signal }) => {
      const rows = await fetch<Entry[]>('top_playlist', { category_id: id })
      if (signal.aborted) throw Error('歌单类型已切换')
      return { id, cards: await playlists.put(playlists.start(), rows) }
    },
  )
  const editors = resource(revision, async () => curated.put(curated.start(), await fetch<Entry[]>('top_ip')))
  const albums = resource(revision, async () => {
    const db = records.start()
    const data = await fetch<{ regions: Record<string, Entry[]> }>('top_album')
    return records.sections(
      db,
      regions.slice(1).map((r) => ({ label: r.id, items: data.regions[r.id] ?? [] })),
    )
  })
  const filtered = computed(() =>
    region() === 'all' ? albums()?.all : albums()?.groups.find((g) => g.label === region())?.source,
  )
  let restore = previous?.y ?? 0
  const offset = signal(restore)
  cleanup(() => {
    positions.set(route, { slides: saved, category: category(), region: region(), y: offset() })
  })
  let scroll: ScrollRef | undefined
  const viewport = signal(0),
    origin = signal(0)
  const top = () => offset() - origin()
  const bottom = () => top() + viewport()
  return (
    <View class="flex-1">
      <Scroll
        ref={(v) => (scroll = v)}
        onLayout={(e) => viewport.set(e.bounds.size.height)}
        onScroll={(e) => offset.set(e.offset.y)}
        class="flex-1"
        testID="playlist-square"
        scrollbar={scrollTheme()}
        contentStyle={{ paddingBottom: 32 }}
      >
        <PageHeading flowing title="推荐歌单" subtitle="为每一种心情，找到合拍的歌单">
          <Button
            label="分类歌单"
            id="open-categories"
            plain
            icon="chevron-right"
            after
            press={() => go('playlist-categories')}
          />
        </PageHeading>
        <View
          class="gap-8"
          onLayout={(e) => {
            origin.set(e.bounds.origin.y)
            if (
              scroll &&
              restore > 0 &&
              viewport() &&
              e.bounds.size.height + e.bounds.origin.y + 32 >= restore + viewport()
            ) {
              scroll.scrollTo({ y: restore, animated: false })
              restore = 0
            }
          }}
          style={{ paddingHorizontal: metrics.pageInset }}
        >
          <Collection
            id={'recommended-' + category()}
            name="推荐歌单"
            positions={saved}
            top={top}
            bottom={bottom}
            items={recommended()?.id === category() ? recommended()?.cards : undefined}
            error={recommended.error()}
            retry={() => recommended.refetch()}
            action={
              <Select
                id="playlist-type"
                title="推荐歌单类型"
                choices={types}
                value={category()}
                change={category.set}
              />
            }
          />
          <Collection
            id="editors"
            name="编辑精选"
            positions={saved}
            top={top}
            bottom={bottom}
            items={editors()}
            error={editors.error()}
            retry={() => editors.refetch()}
          />
          <Collection
            id={'albums-' + region()}
            album
            name="新碟上架"
            positions={saved}
            top={top}
            bottom={bottom}
            items={filtered()}
            error={albums.error()}
            retry={() => albums.refetch()}
            action={
              <OptionPicker
                id="album-region"
                title="专辑分类"
                label={regions.find((t) => t.id === region())!.label}
                value={region()}
                choices={[{ items: regions }]}
                change={region.set}
              />
            }
          />
        </View>
      </Scroll>
      <BackToTop id="explore" offset={offset()} press={() => scroll?.scrollTo({ y: 0, animated: false })} />
    </View>
  )
}
