import { signal } from 'nsh'
import { PluginStore as db } from 'noxus-native'
import { toast } from '../state'
import { outputEvent, publishDevices } from './remote'
import type { PluginEvent, PluginView, BackupEntry, RemoteDevice, NetworkRequest } from './echomod'
import type { Installation } from './policy'
type Backup = NonNullable<PluginEvent['backup']> & { data?: string }
type Result = NonNullable<PluginView['backupResult']>
type Provider = { token: string; name: string; run: (job: Backup) => Promise<Result>; cancel: () => void }
export const providers = signal<Provider[]>([])
const bounded = (s: unknown, n: number) => typeof s === 'string' && s.length <= n
function validDevice(d: RemoteDevice) {
  return (
    d &&
    bounded(d.id, 256) &&
    !!d.id &&
    bounded(d.title, 256) &&
    bounded(d.detail, 256) &&
    bounded(d.address, 64) &&
    typeof d.direct === 'boolean' &&
    (d.direct || !!d.address) &&
    [0, 1, 2].includes(d.maxQuality)
  )
}
async function request(token: string, r: NetworkRequest, signal: AbortSignal) {
  const url = new URL(r.url)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    !['PROPFIND', 'MKCOL', 'PUT', 'GET', 'DELETE', 'POST', 'HEAD'].includes(r.method)
  )
    throw Error('无效的插件请求')
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(r.headers ?? {})) {
    if (!/^(accept|authorization|content-type|depth|if-none-match|if-match)$/i.test(k) || !bounded(v, 8192))
      throw Error('不支持的请求头')
    headers[k] = v
  }
  const key = db.identity()
  signal.addEventListener('abort', () => db.cancelRequest(token, key), { once: true })
  return (await db.request(token, key, { ...r, headers })) as { status: number; data: string }
}
export function services(
  item: Installation,
  token: string,
  abort: AbortSignal,
  enqueue: (event: Partial<PluginEvent>) => void,
) {
  const can = (key: Installation['requires'][number]) => item.requires.includes(key)
  let op: AbortController | undefined,
    poll: number | undefined,
    sequence = 0
  let transfer: Backup | undefined
  let waiting: ((r: Result) => void) | undefined,
    timeout: number | undefined,
    providerName = ''
  function finish(r: Result) {
    clearTimeout(timeout)
    if (transfer?.action === 'load' && !r.error && transfer.data !== undefined) r.data = transfer.data
    transfer = undefined
    waiting?.(r)
    waiting = undefined
  }
  function cancel() {
    op?.abort()
    op = undefined
    finish({ error: '已取消' })
    if (!abort.aborted) enqueue({ type: 'cancel' })
  }
  function provide(name: string) {
    if (providerName === name) return
    providerName = name
    finish({ error: '备份位置已变更' })
    const provider: Provider = {
      token,
      name,
      cancel,
      run(job) {
        if (abort.aborted || waiting || !providerName) return Promise.reject(Error('备份服务忙或已退出'))
        return new Promise<Result>((resolve) => {
          waiting = resolve
          timeout = setTimeout(cancel, 120000)
          transfer = job
          enqueue({ type: 'backup', backup: { action: job.action, id: job.id } })
        })
      },
    }
    providers.update((list) => [...list.filter((p) => p.token !== token), ...(name ? [provider] : [])])
  }
  function devices(rows: RemoteDevice[]) {
    publishDevices({ token, name: item.name, direct: can('remoteDirect'), devices: rows })
  }
  function end() {
    sequence++
    clearTimeout(poll)
    devices([])
  }
  async function read(run: number) {
    if (run !== sequence || abort.aborted) return
    try {
      const lines = await db.helper(token, 'poll', '')
      if (run !== sequence || abort.aborted) return
      for (const line of lines) {
        const message = JSON.parse(line)
        if (message?.type === 'output' && can('remoteOutput')) outputEvent(token, message)
        enqueue({ type: 'message', message })
      }
      poll = setTimeout(() => void read(run), 150)
    } catch {
      if (run !== sequence || abort.aborted) return
      end()
      void db.helper(token, 'close', '').catch(() => {})
      enqueue({ type: 'message', message: { type: 'exit' } })
    }
  }
  abort.addEventListener(
    'abort',
    () => {
      cancel()
      provide('')
      end()
    },
    { once: true },
  )
  return (view: PluginView, e: PluginEvent) => {
    if (view.toast !== undefined) {
      if (!bounded(view.toast, 512)) throw Error('无效提示')
      toast(view.toast)
    }
    if (view.backupProvider !== undefined) {
      if (!can('backups') || !bounded(view.backupProvider, 200)) throw Error('无效备份提供者')
      provide(view.backupProvider)
    }
    if (view.backupResult && waiting) {
      const r = view.backupResult
      if (
        (r.entries !== undefined &&
          (!Array.isArray(r.entries) ||
            r.entries.length > 500 ||
            !r.entries.every((v: BackupEntry) => v && bounded(v.id, 256) && bounded(v.name, 256)))) ||
        (r.error !== undefined && !bounded(r.error, 1024)) ||
        (r.data !== undefined && typeof r.data !== 'string')
      )
        throw Error('备份数据错误')
      finish(r)
    }
    if (view.cancel) {
      op?.abort()
      op = undefined
    }
    if (view.request) {
      if (!can('network') || !bounded(view.request.id, 64) || !bounded(view.request.url, 4096))
        throw Error('未授权网络请求')
      op?.abort()
      const controller = (op = new AbortController()),
        id = view.request.id
      const timer = setTimeout(() => controller.abort(), 60000)
      const { archive, method } = view.request
      if (archive !== undefined) {
        if (archive === 'upload' && method === 'PUT' && transfer?.action === 'save')
          view.request.body = transfer.data
        else if (archive !== 'download' || method !== 'GET' || transfer?.action !== 'load')
          throw Error('备份操作已失效')
      }
      void request(token, view.request, controller.signal)
        .catch((err) => ({
          status: 0,
          data: '',
          error: controller.signal.aborted ? '请求超时' : String(err),
        }))
        .then((result) => {
          clearTimeout(timer)
          if (op === controller && !abort.aborted) {
            if (archive === 'download' && transfer) {
              transfer.data = result.data
              result.data = ''
            }
            op = undefined
            enqueue({ type: 'result', id, result })
          }
        })
    }
    if (view.devices !== undefined) {
      if (
        !can('remoteOutput') ||
        !can('process') ||
        !Array.isArray(view.devices) ||
        view.devices.length > 64 ||
        !view.devices.every(validDevice)
      )
        throw Error('无效投放设备')
      devices(view.devices)
    }
    if (view.helper) {
      if (!can('process')) throw Error('未授权原生辅助程序')
      const { op: action, message } = view.helper
      if (action === 'start') {
        if (e.type !== 'action' && e.type !== 'start') throw Error('请主动启动辅助程序')
        const run = ++sequence
        void db
          .helperStart(token)
          .then(() => {
            if (run !== sequence || abort.aborted) return
            enqueue({ type: 'message', message: { type: 'started' } })
            void read(run)
          })
          .catch((err) => {
            if (run === sequence && !abort.aborted)
              enqueue({ type: 'message', message: { type: 'exit', error: String(err) } })
          })
      } else if (action === 'close' || action === 'send') {
        if (action === 'close') end()
        void db.helper(token, action, JSON.stringify(message ?? {})).catch(() => {
          if (!abort.aborted && action === 'send') enqueue({ type: 'message', message: { type: 'exit' } })
        })
      } else throw Error('辅助程序操作无效')
    }
  }
}
