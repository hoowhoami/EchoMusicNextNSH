import { readArchive, matchRelease } from './download'
import { appInfo, signal, computed } from 'nsh'
import { Application } from 'nsh/desktop'
import { startGuest } from './Guest'
import { PluginStore as db } from 'noxus-native'
import { song, position, duration, playing, lines, playPause, skip } from '../music'
import { palette } from '../ui/theme'
import { current, go, toast } from '../state'
import { createRegistry, validId } from './registry'
import { listenSpectrum } from './spectrum'
import { incompatible, planPlugins, type Policy, type RecordInfo, type Installation } from './policy'
import type { Permission } from './sdk'

export const tasks = signal<{ name: string; result: string }[]>([])
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))
export const policy = signal<Policy>({ safe: true, items: [], retained: [], theme: '' })

export const ready = signal(false),
  busy = signal(''),
  directory = signal(''),
  problem = signal('')
export const issues = signal(new Map<string, string>())
export const target = db.target()
export const version = appInfo().version ?? '0.0.0'
export const installed = (id: string) => policy().items.find((i) => i.id === id)
export const activeCount = computed(() => policy().items.filter((i) => i.enabled).length)
export const registry = createRegistry(
  () => {
    const t = song()
    return t ? { title: t.title, artist: t.artist, playing: playing() } : null
  },
  (id) => (check, abort) => {
    const owner = installed(id)!.owner
    return {
      colors() {
        check()
        const { text, accent, panel, secondary } = palette()
        return { text, accent, panel, secondary }
      },
      clock() {
        check('playback.read')
        return { position: position(), duration: duration() }
      },
      lyrics() {
        check('lyrics.read')
        return lines().map(({ time, text, translation }) => ({ time, text, translation }))
      },
      async control(action) {
        check('playback.control')
        if (action === 'toggle') await playPause()
        else if (action === 'next' || action === 'previous') skip(action === 'next' ? 1 : -1)
        else throw Error('无效播放命令')
      },
      async read(key) {
        check('storage')
        const value = await db.dataRead(owner, key)
        check('storage')
        return value
      },
      async write(key, value) {
        check('storage')
        await db.dataWrite(owner, key, value)
        check('storage')
      },
      spectrum(listener) {
        check('audio.spectrum')
        const off = listenSpectrum((bins, frame) => {
          try {
            check('audio.spectrum')
            listener(bins, frame)
          } catch (error) {
            dispose()
            report(id, error)
          }
        })
        function dispose() {
          off()
          abort.removeEventListener('abort', dispose)
        }
        abort.addEventListener('abort', dispose, { once: true })
        return dispose
      },
    }
  },
)

let boot: Promise<void> | undefined,
  closed = false,
  restartPending = false,
  order: string[] = []
const registrations = new Map<string, { digest: string | undefined; remove: () => void }>()
let writes = Promise.resolve()
async function persist(next: Policy, bytes?: Uint8Array) {
  const json = JSON.stringify(next)
  const job = writes.then(() => db.commit(json, bytes ?? new Uint8Array(0)))
  writes = job.catch(() => {})
  await job
  policy.set(next)
}
export function report(id: string, error: unknown) {
  const detail = messageOf(error)
  issues.set(new Map(issues()).set(id, detail))
  toast(detail)
}
function stop(id: string) {
  try {
    registry.find(id)?.stop()
  } catch (e) {
    report(id, e)
  }
  if (current().key === 'plugin-page' && current().id === id) go('plugin-management')
}
function stopTree(root?: string) {
  const affected = new Set<string>()
  for (const id of order) {
    const plugin = registry.find(id)?.plugin
    if (
      !root ||
      id === root ||
      [...(plugin?.dependencies ?? []), ...(plugin?.optionalDependencies ?? [])].some((k) => affected.has(k))
    )
      affected.add(id)
  }
  for (const id of order.slice().reverse()) if (affected.has(id)) stop(id)
  order = order.filter((id) => !affected.has(id))
}

function stopAll() {
  stopTree()
  for (const e of registry.entries()) e.stop()
}
export function restartPluginSessions() {
  if (closed) return
  stopAll()
  if (!ready() || busy()) {
    restartPending = true
    return
  }
  void refreshPlugins().catch((e) => problem.set(messageOf(e)))
}
export async function shutdownPlugins() {
  closed = true
  stopAll()
  await writes
}
function register() {
  for (const [id, record] of registrations) {
    if (!installed(id) || installed(id)?.digest !== record.digest) {
      record.remove()
      registrations.delete(id)
    }
  }
  for (const item of policy().items) {
    if (registrations.has(item.id)) continue
    const remove = registry.api.register({
      ...item,
      start: (session) =>
        startGuest(installed(item.id)!, session, (error) => {
          if (session.signal.aborted) return
          stopTree(item.id)
          registry.find(item.id)?.stop()
          report(item.id, error)
        }),
    })
    registrations.set(item.id, { digest: item.digest, remove })
  }
}
async function reconcile() {
  register()
  const state = policy()
  if (closed || state.safe) {
    stopAll()
    issues.set(new Map())
    return
  }
  const base = new Map<string, string>()
  for (const item of state.items) {
    const reason =
      incompatible(item, target, version) ||
      (item.requires.some((p) => !item.grants.includes(p)) ? '待授权' : '')
    if (reason) base.set(item.id, reason)
  }
  const { order: next, failed } = planPlugins(
    state.items,
    new Map(registry.entries().map((e) => [e.id, e.plugin])),
    base,
  )
  for (const id of order.slice().reverse()) if (!next.includes(id)) stop(id)
  order = order.filter((id) => next.includes(id))
  for (const id of next) {
    if (closed || restartPending) break
    const item = installed(id)!
    const entry = registry.find(id)!
    const missing = item.dependencies?.find((k) => !registry.find(k)?.active())
    if (missing) {
      failed.set(id, '待依赖 · ' + missing)
      stopTree(id)
      continue
    }
    try {
      await entry.enable(item.grants)
    } catch (e) {
      if (restartPending || closed) break
      stopTree(id)
      failed.set(id, messageOf(e))
      if (item.previous) {
        const old = item.previous
        await persist({ ...policy(), items: policy().items.map((i) => (i === item ? old : i)) })
        await db.dataClear(item.owner)
        await reconcile()
        const result = item.name + ' 启动失败，已恢复上一版 · ' + messageOf(e)
        if (!ready()) {
          toast(result)
          return
        }
        throw Error(result)
      }
      continue
    }
    if (!entry.active()) continue
    if (!order.includes(id)) order.push(id)
    if (item.previous) {
      await persist({
        ...policy(),
        items: policy().items.map((i) => (i === item ? { ...item, previous: undefined } : i)),
      })
      await db.dataClear(item.previous.owner)
    }
  }
  issues.set(failed)
}
export function bootPlugins() {
  if (!boot)
    boot = (async () => {
      const saved = await db.get('open-mods')
      const state: Policy = saved ? JSON.parse(saved) : { safe: false, theme: '', items: [], retained: [] }
      if (!Array.isArray(state.items) || !Array.isArray(state.retained) || typeof state.safe !== 'boolean')
        throw Error('插件配置无效')
      policy.set(Application.launch().args.includes('--safe-mode') ? { ...state, safe: true } : state)
      directory.set(await db.directory())
      do {
        restartPending = false
        await reconcile()
      } while (restartPending && !closed)
      ready.set(true)
      problem.set('')
    })().catch((e) => {
      problem.set(messageOf(e))
      boot = undefined
    })
  return boot
}
async function change(label: string, job: () => Promise<void>) {
  if (busy()) throw Error('正在' + busy())
  if (closed) throw Error('应用正在关闭')
  if (!ready()) throw Error(problem() || '插件服务正在启动')
  busy.set(label)
  let result = '完成'
  try {
    await job()
  } catch (e) {
    result = messageOf(e)
    throw e
  } finally {
    if (label.startsWith('安装 ') || label === '移除插件')
      tasks.update((list) => [{ name: label, result }, ...list].slice(0, 40))
    busy.set('')
    if (restartPending && !closed) {
      restartPending = false
      restartPluginSessions()
    }
  }
}
export const refreshPlugins = () => (!ready() ? bootPlugins() : change('刷新插件', reconcile))
export const safeMode = (safe: boolean) =>
  change('切换安全模式', async () => {
    await persist({ ...policy(), safe })
    await reconcile()
  })
export const setTheme = (id: string) => change('切换主题', () => persist({ ...policy(), theme: id }))
export function configure(id: string, enabled: boolean, grants?: Permission[]) {
  return change('更新插件设置', async () => {
    const item = installed(id)
    if (!item) return
    await persist({
      ...policy(),
      items: policy().items.map((i) =>
        i.id === id
          ? {
              ...i,
              enabled,
              grants: grants ?? i.grants,
              previous: i.previous && {
                ...i.previous,
                enabled: enabled && i.previous.enabled,
                grants: i.previous.grants.filter((k) => (grants ?? i.grants).includes(k)),
              },
            }
          : i,
      ),
    })
    await reconcile()
  })
}
export function remove(item: Installation, keep: boolean) {
  return change('移除插件', async () => {
    const now = installed(item.id)
    if (!now || item.identity !== now.identity) throw Error('安装身份已变化')
    stopTree(item.id)
    const old = policy()
    try {
      await persist({
        ...old,
        items: old.items.filter((i) => i.id !== item.id),
        theme: old.theme === item.id || old.theme.startsWith(item.id + '/') ? '' : old.theme,
        retained: keep
          ? [...old.retained, { ...now, enabled: false, grants: [], previous: undefined }]
          : old.retained,
      })
      if (!keep) await db.dataClear(now.owner)
      if (now.previous) await db.dataClear(now.previous.owner)
    } finally {
      await reconcile()
    }
  })
}
export function clearData(item: Installation, retained = false) {
  return change('清空数据', async () => {
    if (!retained) stopTree(item.id)
    try {
      await db.dataClear(item.owner)
      if (item.previous) await db.dataClear(item.previous.owner)
      if (retained)
        await persist({
          ...policy(),
          retained: policy().retained.filter((i) => i.identity !== item.identity),
        })
    } finally {
      await reconcile()
    }
  })
}
export function restoreData(item: Installation) {
  return change('恢复数据', async () => {
    const now = installed(item.id)
    if (!now || now.enabled || now.previous || now.repo !== item.repo || now.signer !== item.signer)
      throw Error('请停用同来源、同签名的插件后再恢复')
    const owner = db.identity()
    await db.dataCopy(item.owner, owner)
    await persist({
      ...policy(),
      items: policy().items.map((i) => (i === now ? { ...i, owner, grants: [] } : i)),
    })
    await db.dataClear(now.owner)
  })
}
export type Candidate = RecordInfo & { bytes: Uint8Array; digest: string; requires: Permission[] }
async function inspect(bytes: Uint8Array): Promise<Candidate> {
  const info = (await db.inspect(bytes)) as Candidate
  if (!validId(info.id)) throw Error('插件 ID 无效')
  const why = incompatible(info, target, version)
  if (why) throw Error(why)
  const old = installed(info.id)
  if (old?.signer && old.signer !== info.signer) throw Error('更新签名与已安装版本不一致')
  return { ...info, bytes }
}
export async function inspectFile(path: string) {
  return inspect(await db.readPackage(path))
}
export async function inspectOnline(
  row: RecordInfo,
  signal: AbortSignal,
  progress: (size: number) => void,
  remaining: number,
) {
  if (!row.artifact?.startsWith('https:') || !row.digest) throw Error('缺少下载地址或 SHA-256')
  const res = await fetch(row.artifact, { signal })
  const bytes = await readArchive(res, progress, remaining)
  const info = await inspect(bytes)
  matchRelease(info, row)
  return { ...info, repo: row.repo, artifact: row.artifact, source: row.source }
}
export function install(item: Candidate) {
  return change('安装 ' + item.name, async () => {
    if (policy().safe) throw Error('安全模式下无法安装')
    const old = installed(item.id)
    if (old && (old.repo !== item.repo || (old.signer && old.signer !== item.signer)))
      throw Error('插件来源或签名冲突')
    if (old && old.build >= item.build) throw Error('已安装相同或更高版本')
    const { bytes, ...info } = item
    const owner = db.identity()
    const prior = old?.previous ?? old
    const next: Installation = {
      ...info,
      identity: old?.identity ?? db.identity(),
      owner,
      time: old?.time ?? Date.now(),
      enabled: old?.enabled ?? false,
      grants: old?.grants.filter((k) => item.requires.includes(k)) ?? [],
      previous: prior,
    }
    stopTree(item.id)
    try {
      if (old) await db.dataCopy(old.owner, owner)
      const items = policy().items.filter((i) => i.id !== item.id)
      items.push(next)
      await persist({ ...policy(), items: items.sort((a, b) => b.time - a.time) }, bytes)
      if (old?.previous) await db.dataClear(old.owner)
    } catch (e) {
      if (installed(item.id)?.owner !== owner) await db.dataClear(owner)
      throw e
    } finally {
      await reconcile()
    }
  })
}
