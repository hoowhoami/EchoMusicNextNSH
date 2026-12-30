import { DrawerSongPlaceholder } from '../ui/SongRow'
import { rowFullyVisible, ScrollBar } from '../ui/Page'
import {
  computed,
  untracked,
  resource,
  keymap,
  List,
  Overlay,
  reduceMotion,
  signal,
  View,
  type ListRef,
} from 'nsh'
import { prepareAdd, prepared } from '../playlists/add'
import {
  activeQueue,
  changeQueue,
  deleteQueue,
  drawerQueues,
  loading,
  playing,
  playFromQueue,
} from '../music'
import { manualKey } from '../queue'
import { Library, type QueueInfo } from 'noxus-native'
import { emptyTrack, listSlots, localSource, songWindow } from '../ui/trackSource'
import { close, popup } from '../state'
import type { Track } from '../model'
import { outsidePress } from '../ui/overlay'
import { Icon, Cover, Field, IconButton, Label, Tag } from '../ui/controls'
import { Status } from '../ui/Library'
import { displacement, reorder, type Viewport } from '../ui/reorder'
import { songMenu } from '../ui/songMenu'
import { floatingPalette as c } from '../ui/theme'

const height = 56
function Description(p: {
  imageActive?: boolean
  index?: number
  track: Track
  active: boolean
  priority?: number
}) {
  return (
    <>
      <Cover
        active={p.imageActive}
        id={p.index == null ? undefined : 'queue-cover-' + p.index}
        url={p.track.artwork || p.track.cover}
        size={46}
      />
      <View class="flex-1 gap-0.5">
        <View class="flex-row items-center gap-1">
          <Label text={p.track.title} fill weight={600} color={p.active ? c().accent : c().text} />
          {p.priority !== undefined && p.priority >= 0 && (
            <Tag text={p.priority === 0 ? '下一首' : '候播'} color={c().accent} />
          )}
        </View>
        <Label
          text={p.track.artist || p.track.album || '本地音乐'}
          size={12}
          color={p.active ? c().accent : c().secondary}
        />
      </View>
    </>
  )
}

export function Queue() {
  const selected = signal(''),
    filter = signal(''),
    finding = signal(false)
  const page = computed(() =>
    Math.max(
      0,
      drawerQueues().findIndex((q) => q.source.key === selected()),
    ),
  )
  const viewed = computed(() => drawerQueues()[page()] ?? activeQueue())
  const key = () => viewed().source.key
  const active = () => viewed() === activeQueue()
  const search = () => key().startsWith('search/')
  const query = computed(() => filter().trim().toLowerCase())
  const request = computed(() =>
    query() ? { shelf: 'queue/' + key(), generation: viewed().generation, sort: 0, text: query() } : null,
  )
  const matches = resource(request, async (view) => ({ view, info: await Library.summary(view, '') }))
  const full = computed(() =>
    localSource(
      { shelf: 'queue/' + key(), generation: viewed().generation, text: '', sort: 0 },
      viewed().count,
    ),
  )
  const source = computed(() => {
    const view = request()
    if (!view) return full()
    const result = matches()
    if (result?.view === view && result.info.generation === view.generation)
      return localSource(view, result.info.length)
  })
  const rows = computed(() => listSlots(source()?.length ?? 0))
  const initialRow = untracked(() => Math.max(0, viewed().index - 6))
  const window = songWindow(source, undefined, initialRow)
  const hovered = signal(-1)
  let list: ListRef | undefined,
    firstLayout = true
  const viewport: Viewport = { offset: 0 }
  const scroll = signal(0)
  let original: QueueInfo | undefined,
    heldTrack: Track | undefined,
    initial = 0
  const drag = reorder(
    () => rows().length,
    height,
    (from, to) => {
      if (popup() === 'queue' && original === viewed() && !query()) changeQueue(viewed(), from, to)
    },
    viewport,
  )
  const busy = () => drag.from() >= 0
  const floating = drag.rows[0]
  const canMove = () => !query() && rows().length > 1
  function jump(i: number, animated = true) {
    list?.scrollToIndex({ index: i, viewPosition: 0.5, animated: animated && !reduceMotion() })
  }
  function top() {
    list?.scrollToOffset({ offset: 0, animated: !reduceMotion() })
  }
  let viewportHeight = 0
  function locate() {
    const filtered = !!query()
    finding.set(false)
    filter.set('')
    const index = viewed().index
    if (index < 0) return
    if (filtered) {
      // The unfiltered list must be bound before addressing its original row.
      requestAnimationFrame(() => jump(index, false))
    } else if (!rowFullyVisible(index * height - viewport.offset, height, viewportHeight)) {
      jump(index, false)
    }
  }
  function step(n: number) {
    const next = drawerQueues()[page() + n]
    if (!next || busy()) return
    finding.set(false)
    selected.set(next.source.key)
    filter.set('')
    hovered.set(-1)
    requestAnimationFrame(() => jump(next.index, false))
  }
  const dismiss = () => {
    if (!prepared()) close()
  }
  const outside = outsidePress(dismiss)
  keymap.bind(
    'mod+f',
    () => {
      if (!busy()) {
        filter.set('')
        finding.set(!finding())
      }
    },
    { when: 'always' },
  )
  keymap.bind({ left: () => step(-1), right: () => step(1) }, { when: 'notEditing' })
  function play(i?: number) {
    if (busy()) return
    const source = viewed()
    selected.set('')
    void playFromQueue(source, i)
  }
  function add() {
    void prepareAdd(full())
  }
  function menu(track: Track, index: number, at: Parameters<typeof songMenu>[1]) {
    const source = viewed()
    void songMenu(track, at, {
      label: '从播放队列移除',
      run: () => void changeQueue(source, index),
    })
  }
  const segment = () => 382 / Math.max(1, drawerQueues().length)
  function clear() {
    void deleteQueue(viewed())
    selected.set('')
    filter.set('')
    finding.set(false)
  }
  return (
    <Overlay class="absolute inset-0" onCancel={dismiss} onPressOutside={outside}>
      <View
        class="absolute inset-0"
        testID="queue-backdrop"
        style={{ backgroundColor: 'rgba(0,0,0,0.12)' }}
        onPress={dismiss}
      />
      <View
        testID="queue-drawer"
        class="absolute top-15.5 bottom-27 right-3 overflow-hidden"
        style={{
          width: 380,
          backgroundColor: c().panel,
          borderRadius: 10,
          boxShadow: c().shadow,
        }}
      >
        <View class="px-4 py-2 gap-1.5 h-[78px]" testID="queue-header">
          <View class="flex-row items-center gap-2 h-7">
            {finding() ? (
              <View class="flex-1">
                <Field
                  height={28}
                  search
                  inputRef={(v) => requestAnimationFrame(() => v.focus())}
                  placeholder="搜索队列"
                  value={filter()}
                  change={(v) => {
                    if (!busy()) {
                      filter.set(v)
                      top()
                    }
                  }}
                  submit={() => jump(0)}
                />
              </View>
            ) : (
              <View class="flex-1 flex-row gap-2 items-baseline">
                <Label
                  text={active() ? '当前' : key() === manualKey ? '待播' : '历史'}
                  size={14}
                  weight={600}
                />
                <Label
                  text={search() ? '搜索结果' : viewed().source.title}
                  weight={700}
                  size={16}
                  fill={!search()}
                />
                {search() && <Label text={viewed().source.title} size={11} color={c().secondary} fill />}
              </View>
            )}
            <IconButton feedback="player" label="关闭" icon="x" size={28} glyph={16} press={close} />
          </View>
          <View class="h-7 flex-row gap-2.5 items-center">
            <View class="w-13.5">
              <Label
                text={(query() ? rows().length : viewed().count) + ' 首'}
                color={c().secondary}
                size={11}
              />
            </View>
            {drawerQueues().length > 1 && (
              <View class="flex-row gap-3">
                <IconButton
                  feedback="player"
                  icon="arrow-left"
                  size={28}
                  width={24}
                  glyph={15}
                  label="上一队列"
                  disabled={!page() || busy()}
                  press={() => step(-1)}
                />
                <IconButton
                  feedback="player"
                  icon="arrow-right"
                  size={28}
                  width={24}
                  glyph={15}
                  label="下一队列"
                  disabled={page() + 1 >= drawerQueues().length || busy()}
                  press={() => step(1)}
                />
              </View>
            )}
            <View class="flex-1" />
            <View class="flex-row gap-1" testID="queue-actions">
              <IconButton
                feedback="player"
                icon="arrow-up"
                size={28}
                glyph={16}
                label="回到顶部"
                disabled={!rows().length || busy()}
                press={top}
              />
              <IconButton
                feedback="player"
                id="queue-locate"
                icon="current-location"
                size={28}
                glyph={16}
                label="定位当前歌曲"
                disabled={!viewed().count || busy()}
                press={locate}
              />
              <IconButton
                feedback="player"
                icon="text-plus"
                size={28}
                glyph={16}
                id="queue-add-to"
                label="添加到"
                disabled={!viewed().count || busy()}
                press={add}
              />
              <IconButton
                feedback="player"
                icon="trash"
                size={28}
                glyph={16}
                label={active() ? '清空当前队列' : '删除历史队列'}
                disabled={!viewed().count || busy()}
                press={clear}
              />
            </View>
          </View>
          {drawerQueues().length > 1 && (
            <View class="absolute bottom-0 left-0 right-0 h-0.5 flex-row items-end gap-0.5">
              {drawerQueues().map(() => (
                <View class="h-px flex-1" style={{ backgroundColor: c().hover }} />
              ))}
              <View
                testID="queue-indicator"
                class="absolute left-0 bottom-0 h-0.5 rounded-sm"
                style={{
                  width: segment() - 2,
                  backgroundColor: c().accent,
                  transform: [{ translateX: page() * segment() }],
                  transitionProperty: 'transform',
                  transitionTimingFunction: 'cubic-bezier(0.333333,1,0.666667,1)',
                  transitionDuration: reduceMotion() ? 0 : 300,
                }}
              />
            </View>
          )}
        </View>
        {!active() && (
          <View class="px-3.5 pt-2 pb-1.5 items-start">
            <View
              testID="queue-resume"
              role="button"
              accessibilityLabel="继续播放"
              class="h-9 flex-row items-center px-3 gap-1.5 rounded-md cursor-pointer transition-colors duration-120"
              style={{ maxWidth: 220, backgroundColor: c().selected }}
              hoverStyle={{ backgroundColor: c().hover }}
              onPress={() => play()}
            >
              <Icon name="play" color={c().accent} size={14} />
              <View class="shrink-0">
                <Label text="继续播放" size={12} weight={700} color={c().accent} />
              </View>
              <Label text={viewed().currentTitle || '这首歌'} size={12} weight={600} color={c().secondary} />
            </View>
          </View>
        )}
        {!rows().length ? (
          <Status
            busy={matches.loading()}
            title={
              matches.error()
                ? String(matches.error())
                : matches.loading()
                  ? '正在查找…'
                  : query()
                    ? '没有匹配的歌曲'
                    : '当前暂无队列'
            }
          />
        ) : (
          <View class="flex-1 mx-2.5">
            <List
              scrollbar={false}
              testID="queue-list"
              class="flex-1"
              initialScrollIndex={initialRow || undefined}
              estimatedItemSize={height}
              each={rows()}
              keyExtractor={(row) => String(row.index)}
              onViewableItemsChange={(e) => window.visible(e.viewableItems)}
              ref={(v) => {
                viewport.ref = list = v
              }}
              onLayout={(e) => {
                viewportHeight = e.bounds.size.height
                if (!firstLayout || viewportHeight <= 0) return
                firstLayout = false
                if ((viewed().index + 1) * height > e.bounds.size.height) jump(viewed().index, false)
              }}
              onScroll={(e) => {
                viewport.offset = e.offset.y
                if (busy()) scroll.set(viewport.offset)
              }}
            >
              {(row, i) => {
                const data = computed(() => window.row(row().index))
                const ready = computed(() => !!data())
                const ordinal = () => data()?.ordinal ?? -1
                const current = computed(() => active() && viewed().index === ordinal())
                const held = () => drag.from() === i()
                const track = () => data()?.track ?? emptyTrack
                return (
                  <>
                    {!ready() ? (
                      <DrawerSongPlaceholder />
                    ) : (
                      <View
                        testID={'song-item-' + track().key}
                        class="flex-row items-center pl-2.5 pr-3 gap-2.5 h-14 rounded-md"
                        onMouseEnter={() => hovered.set(i())}
                        onMouseLeave={() => {
                          if (hovered() === i()) hovered.set(-1)
                        }}
                        onContextMenu={(e) => menu(track(), ordinal(), e.pagePosition)}
                        style={{
                          backgroundColor: current() || hovered() === i() ? c().hover : 'transparent',
                          opacity: held() ? 0 : 1,
                          transform: [
                            {
                              translateY: busy() ? height * displacement(drag.from(), drag.target(), i()) : 0,
                            },
                          ],
                          transitionProperty: 'transform',
                          transitionDuration: busy() && !reduceMotion() ? 150 : 0,
                        }}
                      >
                        <View class="w-13 items-center justify-center">
                          {current() || hovered() === i() ? (
                            <IconButton
                              id={'queue-play-' + i()}
                              icon={current() && playing() ? 'player-pause' : 'play'}
                              glyph={14}
                              feedback="plain"
                              scaleFeedback
                              color={current() ? c().accent : c().text}
                              hoverColor={c().accent}
                              loading={current() && loading()}
                              label={current() && playing() ? '暂停此曲' : '播放此曲'}
                              size={28}
                              disabled={busy() || (current() && loading())}
                              press={() => play(ordinal())}
                            />
                          ) : (
                            <Label text={String(ordinal() + 1)} color={c().secondary} size={12} />
                          )}
                        </View>
                        <View
                          testID={'queue-drag-' + i()}
                          class="flex-1 h-full flex-row items-center gap-2.5"
                          focusable
                          style={{ cursor: canMove() ? (busy() ? 'grabbing' : 'grab') : 'default' }}
                          pan={canMove() ? { y: floating.offset } : undefined}
                          panActivation={{ activeOffsetY: 5 }}
                          onPanStart={(e) => {
                            original = viewed()
                            heldTrack = track()
                            initial = viewport.offset
                            scroll.set(initial)
                            drag.begin(i(), e)
                          }}
                          onPanEnd={(e) => drag.end(drag.from(), e)}
                          onPress={(e) => {
                            if (e.clickCount === 2) play(ordinal())
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') play(ordinal())
                            if (
                              e.modifiers.alt &&
                              canMove() &&
                              !busy() &&
                              (e.key === 'ArrowUp' || e.key === 'ArrowDown')
                            )
                              changeQueue(viewed(), i(), i() + (e.key === 'ArrowUp' ? -1 : 1))
                          }}
                        >
                          <Description
                            index={i()}
                            imageActive={window.imageActive(i())}
                            track={track()}
                            active={current()}
                            priority={data()?.priority == null ? undefined : data()?.priority ? 0 : 1}
                          />
                        </View>
                        <View class="w-7 h-full justify-center items-center">
                          {active() && hovered() === i() && !busy() && (
                            <IconButton
                              feedback="player"
                              id={'queue-remove-' + i()}
                              label="移出队列"
                              size={24}
                              glyph={14}
                              icon="x"
                              press={() => changeQueue(viewed(), ordinal())}
                            />
                          )}
                        </View>
                      </View>
                    )}
                  </>
                )
              }}
            </List>
            <ScrollBar id="queue-scrollbar" target={list} right={-10} bottom={10} />
            {busy() && heldTrack && (
              <>
                <View
                  testID={'queue-slot-' + drag.target()}
                  class="absolute left-0 right-0 h-14 rounded-md"
                  style={{
                    pointerEvents: 'none',
                    top: -scroll(),
                    transform: [{ translateY: drag.slot }],
                    borderWidth: 1,
                    borderColor: c().accent + '40',
                    backgroundColor: c().accent + '0c',
                  }}
                />
                <View
                  testID="queue-floating"
                  class="absolute left-0 right-0 flex-row pl-2.5 pr-3 gap-2.5 items-center h-14 rounded-md"
                  style={{
                    pointerEvents: 'none',
                    top: drag.from() * height - initial,
                    transform: [{ translateY: floating.offset }, { scale: floating.scale }],
                    backgroundColor: c().panel,
                    boxShadow: '0 3px 10px rgba(0,0,0,.16)',
                  }}
                >
                  <View class="w-13 items-center">
                    <Label text={String(drag.from() + 1)} color={c().secondary} />
                  </View>
                  <Description track={heldTrack!} active={active() && viewed().index === drag.from()} />
                  <View class="w-7" />
                </View>
              </>
            )}
          </View>
        )}
      </View>
    </Overlay>
  )
}
