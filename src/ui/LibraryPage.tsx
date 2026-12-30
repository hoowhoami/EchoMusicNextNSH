import {PageMemory} from '../pageMemory'
import type { ListSelection } from 'noxus-native'
import { DetailTitle, detailCoverSize } from './DetailTitle'
import { DetailTabs } from './DetailTabs'
import { stickyPage, PageHeader, type Page } from './Page'
import type { Paging } from '../discovery/paging'
import { cleanup, computed, signal, View, type JSX } from 'nsh'
import { playDate } from '../history'
import { favoritesRevision, historyRevision, filesRevision, pick, removeHistory } from '../music'
import type { Track } from '../model'
import { current, close, popup, toggle, type Route } from '../state'
import { CatalogActions, Status } from './Library'
import { DetailArtwork } from './ImagePreview'
import { HistoryStats } from './HistoryStats'
import { songTable, SongColumns, SongTable, SongSkeleton } from './SongTable'
import { Modal } from './Surface'
import { Button, IconButton, Field, Icon, SongLocateButton, Label } from './controls'
import { metrics, palette as c } from './theme'

export type Detail = {
  title: string
  type: string
  subtitle?: string
  artwork: string
  previewTitle: string
  round?: boolean
  items: Track[]
  count?: number
}
const positions = new PageMemory<
  Route,
  { y: number; sort: number; filter: string; stats: boolean; tabOffsets: Map<string, number> }
>()
export function LibraryPage(p: {
  snapshot?: import('./songDataset').Snapshot
  history?: boolean
  files?: boolean
  detail?: Detail
  pages?: Paging
  route?: Route
  cover?: (size: number) => JSX.Element
  actions?: (pinned: boolean, reset: () => void) => JSX.Element
  tool?: (pinned: boolean, reset: () => void) => JSX.Element
  showSort?: boolean
  alternate?: { content: (page: Page) => JSX.Element; filter: (page: Page) => JSX.Element }
  empty?: () => JSX.Element
  metadataIcon?: import('../icons').Glyph
  preserveFilter?: boolean
  stateKey?: Route
  tabs?: (switchTab: (from: string, to: string) => void, top: () => void) => JSX.Element
  secondary?: () => JSX.Element
  metadata?: string[]
  busy?: boolean
  error?: string
  retry?: () => void
  intro?: () => void
}) {
  const local = p.history
    ? { shelf: 'history', revision: historyRevision }
    : p.files
      ? { shelf: 'files', revision: filesRevision }
      : p.history === false
        ? { shelf: 'favorites', revision: favoritesRevision }
        : undefined
  const source = () => p.detail?.items ?? []
  const route = p.stateKey ?? current(),
    saved = positions.get(route)
  const tabOffsets = saved?.tabOffsets ?? new Map<string, number>()
  const table = songTable(source, false, saved, p.detail ? () => p.snapshot : undefined, local)
  const stats = signal(saved?.stats ?? false)
  const pending = signal<{ target: Track | ListSelection; count: number } | null>(null)
  const expanded = 176,
    toolbar = 56,
    columns = p.showSort === false ? 0 : 44
  const page = stickyPage(
    () => expanded,
    () => 56,
    () => toolbar + (stats() || p.alternate ? 0 : columns),
    saved?.y,
  )
  cleanup(() => {
    positions.set(route, {
      y: page.offset(),
      filter: table.search(),
      sort: table.sort(),
      stats: stats(),
      tabOffsets,
    })
  })
  const { offset, progress, inset } = page
  const width = signal(920)
  const actionWidth = signal(0)
  const below = () => width() < 530
  const compact = () => width() < (p.tool && p.actions ? 660 : 560)
  const tight = () => !!p.tool && width() < 430
  const pinned = () => progress() >= 0.72
  const fade = () => Math.max(0, 1 - progress() * 3.5)
  const size = () => 150 - 118 * progress()
  const artworkSize = () => detailCoverSize(width(), progress())
  const description = () =>
    stats() ? '统计仅包含本机记录的播放次数与收听时长。' : '本机记录按最近播放时间展示。'
  function confirm(target: Track | ListSelection, count = 1) {
    pending.set({ target, count })
    toggle('remove-history')
  }
  function switchTab(from: string, to: string) {
    tabOffsets.set(from, page.offset())
    if (!p.preserveFilter) reset()
    page.restoreOnLayout(tabOffsets.get(to) ?? 0)
  }
  function reset() {
    offset.set(0)
    table.filter('')
    table.sort.set(0)
    page.top()
  }
  return (
    <View
      class="flex-1 min-h-0"
      onLayout={(e) => {
        width.set(e.bounds.size.width)
        if (!columns) table.width.set(e.bounds.size.width - 2 * metrics.pageInset)
      }}
    >
      {p.alternate ? (
        p.alternate.content(page)
      ) : stats() ? (
        <HistoryStats page={page} />
      ) : p.busy || table.stored?.loading() ? (
        <SongSkeleton table={table} top={inset()} />
      ) : p.error || table.stored?.error() ? (
        <View class="flex-1" style={{ paddingTop: inset() }}>
          <Status title={p.error || String(table.stored?.error())}>
            {(p.retry || table.stored) && <Button label="重试" press={p.retry ?? table.stored!.retry} />}
          </Status>
        </View>
      ) : table.count() ? (
        <SongTable
          table={table}
          route={p.route}
          pages={p.pages}
          page={page}
          remove={p.history ? (t) => confirm(t) : undefined}
        />
      ) : p.empty && !table.search() ? (
        <View class="flex-1" style={{ paddingTop: inset() }}>
          {p.empty()}
        </View>
      ) : (
        <View class="flex-1" style={{ paddingTop: inset() }}>
          <Status
            title={
              table.search()
                ? '没有匹配的歌曲'
                : p.history
                  ? '暂无播放历史'
                  : p.detail
                    ? '暂无内容'
                    : p.files
                      ? '尚未添加本地音乐'
                      : '还没有喜欢的歌曲'
            }
          />
        </View>
      )}
      <PageHeader page={page} id="library">
        <View
          class="flex-row items-start"
          testID="library-heading"
          style={{
            height: expanded - progress() * 120,
            gap: 20 - progress() * 8,
            paddingTop: 10 + 2 * progress(),
            paddingBottom: 16 - 4 * progress(),
          }}
        >
          {p.cover ? (
            p.cover(artworkSize())
          ) : p.detail ? (
            <DetailArtwork
              size={artworkSize()}
              title={p.detail.previewTitle}
              round={p.detail.round}
              source={p.detail.artwork}
            />
          ) : (
            <View
              class="items-center justify-center rounded-xl"
              testID="library-cover"
              style={{ width: artworkSize(), height: artworkSize(), backgroundColor: c().selected }}
            >
              <Icon
                name={p.history ? 'clock' : p.files ? 'folder-open' : 'heart-filled'}
                size={Math.max(18, artworkSize() * 0.44)}
                color={c().accent}
              />
            </View>
          )}
          <View class="flex-1 min-w-0 justify-center" style={{ height: size() }}>
            <DetailTitle
              id="library"
              progress={progress()}
              below={below()}
              trailing={pinned() && !p.alternate ? actionWidth() + 12 : 0}
              text={p.detail?.title ?? (p.history ? '播放历史' : p.files ? '本地音乐' : '我最喜爱')}
              type={p.detail?.type ?? (p.history ? 'HISTORY' : p.files ? 'LOCAL' : 'FAVORITES')}
            />
            {!pinned() && (
              <View
                class="flex-1 min-h-0 justify-evenly"
                style={{ opacity: fade(), pointerEvents: progress() > 0.4 ? 'none' : 'auto' }}
              >
                {!!p.detail?.subtitle && (
                  <View
                    testID="library-subtitle"
                    class="flex-row items-center"
                    role={p.intro ? 'button' : undefined}
                    onPress={p.intro}
                  >
                    <Label
                      text={p.detail.subtitle}
                      size={13}
                      weight={600}
                      lineHeight={19.5}
                      color={c().secondary}
                    />
                    {p.intro && <Icon name="chevron-right" size={14} color={c().secondary} />}
                  </View>
                )}
                {p.history && <Label text={description()} size={13} color={c().secondary} weight={600} />}
                <View class="flex-row flex-wrap items-center" style={{ gap: p.metadataIcon ? 12 : 8 }}>
                  <View class="flex-row items-center gap-1.5 mr-1">
                    {p.cover && (
                      <Icon name={p.metadataIcon ?? 'player-play'} size={12} color={c().secondary} />
                    )}
                    <Label
                      text={(p.detail?.count ?? table.size()) + ' 首歌曲'}
                      size={11}
                      color={c().secondary}
                      weight={600}
                    />
                  </View>
                  {p.metadata?.filter(Boolean).map((text) => (
                    <View class="mr-1">
                      <Label text={text} size={11} lineHeight={16.5} weight={600} color={c().secondary} />
                    </View>
                  ))}
                </View>
                {p.secondary?.()}
              </View>
            )}
            {!p.alternate && (
              <View
                class="self-start flex-row items-center"
                testID="library-actions"
                onLayout={(e) => actionWidth.set(e.bounds.size.width)}
                style={
                  pinned()
                    ? { position: 'absolute', right: 0, gap: tight() ? 4 : 8 }
                    : {
                        gap: tight() ? 4 : 8,
                        marginLeft: below() ? -artworkSize() - 20 + 8 * progress() : 0,
                        opacity: fade(),
                        height: Math.min(36, Math.max(0, size() - 34)),
                        pointerEvents: fade() ? 'auto' : 'none',
                      }
                }
              >
                <CatalogActions
                  detail={!!p.detail}
                  compact={compact() && !pinned()}
                  route={p.route}
                  pages={p.pages}
                  pinned={pinned() || compact()}
                  tight={tight()}
                  table={p.snapshot || local ? table : undefined}
                  items={table.items()}
                  removeLocal={p.history ? confirm : undefined}
                />
                {p.files && <Button label="添加音乐" icon="folder-open" press={pick} />}
                {p.actions?.(pinned(), reset)}
                {p.tool?.(pinned(), reset)}
              </View>
            )}
          </View>
        </View>
        <View class="h-14 flex-row items-center justify-between gap-2">
          <View
            class="absolute left-0 bottom-0 right-0 h-px"
            style={{ backgroundColor: c().border, pointerEvents: 'none' }}
          />
          {p.tabs ? (
            p.tabs(switchTab, () => page.top(true))
          ) : p.history ? (
            <DetailTabs
              id="history-tabs"
              top={() => page.top(true)}
              counts={{ 最近: table.size() }}
              labels={['最近', '本机']}
              value={stats() ? '本机' : '最近'}
              change={(v) => {
                if (stats() === (v === '本机')) return
                reset()
                stats.set(v === '本机')
              }}
            />
          ) : (
            <DetailTabs
              id="library-tabs"
              labels={['歌曲']}
              value="歌曲"
              count={p.detail?.count ?? table.size()}
              change={() => {}}
              top={() => page.top(true)}
            />
          )}
          {p.alternate ? (
            p.alternate.filter(page)
          ) : stats() ? (
            <Label text={'最近 ' + playDate(table.stored?.info()?.latest ?? 0)} color={c().secondary} />
          ) : (
            <View class="flex-row items-center gap-2">
              <View style={{ width: width() < 410 ? 112 : 160 }}>
                <Field
                  id="library-filter"
                  height={36}
                  filter="standard"
                  placeholder="搜索歌曲..."
                  value={table.search()}
                  change={(text) => {
                    offset.set(0)
                    table.filter(text)
                  }}
                  submit={(text) => {
                    table.filter(text)
                    if (text.trim() && p.pages?.result()?.more)
                      void p.pages.load(() => table.filter(table.search()))
                  }}
                />
              </View>
              <SongLocateButton press={table.locate} />
            </View>
          )}
        </View>
        {!stats() && !p.alternate && columns > 0 && <SongColumns table={table} />}
      </PageHeader>
      <Modal id="history-confirm" open={popup() === 'remove-history'} width={420} height={200} close={close}>
        {() => (
          <View class="flex-1 p-6 gap-3 justify-between">
            <View class="h-8 flex-row items-center">
              <Label fill text="移除播放历史" size={18} weight={700} />
              <IconButton icon="x" label="关闭" size={32} glyph={14} press={close} />
            </View>
            <Label
              text={'确认从本机播放历史移除选中的 ' + pending()?.count + ' 首歌曲？此操作无法撤销。'}
              lines={0}
            />
            <View class="flex-row justify-end gap-2">
              <Button label="取消" press={close} />
              <Button
                selected
                label="确认移除"
                press={() => {
                  if (pending()) void removeHistory(pending()!.target)
                  close()
                  if (!table.count()) offset.set(0)
                }}
              />
            </View>
          </View>
        )}
      </Modal>
    </View>
  )
}
