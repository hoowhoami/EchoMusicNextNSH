import { coverRange } from './coverSource'
import { Spinner } from './Spinner'
import { scrollTheme } from './Page'
import type { Paging } from '../discovery/paging'
import { View, List, windowSize, linkedSignal, cleanup, type JSX } from 'nsh'
import { type Track } from '../model'
import { Button, Label, Icon, IconButton } from './controls'
import { SongRow } from './SongRow'
import { palette as c, metrics as m } from './theme'
import type { ListSelection } from 'noxus-native'
import { arraySource, type TrackSource } from './trackSource'
import { prepared } from '../playlists/add'
import { Modal } from './Surface'
import { BatchDrawer, type PlaylistRemoval } from './BatchDrawer'
import { close, toggle, popup, toast, type Route } from '../state'
import { playContext, playSource } from '../music'
import type { Glyph } from '../icons'
export function Status(p: {
  busy?: boolean
  spinnerSize?: number
  title: string
  icon?: Glyph
  children?: JSX.Element
}) {
  return (
    <View class="flex-1 justify-center items-center gap-4 p-6">
      {p.busy ? (
        <Spinner diameter={p.spinnerSize} tint={c().accent} />
      ) : (
        <Icon name={p.icon ?? 'music'} color={c().secondary} size={36} />
      )}
      <Label text={p.title} color={c().secondary} lines={3} />
      {p.children}
    </View>
  )
}
export function CatalogActions(p: {
  playlistRemoval?: PlaylistRemoval
  route?: Route
  pages?: Paging
  items: Track[]
  table?: ReturnType<typeof import('./SongTable').songTable>
  detail?: boolean
  tight?: boolean
  compact?: boolean
  search?: boolean
  pinned?: boolean
  remove?: (tracks: Track[]) => void
  removeLocal?: (selection: ListSelection, total: number) => void
}) {
  const iconSize = () => (p.detail ? (p.compact ? 36 : 34) : 32)
  const disabled = () =>
    !!p.pages?.run().busy || (!(p.table?.count() ?? p.items.length) && !p.pages?.result()?.more)
  const batchRows = linkedSignal<TrackSource | undefined>(() => {
    popup()
    return undefined
  })
  let alive = true
  cleanup(() => (alive = false))
  const complete = (action: (source: TrackSource) => void) => {
    function run() {
      const table = p.table
      if (!table) {
        if (p.items.length) action(arraySource(p.items))
        return
      }
      void table
        .resolve()
        .then((source) => {
          if (alive && source?.length && p.table === table) action(source)
        })
        .catch((e) => {
          if (alive) toast(String(e))
        })
    }
    if (p.pages?.result()?.more) void p.pages.load(run)
    else run()
  }
  const play = () => complete((source) => void playSource(source, undefined, p.route))
  const batch = () =>
    complete((items) => {
      if (!popup()) {
        toggle('batch')
        batchRows.set(items)
      }
    })
  return (
    <View class="flex-row items-center" style={{ gap: p.tight ? 4 : 8 }}>
      {p.search ? (
        <View onContextMenu={batch}>
          <Button
            id="search-play"
            iconOnly={p.compact}
            label="播放"
            icon="play"
            selected
            plain={p.pinned}
            disabled={disabled()}
            press={play}
          />
        </View>
      ) : p.pinned ? (
        <>
          <IconButton
            icon="play"
            label={p.detail ? '播放' : '播放全部'}
            size={iconSize()}
            width={p.tight ? 26 : undefined}
            color={p.detail ? c().accent : undefined}
            disabled={disabled()}
            press={play}
          />
          <IconButton
            icon="list"
            label="批量"
            size={iconSize()}
            width={p.tight ? 26 : undefined}
            disabled={disabled()}
            press={batch}
          />
        </>
      ) : (
        <>
          <Button
            label={p.detail ? '播放' : '播放全部'}
            icon="play"
            selected
            disabled={disabled()}
            press={play}
          />
          <Button label="批量" icon="list" disabled={disabled()} press={batch} />
        </>
      )}
      <Modal
        id="batch-drawer"
        drawer
        open={popup() === 'batch' && !!batchRows()}
        close={() => {
          if (!prepared() && !p.playlistRemoval?.confirming()) close()
        }}
        width={Math.min(420, windowSize().width - (windowSize().width <= 420 ? 16 : 24))}
        height={windowSize().height - (windowSize().width <= 420 ? 146 : 162)}
      >
        {() => (
          <BatchDrawer playlistRemoval={p.playlistRemoval} route={p.route} source={batchRows()!} remove={p.remove} removeLocal={p.removeLocal} />
        )}
      </Modal>
    </View>
  )
}
export function Songs(p: {
  items: Track[]
  remove?: (track: Track) => void
  pages?: Paging
  compact?: boolean
  tools?: JSX.Element
  play?: (t: Track) => void
}) {
  const images = coverRange()
  return (
    <View class="flex-1" style={{ paddingHorizontal: p.compact ? 0 : m.pageInset }}>
      {p.tools ??
        (!p.compact && (
          <View class="flex-row items-center gap-3.5 mb-2.5">
            <CatalogActions items={p.items} pages={p.pages} />
            <Label text={p.items.length + ' 首歌曲'} color={c().secondary} size={12} />
          </View>
        ))}
      <List
        scrollbar={scrollTheme()}
        onScroll={p.pages?.scroll}
        onViewableItemsChange={(e) => images.visible(e.viewableItems)}
        each={p.items}
        style={{ marginHorizontal: p.compact ? 0 : -m.pageInset }}
        contentStyle={{ paddingHorizontal: p.compact ? 0 : m.pageInset }}
        class="flex-1"
        keyExtractor={(item, i) => item.key + ':' + i}
      >
        {(item, i) => (
          <SongRow
            imageActive={images.active(i())}
            track={item()}
            play={() => (p.play ? p.play(item()) : playContext(p.items, i()))}
            remove={p.remove}
          />
        )}
      </List>
    </View>
  )
}
export function Options(p: { labels: string[]; value: string; change: (v: string) => void }) {
  return (
    <View class="flex-row items-center gap-1">
      {p.labels.map((label) => (
        <Button
          small
          label={label}
          selected={p.value === label}
          plain={p.value !== label}
          press={() => p.change(label)}
        />
      ))}
    </View>
  )
}
