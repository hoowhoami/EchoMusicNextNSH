import { changeLayout } from '../ui/motion'
import { linkedSignal, effect, View, signal, type ViewRef } from 'nsh'
import { account, query } from '../music'
import { cover } from '../model'
import { TitleBar } from 'nsh/base'
import { groups, shortcuts, library, type Entry, type Editor } from '../layout'
import { current, go, layout, folds, rail, saveShell, toggle, popup, hiddenEntries } from '../state'
import { metrics as m, palette as c } from '../ui/theme'
import { Label, Icon, IconButton, Cover, Hint, Scroller } from '../ui/controls'
import { OrderEditor } from '../ui/OrderEditor'

function Nav(p: { route: string; entry: Entry }) {
  const active = () => current().key === p.route
  return (
    <View
      testID={'nav-' + p.route}
      role="button"
      accessibilityLabel={p.entry.label}
      tooltip={rail() ? <Hint label={p.entry.label} /> : undefined}
      onPress={() => go(p.route)}
      hoverStyle={{ backgroundColor: active() ? c().selected : c().muted }}
      class="flex-row items-center mb-0.5 cursor-pointer transition-colors duration-120"
      classList={{ 'px-[9px] gap-[9px]': !rail(), 'justify-center': rail() }}
      style={{
        height: rail() ? m.railRow : m.navigation,
        backgroundColor: active() ? c().selected : 'transparent',
        borderRadius: m.control,
      }}
    >
      <View class="items-center" style={{ width: rail() ? 19 : m.leading }}>
        <Icon size={rail() ? 19 : 18} name={p.entry.icon} color={active() ? c().accent : c().icon} />
      </View>
      {!rail() && (
        <Label
          size={14}
          text={p.entry.label}
          color={active() ? c().accent : c().text}
          weight={active() ? 600 : 400}
          fill
        />
      )}
    </View>
  )
}
type Playlist = {
  cloud_list_id: number
  kind: string
  title: string
  cover_url: string
  source_code?: number
  default_kind?: number
}
function defaultKey(item: Playlist) {
  return item.kind === 'owned' &&
    item.source_code !== 2 &&
    (item.default_kind === 1 || item.default_kind === 2)
    ? 'default-' + item.default_kind
    : ''
}
function defaultPlaylists() {
  const result = new Map<string, string>()
  for (const item of playlists()) {
    const key = defaultKey(item)
    if (key && !result.has(key)) result.set(key, item.title)
  }
  return [...result].map(([key, label]) => ({ key, label }))
}
const playlistRevision = signal(0)
const playlists = linkedSignal<Playlist[]>(() => {
  account()
  return []
})
const playlistStatus = linkedSignal<string>(() => {
  playlistRevision()
  return account() ? '正在加载歌单…' : ''
})
function PlaylistGroup(p: { kind: string }) {
  const items = () =>
    playlists().filter((item) => item.kind === p.kind && !hiddenEntries().includes(defaultKey(item)))
  return (
    <View>
      {items().length ? (
        items().map((item) => (
          <View
            class="flex-row h-10 mb-0.5 gap-[9px] items-center px-[9px] transition-colors duration-120"
            style={{ borderRadius: m.control }}
            hoverStyle={{ backgroundColor: c().hover }}
            onPress={() => go({ key: 'cloud-list', id: String(item.cloud_list_id), title: item.title })}
          >
            <Cover url={cover(item.cover_url)} size={28} />
            <Label fill text={item.title} />
          </View>
        ))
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
function Group(p: { name: string }) {
  const collapsed = () => folds().includes(p.name)
  const title = groups[p.name].label,
    hover = signal(false)
  const common = p.name === 'shortcuts',
    personal = p.name === 'library'
  const editor: Editor = common ? 'shortcuts' : 'library'
  let anchor!: ViewRef
  return (
    <View>
      {!rail() && (
        <View
          class="flex-row px-[9px] items-center"
          style={{ height: m.section }}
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
            <View class="flex-row gap-0.5">
              <IconButton
                label="调整歌单顺序"
                icon="arrows-sort"
                glyph={12}
                size={24}
                disabled
                press={() => {}}
              />
              <IconButton
                label="刷新歌单"
                icon="refresh"
                glyph={12}
                size={24}
                disabled={!account()}
                press={() => playlistRevision.update((n) => n + 1)}
              />
              {p.name === 'owned' && (
                <IconButton label="添加歌单" icon="plus" glyph={12} size={24} disabled press={() => {}} />
              )}
            </View>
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
      )}
      {(rail() || !collapsed()) &&
        (common || personal
          ? layout[editor]().map((k) => <Nav route={k} entry={(common ? shortcuts : library)[k]} />)
          : !rail() && <PlaylistGroup kind={p.name} />)}
    </View>
  )
}
export function Sidebar() {
  effect(() => {
    playlistRevision()
    if (!account()) return
    let cancelled = false
    query<{ page: { items: Playlist[] } }>('user_playlist', { page: 1, page_size: 100 })
      .then((result) => {
        if (!cancelled) {
          playlists.set(result.page.items)
          playlistStatus.set('')
        }
      })
      .catch(() => {
        if (!cancelled) playlistStatus.set('加载失败，点击重试')
      })
    return () => {
      cancelled = true
    }
  })
  let anchor!: ViewRef
  return (
    <View
      testID="sidebar"
      class="shrink-0"
      style={{ width: rail() ? m.rail : m.sidebar, borderRightWidth: 1, borderColor: c().border }}
    >
      <TitleBar style={{ height: m.title }} />
      <View
        class="flex-row items-center justify-center px-2 gap-2.5 cursor-pointer"
        style={{
          marginHorizontal: rail() ? 8 : 18,
          height: rail() ? 42 : 56,
          marginBottom: rail() ? 8 : 22,
          backgroundColor: c().muted,
          borderRadius: m.card,
        }}
        hoverStyle={{ backgroundColor: c().hover }}
        onPress={() => go('login')}
      >
        <Cover round size={36} icon="user" url={account()?.avatar_url} />
        {!rail() && (
          <View class="flex-1 gap-1">
            <Label text={account()?.nickname || '未登录'} size={14} weight={600} />
            <Label text={account() ? '已登录' : '点击登录账号'} size={11} color={c().secondary} />
          </View>
        )}
        {!rail() && (
          <View class="pl-[9px]" style={{ borderLeftWidth: 1, borderColor: c().border }}>
            <Icon name="chevron-down" size={14} />
          </View>
        )}
      </View>
      <Scroller content={{ paddingHorizontal: rail() ? 21 : m.inset, gap: rail() ? 0 : 8 }}>
        {layout
          .groups()
          .filter((name) => !hiddenEntries().includes(name))
          .map((name) => (
            <Group name={name} />
          ))}
      </Scroller>
      <View ref={(v) => (anchor = v)} class="h-8 mt-1.5 mb-2.5 flex-row items-center justify-center gap-2">
        <IconButton
          icon={rail() ? 'circle-chevron-right' : 'circle-chevron-left'}
          label={rail() ? '展开侧栏' : '折叠侧栏'}
          id="collapse"
          size={32}
          glyph={17}
          press={() => {
            changeLayout(320)
            rail.update((v) => !v)
            saveShell()
          }}
        />
        {!rail() && (
          <IconButton
            icon="layout-sidebar"
            label="编辑侧栏布局"
            size={32}
            glyph={17}
            press={() => toggle('groups')}
          />
        )}
        {!rail() && (
          <IconButton icon="settings" label="设置" size={32} glyph={17} press={() => go('settings')} />
        )}
        {!rail() && (
          <IconButton icon="shirt" label="主题中心" size={32} glyph={17} press={() => go('themes')} />
        )}
        {popup() === 'groups' && <OrderEditor name="groups" anchor={anchor} defaults={defaultPlaylists()} />}
      </View>
    </View>
  )
}
