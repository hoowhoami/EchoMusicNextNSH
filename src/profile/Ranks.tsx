import { signal, View, List, windowSize, type ListRef } from 'nsh'
import { account, type Profile } from '../music'
import { count, details, reloadProfile, profileLoading } from '../account/sessions'
import { floatingPalette as c } from '../ui/theme'
import { scrollTheme } from '../ui/Page'
import { Cover, Label, IconButton } from '../ui/controls'
import { Spinner } from '../ui/Spinner'
import { Tabs } from '../ui/Surface'
import { Soft } from '../shell/ShellPopup'
import { Badge, Body, Footer, Progress, Failure, Note, Pair } from './Surface'
import { age, annual, paid, requestState, api, type Close } from './model'

const number = (n?: number) => (n == null ? '—' : count(n))
function status() {
  const data = details(),
    item = data.memberships?.find((m) => m.kind === 'concept')
  if (!item) return data.concept === false ? '未开通' : '未确认'
  const label = paid(data, 'concept')
  return label === '试用 / 赠送'
    ? label + '会员'
    : label
      ? [label, annual(item, data.annual)].filter(Boolean).join(' · ')
      : '已开通'
}
export function MembershipGrowth(p: Close) {
  const state = requestState()
  const refresh = () =>
    state.run(
      () => reloadProfile(account()!),
      () => {},
    )
  return (
    <>
      <Body id="profileMembershipGrowthScrollView">
        <View class="rounded-[10px] p-5 gap-3" style={{ backgroundColor: c().accent + '14' }}>
          <View class="flex-row items-center">
            <Label fill size={12} color={c().secondary} text="概念版会员成长" />
            <View testID="profileMembershipGrowthLevel">
              <Badge text={(details().vipGrade ?? -1) >= 0 ? 'Lv.' + details().vipGrade : '等级未知'} />
            </View>
          </View>
          <Label
            id="profileMembershipGrowthScore"
            text={(details().vipScore ?? -1) >= 0 ? number(details().vipScore) : '—'}
            spacing={-1}
            lines={0}
            size={32}
            weight={700}
            color={c().accent}
          />
          <Note text="当前成长值" size={12} />
        </View>
        <Pair name="概念版会员" value={status()} />
        <Pair name="每日听歌配额" value={(details().quota ?? -1) >= 0 ? number(details().quota) : '—'} />
        <Pair
          name="主站年费类型"
          value={
            details().annual === 21
              ? '年费超级VIP'
              : details().annual === 0
                ? '非年费'
                : [5, 13].includes(details().annual ?? -1)
                  ? '年费VIP'
                  : '—'
          }
        />
        <Failure text={state.error()} />
      </Body>
      <Footer>
        <Soft
          id="profileMembershipGrowthRefresh"
          label="刷新"
          press={refresh}
          disabled={state.busy() || profileLoading()}
        />
        <View class="flex-1" />
        <Soft label="知道了" selected press={p.close} />
      </Footer>
    </>
  )
}
type Rank = {
  grade?: number
  current_points?: number
  grade_points?: number
  next_grade_points?: number
  next_grade?: number
  listening_speed?: number
  listening_minutes?: number
  remaining_minutes?: number
  registered_at?: string
  province_name?: string
  city_name?: string
  rank?: number
  rank_percent?: number
  period_points?: number
  total?: number
  entries?: {
    rank: number
    user_id?: number
    nickname: string
    points: number
    avatar_url: string
    listening_speed?: number
  }[]
}
// Retain one page per category for the current signed-in session, independently
// of the short-lived dialog. A new Profile instance never inherits another login.
type CachedPage = { rank: Rank; page: number; updated: number }
type Rankings = { category: number; pages: Map<number, CachedPage> }
const rankings = new WeakMap<Profile, Rankings>()
export function Grade(p: Close) {
  const user = account()!
  const session: Rankings = rankings.get(user) ?? { category: 0, pages: new Map() }
  rankings.set(user, session)
  const active = session.pages.get(session.category)
  const state = requestState(),
    page = signal(active?.page ?? 1),
    tab = signal(session.category),
    rank = signal<Rank>(active?.rank ?? {}),
    growth = signal<Rank>(active?.rank ?? {})
  let scroll: ListRef | undefined,
    requested = 1
  const narrow = signal(false)
  function refresh(index = tab(), next = 1) {
    requested = next
    const cached = index !== tab() ? session.pages.get(index) : undefined
    if (index !== tab()) {
      session.category = index
      rank.set(cached?.rank ?? {})
      tab.set(index)
      page.set(cached?.page ?? 1)
      scroll?.scrollTo({ y: 0, animated: false })
    }
    void state.run(
      () =>
        cached
          ? Promise.resolve(cached.rank)
          : api<Rank>('rank', { rank_type: index + 2, page: next, page_size: 30 }),
      (v) => {
        if (!cached) session.pages.set(index, { rank: v, page: next, updated: Date.now() })
        rank.set(v)
        page.set(cached?.page ?? next)
        growth.set(v)
        scroll?.scrollTo({ y: 0, animated: false })
      },
    )
  }
  if (!active || Date.now() - active.updated >= 30000) refresh()
  const next = () =>
    !!rank().entries?.length &&
    (rank().total != null ? rank().total! > page() * 30 : rank().entries?.length === 30)
  const speed = (v?: number) => (v ? v + '×' : '')
  const own = () =>
    rank().rank
      ? '第 ' + count(rank().rank!) + ' 名'
      : rank().rank_percent != null
        ? 'TOP ' + rank().rank_percent + '%'
        : '—'
  const years = () =>
    growth().registered_at
      ? age(new Date(growth().registered_at!.slice(0, 10) + 'T00:00:00').getTime() / 1000, new Date(), true)
      : '—'
  return (
    <>
      <List
        testID="profileListeningRankList"
        ref={(v) => (scroll = v)}
        each={rank().entries ?? []}
        scrollbar={scrollTheme()}
        estimatedItemSize={56}
        style={{ height: Math.min(520, windowSize().height - 236) }}
        contentStyle={{ paddingRight: 24 }}
        header={() => (
          <View class="gap-3 pb-3">
            <View class="rounded-[10px] gap-2 p-4" style={{ backgroundColor: c().selected }}>
              <View class="flex-row items-center">
                <Label size={12} weight={600} fill text="概念版听歌等级" />
                {!!growth().listening_speed && (
                  <Badge
                    text={
                      speed(growth().listening_speed) +
                      (growth().listening_speed! > 1 ? ' 加速中' : ' 听歌值')
                    }
                  />
                )}
              </View>
              <View class="flex-row items-center">
                <Label
                  fill
                  id="profileConceptGrade"
                  size={26}
                  spacing={-1}
                  weight={700}
                  color={c().accent}
                  text={growth().grade == null ? '—' : 'Lv.' + growth().grade}
                />
                <Note
                  size={12}
                  text={number(growth().current_points) + ' / ' + number(growth().next_grade_points)}
                />
              </View>
              <Progress
                small
                points={growth().grade_points == null ? undefined : growth().current_points}
                base={growth().grade_points}
                next={growth().next_grade_points}
              />
              <Note
                size={11}
                text={
                  growth().remaining_minutes != null && growth().next_grade != null
                    ? '再听 ' + number(growth().remaining_minutes) + ' 分钟升至 Lv.' + growth().next_grade
                    : state.busy()
                      ? '正在获取升级进度…'
                      : '暂未提供升级进度'
                }
              />
              <View
                onLayout={(e) => narrow.set(e.bounds.size.width < 280)}
                style={{ flexDirection: narrow() ? 'column' : 'row', gap: 6 }}
              >
                <Label
                  fill={!narrow()}
                  size={12}
                  text={
                    '累计听歌  ' +
                    (growth().listening_minutes != null
                      ? count(Math.round(growth().listening_minutes! / 60)) + ' 小时'
                      : '—')
                  }
                />
                <Label fill={!narrow()} size={12} text={'乐龄  ' + years()} />
              </View>
            </View>
            <Tabs
              id="profileListeningRankTabs"
              compact
              labels={[
                '全球年榜',
                (growth().province_name || '省') + '月榜',
                (growth().city_name || '市') + '周榜',
              ]}
              selected={tab()}
              choose={(i) => {
                if (i !== tab()) refresh(i)
              }}
            />
            <View class="flex-row p-2.5 items-center gap-3 rounded-lg" style={{ backgroundColor: c().muted }}>
              <View class="flex-1 gap-1">
                <Label color={c().secondary} text="我的排名" size={11} />
                <Label weight={700} color={c().accent} text={own()} />
              </View>
              <View class="flex-1 gap-1">
                <Label right color={c().secondary} size={11} text="本期听歌值" />
                <Label right weight={600} text={number(rank().period_points)} />
              </View>
            </View>
            <Failure text={state.error()} retry={() => refresh(tab(), requested)} />
          </View>
        )}
        empty={() => (
          <View class="items-center justify-center h-14">
            {state.busy() ? (
              <Spinner diameter={18} tint={c().secondary} />
            ) : (
              !state.error() && <Label center size={12} color={c().secondary} text="本期暂无榜单数据" />
            )}
          </View>
        )}
      >
        {(row) => (
          <View testID="profileListeningRankRow" class="h-14 flex-row items-center gap-2.5">
            <View class="w-7">
              <Label
                center
                weight={700}
                text={number(row().rank)}
                color={row().rank <= 3 ? c().accent : c().secondary}
              />
            </View>
            <Cover round size={36} icon="user" url={row().avatar_url} />
            <View class="flex-1">
              <Label text={row().nickname} weight={600} />
              {!!row().listening_speed && <Note size={11} text={speed(row().listening_speed) + ' 听歌值'} />}
            </View>
            <Label weight={600} text={number(row().points)} />
          </View>
        )}
      </List>
      <Footer>
        <Soft id="profileGradeRefresh" disabled={state.busy()} label="刷新" press={() => refresh()} />
        <View class="flex-1" />
        <IconButton
          icon="chevron-left"
          id="profileRankPrevious"
          label="上一页"
          size={28}
          glyph={14}
          disabled={page() <= 1 || state.busy()}
          press={() => refresh(tab(), page() - 1)}
        />
        <View class="w-[18px] items-center">
          {state.busy() && !!rank().entries?.length ? (
            <Spinner diameter={16} tint={c().secondary} />
          ) : (
            <Label text={String(page())} size={12} />
          )}
        </View>
        <IconButton
          icon="chevron-right"
          id="profileRankNext"
          label="下一页"
          size={28}
          glyph={14}
          disabled={!next() || state.busy()}
          press={() => refresh(tab(), page() + 1)}
        />
        <View class="flex-1" />
        <Soft selected label="继续听歌" press={p.close} />
      </Footer>
    </>
  )
}
