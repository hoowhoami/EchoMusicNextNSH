import {
  cleanup,
  createAnimatedValue,
  effect,
  reduceMotion,
  Scroll,
  signal,
  View,
  windowSize,
  type ViewRef,
} from 'nsh'
import { Session } from 'noxus-native'
import { account, type Profile } from '../music'
import { go, popup } from '../state'
import { ShellPopup, Soft } from '../shell/ShellPopup'
import { Cover, Hint, Label } from '../ui/controls'
import { coverRequest, CoverPicture } from '../ui/coverSource'
import { scrollTheme } from '../ui/ScrollBar'
import { floatingPalette as c, mix } from '../ui/theme'
import { currentUser, count, details, duration, level, openSheet, seconds, type Membership } from './sessions'

export const memberships = {
  super: ['超级VIP', '#f97316'],
  deluxe: ['豪华VIP', '#e8a317'],
  concept: ['概念会员', '#8b5cf6'],
  music: ['畅听会员', '#10b981'],
}

export function AccountTag(p: { current?: boolean; sidebar?: boolean }) {
  const first = () => details().memberships?.[0]
  const tint = () =>
    p.current
      ? c().accent
      : !first()
        ? ''
        : p.sidebar && first()?.kind === 'music'
          ? '#07c160'
          : memberships[first()!.kind][1]
  return (
    <View
      class="h-4 px-1 rounded shrink-0 justify-center"
      style={{
        minWidth: 18,
        borderWidth: 1,
        borderColor: tint() ? tint() + '52' : c().border,
        backgroundColor: p.current ? c().selected : tint() ? tint() + '1a' : c().muted,
      }}
    >
      <Label
        size={10}
        weight={600}
        lineHeight={14}
        color={p.current ? c().accent : tint() ? mix(tint(), c().text, 0.32) : c().text}
        text={
          p.current
            ? '当前登录'
            : first()
              ? memberships[first()!.kind][0]
              : details().memberships
                ? 'NOVIP'
                : '未确认'
        }
      />
    </View>
  )
}
export function Avatar(p: { size: number; user?: Profile | null; id?: string; progress?: number }) {
  const badge = () => p.user?.badge
  const picture = coverRequest(
    () =>
      badge()
        ? 'https://imge.kugou.com/commendpic/20180627/' +
          (badge() === 'singer' ? '20180627153852371280' : '20180627153930257837') +
          '.png'
        : undefined,
    () => 16,
    () => 16,
  )
  return (
    <View class="shrink-0">
      <Cover
        id={p.id}
        round
        size={p.size}
        icon="user"
        avatarOpacity={0.1 + 0.2 * (p.progress ?? 0)}
        url={p.user?.avatar_url}
      />
      {!!badge() && (
        <View
          class="absolute right-px bottom-px size-4"
          tooltip={picture.loaded() ? <Hint label={badge() === 'singer' ? '歌手认证' : '达人'} /> : undefined}
        >
          <CoverPicture request={picture} />
        </View>
      )}
    </View>
  )
}

function Guest() {
  const saved = signal(false)
  let live = true
  cleanup(() => {
    live = false
  })
  void Session.saved()
    .then((rows) => {
      if (live) saved.set(Array.isArray(rows) && rows.length > 0)
    })
    .catch(() => {})
  return (
    <View class="py-3 gap-3.5 items-center">
      <Avatar size={48} />
      <Label text="登录 Noxus" size={14} weight={600} />
      <Label text="查看个人资料，同步你的音乐收藏" size={12} color={c().secondary} center />
      <Soft id="accountLoginAction" selected height={32} strong label="登录账号" press={() => go('login')} />
      {saved() && (
        <Soft
          id="accountSignedOutSwitchAction"
          tone="ghost"
          height={32}
          strong
          label="切换账号"
          press={() => openSheet('switch')}
        />
      )}
    </View>
  )
}
const curve = [
  0, 0.005, 0.019, 0.039, 0.066, 0.096, 0.129, 0.165, 0.202, 0.24, 0.278, 0.316, 0.354, 0.39, 0.426, 0.461,
  0.494, 0.526, 0.557, 0.586, 0.614, 0.64, 0.665, 0.689, 0.711, 0.731, 0.751, 0.769, 0.786, 0.802, 0.817,
  0.831, 0.844, 0.856, 0.867, 0.877, 0.887, 0.896, 0.904, 0.912, 0.919, 0.925, 0.931, 0.937, 0.942, 0.947,
  0.951, 0.955, 0.959, 0.962, 0.965, 0.968, 0.971, 0.973, 0.976, 0.978, 0.98, 0.981, 0.983, 0.984, 0.986,
  0.987, 0.988, 0.989, 0.99, 0.991, 0.992, 0.992, 0.993, 0.994, 0.994, 0.995, 0.995, 0.996, 0.996, 0.9963,
  0.9967, 0.9969, 0.9972, 0.9975, 0.9977, 0.9979, 0.9981, 0.9982, 0.9984, 0.9985, 0.9987, 0.9988, 0.9989, 1,
]
// One native clock drives all of the digit strips. The 900ms curve comes from Theme.qml.
const inputRange = curve.map((_, i) => i / (curve.length - 1))
export function Statistic(p: { value?: number; name: string; page?: boolean; hovered?: boolean }) {
  const size = p.page ? 18 : 20,
    h = p.page ? 24 : 26,
    value = () => (p.value == null ? '—' : count(p.value)),
    ink = () => (p.hovered ? c().accent : c().text)
  const clock = createAnimatedValue(0)
  effect(() => {
    if (reduceMotion()) clock.set(1)
    else void clock.timing(1, { duration: 900, easing: 'linear' })
  })
  function digit(char: string) {
    const n = Number(char)
    if (!n || reduceMotion())
      return <Label text={char} size={size} color={ink()} lineHeight={h} weight={600} />
    return (
      <View style={{ height: h, overflow: 'hidden' }}>
        <View
          class="shrink-0"
          style={{
            transform: [
              { translateY: clock.interpolate({ inputRange, outputRange: curve.map((t) => -h * t * n) }) },
            ],
          }}
        >
          {Array.from({ length: n + 1 }, (_, i) => (
            <Label center text={String(i)} size={size} color={ink()} lineHeight={h} weight={600} />
          ))}
        </View>
      </View>
    )
  }
  return (
    <View class="flex-1 items-center justify-center" style={{ gap: p.page ? 2 : 4 }}>
      <View class="flex-row" style={{ height: h }} accessibilityLabel={value()}>
        {value().split('').map(digit)}
      </View>
      <Label
        text={p.name}
        size={p.page ? 12 : 11}
        lineHeight={p.page ? 18 : 16.5}
        color={p.hovered ? ink() : c().secondary}
      />
    </View>
  )
}
export function expiry(item: Membership) {
  const date = item.expires?.match(/^\d{4}-\d\d-\d\d/)?.[0]
  return date && date > '0000-00-00' ? date + ' 到期' : '已开通'
}
function SignedIn() {
  const stats = () => details().friends !== undefined
  return (
    <View>
      <View class="flex-row items-center gap-3">
        <Avatar size={44} user={currentUser()} />
        <View class="flex-1 gap-1 min-w-0">
          <View class="flex-row gap-2 items-start">
            <Label
              text={currentUser()?.nickname || '账号 ' + account()?.id}
              size={16}
              weight={600}
              lineHeight={22.4}
              lines={0}
            />
            <View class="pt-1 shrink-0">
              <Label text={level()} size={11} weight={500} color={c().secondary} />
            </View>
          </View>
          <Label text={'ID · ' + account()?.id} size={12} lineHeight={18} color={c().secondary} />
        </View>
      </View>
      {!!details().biography && (
        <View class="mt-3">
          <Label
            size={12}
            lines={2}
            lineHeight={19.2}
            color={c().secondary}
            text={details().biography || ''}
          />
        </View>
      )}
      {stats() && (
        <View
          testID="accountStatistics"
          class="flex-row mt-[18px] py-[13px]"
          style={{ height: 76.5, borderTopWidth: 1, borderBottomWidth: 1, borderColor: c().subtleBorder }}
        >
          <Statistic name="好友" value={details().friends ?? 0} />
          <View class="w-px" style={{ backgroundColor: c().subtleBorder }} />
          <Statistic name="关注" value={details().follows ?? 0} />
          <View class="w-px" style={{ backgroundColor: c().subtleBorder }} />
          <Statistic name="粉丝" value={details().fans ?? 0} />
        </View>
      )}
      {seconds() != null && (
        <View class="flex-row" style={{ marginTop: stats() ? 18 : 16 }}>
          <Label fill text="累计听歌" lineHeight={18} size={12} color={c().secondary} />
          <Label text={duration(seconds() ?? 0)} lineHeight={18} size={12} />
        </View>
      )}
      {details().memberships?.map((item, i) => (
        <View class="flex-row gap-2.5 items-center" style={{ marginTop: i ? 12 : 18 }}>
          <View class="size-1.5 rounded-full" style={{ backgroundColor: c().accent }} />
          <Label fill size={12} weight={500} text={memberships[item.kind][0]} />
          <Label size={11} color={c().secondary} text={expiry(item)} />
        </View>
      ))}
      <View class="mt-5 flex-row gap-2.5">
        <Soft
          id="accountProfileAction"
          after="chevron-right"
          height={34}
          fill
          label="个人主页"
          press={() => go('account')}
        />
        <Soft id="accountSwitchAction" height={34} fill label="切换账号" press={() => openSheet('switch')} />
        <Soft id="accountLogoutAction" height={34} fill label="退出登录" press={() => openSheet('logout')} />
      </View>
    </View>
  )
}
export function AccountPanel(p: { anchor: () => ViewRef | undefined }) {
  return (
    <ShellPopup
      id="sidebarAccountPopover"
      open={popup() === 'sidebar-account'}
      anchor={p.anchor}
      below
      align="start"
      width={320}
      limit={Math.min(620, windowSize().height - 122)}
      inset={{ paddingVertical: 18, paddingLeft: 18 }}
      body={() => (
        <Scroll scrollbar={scrollTheme()} style={{ flexShrink: 1 }} contentStyle={{ paddingRight: 18 }}>
          {account() ? <SignedIn /> : <Guest />}
        </Scroll>
      )}
    />
  )
}
