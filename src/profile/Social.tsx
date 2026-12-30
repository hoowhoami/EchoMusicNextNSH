import { List, View, signal, cleanup, type ListRef } from 'nsh'
import { Input } from 'nsh/base'
import { account, type Profile } from '../music'
import { currentUser, details, type Details } from '../account/sessions'
import { Avatar } from '../account/AccountPanel'
import { Label, IconButton } from '../ui/controls'
import { scrollTheme } from '../ui/Page'
import { Tabs } from '../ui/Surface'
import { floatingPalette as c } from '../ui/theme'
import { Soft } from '../shell/ShellPopup'
import { panelNotice, Badge, Failure } from './Surface'
import { api, badges, groups, labels, requestState, timestamp, type Close } from './model'
type User = {
  key: string
  user_id: string
  nickname: string
  avatar_url: string
  description?: string
  identity?: Details['identity']
  grade?: number
  visited_at_seconds?: number
  following?: boolean
  mutual?: boolean
  membership?: { super_active: boolean; deluxe_active: boolean }
}
type Message = {
  id: string
  sender_nickname?: string
  sender_id: number | string
  text: string
  sent_at_seconds?: number
}
const avatar = (row: User) => ({
  id: row.user_id,
  nickname: row.nickname,
  avatar_url: row.avatar_url,
  badge: row.identity?.singer
    ? ('singer' as const)
    : row.identity?.talent_bits
      ? ('talent' as const)
      : undefined,
})
// A cooldown belongs to the account, including when the conversation changes.
const deadlines = new WeakMap<Profile, number>()
export function mergeMessages(previous: Message[], incoming: Message[]) {
  const all = previous.slice()
  const ids = new Map(all.map((m, i) => [m.id, i]))
  for (const message of incoming) {
    const existing = message.id ? ids.get(message.id) : undefined
    if (existing != null) all[existing] = message
    else {
      if (message.id) ids.set(message.id, all.length)
      all.push(message)
    }
  }
  return all.sort((a, b) => (a.sent_at_seconds ?? 0) - (b.sent_at_seconds ?? 0))
}
function Chat(p: { user: User; notify: (s: string) => void }) {
  const owner = account()!,
    inputHeight = signal(32),
    state = requestState(),
    sendState = requestState(),
    messages = signal<Message[]>([]),
    draft = signal(''),
    cooldown = signal(0)
  let tag: string | undefined,
    scroll: ListRef | undefined,
    timer: ReturnType<typeof setTimeout> | undefined,
    refreshTimer: ReturnType<typeof setTimeout> | undefined,
    composing = false
  const id = p.user.user_id
  function tick() {
    const n = Math.max(0, Math.ceil(((deadlines.get(owner) ?? 0) - Date.now()) / 1000))
    cooldown.set(n)
    if (n) timer = setTimeout(tick, 1000)
  }
  tick()
  cleanup(() => {
    clearTimeout(timer)
    clearTimeout(refreshTimer)
  })
  const read = () =>
    state.run(
      () =>
        api<{ records: Message[]; tag?: string; has_unmapped_records?: boolean }>('messages', { id, tag }),
      (v) => {
        tag = v.tag || tag
        const data = mergeMessages(messages(), v.records)
        messages.set(data)
        if (!data.length && v.has_unmapped_records) state.error.set('暂无法显示这些历史消息')
        scroll?.scrollToEnd({ animated: false })
      },
    )
  void read()
  const disabled = () => state.busy() || sendState.busy() || !draft().trim() || cooldown() > 0
  function send() {
    if (disabled() || composing || draft().length > 200) return
    const text = draft().trim()
    clearTimeout(refreshTimer)
    deadlines.set(owner, Date.now() + 3000)
    tick()
    void sendState.run(
      () =>
        api<{ msgid: string; tag: string; addtime: number }>('send', {
          id,
          tag,
          text,
          nickname: currentUser()?.nickname,
        }),
      (v) => {
        tag = v.tag || tag
        messages.update((rows) =>
          mergeMessages(rows, [
            { id: v.msgid, text, sender_id: owner.id, sent_at_seconds: v.addtime || Date.now() / 1000 },
          ]),
        )
        if (draft().trim() === text) draft.set('')
        scroll?.scrollToEnd({ animated: false })
        refreshTimer = setTimeout(() => void read(), 350)
        p.notify('私信已发送')
      },
    )
  }
  function bubble(m: Message) {
    const own = String(m.sender_id) === account()?.id,
      user = own ? currentUser() : avatar(p.user)
    return (
      <View style={{ flexDirection: own ? 'row-reverse' : 'row', gap: 9, alignItems: 'flex-start' }}>
        <Avatar user={user} size={30} />
        <View class="gap-1" style={{ alignItems: own ? 'flex-end' : 'flex-start', maxWidth: '76%' }}>
          <View class="flex-row items-center gap-[7px]">
            <Label
              weight={800}
              size={10}
              text={user?.nickname || m.sender_nickname || ''}
              color={c().secondary}
            />
            <Label weight={700} size={9} text={timestamp(m.sent_at_seconds).slice(5)} color={c().secondary} />
          </View>
          <View
            class="rounded-[10px] px-[11px] py-[9px]"
            style={{ maxWidth: '100%', backgroundColor: own ? c().accent : c().muted }}
          >
            <Label
              lines={0}
              text={m.text}
              size={12}
              weight={650}
              lineHeight={18.6}
              color={own ? '#ffffff' : c().text}
            />
          </View>
        </View>
      </View>
    )
  }
  return (
    <View class="flex-1 gap-2 pb-3">
      <List
        each={messages()}
        testID="profileChatList"
        ref={(v) => (scroll = v)}
        initialScrollAtEnd
        estimatedItemSize={68}
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: 14, paddingVertical: 6, gap: 12 }}
        scrollbar={scrollTheme()}
        empty={() => (
          <Label
            center
            color={c().secondary}
            text={state.busy() ? '正在获取私信记录' : state.error() ? '' : '暂无私信记录'}
          />
        )}
      >
        {(m) => <>{bubble(m())}</>}
      </List>
      <View class="mx-3 gap-1">
        {!!state.error() && <Failure text={state.error()} retry={read} />}
        {!!sendState.error() && <Failure text={sendState.error()} />}
        <View
          class="flex-row items-end px-3 py-2.5 rounded-[10px] gap-3"
          style={{ backgroundColor: c().muted, borderColor: c().border, borderWidth: 1 }}
        >
          <Input
            testID="profileChatDraft"
            multiline
            submitBehavior="submit"
            placeholder="发送一条私信"
            accessibilityLabel="发送一条私信"
            value={draft()}
            readonly={sendState.busy()}
            maxLength={200}
            onCompositionChange={(e) => (composing = e.composing)}
            onContentSizeChange={(e) => inputHeight.set(Math.max(32, Math.min(112, e.size.height + 12)))}
            onChange={(e) => draft.set(e.value)}
            onSubmit={send}
            style={{
              flex: 1,
              minWidth: 0,
              height: inputHeight(),
              paddingHorizontal: 4,
              paddingVertical: 6,
              color: c().text,
              outlineWidth: 0,
              fontSize: 13,
              backgroundColor: 'transparent',
            }}
          />
          <Label size={11} lineHeight={18} color={c().secondary} text={draft().length + ' / 200'} />
          {cooldown() && !sendState.busy() ? (
            <View class="h-7 w-7 items-center justify-center">
              <Label text={cooldown() + 's'} size={11} color={c().secondary} />
            </View>
          ) : (
            <IconButton
              id="profileChatSend"
              label="发送私信"
              icon="send"
              size={28}
              glyph={16}
              loading={sendState.busy()}
              disabled={disabled()}
              press={send}
            />
          )}
        </View>
      </View>
    </View>
  )
}
function metadata(u: User) {
  return u.visited_at_seconds ? timestamp(u.visited_at_seconds) : u.mutual ? '互相关注' : ''
}
const socialCache = new WeakMap<Profile, Map<number, User[]>>()
export function Social(p: Close & { tab: number }) {
  const owner = account()!,
    notice = panelNotice()
  const cache = socialCache.get(owner) ?? new Map<number, User[]>()
  socialCache.set(owner, cache)
  const tab = signal(p.tab),
    state = requestState(),
    error = signal(''),
    rows = signal<User[]>(cache.get(p.tab) ?? []),
    target = signal<User | null>(null),
    pending = signal<string[]>([])
  const changes = new Map<string, User>()
  let list: ListRef | undefined,
    live = true
  cleanup(() => (live = false))
  function project(data: User[], index: number) {
    const mapped = data.map((u) =>
      changes.has(u.user_id)
        ? { ...u, following: changes.get(u.user_id)!.following, mutual: changes.get(u.user_id)!.mutual }
        : u,
    )
    if (index > 1) return mapped
    for (const u of changes.values())
      if (
        (index === 1 ? u.following : u.following && u.mutual) &&
        !mapped.some((r) => r.user_id === u.user_id)
      )
        mapped.unshift(u)
    return mapped.filter(
      (u) => !changes.has(u.user_id) || (u.following && (index === 1 || u.mutual !== false)),
    )
  }
  function refresh(index = tab(), force = false) {
    if (index !== tab()) {
      tab.set(index)
      rows.set(cache.get(index) ?? [])
      list?.scrollToIndex({ index: 0, animated: false })
    }
    if (!force && cache.has(index)) {
      state.cancel()
      return
    }
    void state.run(
      () => api<{ users: User[]; has_unmapped_entries?: boolean }>(groups[index]),
      (data) => {
        const result = project(data.users, index)
        if (data.has_unmapped_entries) state.error.set('暂无法显示这部分好友资料')
        else cache.set(index, result)
        rows.set(result)
      },
    )
  }
  refresh()
  async function follow(user: User) {
    const id = user.user_id
    if (pending().includes(id) || state.busy() || typeof user.following !== 'boolean') return
    const wasFriend = !!user.mutual || tab() === 0
    pending.update((ids) => [...ids, id])
    error.set('')
    try {
      const v = await api<{ following: boolean; mutual?: boolean; already?: boolean }>(
        user.following ? 'unfollow' : 'follow',
        { id },
      )
      const updated = {
        ...user,
        following: v.following,
        mutual: v.following ? (v.mutual ?? user.mutual) : false,
      }
      changes.set(id, updated)
      for (const [index, data] of cache) cache.set(index, project(data, index))
      if (live) rows.set(cache.get(tab()) ?? project(rows(), tab()))
      if (!v.already)
        details.update((d) => ({
          ...d,
          follows: d.follows == null ? undefined : Math.max(0, d.follows + (v.following ? 1 : -1)),
          friends:
            d.friends == null
              ? undefined
              : Math.max(0, d.friends + Number(!!updated.mutual) - Number(wasFriend)),
        }))
      if (live) notice.show(v.already ? '已关注该用户' : v.following ? '关注成功' : '已取消关注')
    } catch (e) {
      if (live) error.set(String(e).replace(/^Error: /, ''))
    } finally {
      if (live) pending.update((ids) => ids.filter((v) => v !== id))
    }
  }
  function row(u: User) {
    const self = u.user_id === account()?.id || !Number(u.user_id),
      meta = metadata(u),
      vip = u.membership?.super_active ? '超级VIP' : u.membership?.deluxe_active ? '豪华VIP' : '',
      tags = badges({ identity: u.identity })
    return (
      <View
        testID={'profileSocialRow-' + u.key}
        class="flex-row items-center gap-3 rounded-[10px] px-2.5 py-2.5"
        style={{ minHeight: 64, backgroundColor: c().muted, borderColor: c().border, borderWidth: 1 }}
      >
        <Avatar size={42} user={avatar(u)} />
        <View class="flex-1 min-w-0 gap-[3px]">
          <Label text={u.nickname || '用户 ' + u.user_id} size={13} weight={700} />
          {(!!vip || !!tags.length) && (
            <View class="flex-row flex-wrap gap-[5px]">
              {!!vip && <Badge text={vip} color={u.membership?.super_active ? '#f97316' : '#e8a317'} />}
              {tags.map((text) => (
                <Badge text={text} />
              ))}
            </View>
          )}
          {!!u.description && u.description !== '歌手' && (
            <Label text={u.description} weight={700} size={11} color={c().secondary} />
          )}
        </View>
        {!!meta && (
          <View style={{ maxWidth: 100, flexShrink: 1 }}>
            <Label text={meta} size={10} weight={700} color={c().secondary} />
          </View>
        )}
        <View class="flex-row gap-1.5">
          {typeof u.following === 'boolean' && !self && (
            <Soft
              id={'socialFollowButton-' + u.key}
              before={u.following ? 'minus' : 'plus'}
              label={u.following ? '取消关注' : '关注'}
              minimum={96}
              height={36}
              selected={!u.following}
              strong
              disabled={state.busy() || pending().includes(u.user_id)}
              loading={pending().includes(u.user_id)}
              press={() => follow(u)}
            />
          )}
          <Soft
            id={'socialMessageButton-' + u.key}
            before="message-circle"
            label="私信"
            height={36}
            disabled={self}
            press={() => target.set(u)}
          />
        </View>
      </View>
    )
  }
  return (
    <>
      <View
        class="flex-row items-center px-6 gap-2"
        style={{ height: 72, borderBottomWidth: 1, borderColor: c().border }}
      >
        {!!target() && (
          <IconButton
            id="profileChatBack"
            label="返回互动列表"
            icon="chevron-left"
            size={32}
            glyph={16}
            press={() => target.set(null)}
          />
        )}
        <View class="flex-1 gap-0.5">
          <Label size={11} weight={700} color={c().secondary} text={target() ? '私信会话' : '个人互动'} />
          <Label size={18} lineHeight={21.6} weight={800} text={target()?.nickname || labels[tab()]} />
        </View>
        {!target() && (
          <IconButton
            id="profileSocialRefresh"
            label="刷新列表"
            icon="refresh"
            glyph={14}
            size={32}
            disabled={state.busy()}
            loading={state.busy()}
            press={() => refresh(tab(), true)}
          />
        )}
        <IconButton id="profileSocialClose" label="关闭" icon="x" glyph={16} size={32} press={p.close} />
      </View>
      {target() ? (
        <Chat user={target()!} notify={notice.show} />
      ) : (
        <>
          <View class="px-3.5 py-3">
            <Tabs id="profileSocialTabs" labels={labels} selected={tab()} choose={refresh} />
            {!!error() && <Failure text={error()} />}
            {!!state.error() && !!rows().length && (
              <Failure text={state.error()} retry={() => refresh(tab(), true)} />
            )}
          </View>
          {rows().length ? (
            <List
              ref={(v) => (list = v)}
              testID="profileSocialList"
              each={rows()}
              keyExtractor={(v) => v.key}
              estimatedItemSize={68}
              style={{ flex: 1 }}
              contentStyle={{ gap: 8, paddingHorizontal: 12, paddingBottom: 12 }}
              scrollbar={scrollTheme()}
            >
              {(u) => <>{row(u())}</>}
            </List>
          ) : (
            <View class="flex-1 justify-center items-center gap-2 px-4">
              <Label
                center
                lines={0}
                color={c().secondary}
                text={
                  state.busy() ? '正在加载' + labels[tab()] : state.error() || '暂无' + labels[tab()] + '记录'
                }
              />
              {!!state.error() && <Soft label="重试" press={() => refresh(tab(), true)} />}
            </View>
          )}
        </>
      )}
      {notice.render()}
    </>
  )
}
