import { appInfo, platform, signal } from 'nsh'
import { AppData } from 'noxus-native'
import { save, type SettingsReader } from '../state'
export const levels = ['标准', '详细', '极详细', '仅警告', '仅错误']
export const logPrefs = signal({ level: 0, body: false, until: 0 })
export type Incident = { session?: number; time: number; version: string; platform: string; event: string }
export const incidents = signal<Incident[]>([])
const started = Date.now()
let initialized = false
let batch: string[] = []
let timer: number | undefined
let writes = Promise.resolve()
export function flushEvents() {
  clearTimeout(timer)
  timer = undefined
  if (batch.length) {
    const events = batch.join('\n')
    batch = []
    writes = writes.then(() => AppData.logEvents(events)).catch(() => {})
  }
  return writes
}
export function logEvent(event: string, detail = 0, info?: unknown) {
  const config = logPrefs()
  if (detail > (Date.now() < config.until ? 2 : [0, 1, 2, -1, -2][config.level])) return
  const data = {
    session: started,
    time: Date.now(),
    version: appInfo().version ?? '0.1.0',
    platform: platform.os,
    event,
  }
  batch.push(JSON.stringify({ ...data, detail, info }))
  if (detail <= -2) {
    incidents.set([data, ...incidents()].slice(0, 30))
    void save('incidents', incidents())
  }
  if (detail < 0 || batch.length >= 24) void flushEvents()
  else timer ??= setTimeout(flushEvents, 1000)
}
export function configureLogs(p: Partial<ReturnType<typeof logPrefs>>) {
  logPrefs.set({ ...logPrefs(), ...p })
  return save('log-options', logPrefs())
}
export async function restoreLogs(read: SettingsReader) {
  if (initialized) return
  const [prefs, history, active] = await Promise.all([
    read('log-options', logPrefs()),
    read('incidents', [] as Incident[]),
    read('running', 0),
  ])
  if (initialized) return
  initialized = true
  logPrefs.set({
    level: Number.isInteger(prefs.level) && levels[prefs.level] ? prefs.level : 0,
    body: prefs.body === true,
    until: Number.isFinite(prefs.until) ? Math.min(prefs.until, Date.now() + 600000) : 0,
  })
  if (Array.isArray(history))
    incidents.set(
      history.filter((v) => v && typeof v.event === 'string' && Number.isFinite(v.time)).slice(0, 30),
    )
  if (active) {
    const item = {
      session: active,
      time: active,
      event: '上次运行未正常退出',
      platform: platform.os,
      version: appInfo().version ?? '0.1.0',
    }
    incidents.set([item, ...incidents()].slice(0, 30))
    void save('incidents', incidents())
  }
  void save('running', started)
  logEvent('启动')
}
export function finishLogs() {
  logEvent('退出')
  return Promise.all([flushEvents(), save('running', 0)])
}
// Never record request parameters, identifiers, response strings or dynamic
// keys. Retain only the shape of explicitly recognised response fields.
export function responseShape(value: unknown, depth = 0): unknown {
  if (value == null) return null
  if (depth >= 3 || typeof value !== 'object') return typeof value
  if (Array.isArray(value)) return { count: value.length, first: responseShape(value[0], depth + 1) }
  return Object.fromEntries(
    ['data', 'list', 'page', 'items', 'total', 'result', 'songs', 'tracks', 'rows', 'status', 'code']
      .filter((k) => Object.hasOwn(value, k))
      .slice(0, 5)
      .map((k) => [k, responseShape((value as Record<string, unknown>)[k], depth + 1)]),
  )
}
export async function observeQuery<T>(op: string, request: Promise<T>) {
  const t = Date.now()
  const name = /^[a-z_0-9]{1,60}$/i.test(op) ? op : 'unknown'
  try {
    const result = await request
    logEvent('请求完成', 1, { name, ms: Date.now() - t })
    if (logPrefs().body) logEvent('响应结构', 0, { name, shape: responseShape(result) })
    return result
  } catch (e) {
    logEvent('请求失败', -1, { name, ms: Date.now() - t })
    throw e
  }
}
export async function exportReport(selected: Incident | null, comment: string, includeLogs: boolean) {
  await flushEvents()
  return AppData.exportReport(
    JSON.stringify(
      {
        version: appInfo().version,
        platform: platform.os,
        sessions: selected?.session ? [started, selected.session] : [started],
        uptimeMs: Date.now() - started,
        incident: selected,
        comment: comment.trim(),
      },
      null,
      2,
    ),
    includeLogs,
  )
}
