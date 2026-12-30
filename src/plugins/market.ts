import { validId } from './registry'
import { incompatible, type Installation, type RecordInfo } from './policy'
export const officialRepo = 'https://github.com/hoowhoami/NoxusPlugins'
export const official =
  officialRepo.replace('https://github.com/', 'https://raw.githubusercontent.com/') +
  '/main/echo-plugins.json'
export type Source = { name: string; url: string; enabled: boolean }
export type Listing = RecordInfo & {
  tags: string[]
  link: string
  icon?: string
  heat?: number
  reason: string
  origins: string[]
  conflict?: boolean
  offline?: boolean
}
export function normalize(url: string) {
  const src = new URL(url.trim().replace(/\.git$/, ''))
  if (src.protocol !== 'https:' || src.username || src.password || src.hash)
    throw Error('请输入 HTTPS 插件源地址')
  if ([officialRepo, official.replace('/main/', '/HEAD/')].includes(src.href.replace(/\/$/, '')))
    return official
  if (src.hostname === 'github.com' && /^\/[\w.-]+\/[\w.-]+\/?$/.test(src.pathname))
    return 'https://raw.githubusercontent.com' + src.pathname.replace(/\/$/, '') + '/HEAD/echo-plugins.json'
  return src.href
}
export function https(value: unknown) {
  if (typeof value !== 'string') return ''
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''
  } catch {
    return ''
  }
}
export function listing(
  raw: any,
  source: Source,
  repo: string,
  link: string,
  base: string,
  target = '',
): Listing {
  if (!raw || typeof raw.id !== 'string' || !/^[\w.-]{1,150}$/.test(raw.id)) throw Error('插件 ID 无效')
  const text = (s: unknown) => (typeof s === 'string' ? s.slice(0, 8192) : '')
  const strings = (s: unknown) =>
    Array.isArray(s) ? s.filter((k) => typeof k === 'string').slice(0, 32) : []
  const targets = raw.distribution?.targets
  const dist = targets ? targets[target] : raw.distribution
  const url = text(dist?.artifact)
  let artifact = https(url)
  if (!artifact && url && /^[\w.\/-]+$/.test(url) && !url.includes('..') && !url.startsWith('/'))
    artifact = https(new URL(url, base ? base + '/' : source.url).href)
  const digest = text(dist?.sha256).toLowerCase()
  const ok =
    raw.runtime === 'noxus-js' &&
    raw.api === '1.0' &&
    !!artifact &&
    /^[0-9a-f]{64}$/.test(digest) &&
    validId(raw.id) &&
    Number.isSafeInteger(raw.build) &&
    raw.build > 0 &&
    !!text(raw.version)
  const icon = text(raw.icon)
  return {
    id: raw.id,
    name: text(raw.name) || raw.id,
    description: text(raw.description),
    version: text(raw.version),
    build: ok ? raw.build : 0,
    author: text(raw.author),
    tags: strings(raw.tags),
    changelog: text(raw.changelog),
    repo,
    artifact,
    digest,
    source: source.url,
    link,
    origins: [source.url],
    icon:
      https(icon) ||
      (icon && base && /^[\w./-]+$/.test(icon) && !icon.includes('..') ? base + '/' + icon : ''),
    platforms: strings(raw.platforms ?? raw.requires?.platforms),
    minHostVersion: text(raw.minHostVersion),
    heat: Number.isFinite(raw.heat) ? Math.max(0, Math.min(5, raw.heat)) : undefined,
    reason:
      targets && !dist ? '没有适用于 ' + target + ' 的安装包' : ok ? '' : '缺少兼容的 Noxus 安装包或 SHA-256',
  }
}
export function combine(rows: Listing[], items: Installation[], platform: string, host: string) {
  const groups = new Map<string, Listing[]>()
  for (const row of rows) {
    const list = groups.get(row.id) ?? []
    list.push({ ...row, reason: row.reason || incompatible(row, platform, host) })
    groups.set(row.id, list)
  }
  return [...groups.values()]
    .map((list) => {
      const old = items.find((i) => i.id === list[0].id)
      const publisher = old ? old.repo : list[0].repo
      const match = list.filter((i) => i.repo === publisher)
      const chosen =
        match.filter((i) => !i.reason).sort((a, b) => b.build - a.build)[0] ?? match[0] ?? list[0]
      return {
        ...chosen,
        origins: [...new Set(list.flatMap((i) => i.origins))],
        conflict: !match.length || list.some((i) => i.repo !== publisher),
        reason: !match.length ? '来源冲突' : chosen.reason,
      }
    })
    .sort((a, b) => (b.heat ?? -1) - (a.heat ?? -1))
}
