import { cleanup, signal } from 'nsh'
import { Session } from 'noxus-native'
import { account } from '../music'
import type { Details, Membership } from '../account/sessions'

export function localDate(date: Date, sep = '-') {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join(sep)
}
export function age(seconds?: number, today = new Date(), monthsOnly = false) {
  if (!seconds) return '未知'
  const start = new Date(seconds * 1000)
  const y = start.getFullYear(),
    m = start.getMonth(),
    d = start.getDate()
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  if (!Number.isFinite(y) || Date.UTC(y, m, d) > now) return '未知'
  const anniversary = (n: number) =>
    Date.UTC(y, m + n, Math.min(d, new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate()))
  let months = (today.getFullYear() - y) * 12 + today.getMonth() - m
  if (anniversary(months) > now) months--
  if (monthsOnly) return Math.floor(months / 12) + ' 年 ' + (months % 12) + ' 个月'
  const days = (now - anniversary(months)) / 86400000
  return (
    [
      months >= 12 && Math.floor(months / 12) + ' 年',
      months % 12 && (months % 12) + ' 个月',
      days && days + ' 天',
    ]
      .filter(Boolean)
      .join(' ') || '不足 1 天'
  )
}
export function badges(data: Details) {
  const i = data.identity || {}
  const auth = i.authorizations || [],
    talent = i.talent_authorizations || [],
    bits = i.talent_bits || 0
  const tags = [
    data.student_status === 1 ? '学生' : '',
    i.actor ? '演员' : '',
    i.business ? '认证' : '',
    i.star ? '明星' : '',
    i.singer ? '歌手' : '',
    ...auth,
    ...talent,
    ...(i.singer_authorizations || []),
  ]
  if (!talent.length && !auth.some((s) => /达人|主播|调音师|酷狗号|专栏作家/.test(s))) {
    const kinds =
      '歌单达人 评论达人 调音师 酷狗号 问答达人 歌词制作达人 音频主播 直播达人 K歌达人 短视频达人 鱼声主播   专栏作家 视频达人 音乐画报达人'.split(
        ' ',
      )
    kinds.forEach((v, n) => {
      if (bits & (1 << n)) tags.push(v)
    })
  }
  if (bits && !tags.some((x) => x.includes('达人'))) tags.push('达人')
  return [...new Set(tags.filter(Boolean))]
}
export function annual(item: Membership | undefined, code?: number) {
  if (!item) return ''
  const year =
    item.kind === 'super'
      ? code === 21
        ? 1
        : [0, 5, 13].includes(code ?? -1)
          ? 0
          : null
      : item.kind === 'deluxe'
        ? code === 5 || code === 13
          ? 1
          : code === 0
            ? 0
            : null
        : item.year
  return year === 1 ? '年费' : year === 0 ? '非年费' : ''
}
export function paid(data: Details, kind: Membership['kind']) {
  const product = kind === 'concept' ? 'svip' : kind === 'music' ? 'tvip' : ''
  const value = product
    ? data.products?.find((p) => p.business === 'concept' && p.product === product)?.paid
    : undefined
  return value === true ? '付费会员' : value === false ? '试用 / 赠送' : ''
}
export function api<T>(op: string, input: unknown = {}) {
  const user = account()
  if (!user) return Promise.reject<T>(new Error('请先登录'))
  return Session.profile(user.id, op, input).then((value) => {
    if (account() !== user) throw new Error('账号已切换')
    return value as T
  })
}
// Each panel owns its requests. Replaced pages and closed dialogs ignore late replies.
export function requestState() {
  const busy = signal(false),
    error = signal('')
  let generation = 0,
    live = true
  cleanup(() => {
    live = false
    generation++
  })
  async function run<T>(task: () => Promise<T>, done: (value: T) => void) {
    if (!live) return
    const token = ++generation,
      user = account()
    const valid = () => token === generation && user === account()
    busy.set(true)
    error.set('')
    let value: T
    try {
      value = await task()
    } catch (e) {
      if (valid()) error.set(String(e).replace(/^Error: /, '') || '请求失败，请重试')
      return
    } finally {
      if (valid()) busy.set(false)
    }
    if (valid()) done(value)
  }
  function cancel() {
    generation++
    busy.set(false)
    error.set('')
  }
  return { run, busy, error, cancel }
}
export const groups = ['friends', 'follows', 'fans', 'visitors'] as const
export const labels = ['好友', '关注', '粉丝', '访客']
export type Panel = 'edit' | 'devices' | 'grade' | 'growth' | 'preferences' | 'social' | ''
export type Close = { close: () => void }
export function timestamp(seconds?: number) {
  if (!seconds) return ''
  const d = new Date(seconds * 1000)
  return (
    localDate(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
  )
}
