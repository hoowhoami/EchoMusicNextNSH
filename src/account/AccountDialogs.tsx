import { cleanup, computed, List, Scroll, signal, View, windowSize, type JSX } from 'nsh'
import { Dialog } from 'nsh/base'
import { Session } from 'noxus-native'
import { account, type Profile } from '../music'
import { message, toast } from '../state'
import { Soft } from '../shell/ShellPopup'
import { IconButton, Label } from '../ui/controls'
import { dark, floatingPalette as c, mix } from '../ui/theme'
import { scrollTheme } from '../ui/ScrollBar'
import { fadePresence } from '../ui/Surface'
import { AccountTag, Avatar } from './AccountPanel'
import {
  sheet,
  addAccount,
  committing,
  count,
  currentUser,
  details,
  dismiss,
  logout,
  seconds,
  switching,
  switchTo,
} from './sessions'

export type Phase = ReturnType<typeof fadePresence>
export function Frame(p: {
  height?: number
  width?: number
  id: string
  title: string
  notice?: string
  titleSize?: number
  actions?: () => JSX.Element
  locked?: boolean
  total?: number
  phase: Phase
  close: () => void
  children: JSX.Element
}) {
  const list = () => p.total !== undefined
  const dismissFrame = () => {
    if (!p.locked) p.close()
  }
  return (
    <Dialog
      animation="none"
      accessibilityLabel={p.title}
      autoFocus={false}
      closeOnBackdropPress={false}
      closeOnEscape={false}
      onCancel={dismissFrame}
      class="absolute inset-0 items-center justify-center"
      style={{ opacity: p.phase.opacity, paddingBottom: windowSize().height * 0.08 }}
    >
      <View
        testID={p.id + 'Backdrop'}
        class="absolute inset-0"
        onPress={dismissFrame}
        style={{ backgroundColor: dark() ? '#0000005c' : '#0000004d' }}
      />
      <View
        testID={p.phase.visible() ? p.id : p.id + 'Leaving'}
        class="pl-6 py-6 gap-2"
        onLayout={p.phase.ready}
        style={{
          height: p.height,
          width: Math.min(p.width ?? (list() ? 440 : 420), windowSize().width - 32),
          backgroundColor: c().panel,
          borderRadius: 10,
          boxShadow: c().shadow,
        }}
      >
        <View class="flex-row h-8 items-center mr-6 gap-3">
          <View class="flex-row flex-1 items-center gap-[3px] mt-0.5">
            <Label text={p.title} size={p.titleSize ?? 18} weight={700} lineHeight={28} />
            {list() && (
              <Label id="savedAccountCount" text={String(p.total)} size={10} weight={700} color={c().text} />
            )}
          </View>
          {p.actions?.()}
          {!p.locked && (
            <IconButton id={p.id + 'Close'} label="关闭" size={32} glyph={16} icon="x" press={dismissFrame} />
          )}
        </View>
        {p.children}
      </View>
      {(!!p.notice || (list() && message() === '已移除账号')) && (
        <View
          class="absolute bottom-12 p-3 rounded-lg"
          style={{ pointerEvents: 'none', backgroundColor: c().panel, boxShadow: c().shadow }}
        >
          <Label id={p.id + 'Notice'} text={p.notice || message()} lines={2} />
        </View>
      )}
    </Dialog>
  )
}

function Confirmation(p: { phase: Phase; remove?: Profile; close: () => void; confirm: () => void }) {
  const id = p.remove ? 'accountRemovalConfirmation' : 'logoutConfirmation'
  return (
    <Frame id={id} title={p.remove ? '移除账号' : '退出登录'} phase={p.phase} close={p.close}>
      <View class="mr-6">
        <Label
          lines={0}
          size={14}
          color={c().secondary}
          text={p.remove ? '将清除本机保存的登录信息，再次使用需要重新登录。' : '确定要退出当前账号吗？'}
        />
      </View>
      {p.remove && (
        <View class="mt-0 mr-6 flex-row gap-[5px] items-center">
          <Avatar user={p.remove} size={40} />
          <View class="flex-1 gap-[5px]">
            <Label text={p.remove.nickname || '账号 ' + p.remove.id} size={14} weight={600} />
            <Label text={'ID: ' + p.remove.id} size={11} color={c().secondary} />
          </View>
        </View>
      )}
      <View class="mt-2 mr-6 flex-row justify-end gap-[5px]">
        <Soft
          id={id + 'Cancel'}
          tone={p.remove ? undefined : 'outline'}
          height={36}
          strong
          label="取消"
          press={p.close}
        />
        <Soft
          id={id + 'Submit'}
          tone="danger"
          height={36}
          strong
          disabled={committing()}
          label={p.remove ? '确认移除' : '确认退出'}
          press={p.confirm}
        />
      </View>
    </Frame>
  )
}

type Failure = { expired: boolean; error: string }
const failures = signal<Record<string, Failure | undefined>>({})
function Switcher(p: { phase: Phase }) {
  const rows = signal<Profile[]>([]),
    managing = signal(false),
    error = signal('')
  const times = new Map<string, ReturnType<typeof signal<number | null | undefined>>>()
  const removing = signal(false),
    pending = signal<Profile | null>(null)
  const confirmation = fadePresence(removing, 180, 120)
  const busy = () => !!switching() || committing()
  let live = true
  cleanup(() => {
    live = false
  })
  const active = () => live && p.phase.visible()
  async function fetchDurations(queue: Profile[]) {
    while (active() && queue.length) {
      const user = queue.shift()!
      if (user.id === account()?.id || !times.has(user.id)) continue
      let value: null | number = null
      try {
        const result = (await Session.panel(user.id, 'duration')) as { seconds?: number }
        value = result?.seconds ?? null
      } catch {}
      if (active()) times.get(user.id)?.set(value)
    }
  }
  void Session.saved()
    .then((response) => {
      if (!active()) return
      const users = response as Profile[]
      for (const user of users) times.set(user.id, signal<number | null | undefined>(undefined))
      if (account()) failures.update((prev) => ({ ...prev, [account()!.id]: undefined }))
      rows.set(users)
      const queue = [...users]
      for (let i = 0; i < 4; i++) void fetchDurations(queue)
    })
    .catch(() => {
      if (active()) error.set('无法保存或读取本地账号，请重试')
    })
  function listening(uid: string) {
    const value = uid === account()?.id ? (seconds() ?? null) : times.get(uid)?.()
    return (
      '听歌 ' +
      (value === undefined ? '正在获取…' : value === null ? '暂无数据' : count(value / 60) + ' 分钟')
    )
  }
  async function handle(user: Profile) {
    if (busy() || !active()) return
    if (managing()) {
      pending.set(user)
      removing.set(true)
      return
    }
    if (failures()[user.id]?.expired) return addAccount(user)
    failures.update((prev) => ({ ...prev, [user.id]: undefined }))
    const issue = await switchTo(user)
    if (active() && issue) failures.update((prev) => ({ ...prev, [user.id]: issue }))
  }
  async function forget() {
    const user = pending()
    if (!user || busy() || !removing()) return
    committing.set(true)
    try {
      await Session.forget(user.id)
      times.delete(user.id)
      failures.update((prev) => ({ ...prev, [user.id]: undefined }))
      rows.update((list) => list.filter((item) => item.id !== user.id))
      error.set('')
      toast('已移除账号')
    } catch {
      error.set('无法保存或读取本地账号，请重试')
    } finally {
      removing.set(false)
      committing.set(false)
    }
  }
  const limit = () => Math.max(72, windowSize().height - 376 - (error() ? 26 : 0))
  const virtual = computed(() => rows().length * 78 - 10 > limit())
  function row(user: Profile) {
    const current = () => account()?.id === user.id
    const info = () => (current() ? (currentUser() ?? user) : user)
    const checking = () => switching()?.user.id === user.id
    const issue = () => failures()[user.id]
    return (
      <View
        testID={'savedAccountRow-' + user.id}
        class="min-h-[68px] p-3 flex-row items-center gap-3 rounded-md"
        style={{ backgroundColor: current() ? c().selected : c().muted }}
      >
        <View
          class="absolute inset-0 rounded-md"
          style={{ pointerEvents: 'none', borderWidth: 1, borderColor: c().outline }}
        />
        <Avatar size={44} user={info()} />
        <View class="flex-1 min-w-0 gap-1">
          <View class="flex-row items-center gap-2">
            <Label text={info().nickname || '账号 ' + user.id} lineHeight={20} size={14} weight={600} />
            {current() && !!details().memberships?.length && <AccountTag />}
            {current() && <AccountTag current />}
          </View>
          <View class="mt-0.5 flex-row flex-wrap gap-3">
            <Label text={'ID: ' + user.id} lineHeight={16} size={11} color={c().secondary} />
            <Label text={listening(user.id)} lineHeight={16} size={11} color={c().secondary} />
          </View>
          {!!issue() && (
            <Label
              id={'savedAccountSwitchError-' + user.id}
              text={issue()?.error ?? ''}
              lines={0}
              size={11}
              color={mix('#ef4444', c().text, 0.24)}
            />
          )}
        </View>
        {!current() && (
          <Soft
            id={'savedAccountAction-' + user.id}
            height={32}
            padding={8}
            minimum={56}
            weight={900}
            disabled={busy()}
            loading={checking()}
            tone={managing() ? 'danger' : undefined}
            label={managing() ? '移除' : checking() ? '正在验证…' : issue()?.expired ? '重新登录' : '切换'}
            press={() => void handle(user)}
          />
        )}
      </View>
    )
  }
  return (
    <>
      <Frame
        phase={p.phase}
        id="accountSwitcherDialog"
        title={managing() ? '管理账号' : '切换账号'}
        total={rows().length}
        close={dismiss}
      >
        {virtual() ? (
          <List
            testID="savedAccountList"
            each={rows()}
            estimatedItemSize={78}
            style={{ height: limit() }}
            contentStyle={{ paddingRight: 24, gap: 10 }}
            keyExtractor={(user) => user.id}
            scrollbar={scrollTheme()}
          >
            {(user) => <>{row(user())}</>}
          </List>
        ) : (
          <Scroll
            testID="savedAccountList"
            scrollbar={scrollTheme()}
            contentStyle={{ paddingRight: 24, gap: 10 }}
            style={{
              minHeight: 72,
              maxHeight: limit(),
              flexShrink: 1,
            }}
          >
            {rows().map(row)}
            {!rows().length && (
              <View class="h-[72px] justify-center">
                <Label text="暂无保存的账号" size={12} center color={c().secondary} />
              </View>
            )}
          </Scroll>
        )}
        {!!error() && (
          <View class="mr-6">
            <Label lines={0} text={error()} color={mix('#ef4444', c().text, 0.24)} size={12} />
          </View>
        )}
        <View class="mt-2 mr-6 flex-row gap-3">
          {!!rows().length && (
            <Soft
              id="accountManageButton"
              height={32}
              padding={16}
              weight={900}
              label={managing() ? '完成管理' : '管理账号'}
              press={() => managing.set(!managing())}
            />
          )}
          <View class="flex-1" />
          <Soft
            id="accountAddButton"
            height={32}
            padding={16}
            weight={900}
            selected
            label="添加账号"
            disabled={busy()}
            press={() => addAccount()}
          />
        </View>
      </Frame>
      {confirmation.mounted() && (
        <Confirmation
          phase={confirmation}
          remove={pending()!}
          close={() => {
            if (!committing()) removing.set(false)
          }}
          confirm={() => void forget()}
        />
      )}
    </>
  )
}
export function AccountDialogs() {
  const switcher = fadePresence(() => sheet() === 'switch', 180, 120)
  const confirm = fadePresence(() => sheet() === 'logout', 180, 120)
  cleanup(() => {
    const op = switching()
    if (op) Session.cancel(op.attempt)
  })
  return (
    <>
      {switcher.mounted() && <Switcher phase={switcher} />}
      {confirm.mounted() && <Confirmation phase={confirm} close={dismiss} confirm={() => void logout()} />}
    </>
  )
}
