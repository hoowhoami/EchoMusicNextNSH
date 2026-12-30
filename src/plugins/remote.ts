import { signal } from 'nsh'
import { Player, PluginStore } from 'noxus-native'
import { toast } from '../state'
import type { RemoteDevice } from './echomod'
import type { Track } from '../model'

type Provider = { token: string; name: string; direct: boolean; devices: RemoteDevice[] }
export const outputs = signal<Provider[]>([])
type Connection = { provider: Provider; device: RemoteDevice; session: string; generation: string }
export const connection = signal<Connection | null>(null)
let resume = () => {},
  update = (_event: any) => {}
export function onOutput(change: () => void, notify: (event: any) => void) {
  resume = change
  update = notify
}
let writes = Promise.resolve()
async function send(c: Connection, action: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({
    action,
    device: c.device.id,
    session: c.session,
    generation: c.generation,
    ...fields,
  })
  const job = writes.then(() => PluginStore.helper(c.provider.token, 'send', line))
  writes = job.then(
    () => {},
    () => {},
  )
  await job
}
let pending: Connection | null = null,
  timer: number | undefined
export function disconnect() {
  clearTimeout(timer)
  const old = connection() ?? pending
  pending = null
  if (!old) return
  void send(old, 'disconnect').catch(() => {})
  Player.clearRelay()
  if (connection()) {
    connection.set(null)
    resume()
  }
}
export async function connectOutput(provider: Provider, device: RemoteDevice) {
  if (device.direct && !provider.direct) throw Error('该插件未申请直链权限')
  disconnect()
  const c = { provider, device, session: PluginStore.identity(), generation: '0' }
  pending = c
  timer = setTimeout(() => {
    if (pending === c) {
      disconnect()
      toast('连接设备超时')
    }
  }, 20000)
  try {
    await send(c, 'connect')
  } catch (e) {
    if (pending === c) disconnect()
    throw e
  }
}
export function publishDevices(p: Provider) {
  outputs.update((list) => [...list.filter((v) => v.token !== p.token), ...(p.devices.length ? [p] : [])])
  const c = connection() ?? pending
  if (c?.provider.token !== p.token) return
  const device = p.devices.find(
    (d) => d.id === c.device.id && d.address === c.device.address && d.direct === c.device.direct,
  )
  if (!device) disconnect()
  else {
    // New quality preferences apply at the next load without interrupting playback.
    c.device = device
  }
}
export function outputEvent(token: string, event: any) {
  const c = pending ?? connection()
  if (!c || c.provider.token !== token || event.session !== c.session || event.generation !== c.generation)
    return
  if (event.event === 'connected' && pending === c) {
    clearTimeout(timer)
    pending = null
    connection.set(c)
    resume()
  } else if (event.event === 'disconnected' || event.event === 'error') {
    disconnect()
    toast(String(event.message || '设备已断开').slice(0, 256))
  } else if (!pending) update(event)
}
export async function remoteCommand(action: string, fields: Record<string, unknown> = {}) {
  const c = connection()
  if (c) await send(c, action, fields)
}
let resolving = Promise.resolve()
export async function remoteLoad(t: Track, position: number, quality: string, play = true) {
  const c = connection()
  if (!c) return
  const d = c.device
  const direct = d.direct && !t.path
  if (!direct && !d.address) throw Error('本地曲目需填写设备局域网地址')
  if (direct && !c.provider.direct) throw Error('未授权公网直链')
  if (direct && position > 0) throw Error('公网直链无法定位，请使用局域网中转')
  const generation = (c.generation = PluginStore.identity())
  const level = Math.min(d.maxQuality, quality === 'standard' ? 0 : quality === 'higher' ? 1 : 2)
  const job = resolving.then(async () => {
    if (c !== connection() || generation !== c.generation) return
    Player.clearRelay()
    const url = await Player.remoteSource(
      t,
      ['standard', 'higher', 'flac'][level],
      direct ? '' : d.address,
      t.duration ? position / t.duration : 0,
    )
    if (c !== connection() || generation !== c.generation) {
      Player.clearRelay()
      return
    }
    await send(c, 'load', {
      url,
      durationMs: Math.round(t.duration * 1000),
      positionMs: Math.round(position * 1000),
    })
    if (play && c === connection() && generation === c.generation) await send(c, 'play')
  })
  resolving = job.catch(() => {})
  await job
}
