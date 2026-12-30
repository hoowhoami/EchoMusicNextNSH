import { computed, effect, linkedSignal, signal, untracked } from 'nsh'
import { Session } from 'noxus-native'
import { account, type Profile } from '../music'
import { close, go, popup, resetAccountRoute, toast } from '../state'

export type Membership = {
  kind: 'super' | 'deluxe' | 'music' | 'concept'
  expires?: string
  begin?: string
  year?: number
}
export type Details = Partial<Profile> & {
  visitors?: number
  gender?: number
  province?: string
  city?: string
  ip?: string
  registered?: number
  birthday?: string
  points?: number
  base?: number
  next?: number
  nextGrade?: number
  speed?: number
  annual?: number
  vipGrade?: number
  vipScore?: number
  quota?: number
  concept?: boolean
  identity?: {
    actor?: boolean
    business?: boolean
    star?: boolean
    singer?: boolean
    talent_bits?: number
    authorizations?: string[]
    talent_authorizations?: string[]
    singer_authorizations?: string[]
  }
  tags?: string[]
  student_status?: number
  student_school?: string
  student_expire_time?: string
  products?: { business: string; product: string; paid?: boolean }[]
  biography?: string
  friends?: number
  follows?: number
  fans?: number
  level?: number
  grade?: number
  minutes?: number
  seconds?: number
  memberships?: Membership[]
}
export const details = linkedSignal<Details>(() => {
  account()
  return {}
})
export const currentUser = computed(() => {
  const user = account(),
    data = details()
  return user
    ? {
        ...user,
        nickname: data.nickname || user.nickname,
        avatar_url: data.avatar_url || user.avatar_url,
        badge: data.badge ?? user.badge,
      }
    : null
})
export const level = () => 'Lv.' + (details().grade ?? details().level ?? 0)
export const seconds = () =>
  details().seconds ?? (details().minutes != null ? details().minutes! * 60 : undefined)
export const count = (n: number) => String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
export function duration(total: number) {
  if (total < 60) return total + ' 秒'
  return [
    [Math.floor(total / 86400), '天'],
    [Math.floor((total % 86400) / 3600), '小时'],
    [Math.floor((total % 3600) / 60), '分钟'],
  ]
    .filter(([n]) => n)
    .map((pair) => pair.join(' '))
    .join(' ')
}

// Data belongs to a particular session, not to the lifetime of the popup.
type Part = 'grade' | 'detail' | 'vip' | 'identity' | 'products'
const pending = new Map<Part, { user: Profile; task: Promise<void> }>()
export function patchProfile(patch: Details) {
  pending.delete('detail')
  details.update((data) => ({ ...data, ...patch }))
}
export function load(user: Profile, part: Part) {
  const old = pending.get(part)
  if (old?.user === user) return old.task
  const request =
    part === 'identity' || part === 'products'
      ? Session.profile(user.id, part, {})
      : Session.panel(user.id, part)
  const task = request
    .then((value) => {
      if (pending.get(part)?.task !== task || account() !== user || !value) return
      const patch =
        part === 'products'
          ? {
              products: Array.isArray(value)
                ? value.find((v) => String(v.user_id) === user.id)?.products
                : undefined,
            }
          : (value as Details)
      details.update((data) => ({ ...data, ...patch }))
    })
    .finally(() => {
      if (pending.get(part)?.task === task) pending.delete(part)
    })
  pending.set(part, { user, task })
  return task
}
export const profileLoading = linkedSignal(() => {
  account()
  return false
})
let refreshId = 0
export async function reloadProfile(user: Profile) {
  const id = ++refreshId
  profileLoading.set(true)
  try {
    const results = await Promise.allSettled(
      (['detail', 'identity', 'products', 'vip'] as const).map((part) => load(user, part)),
    )
    const error = results.find((r) => r.status === 'rejected')
    if (error?.status === 'rejected') throw error.reason
  } finally {
    if (id === refreshId && user === account()) profileLoading.set(false)
  }
}
export function observeProfile() {
  effect(() => {
    const user = account()
    if (!user) return
    void load(user, 'detail').catch(() => {})
    void load(user, 'vip').catch(() => {})
    return () => pending.clear()
  })
  const surface = computed(() =>
    popup() === 'sidebar-account' ? 'panel' : sheet() === 'switch' ? 'switch' : '',
  )
  effect(() => {
    const user = account()
    if (!user || !surface()) return
    const profile = untracked(details)
    if (profile.friends === undefined) void load(user, 'detail').catch(() => {})
    if (!profile.memberships) void load(user, 'vip').catch(() => {})
    void load(user, 'grade').catch(() => {})
  })
}

export const sheet = signal<'' | 'switch' | 'logout'>('')
export const target = signal<Profile | null>(null)
export const switching = signal<{ attempt: string; user: Profile } | null>(null)
export const committing = signal(false)
export function openSheet(next: 'switch' | 'logout') {
  close()
  sheet.set(next)
}
export function dismiss() {
  if (committing()) return
  const op = switching()
  switching.set(null)
  if (op) Session.cancel(op.attempt)
  sheet.set('')
}
export function addAccount(user: Profile | null = null) {
  if (committing()) return
  dismiss()
  target.set(user)
  go('login')
}
export function confirmSwitch(attempt?: string) {
  const op = switching()
  if (!op || op.attempt !== attempt) return false
  addAccount(op.user)
  return true
}
export async function switchTo(user: Profile) {
  if (switching() || committing() || account()?.id === user.id) return
  const attempt = Session.begin()
  switching.set({ attempt, user })
  try {
    const status = (await Session.validate(attempt, user.id)) as { expired: boolean }
    if (switching()?.attempt !== attempt) return
    if (status.expired) return { expired: true, error: '登录已失效，请重新登录' }
    committing.set(true)
    const saved = (await Session.accept(attempt, user.id)) as Profile
    account.set(saved)
    sheet.set('')
    resetAccountRoute()
    toast('已切换至 ' + (saved.nickname || saved.id))
  } catch (err) {
    if (switching()?.attempt === attempt)
      return { expired: false, error: String(err).replace(/^Error: /, '') || '账号验证失败，请重试' }
  } finally {
    if (switching()?.attempt === attempt) {
      switching.set(null)
      committing.set(false)
      Session.cancel(attempt)
    }
  }
}
export async function logout() {
  if (committing() || !account()) return
  committing.set(true)
  try {
    await Session.logout()
    account.set(null)
    sheet.set('')
    resetAccountRoute()
  } catch {
    sheet.set('')
    toast('退出失败，请重试')
  } finally {
    committing.set(false)
  }
}
