import { DrawerSongPlaceholder } from './SongRow'
import { scrollTheme } from './Page'
import { List, signal, untracked, computed, View, windowSize } from 'nsh'
import { Soft } from '../shell/ShellPopup'
import { Check } from './Check'
import { prepareAdd } from '../playlists/add'
import type { Route } from '../state'
import { playSource } from '../music'
import type { ListSelection } from 'noxus-native'
import { emptyTrack, listSlots, songWindow, type TrackSource, type Choice } from './trackSource'
import { close, toast } from '../state'
import { type Track } from '../model'
import { Cover, IconButton, Icon, Label } from './controls'
import { floatingPalette as c } from './theme'

export type PlaylistRemoval = {
  busy: () => boolean
  confirming: () => boolean
  request: (source: TrackSource, choice: Choice, count: number) => void
}
export function BatchDrawer(p: {
  playlistRemoval?: PlaylistRemoval
  route?: Route
  source: TrackSource
  remove?: (tracks: Track[]) => void
  removeLocal?: (selection: ListSelection, total: number) => void
}) {
  const compact = () => windowSize().width <= 420
  const source = untracked(() => p.source)
  const slots = listSlots(source.length)
  const window = songWindow(() => source)
  const selection = signal(new Set<number>()),
    inverted = signal(false)
  const count = () => (inverted() ? source.length - selection().size : selection().size)
  const checked = (index: number) => selection().has(index) !== inverted()
  const choice = () => ({ indices: [...selection()], inverted: inverted() })
  const busy = () => !!p.playlistRemoval?.busy()
  function toggle(i: number) {
    if (busy()) return
    const next = new Set(selection())
    if (next.has(i)) next.delete(i)
    else next.add(i)
    selection.set(next)
  }
  async function remove() {
    if (p.playlistRemoval) return p.playlistRemoval.request(source, choice(), count())
    if (source.view && p.removeLocal) return p.removeLocal({ view: source.view, ...choice() }, count())
    if (!p.remove) return
    if (count() > 300) return toast('单次最多移除 300 首')
    const indices = Array.from({ length: source.length }, (_, i) => i).filter(checked)
    const tracks: Track[] = []
    for (let start = 0; start < indices.length;) {
      let end = start + 1
      while (end < indices.length && indices[end] === indices[end - 1] + 1 && end - start < 128) end++
      tracks.push(...(await source.read(indices[start], end - start)).map((row) => row.track))
      start = end
    }
    p.remove(tracks)
  }
  return (
    <View class="flex-1">
      <View class="mx-6 flex-row gap-3 items-center pt-4 pb-[14px]">
        <View
          class="items-center justify-center rounded-[10px] w-[42px] h-[42px]"
          style={{ backgroundColor: c().accent + '1a' }}
        >
          <Icon name="list" size={22} color={c().accent} />
        </View>
        <Label fill text="批量操作" weight={600} size={18} />
        <IconButton icon="x" label="关闭" size={32} glyph={14} press={close} />
      </View>
      <View
        class="flex-row items-center gap-3 mx-5 px-2 pt-2.5 pb-3 mb-2.5"
        style={{ borderBottomWidth: 1, borderColor: c().outline }}
      >
        <Check
          id="batch-all"
          disabled={busy()}
          label="全选歌曲"
          checked={!count() ? false : count() === source.length ? true : 'mixed'}
          press={() => {
            inverted.set(count() !== source.length)
            selection.set(new Set())
          }}
        />
        <Label text={count() + '/' + source.length} weight={600} size={12} color={c().secondary} />
      </View>
      <List
        contentStyle={{ paddingHorizontal: 20 }}
        scrollbar={scrollTheme()}
        class="flex-1 mb-2"
        testID="batch-list"
        each={slots}
        onViewableItemsChange={(e) => window.visible(e.viewableItems)}
        estimatedItemSize={64}
      >
        {(_, i) => {
          const loaded = computed(() => window.track(i()))
          const ready = computed(() => !!loaded())
          const item = () => loaded() ?? emptyTrack
          return (
            <>
              {!ready() ? (
                <DrawerSongPlaceholder batch />
              ) : (
                <View
                  testID={'batch-' + i()}
                  role="checkbox"
                  focusable
                  accessibilityLabel={'选择歌曲：' + item().title}
                  accessibilityState={{ checked: checked(i()) }}
                  onPress={() => toggle(i())}
                  class="h-16 flex-row items-center gap-2 px-2 rounded-[6px] cursor-pointer"
                  style={{ backgroundColor: checked(i()) ? c().accent + '1f' : 'transparent' }}
                  hoverStyle={{ backgroundColor: checked(i()) ? c().accent + '1f' : c().hover }}
                >
                  <Check checked={checked(i())} />
                  <Cover
                    id={'batch-cover-' + i()}
                    size={42}
                    active={window.imageActive(i())}
                    url={item().artwork || item().cover}
                  />
                  <View class="flex-1 gap-0.5">
                    <Label text={item().title} size={13} weight={600} />
                    <Label text={item().artist || ''} size={12} color={c().secondary} />
                  </View>
                </View>
              )}
            </>
          )
        }}
      </List>
      <View
        testID="batchFooter"
        class={compact() ? 'flex-row gap-2 py-3 px-[14px]' : 'flex-row gap-2 py-4 px-5'}
        style={{ borderTopWidth: 1, borderColor: c().outline }}
      >
        <View class="flex-1 flex-row flex-wrap gap-2">
          <Soft
            id="batchPlay"
            strong
            selected
            height={36}
            label="播放"
            before="play"
            glyphSize={16}
            disabled={!count() || busy()}
            press={() => void playSource(source, undefined, p.route, choice())}
          />
          <Soft
            id="batchAddTo"
            strong
            height={36}
            label="添加到"
            before="text-plus"
            glyphSize={16}
            disabled={!count() || busy()}
            press={() => void prepareAdd(source, choice())}
          />
        </View>
        {(p.playlistRemoval || p.remove || p.removeLocal) && (
          <Soft
            id={p.playlistRemoval ? 'batchRemove' : 'batch-remove'}
            loading={busy()}
            strong
            height={36}
            label="移除"
            before="trash"
            glyphSize={16}
            tone="danger"
            disabled={!count() || busy()}
            press={() => void remove().catch((e) => toast(String(e)))}
          />
        )}
      </View>
    </View>
  )
}
