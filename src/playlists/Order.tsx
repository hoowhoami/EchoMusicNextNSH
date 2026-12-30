import { Skeleton } from 'shadcn-nsh/skeleton'
import { List, cleanup, signal, computed, reduceMotion, View, windowSize, type ListRef } from 'nsh'
import { loadTrackOrder, type OrderRow } from './trackOrder'
import type { DetailService } from '../details/model'
import { Music } from 'noxus-native'
import { account } from '../music'
import { toast } from '../state'
import { move } from '../layout'
import { reorder, displacement, type Viewport } from '../ui/reorder'
import { SpinBox } from '../shell/PopupControls'
import { IconButton, Label } from '../ui/controls'
import { scrollTheme } from '../ui/Page'
import { floatingPalette as c } from '../ui/theme'
import { Soft } from '../shell/ShellPopup'
import { Footer, Note } from '../profile/Surface'
import {
  modal,
  writing as sidebarWriting,
  dismiss as dismissSidebar,
  refresh,
  snapshot,
  message,
  fixed,
  type Kind,
} from './model'

const height = 52
function Row(p: { item: OrderRow; index: number; active: boolean }) {
  return (
    <View class="flex-row items-center flex-1 px-[11px] gap-2.5">
      <View class="w-2.5 gap-[3px]">
        {[0, 1, 2].map(() => (
          <View class="flex-row gap-[3px]">
            {[0, 1].map(() => (
              <View
                class="w-0.5 h-0.5 rounded-full"
                style={{ backgroundColor: p.active ? c().accent : c().secondary }}
              />
            ))}
          </View>
        ))}
      </View>
      <View class="w-[34px]">
        <Label right text={String(p.index + 1)} color={c().secondary} size={12} />
      </View>
      <Label text={p.item.title} size={13} weight={500} fill />
      {!!p.item.subtitle && (
        <View style={{ maxWidth: '40%' }}>
          <Label right text={p.item.subtitle} size={11} color={c().secondary} />
        </View>
      )}
    </View>
  )
}
export type TrackEditor = {
  api: DetailService
  cloud: string
  title: string
  active: () => boolean
  busy: typeof sidebarWriting
  close: () => void
  save: (revision: string, files: string[]) => Promise<void>
}
export function Order(p: { kind: Kind; tracks?: never } | { tracks: TrackEditor; kind?: never }) {
  const tracks = p.tracks
  const writing = tracks?.busy ?? sidebarWriting
  const dismiss = tracks?.close ?? dismissSidebar
  const narrow = () => windowSize().width < 435
  let live = true
  cleanup(() => {
    live = false
  })
  const current = () => live && owner === account() && (tracks ? tracks.active() : modal() === p.kind)
  let trackOrder: Awaited<ReturnType<typeof loadTrackOrder>> | undefined
  const owner = account()
  const original = signal<OrderRow[]>([]),
    rows = signal<OrderRow[]>([]),
    error = signal(''),
    loading = signal(true)
  const selected = signal(0),
    position = signal(1)
  let revision = '',
    list: ListRef | undefined,
    initial = 0
  const viewHeight = signal(0)
  const viewport: Viewport = { offset: 0 },
    scroll = signal(0)
  const drag = reorder(
    () => rows().length,
    height,
    (from, to) => apply(from, to, false),
    viewport,
  )
  const floating = drag.rows[0],
    moving = () => drag.from() >= 0
  const blocked = () => moving() || writing() || loading() || !rows().length
  const dirty = computed(() => rows().some((v, i) => original()[i] !== v))
  function select(i: number) {
    selected.set(i)
    position.set(i + 1)
  }
  function apply(from: number, to: number, jump = true) {
    rows.set(move(rows(), from, to))
    select(to)
    if (!jump) return
    if (to * height < viewport.offset)
      list?.scrollToIndex({ index: to, viewPosition: 0, animated: !reduceMotion() })
    else if ((to + 1) * height > viewport.offset + viewHeight())
      list?.scrollToIndex({ index: to, viewPosition: 1, animated: !reduceMotion() })
  }
  // A press on a toolbar button need not blur a native text input.
  let commitPosition = () => position()
  function jump(target = commitPosition()) {
    if (!blocked()) apply(selected(), target - 1)
  }
  async function load() {
    error.set('')
    rows.set([])
    original.set([])
    try {
      let values: OrderRow[]
      if (tracks) {
        const order = await loadTrackOrder(tracks.api, tracks.cloud, current)
        if (!current()) return
        trackOrder = order
        values = order.items
      } else {
        const result = await snapshot()
        if (!current()) return
        revision = result.total_revision
        if (!revision) throw Error('缺少列表版本，请重新加载')
        values = result.items
          .filter((v) => v.kind === p.kind && !fixed(v) && v.cloud_list_id)
          .map((v) => ({ id: v.cloud_list_id, title: v.title, subtitle: (v.song_count ?? 0) + ' 首歌曲' }))
      }
      original.set(values)
      rows.set(values)
      select(0)
      error.set('')
    } catch (e) {
      error.set(message(e))
    } finally {
      loading.set(false)
    }
  }
  void load()
  async function save() {
    if (!owner || !current() || blocked() || !dirty()) return
    writing.set(true)
    try {
      if (tracks && trackOrder) {
        await tracks.save(trackOrder.revision, trackOrder.files(rows()))
        return
      }
      await Music.playlistAction(owner.id, {
        action: 'order',
        kind: p.kind,
        revision,
        ids: rows().map((v) => v.id),
      })
      if (owner !== account()) return
      refresh()
      modal.set('')
      toast('已保存歌单顺序')
    } catch (e) {
      error.set(message(e))
    } finally {
      if (tracks || owner === account()) writing.set(false)
    }
  }
  return (
    <>
      <View class="mr-6 gap-3 flex-1">
        <Note text="调整列表顺序并保存到酷狗" size={14} />
        {tracks && <Label text={tracks.title} size={13} weight={500} lines={2} />}
        <Note
          text={
            tracks
              ? '拖动排序，或选中后移动到指定位置。'
              : '拖动排序，或选中后移动到指定位置。默认收藏和我喜欢保持置顶。'
          }
          size={12}
        />
        {!!error() && (
          <View class="flex-row gap-2 items-center">
            <Label fill text={error()} size={12} color="#e45151" />
            <Soft
              height={36}
              strong
              label="重新加载"
              id="playlistReload"
              disabled={writing() || moving() || loading()}
              press={() => {
                loading.set(true)
                void load()
              }}
            />
          </View>
        )}
        {loading() ? (
          <View
            testID="playlistOrderLoading"
            class="h-11 rounded-[10px] overflow-hidden"
          ><Skeleton class="flex-1" /></View>
        ) : (
          <View
            class="flex-row items-center gap-1.5 p-1.5 rounded-[10px]"
            style={{ backgroundColor: c().muted }}
          >
            <Label
              fill
              text={rows().length + (tracks ? ' 首歌曲' : ' 个歌单')}
              size={12}
              color={c().secondary}
            />
            <View class={narrow() ? 'gap-1.5' : 'flex-row items-center gap-1.5'}>
              <View class="flex-row items-center gap-1.5">
                <IconButton
                  icon="arrow-up"
                  size={32}
                  glyph={16}
                  label="上移"
                  id="playlistUp"
                  disabled={blocked() || selected() === 0}
                  press={() => apply(selected(), selected() - 1)}
                />
                <IconButton
                  icon="arrow-narrow-down"
                  size={32}
                  glyph={16}
                  label="下移"
                  id="playlistDown"
                  disabled={blocked() || selected() >= rows().length - 1}
                  press={() => apply(selected(), selected() + 1)}
                />
              </View>
              {!narrow() && <View class="h-4 w-px mx-[5px]" style={{ backgroundColor: c().border }} />}
              <View class="flex-row gap-1.5 items-center">
                <Note text="移到" size={12} />
                <SpinBox
                  id="playlistOrderPosition"
                  small
                  maximum={Math.max(1, rows().length)}
                  label="目标位置"
                  increase="增加一位"
                  decrease="减少一位"
                  suffix="位"
                  disabled={blocked()}
                  value={position()}
                  change={position.set}
                  registerCommit={(commit) => (commitPosition = commit)}
                  submit={jump}
                />
                <Soft
                  strong
                  height={36}
                  label="移动"
                  id="playlistMove"
                  disabled={blocked()}
                  press={() => jump()}
                />
              </View>
            </View>
          </View>
        )}
        <View
          class="overflow-hidden flex-1 justify-center"
          onLayout={(e) => viewHeight.set(e.bounds.size.height)}
        >
          {rows().length ? (
            <List
              testID="playlistOrderList"
              scrollbar={scrollTheme()}
              class="flex-1"
              estimatedItemSize={height}
              each={rows()}
              ref={(v) => (viewport.ref = list = v)}
              onScroll={(e) => {
                viewport.offset = e.offset.y
                if (moving()) scroll.set(viewport.offset)
              }}
            >
              {(item, i) => {
                const hover = signal(false),
                  active = () => selected() === i()
                return (
                  <View
                    testID={'playlistOrderRow-' + i()}
                    class="p-0.5 cursor-grab"
                    style={{
                      height,
                      opacity: drag.from() === i() ? 0 : 1,
                      transform: [
                        { translateY: moving() ? height * displacement(drag.from(), drag.target(), i()) : 0 },
                      ],
                      transitionProperty: 'transform',
                      transitionDuration: moving() && !reduceMotion() ? 150 : 0,
                    }}
                    role="button"
                    accessibilityLabel={item().title}
                    onMouseEnter={() => hover.set(true)}
                    onMouseLeave={() => hover.set(false)}
                    onPress={() => {
                      if (!blocked()) select(i())
                    }}
                    pan={!writing() && rows().length > 1 ? { y: floating.offset } : undefined}
                    panActivation={{ activeOffsetY: 5 }}
                    onPanStart={(e) => {
                      initial = viewport.offset
                      scroll.set(initial)
                      select(i())
                      drag.begin(i(), e)
                    }}
                    onPanEnd={(e) => drag.end(drag.from(), e)}
                  >
                    <View
                      class="flex-1 rounded-md transition-colors duration-120"
                      style={{
                        borderWidth: 1,
                        borderColor: active() ? c().accent + '2e' : 'transparent',
                        backgroundColor: active() ? c().accent + '12' : hover() ? c().hover : 'transparent',
                      }}
                    >
                      <Row item={item()} index={i()} active={active()} />
                    </View>
                  </View>
                )
              }}
            </List>
          ) : loading() ? (
            <View class="absolute inset-0">
              {[0, 1, 2, 3, 4].map((i) => (
                <View class="h-[52px] flex-row gap-4 items-center pl-[14px]">
                  <Skeleton class="w-6 h-3 rounded" />
                  <View class="flex-1 gap-2">
                    <Skeleton
                      class="h-3 rounded"
                      style={{ backgroundColor: c().muted, width: i % 2 ? '76%' : '58%' }}
                    />
                    <Skeleton class="h-[9px] rounded" style={{width: '32%' }} />
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <Label center text="没有可调整顺序的条目" color={c().secondary} />
          )}
          {moving() && (
            <>
              <View
                class="absolute left-0 right-0 rounded-md"
                style={{
                  height,
                  pointerEvents: 'none',
                  top: -scroll(),
                  transform: [{ translateY: drag.slot }],
                  backgroundColor: c().accent + '0c',
                }}
              />
              <View
                testID="playlistOrderGhost"
                class="absolute left-0 right-0 rounded-md"
                style={{
                  height,
                  pointerEvents: 'none',
                  top: drag.from() * height - initial,
                  transform: [{ translateY: floating.offset }, { scale: floating.scale }],
                  backgroundColor: c().panel,
                  boxShadow: '0 3px 10px rgba(0,0,0,.16)',
                }}
              >
                <Row item={rows()[drag.from()]} index={drag.from()} active />
              </View>
            </>
          )}
        </View>
      </View>
      <Footer>
        <Soft
          id="playlistReset"
          strong
          label="还原顺序"
          disabled={!dirty() || blocked()}
          height={36}
          press={() => {
            rows.set(original())
            select(0)
            list?.scrollToOffset({ offset: 0, animated: !reduceMotion() })
          }}
        />
        <Label
          right
          fill
          text={!narrow() && dirty() ? '有未保存的调整' : ''}
          size={12}
          color={c().secondary}
        />
        <Soft strong label="取消" disabled={writing()} height={36} press={dismiss} />
        <Soft
          id="playlistSave"
          label={writing() ? '正在保存…' : '保存顺序'}
          strong
          selected
          height={36}
          disabled={!dirty() || blocked()}
          press={() => void save()}
        />
      </Footer>
    </>
  )
}
