import { playlistArtwork } from '../playlists/covers'
import { library as collection, defaultKey, displayPlaylists, menu, snapshot, type Playlist } from '../playlists/model'
import { PlaylistHeader, PlaylistDialogs } from '../playlists/Dialogs'
import { AccountPanel, Avatar, AccountTag } from '../account/AccountPanel'
import { observeProfile, currentUser, level } from '../account/sessions'
import { roundedArea } from '../ui/hit'
import { changeLayout } from '../ui/motion'
import { List, linkedSignal, effect, View, signal, computed, reduceMotion, type ViewRef } from 'nsh'
import { Music } from 'noxus-native'
import { account, playSource } from '../music'
import { readSongs, project } from '../details/model'
import { songWriter, sessionSource, type Snapshot } from '../ui/songDataset'
import { coverViewport } from '../ui/coverSource'
import { TitleBar } from 'nsh/base'
import { groups, shortcuts, library, type Entry, type Editor } from '../layout'
import {
  toast,
  playlistRevision,
  current,
  go,
  layout,
  folds,
  rail,
  overlayNavigation,
  navigationOpen,
  dismissNavigation,
  toggleSidebar,
  saveShell,
  toggle,
  popup,
  hiddenEntries,
} from '../state'
import { metrics as m, palette as c } from '../ui/theme'
import { Label, Icon, IconButton, Cover, Hint, Scroller } from '../ui/controls'
import { Spinner } from '../ui/Spinner'
import { OrderEditor } from '../ui/OrderEditor'

// Width is a layout input for the workspace. A transform would stretch its
// text and leave hit testing at the old edge. Sample one reversible clock.
function sidebarMotion() {
  let cursor = rail() ? 1 : 0
  const phase = linkedSignal(() => (reduceMotion() ? (rail() ? 1 : 0) : cursor))
  effect(() => {
    const target = rail() ? 1 : 0
    if (reduceMotion()) {
      cursor = target
      return
    }
    if (cursor === target) return
    const from = cursor
    const start = performance.now()
    let frame: number
    function step(now: number) {
      const delta = Math.max(0, now - start) / 320
      cursor = target === 1 ? Math.min(1, from + delta) : Math.max(0, from - delta)
      phase.set(cursor)
      if (cursor !== target) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  })
  // Theme.sidebarPhase(resizeProgress, 0.35, 1)
  const progress = computed(() => {
    const t = Math.max(0, (phase() - 0.35) / 0.65)
    return t * t * (3 - 2 * t)
  })
  // Navigation and playlist covers remain available in both layouts.
  const expanded = computed(() => progress() < 1)
  const opacity = computed(() => Math.max(0, 1 - 2 * progress()))
  const width = computed(() => m.sidebar - (m.sidebar - m.rail) * progress())
  const inset = computed(() => m.inset + 5 * progress())
  return { progress, expanded, opacity, width, inset }
}
type SidebarMotion = ReturnType<typeof sidebarMotion>

function Nav(p: { route: string; entry: Entry; motion: SidebarMotion }) {
  const { progress, expanded, opacity, width } = p.motion
  // EchoNavigationButton keeps the row pitch, but limits the painted and
  // interactive surface to a centered square at the end of collapse.
  const height = () => m.navigation + (m.railRow - m.navigation) * progress()
  const inset = () => (Math.max(0, height() - (width() - 2 * p.motion.inset())) * progress()) / 2
  const area = roundedArea(m.control)
  const active = () => current().key === p.route
  return (
    <View
      testID={'nav-' + p.route}
      role="button"
      accessibilityLabel={p.entry.label}
      tooltip={rail() ? <Hint label={p.entry.label} /> : undefined}
      {...area.events}
      onPress={area.press(() => go(p.route))}
      class="flex-row items-center overflow-hidden cursor-pointer transition-colors duration-120"
      style={{
        height: height() - 2 * inset(),
        marginTop: inset(),
        marginBottom: 2 + inset(),
        paddingHorizontal: 9 + 0.5 * progress(),
        gap: 9 * (1 - progress()),
        backgroundColor: active() ? c().selected : area.hover() ? c().muted : 'transparent',
        borderRadius: m.control,
      }}
    >
      <View class="items-center" style={{ width: m.leading + (19 - m.leading) * progress() }}>
        <Icon size={18 + progress()} name={p.entry.icon} color={active() ? c().accent : c().icon} />
      </View>
      <View class="flex-1 min-w-0" style={{ display: expanded() ? 'flex' : 'none', opacity: opacity() }}>
        <Label
          size={14}
          text={p.entry.label}
          color={active() ? c().accent : c().text}
          weight={active() ? 600 : 400}
        />
      </View>
    </View>
  )
}
function defaultPlaylists() {
  const result = new Map<string, string>()
  for (const item of playlists()) {
    const key = defaultKey(item)
    if (key && !result.has(key)) result.set(key, item.title)
  }
  return [...result].map(([key, label]) => ({ key, label }))
}

const playlists = computed(() => displayPlaylists(collection()?.items ?? []))
const playlistStatus = linkedSignal<string>(() => {
  playlistRevision()
  return account() ? '正在加载歌单…' : ''
})
function PlaylistGroup(p: { kind: string; active: (index: number) => boolean; motion: SidebarMotion }) {
  const { progress, opacity, expanded } = p.motion
  const busy = linkedSignal(() => {
    account()
    return ''
  })
  const writer = songWriter()
  async function play(item: Playlist) {
    const owner = account()
    if (!owner || busy() || !item.cloud_list_id) return
    const id = item.cloud_list_id
    busy.set(item.cloud_list_id)
    const db = writer.start()
    try {
      let snapshot: Snapshot | undefined, revision: string | undefined
      for (let page = 1; ; page++) {
        const part = await readSongs(Music, 'cloud', id, page, 'new')
        if (account() !== owner) return
        if (revision && part.revision && revision !== part.revision) throw Error('歌单已更新，请重试')
        revision = part.revision ?? revision
        const { tracks, ordered, files } = project(part.rows, true, true)
        const order = new Map(
          ordered.map((row) => [
            row.file_id,
            row.sort_index ?? row.file_sort_index ?? Number.MAX_SAFE_INTEGER,
          ]),
        )
        const ranks = new Map(tracks.map((t) => [t.key, order.get(files.get(t.key)) ?? Number.MAX_SAFE_INTEGER]))
        snapshot = await writer.put(db, tracks, snapshot, ranks)
        if (account() !== owner) return
        if (!part.more) break
      }
      if (!snapshot.slots.length) return toast('暂无可播放歌曲')
      await playSource(sessionSource(snapshot, snapshot.slots), undefined, {
        key: 'cloud-list',
        id,
        title: item.title,
        artwork: item.cover_url,
      })
    } catch (e) {
      if (account() === owner) toast(String(e).replace(/^Error: /, ''))
    } finally {
      if (account() === owner) busy.set('')
      writer.release(db)
    }
  }
  const items = computed(() =>
    playlists().filter((item) => item.kind === p.kind && !hiddenEntries().includes(defaultKey(item))),
  )
  return (
    <View
      class="overflow-hidden"
      style={{
        marginLeft: 8 - 10 * progress(),
        marginRight: -2 * progress(),
        opacity: items().length ? 1 : opacity(),
        height: items().length ? undefined : 80 * (1 - p.motion.progress()),
      }}
    >
      {items().length ? (
        <List
          viewport="parent"
          each={items()}
          estimatedItemSize={42 + 2 * progress()}
          contentStyle={{ gap: 2, paddingBottom: 2 }}
        >
          {(item, index) => {
            const area = roundedArea(m.control)
            const artwork = playlistArtwork(item)
            const id = () => item().cloud_list_id
            const selected = () => current().key === 'cloud-list' && current().id === id()
            const playing = () => !!busy() && busy() === item().cloud_list_id
            return (
              <View
                role="button"
                testID={'sidebar-list-' + p.kind + '-' + index()}
                accessibilityLabel={item().title}
                onContextMenu={(e) => {
                  if (area.inside(e.position)) menu(item(), e.pagePosition, play)
                }}
                tooltip={rail() ? <Hint label={item().title} /> : undefined}
                class="flex-row items-center transition-colors duration-120 cursor-pointer"
                {...area.events}
                style={{
                  height: 40 + 2 * progress(),
                  paddingHorizontal: 9 - 4 * progress(),
                  gap: 9 * (1 - progress()),
                  borderRadius: m.card + (m.control - m.card) * progress(),
                  backgroundColor: selected() ? c().selected : area.hover() ? c().muted : 'transparent',
                }}
                onPress={area.press(() => {
                  if (id() && id() !== '0')
                    go({ key: 'cloud-list', id: id(), title: item().title, artwork: artwork() })
                })}
              >
                <View class="shrink-0">
                  <Cover
                    id={'sidebar-' + p.kind + '-' + index()}
                    active={p.active(index())}
                    url={artwork()}
                    size={28 + 4 * progress()}
                  />
                  {expanded() && !rail() && (area.hover() || playing()) && (
                    <View
                      testID={'sidebar-play-' + p.kind + '-' + index()}
                      role="button"
                      accessibilityLabel="播放歌单"
                      tooltip={<Hint label={playing() ? '正在读取歌单…' : '播放歌单'} />}
                      class="absolute inset-0 items-center justify-center rounded-md"
                      style={{ backgroundColor: '#00000073', opacity: opacity() }}
                      activeStyle={{ backgroundColor: '#00000099' }}
                      onPress={() => play(item())}
                    >
                      {playing() ? (
                        <Spinner kind="playback" diameter={14} tint="#ffffff" />
                      ) : (
                        <Icon name="play" color="#ffffff" size={14} />
                      )}
                    </View>
                  )}
                </View>
                <View
                  class="flex-1 min-w-0"
                  style={{ display: expanded() ? 'flex' : 'none', opacity: opacity() }}
                >
                  <Label
                    text={item().title}
                    size={14}
                    color={selected() ? c().accent : c().text}
                    weight={selected() ? 600 : 400}
                  />
                </View>
              </View>
            )
          }}
        </List>
      ) : (
        <View
          class="h-20 justify-center items-center"
          onPress={() => (account() ? playlistRevision.update((n) => n + 1) : go('login'))}
        >
          <Label
            text={
              !account()
                ? '登录同步云端歌单'
                : playlistStatus() || (p.kind === 'owned' ? '暂无自建歌单' : '暂无收藏内容')
            }
            size={12}
            color={c().secondary}
          />
        </View>
      )}
    </View>
  )
}
function Group(p: { name: string; viewport: ReturnType<typeof coverViewport>; motion: SidebarMotion }) {
  const { progress, expanded, opacity } = p.motion
  const section = p.viewport.section()
  const active = section.rows(
    () => 42 + 2 * progress(),
    () => m.section * (1 - progress()),
  )
  const collapsed = () => folds().includes(p.name)
  const title = groups[p.name].label,
    hover = signal(false)
  const common = p.name === 'shortcuts',
    personal = p.name === 'library'
  const editor: Editor = common ? 'shortcuts' : 'library'
  let anchor!: ViewRef
  return (
    <View onLayout={section.layout}>
      {/* The 248px popup is wider than the sidebar. Keep the same left
          window inset as other sidebar overlays on multi-screen desktops. */}
      {p.name === 'owned' && (
        <View
          ref={(v) => (anchor = v)}
          class="absolute h-6 w-px"
          style={{ left: 12 - m.inset, top: (m.section - 24) / 2, pointerEvents: 'none' }}
        />
      )}
      <View
        class="flex-row px-[9px] items-center overflow-hidden"
        style={{
          display: expanded() ? 'flex' : 'none',
          height: m.section * (1 - progress()),
          opacity: opacity(),
          pointerEvents: rail() ? 'none' : 'auto',
        }}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
      >
        <View
          testID={'group-' + p.name}
          class="flex-1 flex-row items-center gap-1.5 cursor-pointer"
          style={{ height: m.section }}
          onPress={() => {
            changeLayout()
            folds.update((v) => (collapsed() ? v.filter((k) => k !== p.name) : [...v, p.name]))
            saveShell()
          }}
        >
          <Label text={title} size={11} color={hover() ? c().text : c().secondary} weight={600} />
          <Icon name={collapsed() ? 'chevron-right' : 'chevron-down'} size={10} />
        </View>
        {!common && !personal && (
          <PlaylistHeader kind={p.name === 'owned' ? 'owned' : 'collected'} anchor={() => anchor} />
        )}
        {(common || personal) && (
          <View style={{ opacity: common || hover() || popup() === editor ? 1 : 0 }}>
            <IconButton
              anchor={(v) => (anchor = v)}
              icon={common ? 'plus' : 'edit'}
              label={common ? '添加常用功能' : '编辑我的音乐分组'}
              id={'edit-' + editor}
              glyph={14}
              size={24}
              press={() => toggle(editor)}
            />
            {popup() === editor && <OrderEditor name={editor} anchor={anchor} />}
          </View>
        )}
      </View>
      {(!collapsed() || rail()) &&
        (common || personal ? (
          layout[editor]().map((k) => (
            <Nav motion={p.motion} route={k} entry={(common ? shortcuts : library)[k]} />
          ))
        ) : (
          <PlaylistGroup motion={p.motion} kind={p.name} active={active} />
        ))}
    </View>
  )
}
export function Sidebar() {
  const motion = sidebarMotion()
  const { width, progress, expanded, opacity } = motion
  const floating = () => overlayNavigation() && expanded()
  const viewport = coverViewport()
  observeProfile()
  const accountArea = roundedArea(m.card)
  const arrowHover = signal(false),
    arrowFocus = signal(false)
  const showing = () => popup() === 'sidebar-account'
  let panelAnchor: ViewRef | undefined
  effect(() => {
    playlistRevision()
    if (!account()) return
    let cancelled = false
    const owner = account()?.id
    async function loadLists() {
      // The same account/revision-checked Rust snapshot backs detail actions.
      const lists = await snapshot()
      if (cancelled || owner !== account()?.id) return
      collection.set(lists)
      playlistStatus.set('')
    }
    void loadLists().catch(() => {
      if (!cancelled) playlistStatus.set('加载失败，点击重试')
    })
    return () => {
      cancelled = true
    }
  })
  let anchor!: ViewRef
  return (
    <>
      <View
        testID="sidebar"
        class="shrink-0 overflow-hidden"
        style={{
          width: width(),
          marginRight: overlayNavigation() ? m.rail - width() : 0,
          backgroundColor: floating() ? c().base : 'transparent',
          zIndex: floating() ? 2 : 0,
        }}
      >
        <View
          class="absolute top-0 bottom-0 right-0 w-px"
          style={{ backgroundColor: c().border, pointerEvents: 'none' }}
        />
        <TitleBar style={{ height: m.title }} />
        {/* Anchor to the window inset. On macOS an end-aligned native overlay
            can otherwise extend past the window onto the adjacent desktop. */}
        <View
          ref={(v) => (panelAnchor = v)}
          style={{ marginHorizontal: 12 - 4 * progress(), marginBottom: 22 - 14 * progress() }}
        >
          <View
            testID="sidebar-account-card"
            class="flex-row items-center overflow-hidden"
            style={{
              marginHorizontal: 6 * (1 - progress()),
              paddingLeft: 8 + 3 * progress(),
              paddingRight: 4 + 7 * progress(),
              height: 56 - 14 * progress(),
              gap: 3 * (1 - progress()),
            }}
          >
            <View
              class="absolute inset-0"
              style={{
                opacity: opacity(),
                backgroundColor: accountArea.hover() || arrowHover() ? c().hover : c().muted,
                borderRadius: m.card,
                pointerEvents: 'none',
              }}
            />
            <View
              testID="sidebar-account"
              role="button"
              focusable
              accessibilityLabel={currentUser()?.nickname || '点击登录账号'}
              tooltip={rail() ? <Hint label={currentUser()?.nickname || '点击登录账号'} /> : undefined}
              class="flex-row items-center flex-1 min-w-0 cursor-pointer"
              style={{ height: 44 - 2 * progress(), paddingHorizontal: 5 * progress() }}
              {...accountArea.events}
              onPress={accountArea.press(() => go(account() ? 'account' : 'login'))}
            >
              <View
                class="absolute inset-0"
                style={{
                  opacity: progress(),
                  backgroundColor: accountArea.hover() ? c().hover : c().muted,
                  borderRadius: m.card,
                  pointerEvents: 'none',
                }}
              />
              <Avatar
                id="sidebar-avatar"
                size={36 - 4 * progress()}
                progress={progress()}
                user={currentUser()}
              />
              <View
                class="flex-1 flex-col min-w-0 gap-[3px] overflow-hidden"
                style={{
                  display: expanded() ? 'flex' : 'none',
                  marginLeft: 10 * (1 - progress()),
                  opacity: opacity(),
                }}
              >
                <Label
                  id="sidebar-account-name"
                  text={currentUser()?.nickname || (account() ? '账号 ' + account()?.id : '未登录')}
                  size={14}
                  lineHeight={20}
                  weight={600}
                />
                <View class="flex-row items-center gap-1.5 h-4">
                  <Label
                    id="sidebar-account-meta"
                    fill={!account()}
                    text={account() ? level() : '点击登录账号'}
                    size={11}
                    lineHeight={16}
                    color={c().secondary}
                  />
                  {!!account() && <AccountTag sidebar />}
                </View>
              </View>
            </View>
            <View
              style={{
                width: 1 - progress(),
                height: 18,
                opacity: opacity(),
                backgroundColor: c().text + '1a',
              }}
            />
            <View
              testID="sidebarAccountTrigger"
              role="button"
              focusable={!rail()}
              accessibilityLabel="个人信息与账号切换"
              accessibilityState={{ expanded: showing() }}
              tooltip={!rail() && !showing() ? <Hint label="个人信息与账号切换" /> : undefined}
              class="items-center justify-center overflow-hidden cursor-pointer"
              style={{
                display: expanded() ? 'flex' : 'none',
                width: 28 * (1 - progress()),
                height: 44 - 2 * progress(),
                opacity: opacity(),
                borderWidth: arrowFocus() ? 2 : 0,
                borderColor: c().accent,
                borderRadius: m.control,
              }}
              onFocusIn={() => arrowFocus.set(true)}
              onFocusOut={() => arrowFocus.set(false)}
              onMouseEnter={() => arrowHover.set(true)}
              onMouseLeave={() => arrowHover.set(false)}
              onPress={() => {
                if (!rail()) toggle('sidebar-account')
              }}
            >
              <View
                style={{
                  transform: [{ rotate: showing() ? '180deg' : '0deg' }],
                  transitionProperty: 'transform',
                  transitionDuration: reduceMotion() ? 0 : 120,
                }}
              >
                <Icon name="chevron-down" size={18} />
              </View>
            </View>
          </View>
        </View>
        <AccountPanel anchor={() => panelAnchor} />
        <Scroller
          id="sidebar-scroll"
          viewport={viewport}
          content={{ paddingHorizontal: motion.inset(), gap: 8 * (1 - progress()) }}
        >
          {layout
            .groups()
            .filter((name) => !hiddenEntries().includes(name))
            .map((name) => (
              <Group motion={motion} name={name} viewport={viewport} />
            ))}
        </Scroller>
        <View ref={(v) => (anchor = v)} class="h-8 mt-1.5 mb-2.5 flex-row items-center justify-center">
          <IconButton
            icon={rail() ? 'circle-chevron-right' : 'circle-chevron-left'}
            label={rail() ? '展开侧栏' : '折叠侧栏'}
            id="collapse"
            size={32}
            glyph={18}
            press={toggleSidebar}
          />
          <View
            class="flex-row items-center gap-2 overflow-hidden"
            style={{
              display: expanded() ? 'flex' : 'none',
              width: 120 * (1 - progress()),
              paddingLeft: 8 * (1 - progress()),
              opacity: opacity(),
              pointerEvents: rail() ? 'none' : 'auto',
            }}
          >
            <IconButton
              icon="layout-sidebar"
              label="编辑侧栏布局"
              size={32}
              glyph={18}
              press={() => toggle('groups')}
            />
            <IconButton
              id="sidebar-settings"
              icon="settings"
              label="设置"
              size={32}
              glyph={18}
              press={() => {
                dismissNavigation()
                toggle('settings')
              }}
            />
            <IconButton icon="shirt" label="主题中心" size={32} glyph={18} press={() => go('themes')} />
          </View>
          {popup() === 'groups' && (
            <OrderEditor name="groups" anchor={anchor} defaults={defaultPlaylists()} />
          )}
        </View>
      </View>
      <PlaylistDialogs />
      {navigationOpen() && (
        <View
          testID="sidebar-dismiss"
          class="absolute top-0 bottom-0 right-0"
          style={{ left: width(), zIndex: 1, backgroundColor: c().text + '1f' }}
          onPress={dismissNavigation}
        />
      )}
    </>
  )
}
