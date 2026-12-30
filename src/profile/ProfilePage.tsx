import { Progress } from './Surface'
import {
  cleanup,
  linkedSignal,
  fontScale,
  OffscreenCanvas,
  computed,
  effect,
  reduceMotion,
  Scroll,
  signal,
  View,
  windowSize,
  type ViewRef,
  type ScrollRef,
} from 'nsh'
import { FileDialog } from 'nsh/desktop'
import { account } from '../music'
import {
  currentUser,
  details,
  load,
  reloadProfile,
  profileLoading,
  openSheet,
  count,
  duration,
  seconds,
  patchProfile,
  type Membership,
} from '../account/sessions'
import { Avatar, AccountTag, Statistic, memberships, expiry } from '../account/AccountPanel'
import { go, revision, toast, toggle, popup } from '../state'
import { Icon, Label, Hint } from '../ui/controls'
import { ShellPopup, Soft } from '../shell/ShellPopup'
import { Spinner } from '../ui/Spinner'
import { palette as c, mix, fontFamily, fontWeightOffset } from '../ui/theme'
import { BackToTop, scrollTheme } from '../ui/Page'
import type { Glyph } from '../icons'
import { age, annual, badges, paid, localDate, api, groups, labels, requestState, type Panel } from './model'
import { ProfileDialogs } from './ProfileDialogs'

function Action(p: { disabled?: boolean; id: string; icon: Glyph; label: string; press: () => void }) {
  const hover = signal(false)
  return (
    <View
      testID={p.id}
      role="button"
      accessibilityLabel={p.label}
      accessibilityState={{ disabled: p.disabled }}
      focusable={!p.disabled}
      tooltip={p.disabled ? undefined : <Hint label={p.label} />}
      onPress={p.disabled ? undefined : p.press}
      class="size-9 shrink-0 rounded-md justify-center items-center cursor-pointer"
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      style={{
        opacity: p.disabled ? 0.5 : 1,
        backgroundColor: !p.disabled && hover() ? c().hover : c().muted,
        transitionProperty: 'background-color, transform',
        transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
        transitionDuration: reduceMotion() ? 0 : 120,
      }}
      activeStyle={{ scale: reduceMotion() ? 1 : 0.98, backgroundColor: c().selected }}
    >
      <Icon
        name={p.icon}
        size={p.icon === 'pencil' ? 19 : 20}
        color={p.icon === 'logout' && hover() ? '#ef4444' : c().text}
      />
    </View>
  )
}
function Link(p: { id: string; text: string; press: () => void }) {
  const hover = signal(false),
    color = () => (hover() ? c().accent : c().secondary)
  return (
    <View
      testID={p.id}
      role="button"
      class="h-7 flex-row items-center gap-1 cursor-pointer"
      onPress={p.press}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
    >
      <Label text={p.text} size={12} color={color()} animateColor />
      <Icon name="chevron-right" size={13} color={color()} />
    </View>
  )
}
export function Tag(p: { text: string; color?: string; id?: string }) {
  return (
    <View
      testID={p.id}
      class="rounded px-1 min-h-4 justify-center"
      style={{
        maxWidth: '100%',
        borderWidth: 1,
        borderColor: p.color ? p.color + '52' : c().border,
        backgroundColor: p.color ? p.color + '1a' : c().muted,
      }}
    >
      <Label
        text={p.text}
        size={10}
        lines={0}
        lineHeight={14}
        weight={600}
        color={p.color ? mix(p.color, c().text, 0.32) : c().secondary}
      />
    </View>
  )
}
function ChangeAvatar() {
  const hover = signal(false),
    state = requestState()
  async function change() {
    const owner = account()
    if (!owner || state.busy()) return
    await state.run(
      async () => {
        const path = await FileDialog.openFile({
          title: '修改头像',
          filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif'] }],
        })
        return path && owner === account()
          ? api<{ avatar_url: string; review_pending: boolean }>('avatar', {
              path,
              date: localDate(new Date(), ''),
            })
          : null
      },
      (data) => {
        if (!data) return
        if (data.avatar_url) patchProfile({ avatar_url: data.avatar_url })
        toast(data.review_pending ? '头像已上传，正在审核中' : '头像已提交，审核完成后将正式生效')
      },
    )
    if (state.error()) toast(state.error())
  }
  return (
    <View
      role="button"
      testID="profileChangeAvatar"
      accessibilityLabel="修改头像"
      tooltip={<Hint label="修改头像" />}
      class="size-14 cursor-pointer shrink-0"
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      accessibilityState={{ disabled: state.busy(), busy: state.busy() }}
      onPress={state.busy() ? undefined : change}
    >
      <Avatar user={currentUser()} size={56} id="profileAccountAvatar" />
      <View
        class="absolute inset-0 rounded-full justify-center items-center"
        style={{
          backgroundColor: '#00000066',
          opacity: hover() || state.busy() ? 1 : 0,
          transitionProperty: 'opacity',
          transitionDuration: reduceMotion() ? 0 : 120,
        }}
      >
        {state.busy() ? (
          <Spinner diameter={20} tint="#ffffff" />
        ) : (
          <Icon name="pencil" size={20} color="#ffffff" />
        )}
      </View>
    </View>
  )
}
function Identity(p: { stack: boolean; social: (index: number) => void }) {
  const hovered = signal(-1),
    tags = computed(() => badges(details())),
    interests = computed(() => details().tags?.filter(Boolean) ?? [])
  return (
    <View
      testID="profileIdentityArea"
      class="p-[22px] gap-4 min-w-0"
      style={{ flexGrow: 1, flexBasis: p.stack ? 'auto' : 0 }}
    >
      <View class="flex-row items-center gap-3.5">
        <ChangeAvatar />
        <View class="flex-1 min-w-0 gap-1.5">
          <View testID="profileNameTags" class="flex-row flex-wrap items-center gap-2">
            <View style={{ flexShrink: 1, marginRight: 4 }}>
              <Label size={20} weight={700} text={currentUser()?.nickname || '账号 ' + account()?.id} />
            </View>
            {!!details().memberships?.length && <AccountTag />}
            {!!details().ip && <Tag id="profileRegionTag" text={details().ip!} />}
          </View>
          {!!details().biography && (
            <Label text={details().biography || ''} size={13} color={c().secondary} lines={2} />
          )}
        </View>
      </View>
      {(!!tags().length || !!interests().length) && (
        <View testID="profileIdentitySummary" class="flex-row flex-wrap gap-x-2.5 gap-y-1.5">
          {!!tags().length && (
            <View
              accessibilityLabel="用户身份"
              class="flex-row flex-wrap gap-[5px]"
              style={{ maxWidth: '100%' }}
            >
              {tags().map((t) => (
                <Tag
                  text={t}
                  color={
                    t === '学生'
                      ? '#0ea5e9'
                      : t === '认证'
                        ? '#10b981'
                        : t === '歌手'
                          ? '#f97316'
                          : c().accent
                  }
                />
              ))}
            </View>
          )}
          {!!interests().length && (
            <View
              accessibilityLabel="用户标签"
              class="flex-row flex-wrap gap-[5px]"
              style={{ maxWidth: '100%' }}
            >
              {interests().map((t) => (
                <Tag text={t} />
              ))}
            </View>
          )}
        </View>
      )}
      <View style={{ flexGrow: 1 }} />
      <View testID="profileStatistics" class="flex-row gap-2">
        {groups.map((key, i) => (
          <View
            role="button"
            testID={'profileStat-' + key}
            class="flex-1 h-[46px] rounded-md cursor-pointer"
            accessibilityLabel={'查看' + labels[i]}
            onMouseEnter={() => hovered.set(i)}
            onMouseLeave={() => hovered.set(-1)}
            hoverStyle={{ backgroundColor: c().muted }}
            activeStyle={{ scale: reduceMotion() ? 1 : 0.98 }}
            onPress={() => p.social(i)}
          >
            <Statistic page hovered={hovered() === i} value={details()[key]} name={labels[i]} />
          </View>
        ))}
      </View>
    </View>
  )
}
function Growth(p: { stack: boolean; open: () => void; pending: boolean }) {
  const narrow = signal(false)
  const known = () =>
    details().points != null &&
    details().next != null &&
    details().next! > Math.max(0, details().base ?? 0) &&
    details().nextGrade != null &&
    details().nextGrade! > (grade() ?? -1)
  const grade = () => details().grade ?? details().level
  return (
    <View
      testID="profileListeningGrowth"
      class="gap-2.5 min-w-0 p-5"
      style={{
        flexGrow: 1,
        flexBasis: p.stack ? 'auto' : 0,
        backgroundImage: 'linear-gradient(90deg,' + c().accent + '1a,' + c().accent + '06)',
      }}
    >
      <View class="flex-row items-center gap-2">
        <Label size={13} weight={600} text="听歌成长" />
        <Label fill size={11} color={c().secondary} text="主站" />
        <Link id="profileGrowthDetails" text="等级详情" press={p.open} />
      </View>
      <View
        onLayout={(e) => narrow.set(e.bounds.size.width < 230)}
        style={{
          flexDirection: narrow() ? 'column' : 'row',
          alignItems: narrow() ? 'flex-start' : 'flex-end',
          gap: narrow() ? 3 : 12,
        }}
      >
        <Label
          id="profileGrowthLevel"
          fill={!narrow()}
          size={34}
          lineHeight={41}
          weight={700}
          spacing={-1}
          color={c().accent}
          text={grade() != null ? 'Lv.' + grade() : '—'}
        />
        {known() && (
          <View class="pb-1">
            <Label
              size={11}
              color={c().secondary}
              text={count(details().points!) + ' / ' + count(details().next!)}
            />
          </View>
        )}
      </View>
      <Progress points={known() ? details().points : undefined} next={details().next} base={details().base} />
      <Label
        id="profileGrowthRemaining"
        size={11}
        color={c().secondary}
        text={
          known()
            ? '距 Lv.' +
              details().nextGrade +
              ' 还差 ' +
              count(Math.max(0, details().next! - details().points!)) +
              ' 听歌值'
            : p.pending
              ? '正在获取升级进度…'
              : '暂未获取到升级进度'
        }
      />
      <View class="flex-row gap-3.5 mt-1.5">
        {['累计听歌', '乐龄'].map((name, i) => (
          <View class="flex-1 gap-1">
            <Label
              id={i ? 'profileGrowthAge' : 'profileGrowthDuration'}
              size={13}
              weight={600}
              text={i ? age(details().registered) : seconds() != null ? duration(seconds()!) : '—'}
              lines={0}
            />
            <Label size={11} text={name} color={c().secondary} />
          </View>
        ))}
      </View>
    </View>
  )
}
const kinds = Object.keys(memberships) as Membership['kind'][]
function Member(p: {
  kind: Membership['kind']
  anchor: (v: ViewRef) => void
  press: () => void
  show: () => void
  leave: () => void
}) {
  const item = () => details().memberships?.find((m) => m.kind === p.kind),
    [name, tone] = memberships[p.kind]
  return (
    <View
      testID={'profileMembership-' + p.kind}
      role="button"
      accessibilityState={{ disabled: !item() }}
      onPress={() => {
        if (item()) p.press()
      }}
      class="flex-1 rounded-[10px] p-3.5 gap-2.5"
      style={{
        backgroundColor: c().muted,
        cursor: item() ? 'pointer' : 'default',
        transitionProperty: 'background-color',
        transitionDuration: reduceMotion() ? 0 : 120,
      }}
      hoverStyle={item() ? { backgroundColor: c().secondary + '1f' } : {}}
    >
      <View class="flex-row items-center gap-2">
        <Icon name="diamond" size={18} color={item() ? mix(tone, c().text, 0.32) : c().secondary} />
        <View class="flex-row flex-wrap items-center gap-1.5 flex-1">
          <Label size={13} weight={600} color={item() ? c().text : c().secondary} text={name} />
          {annual(item(), details().annual) === '年费' && <Tag color="#e8a317" text="年费" />}
        </View>
      </View>
      <View class="flex-row gap-1.5 items-center">
        <View class="flex-1 min-w-0">
          <Label
            id={'profileMembershipExpiry-' + p.kind}
            text={item() ? expiry(item()!) : '未开通'}
            size={12}
            color={c().secondary}
          />
        </View>
        {!!item() && (
          <View
            class="size-5 items-center justify-center"
            testID={'profileMembershipInfo-' + p.kind}
            ref={p.anchor}
            role="button"
            accessibilityLabel={'查看' + name + '到期时间'}
            onMouseEnter={p.show}
            onMouseLeave={p.leave}
            onPress={p.show}
          >
            <Icon name="info-circle" size={13} color={c().secondary} />
          </View>
        )}
      </View>
      {!!item() && !!paid(details(), p.kind) && (
        <Label size={11} color={c().secondary} text={paid(details(), p.kind)} />
      )}
    </View>
  )
}
function Memberships(p: { width: number; open: () => void }) {
  const anchors: ViewRef[] = [],
    selected = signal(0)
  const item = () => details().memberships?.find((m) => m.kind === kinds[selected()])
  let timer: ReturnType<typeof setTimeout> | undefined
  const keep = () => clearTimeout(timer)
  const leave = () => {
    keep()
    timer = setTimeout(() => {
      if (popup() === 'membership-dates') toggle('membership-dates')
    }, 150)
  }
  function show(i: number) {
    keep()
    selected.set(i)
    if (popup() !== 'membership-dates') toggle('membership-dates')
  }
  cleanup(keep)
  const wide = computed(() => p.width >= 760)
  const rows = computed(() =>
    !wide()
      ? [
          [0, 1],
          [2, 3],
        ]
      : [[0, 1, 2, 3]],
  )
  const date = (s?: string) =>
    s && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(s) && Number.isFinite(Date.parse(s.replace(' ', 'T')))
      ? s.replace('T', ' ').slice(0, 16)
      : s || '--'
  const popupWidth = computed(() => {
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')
    ctx.font = 500 + fontWeightOffset() + ' ' + 12 * fontScale() + 'px ' + (fontFamily() || 'system-ui')
    const values = [date(item()?.begin), date(item()?.expires), annual(item(), details().annual) || '未确认']
    return Math.min(
      windowSize().width - 24,
      28 +
        Math.max(
          190,
          Math.ceil(
            ctx.measureText('开始时间').width + 16 + Math.max(...values.map((v) => ctx.measureText(v).width)),
          ),
        ),
    )
  })
  return (
    <View testID="profileMemberships" class="gap-3">
      <View
        class="justify-between"
        style={{
          gap: p.width < 520 ? 4 : 16,
          flexDirection: p.width < 520 ? 'column' : 'row',
          alignItems: p.width < 520 ? 'flex-start' : 'center',
        }}
      >
        <Label size={16} weight={600} text="会员权益" />
        <View style={{ alignSelf: p.width < 520 ? 'flex-end' : 'center' }}>
          <Link
            id="profileMembershipGrowthTag"
            press={p.open}
            text={
              '概念版成长 ' +
              ((details().vipGrade ?? -1) >= 0 ? 'Lv.' + details().vipGrade : '—') +
              ' · ' +
              ((details().vipScore ?? -1) >= 0 ? count(details().vipScore!) : '—') +
              ' 成长值'
            }
          />
        </View>
      </View>
      {rows().map((row) => (
        <View class="flex-row gap-3">
          {row.map((i) => (
            <Member
              kind={kinds[i]}
              anchor={(v) => (anchors[i] = v)}
              show={() => show(i)}
              leave={leave}
              press={() => {
                keep()
                selected.set(i)
                toggle('membership-dates')
              }}
            />
          ))}
        </View>
      ))}
      <ShellPopup
        id="profileMembershipDates"
        open={popup() === 'membership-dates' && !!item()}
        anchor={() => anchors[selected()]}
        align="center"
        width={popupWidth()}
        offset={6}
        inset={{ padding: 0 }}
        body={() => (
          <View class="gap-2 px-3.5 py-3" onMouseEnter={keep} onMouseLeave={leave}>
            {['开始时间', '到期时间', '年费身份'].map((label, i) => (
              <View class="flex-row items-center gap-4">
                <Label text={label} size={12} color={c().secondary} />
                <Label
                  right
                  fill
                  weight={500}
                  size={12}
                  text={
                    i === 2
                      ? annual(item(), details().annual) || '未确认'
                      : date(i ? item()?.expires : item()?.begin)
                  }
                />
              </View>
            ))}
          </View>
        )}
      />
    </View>
  )
}
function Fact(p: { name: string; value: string }) {
  return (
    <View class="flex-1 gap-2 min-w-0">
      <Label text={p.name} size={12} lineHeight={18} color={c().secondary} />
      <Label size={13} lineHeight={19.5} weight={500} lines={0} text={p.value} />
    </View>
  )
}
function Facts(p: { width: number }) {
  const inset = () => (windowSize().width <= 600 ? 16 : 24),
    inner = () => p.width - 2 * inset()
  const location = () =>
    [...new Set([details().province, details().city].filter(Boolean))].join(' ') || '未知'
  return (
    <View class="rounded-[10px] gap-6" style={{ backgroundColor: c().muted, padding: inset() }}>
      <View class="gap-[18px]">
        <View class="flex-row gap-6">
          <Fact name="用户 ID" value={account()?.id || '—'} />
          <Fact name="性别" value={['女', '男'][details().gender ?? 2] || '保密'} />
          {inner() > 440 && <Fact name="所在地区" value={location()} />}
        </View>
        {inner() <= 440 && (
          <View class="flex-row gap-6">
            <Fact name="所在地区" value={location()} />
            <View class="flex-1" />
          </View>
        )}
      </View>
      {details().student_status === 1 && !!(details().student_school || details().student_expire_time) && (
        <View style={{ flexDirection: inner() <= 360 ? 'column' : 'row', gap: inner() <= 360 ? 18 : 24 }}>
          {!!details().student_school && <Fact name="学生学校" value={details().student_school!} />}
          {!!details().student_expire_time && (
            <Fact name="学生认证到期" value={details().student_expire_time!} />
          )}
          {inner() > 360 && !(details().student_school && details().student_expire_time) && (
            <View class="flex-1" />
          )}
          {inner() > 440 && <View class="flex-1" />}
        </View>
      )}
    </View>
  )
}
function SignedIn() {
  const width = signal(872),
    stack = computed(() => width() < 700),
    wrap = computed(() => {
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')
      ctx.font = 600 + fontWeightOffset() + ' ' + 20 * fontScale() + 'px ' + (fontFamily() || 'system-ui')
      return width() < ctx.measureText('个人中心').width + 5 * 36 + 4 * 8 + 16
    }),
    offset = signal(0),
    panel = signal<Panel>(''),
    tab = signal(0),
    pending = linkedSignal(() => {
      account()
      revision()
      return true
    })
  let scroll: ScrollRef | undefined
  effect(() => {
    const user = account()
    revision()
    if (!user) return
    let live = true
    void Promise.resolve()
      .then(() => (live ? reloadProfile(user) : undefined))
      .catch(() => {})
    void load(user, 'grade')
      .catch(() => {})
      .finally(() => {
        if (live) pending.set(false)
      })
    return () => {
      live = false
    }
  })
  return (
    <>
      <Scroll
        testID="profileScrollView"
        ref={(v) => (scroll = v)}
        class="flex-1"
        scrollbar={scrollTheme()}
        onScroll={(e) => offset.set(e.offset.y)}
        contentStyle={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 24, gap: 20 }}
      >
        <View
          class="justify-between"
          onLayout={(e) => width.set(e.bounds.size.width)}
          style={{
            flexDirection: wrap() ? 'column' : 'row',
            alignItems: wrap() ? 'flex-start' : 'center',
            gap: 16,
          }}
        >
          <Label size={20} weight={600} spacing={-0.5} text="个人中心" />
          <View class="flex-row gap-2" style={{ alignSelf: wrap() ? 'flex-end' : 'center' }}>
            <Action
              id="profileSwitchAccount"
              icon="users"
              label="切换账号"
              press={() => openSheet('switch')}
            />
            <Action
              disabled={profileLoading()}
              id="profileEdit"
              icon="pencil"
              label="编辑个人资料"
              press={() => panel.set('edit')}
            />
            <Action
              id="profilePreferences"
              icon="headphones"
              label="听歌偏好"
              press={() => panel.set('preferences')}
            />
            <Action
              id="profileDevices"
              icon="device-mobile"
              label="登录设备"
              press={() => panel.set('devices')}
            />
            <Action id="profileLogout" icon="logout" label="退出登录" press={() => openSheet('logout')} />
          </View>
        </View>
        <View
          testID="profileUnifiedOverview"
          class="rounded-[10px] overflow-hidden"
          style={{ backgroundColor: c().muted, flexDirection: stack() ? 'column' : 'row' }}
        >
          <Identity
            stack={stack()}
            social={(i) => {
              tab.set(i)
              panel.set('social')
            }}
          />
          <Growth stack={stack()} pending={pending()} open={() => panel.set('grade')} />
        </View>
        <Memberships width={width()} open={() => panel.set('growth')} />
        <Facts width={width()} />
      </Scroll>
      <BackToTop
        id="profile"
        offset={offset()}
        press={() => scroll?.scrollTo({ y: 0, animated: !reduceMotion() })}
      />
      <ProfileDialogs panel={panel()} tab={tab()} close={() => panel.set('')} />
    </>
  )
}
export function ProfilePage() {
  return (
    <View class="flex-1" testID="profilePage">
      {account() ? (
        <SignedIn />
      ) : (
        <View class="flex-1 gap-4 justify-center items-center">
          <Icon name="user" size={64} color={c().secondary} />
          <Label size={16} weight={700} color={c().secondary} text="请先登录以查看个人中心" />
          <View class="mt-2">
            <Soft selected label="立即登录" press={() => go('login')} />
          </View>
        </View>
      )}
    </View>
  )
}
