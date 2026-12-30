import { computed, signal } from 'nsh'
import { PluginStore as db } from 'noxus-native'
import { combine, listing, https, official, type Listing, type Source } from './market'
export { normalize, official, type Listing, type Source } from './market'
import { policy, version, target, messageOf } from './runtime'

// Each listing contains the selected binary URL and its matching digest.
type Cache = { rows: Listing[]; time: number; target: string }
export const sources = signal<Source[]>([{ name: '官方源', url: official, enabled: true }])
export const caches = signal<Record<string, Cache>>({})
export const loading = signal(false),
  errors = signal<Record<string, string>>({})
export const enabled = computed(() => sources().filter((s) => s.enabled))
let started: Promise<void> | undefined, controller: AbortController | undefined
export function initCatalog() {
  if (!started)
    started = (async () => {
      const saved = await db.get('sources')
      if (saved) {
        const rows = JSON.parse(saved) as Source[]
        const prior =
          'https://raw.githubusercontent.com/hoowhoami/EchoMusicNextPlugins/main/echo-plugins.json'
        const migrated = rows.flatMap((s) =>
          s.url === prior && s.name === '官方源'
            ? rows.some((x) => x.url === official)
              ? []
              : [{ ...s, url: official }]
            : [s],
        )
        sources.set(migrated)
        if (rows.some((s) => s.url === prior && s.name === '官方源'))
          await db.put('sources', JSON.stringify(migrated))
      }
      const data = await db.get('open-catalog')
      if (data) {
        const savedCaches = JSON.parse(data) as Record<string, Cache>
        caches.set(
          Object.fromEntries(Object.entries(savedCaches).filter(([, entry]) => entry?.target === target)),
        )
      }
    })().catch((e) => {
      started = undefined
      throw e
    })
  return started
}
export async function saveSources(list: Source[]) {
  if (new Set(list.map((s) => s.url)).size !== list.length) throw Error('该插件源已存在')
  if (list.length > 16) throw Error('最多启用 16 个插件源')
  cancelRefresh()
  await db.put('sources', JSON.stringify(list))
  sources.set(list)
  const retained = Object.fromEntries(
    Object.entries(caches()).filter(([url]) => list.some((s) => s.url === url)),
  )
  caches.set(retained)
  await db.put('open-catalog', JSON.stringify(retained))
}
async function json(url: string, abort: AbortSignal) {
  const request = new AbortController(),
    cancel = () => request.abort()
  if (abort.aborted) throw Error('已取消')
  abort.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, 12000)
  try {
    const res = await fetch(url, { signal: request.signal })
    if (!res.ok || !res.body) throw Error('插件源返回 ' + res.status)
    const reader = res.body.getReader(),
      decoder = new TextDecoder()
    let n = 0,
      raw = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      n += value.byteLength
      if (n > 2 * 1024 * 1024) {
        cancel()
        throw Error('插件清单过大')
      }
      raw += decoder.decode(value, { stream: true })
    }
    return JSON.parse(raw + decoder.decode())
  } finally {
    clearTimeout(timer)
    abort.removeEventListener('abort', cancel)
  }
}
async function readSource(source: Source, abort: AbortSignal) {
  const data = await json(source.url, abort)
  if (data?.schemaVersion !== 2 || !Array.isArray(data.plugins) || data.plugins.length > 500)
    throw Error('插件索引格式错误')
  const origin = new URL(source.url)
  const fallback =
    origin.hostname === 'raw.githubusercontent.com'
      ? 'https://github.com/' + origin.pathname.split('/').slice(1, 3).join('/')
      : source.url
  const rows: Listing[] = []
  let cursor = 0,
    failed = 0
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (cursor < data.plugins.length && !abort.aborted) {
        const index = cursor++,
          e = data.plugins[index]
        try {
          const repo = https(e.repo || fallback).replace(/\.git$/, '')
          if (!repo) throw Error()
          if (e.distribution) {
            rows[index] = listing(e, source, repo, repo, '', target)
            continue
          }
          const path = e.path ?? '',
            ref = e.ref || 'HEAD'
          if (
            !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repo) ||
            !/^[-\w./]*$/.test(path) ||
            path.includes('..') ||
            !/^[-\w./]+$/.test(ref) ||
            ref.includes('..')
          )
            throw Error()
          const suffix = '/' + ref + (path ? '/' + path : '')
          const base = repo.replace('https://github.com/', 'https://raw.githubusercontent.com/') + suffix
          const raw = await json(base + '/manifest.json', abort)
          if (raw.id !== e.id) throw Error()
          rows[index] = listing(raw, source, repo, repo + '/tree' + suffix, base, target)
        } catch {
          failed++
          const cached = caches()[source.url]?.rows.find((item) => item.id === e?.id)
          if (cached) rows[index] = { ...cached, offline: true }
        }
      }
    }),
  )
  if (failed && failed === data.plugins.length) throw Error('无法读取插件发布清单')
  return { rows: rows.filter(Boolean), failed }
}
export function cancelRefresh() {
  controller?.abort()
  controller = undefined
  loading.set(false)
}
export async function refreshCatalog() {
  await initCatalog()
  cancelRefresh()
  const run = new AbortController()
  controller = run
  loading.set(true)
  const problems: Record<string, string> = {}
  try {
    for (const source of enabled()) {
      if (run.signal.aborted) return
      try {
        const { rows, failed } = await readSource(source, run.signal)
        if (run.signal.aborted) return
        caches.update((c) => ({ ...c, [source.url]: { rows, time: Date.now(), target } }))
        if (failed) problems[source.url] = failed + ' 个发布清单读取失败'
      } catch (e) {
        problems[source.url] = messageOf(e)
      }
    }
    if (!run.signal.aborted) {
      errors.set(problems)
      await db.put('open-catalog', JSON.stringify(caches()))
    }
  } finally {
    if (controller === run) {
      controller = undefined
      loading.set(false)
    }
  }
}
export const catalog = computed(() =>
  combine(
    enabled().flatMap((s) => caches()[s.url]?.rows ?? []),
    policy().items,
    target,
    version,
  ),
)
export const updates = computed(() =>
  catalog().filter(
    (row) =>
      !row.reason && policy().items.some((i) => i.id === row.id && !!i.artifact && row.build > i.build),
  ),
)
export const sourceName = (url?: string) =>
  sources().find((s) => s.url === url)?.name ?? (url === official ? '官方源' : url || '本地安装')
