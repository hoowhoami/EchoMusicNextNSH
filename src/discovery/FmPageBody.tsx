import {PageMemory} from '../pageMemory'
import { cleanup, Scroll, signal, View, type JSX } from 'nsh'
import { current, type Route } from '../state'
import type { Track } from '../model'
import { Button, Cover, Icon, Label, Tag } from '../ui/controls'
import { DetailTitle, detailCoverSize } from '../ui/DetailTitle'
import { PageHeader, stickyPage } from '../ui/Page'
import { metrics as m, palette as c } from '../ui/theme'
import { ThemedCover } from '../ui/ThemedCover'

const offsets = new PageMemory<Route, number>()
export function FmPageBody(p: {
  title: string
  range: string
  active: boolean
  current?: Track
  info?: { reason?: string; chips: string[] }
  pool: (pinned: boolean) => JSX.Element
  hero: () => JSX.Element
  error: string
  retry: () => void
}) {
  const route = current()
  const page = stickyPage(
    () => 176,
    () => 56,
    () => 0,
    offsets.get(route),
  )
  cleanup(() => offsets.set(route, page.offset()))
  const pinned = () => page.progress() >= 0.72
  const width = signal(920)
  const below = () => width() < 530
  const cover = () => detailCoverSize(width(), page.progress())
  const details = () =>
    [p.title, p.range, p.current?.title && p.current.title + ' · ' + p.current.artist]
      .filter(Boolean)
      .join('   ')
  return (
    <View class="flex-1 min-h-0" onLayout={(e) => width.set(e.bounds.size.width)}>
      <Scroll
        testID="fm-scroll"
        class="flex-1"
        scrollbar={false}
        ref={page.bind}
        onLayout={page.ready}
        onScroll={page.scroll}
        contentStyle={{ paddingHorizontal: m.pageInset, paddingTop: 196, paddingBottom: 12, gap: 28 }}
      >
        <View class="h-[268px] pt-2">{p.hero()}</View>
        <View
          testID="fm-now"
          class="gap-[18px] p-[22px]"
          style={{
            backgroundColor: c().muted,
            borderRadius: m.dialog,
            borderColor: c().text + '12',
            borderWidth: 1,
          }}
        >
          <Label text="当前播放" size={15} spacing={-0.15} weight={700} />
          {p.current ? (
            <View class="flex-row items-center gap-7">
              <Cover size={180} active={p.active} url={p.current?.artwork || p.current?.cover} />
              <View class="flex-1 min-w-0 gap-3.5">
                <View class="gap-1.5">
                  <Label
                    id="fm-current"
                    text={p.current?.title ?? ''}
                    size={28}
                    weight={700}
                    spacing={-0.84}
                    lineHeight={32.48}
                    lines={0}
                  />
                  <Label
                    text={p.current?.artist ?? ''}
                    color={c().secondary}
                    size={15}
                    weight={600}
                    lines={0}
                  />
                </View>
                {!!p.current?.album && (
                  <Label
                    text={p.current?.album ?? ''}
                    color={c().secondary}
                    lines={0}
                    lineHeight={19.5}
                    weight={600}
                  />
                )}
                {!!p.info?.reason && (
                  <Label
                    text={p.info?.reason ?? ''}
                    color={c().accent}
                    weight={600}
                    lines={0}
                    lineHeight={19.5}
                  />
                )}
                <View class="flex-row flex-wrap gap-2.5">
                  {p.info?.chips.map((text) => (
                    <Tag text={text} color={c().secondary} />
                  ))}
                </View>
              </View>
            </View>
          ) : (
            <View class="h-[180px] justify-center">
              {p.error ? (
                <Label text="暂时没有可展示的推荐内容。" color={c().secondary} />
              ) : (
                <View class="flex-row gap-7 items-center">
                  <View class="w-45 h-45 rounded-md" style={{ backgroundColor: c().muted }} />
                  <View class="flex-1 gap-2">
                    <View class="h-7 rounded" style={{ backgroundColor: c().muted }} />
                    <View class="h-4 w-1/2 rounded" style={{ backgroundColor: c().muted }} />
                  </View>
                </View>
              )}
            </View>
          )}
          {!!p.error && (
            <View class="flex-row items-center gap-2">
              <Label text={p.error} fill lines={0} color={c().secondary} />
              <Button label="重试" id="fm-retry" press={p.retry} />
            </View>
          )}
        </View>
      </Scroll>
      <PageHeader page={page} id="fm">
        <View
          class="flex-row items-start"
          style={{
            height: page.height(),
            gap: 20 - 8 * page.progress(),
            paddingTop: 10 + 2 * page.progress(),
          }}
        >
          <ThemedCover size={cover()} icon="heartbeat" />
          <View class="flex-1 min-w-0 justify-center" style={{ height: 150 - 118 * page.progress() }}>
            <DetailTitle id="fm" text="私人 FM" type="FM" progress={page.progress()} below={below()} />
            {!pinned() && (
              <View
                class="flex-1 min-h-0 justify-evenly"
                style={{
                  opacity: Math.max(0, 1 - page.progress() * 3.5),
                  pointerEvents: page.progress() > 0.4 ? 'none' : 'auto',
                }}
              >
                <Label text="实时推送契合口味的音乐，随反馈动态更新专属歌单。" color={c().secondary} />
                <View class="flex-row items-center gap-1.5">
                  <Icon name="heartbeat" size={12} color={c().secondary} />
                  <Label
                    fill
                    text={details()}
                    size={11}
                    lineHeight={16.5}
                    weight={600}
                    color={c().secondary}
                  />
                </View>
                <View class="max-w-full">{p.pool(false)}</View>
              </View>
            )}
          </View>
          {pinned() && p.pool(true)}
        </View>
      </PageHeader>
    </View>
  )
}
