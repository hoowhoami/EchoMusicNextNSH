import { cleanup, computed, mount, resource, signal, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { CardGrid } from '../src/ui/CardGrid'
import { Carousel } from '../src/ui/Carousel'
import { cardWriter } from '../src/ui/cardDataset'
import { ContentCard, gridGeometry } from '../src/ui/ContentCard'
import { stickyPage } from '../src/ui/Page'
import { Button, Label } from '../src/ui/controls'
import { applyControlTheme } from '../src/ui/theme'
applyControlTheme()
function Fixture() {
  const writer = cardWriter('search')
  const horizontal = signal(false)
  const positions = new Map<string, number>()
  const peak = signal(0),
    batch = signal(0),
    reads = signal(0)
  const page = stickyPage(
    () => 0,
    () => 0,
    () => 0,
  )
  const width = signal(920)
  const grid = computed(() => gridGeometry(width()))
  const report = (n: number) => peak.update((v) => Math.max(v, n))
  const data = resource(
    () => (horizontal() ? 'slides' : 'grid'),
    async () => {
      const db = writer.start()
      let n = 0,
        source: Awaited<ReturnType<typeof writer.put>>
      for (let i = 0; i < 10; i++) {
        const entries = Array.from({ length: 200 }, (_, j) => ({
          id: i * 200 + j,
          title: '专辑' + (i * 200 + j),
          cover_url: 'https://example.invalid/{size}/tile-' + (i * 200 + j) + '.jpg',
          description: '测'.repeat(256),
        }))
        source = await writer.put(db, entries, n)
        n = source.length
      }
      return {
        length: n,
        read: async (start: number, size: number) => {
          const items = await source!.read(start, size)
          reads.update((v) => v + 1)
          batch.update((v) => Math.max(v, size))
          return items
        },
      }
    },
  )
  let pending: number | undefined
  cleanup(() => cancelAnimationFrame(pending))
  function stream() {
    let frame = 0
    function move() {
      frame++
      const row = frame <= 60 ? frame : 120 - frame
      page.target()?.scrollTo({ y: row * grid().stride, animated: false })
      if (frame < 100) pending = requestAnimationFrame(move)
    }
    pending = requestAnimationFrame(move)
  }
  return (
    <View class="flex-1" onLayout={(e) => width.set(e.bounds.size.width)}>
      <View class="flex-row items-center h-12 gap-2">
        <Button label="连续滚动" press={stream} />
        <Button
          label="跳转"
          press={() => page.target()?.scrollTo({ y: 432 * grid().stride, animated: false })}
        />
        <Button
          label="轮播"
          press={() => {
            horizontal.set(true)
            peak.set(0)
            batch.set(0)
            reads.set(0)
          }}
        />
        <Label text={data.error() ? String(data.error()) : data.state()} />
        <Label text={'行' + Math.round(page.offset() / grid().stride)} />
        <Label text={'峰值' + peak()} />
        <Label text={'批次' + batch()} />
        <Label text={'读取' + reads()} />
      </View>
      {data.state() === 'ready' &&
        (horizontal() ? (
          <View class="px-[30px]">
            <Carousel
              name="fixture"
              source={data()!}
              width={860}
              item={200}
              gap={20}
              height={270}
              positions={positions}
              hovered={false}
              report={report}
              render={(i, item) => (
                <ContentCard id={'slide-' + i()} horizontal tile={200} kind="album" item={item() ?? {}} />
              )}
            />
          </View>
        ) : (
          <CardGrid
            id="grid"
            prefix="tile-"
            source={data()}
            page={page}
            grid={grid()}
            kind="album"
            report={report}
          />
        ))}
    </View>
  )
}
mount(() => (
  <Window id="window" title="卡片窗口">
    {Fixture}
  </Window>
))
