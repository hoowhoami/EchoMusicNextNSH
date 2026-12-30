import { computed, List, untracked, View, type JSX } from 'nsh'
import { ContentCard, type Entry } from './ContentCard'
import { dataWindow, listSlots, type RangeSource } from './dataWindow'
import type { Page } from './Page'
import type { Paging } from '../discovery/paging'
import { metrics, palette } from './theme'

export function CardGrid(p: {
  id: string
  prefix: string
  source?: RangeSource<Entry>
  page: Page
  pages?: Paging
  grid: { tile: number; columns: number; stride: number }
  kind: string
  directory?: boolean
  header?: () => JSX.Element
  footer?: JSX.Element
  bottom?: number
  report?: (n: number) => void
}) {
  const columns = () => p.grid.columns
  const initial = untracked(() => {
    const y = p.page.offset() - p.page.inset() - 16 - (p.header ? 36 : 0)
    const last = Math.floor(((p.source?.length ?? 0) - 1) / columns())
    return Math.max(0, Math.min(last, Math.floor(y / p.grid.stride))) * columns()
  })
  const window = dataWindow(() => p.source, {
    initial,
    span: untracked(columns) * 3,
    columns,
    report: p.report,
  })
  // Recycled offscreen cells must not start independent shimmer animations.
  const artist = () => p.kind === 'author'
  const side = () => (artist() && !p.directory ? Math.min(180, p.grid.tile * 0.82) : p.grid.tile)
  const slots = computed(() => listSlots(p.source?.length ?? 0))
  return (
    <List
      class="flex-1"
      testID={p.id}
      ref={p.page.bind}
      onLayout={p.page.ready}
      onWheel={p.page.interrupt}
      onTouchStartCapture={p.page.interrupt}
      scrollbar={false}
      contentStyle={{
        paddingTop: p.page.inset() + 16,
        paddingLeft: metrics.pageInset,
        paddingRight: metrics.pageInset - 20,
        paddingBottom: p.bottom ?? 0,
      }}
      header={p.header}
      footer={p.footer}
      numColumns={columns()}
      estimatedItemSize={p.grid.stride}
      each={slots()}
      keyExtractor={(slot) => String(slot.index)}
      initialScrollIndex={initial || undefined}
      onViewableItemsChange={(e) => window.visible(e.viewableItems)}
      onScroll={(e) => {
        p.page.scroll(e)
        p.pages?.scroll(e)
      }}
    >
      {(slot) => {
        const loaded = computed(() => window.row(slot().index))
        const ready = computed(() => !!loaded())
        return (
          <>
            {ready() ? (
              <ContentCard
                active={window.imageActive(slot().index)}
                directory={p.directory}
                id={p.prefix + slot().index}
                kind={p.kind}
                item={loaded() ?? {}}
                tile={p.grid.tile}
              />
            ) : (
              <View
                class="pt-1 pr-5 gap-2 items-center"
                style={{ width: p.grid.tile + 20, height: p.grid.stride }}
              >
                <View
                  class="items-center justify-center"
                  style={{ height: p.grid.tile / (p.kind === 'mv' ? 1.78 : 1) }}
                >
                  <View
                    style={{
                      width: side(),
                      height: side() / (p.kind === 'mv' ? 1.78 : 1),
                      backgroundColor: palette().muted,
                      borderRadius: artist() ? side() / 2 : metrics.control,
                    }}
                  />
                </View>
                <View
                  class="h-3 w-3/4 rounded"
                  classList={{ 'self-start': !artist() }}
                  style={{ backgroundColor: palette().muted }}
                />
              </View>
            )}
          </>
        )
      }}
    </List>
  )
}
