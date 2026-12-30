import { signal, type Accessor } from 'nsh'
import type { HostApi, Playback, Plugin, Session, Permission, Contributions } from './sdk'

export const permissions: Record<Permission, string> = {
  'playback.read': '读取当前曲目和播放进度',
  'playback.control': '控制播放和切歌',
  'lyrics.read': '读取当前歌词',
  storage: '读写插件私有数据',
  assets: '读取包内图像资源',
  themes: '提供主题和控件材质',
  network: '访问网络（包括局域网，可发送插件数据）',
  backups: '读取用户主动备份的设置、提供远端恢复位置',
  process: '请求运行独立原生程序（另行确认，可访问本机文件和网络）',
  remoteOutput: '提供投放设备、控制远端播放',
  remoteDirect: '请求分享原始播放链接（需单独确认）',
  'audio.spectrum': '订阅播放频谱',
}
export const slots = ['playerbar.background', 'mini.background', 'lyrics.aboveControls', 'titlebar'] as const
export const validId = (id: string) =>
  typeof id === 'string' && id.length <= 150 && /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(id)
type Connect = (
  access: (permission?: Permission) => void,
  signal: AbortSignal,
) => Omit<Session, 'playback' | 'signal'>
function registration(plugin: Plugin, playback: Accessor<Playback | null>, connect?: Connect) {
  const active = signal<Contributions | null>(null)
  let controller: AbortController | undefined
  let retired = false
  function stop() {
    const old = controller
    if (!old) return
    controller = undefined
    const ui = active()
    active.set(null)
    try {
      old.abort()
    } finally {
      ui?.stop?.()
    }
  }
  function enable(grants: readonly Permission[]) {
    if (retired || plugin.requires.some((k) => !grants.includes(k))) throw Error('插件未获授权')
    if (controller) return
    const run = new AbortController()
    controller = run
    function check(permission?: Permission) {
      if (controller !== run) throw Error('激活已失效')
      if (permission && !plugin.requires.includes(permission)) throw Error('未声明权限 · ' + permission)
    }
    try {
      const unavailable = (): never => {
        throw Error('测试宿主不提供此接口')
      }
      const other = connect?.(check, run.signal) ?? {
        colors: unavailable,
        clock: unavailable,
        lyrics: unavailable,
        control: unavailable,
        spectrum: unavailable,
        read: unavailable,
        write: unavailable,
      }
      const ui = plugin.start({
        ...other,
        signal: run.signal,
        playback() {
          check('playback.read')
          const song = playback()
          return song && { title: song.title, artist: song.artist, playing: song.playing }
        },
      })
      if (ui instanceof Promise)
        return ui.then(publish).catch((error) => {
          if (controller === run) stop()
          throw error
        })
      publish(ui)
      function publish(ui: Contributions) {
        if (!ui || typeof ui !== 'object') throw Error('无效扩展项')
        if (controller !== run) {
          ui.stop?.()
          return
        }
        if (
          [ui.Page, ui.Settings, ui.theme?.Background, ...Object.values(ui.surfaces ?? {})].some(
            (x) => x !== undefined && typeof x !== 'function',
          ) ||
          Object.keys(ui.surfaces ?? {}).some((k) => !slots.some((name) => name === k)) ||
          ui.commands?.some((c) => !c.id || !c.label || typeof c.run !== 'function') ||
          new Set(ui.commands?.map((c) => c.id)).size !== (ui.commands?.length ?? 0)
        ) {
          ui.stop?.()
          throw Error('插件扩展项无效')
        }
        active.set(ui)
      }
    } catch (error) {
      if (controller === run) stop()
      throw error
    }
  }
  return {
    plugin,
    id: plugin.id,
    name: plugin.name,
    active: () => active(),
    enable,
    stop,
    retire() {
      retired = true
      stop()
    },
  }
}
export function createRegistry(playback: Accessor<Playback | null>, connect?: (id: string) => Connect) {
  const entries = signal<readonly ReturnType<typeof registration>[]>([])
  const api: HostApi = {
    register(plugin) {
      if (
        !validId(plugin.id) ||
        typeof plugin.name !== 'string' ||
        !plugin.name.trim() ||
        [plugin.author, plugin.description, plugin.changelog, plugin.minHostVersion].some(
          (s) => s !== undefined && typeof s !== 'string',
        ) ||
        (plugin.platforms !== undefined &&
          (!Array.isArray(plugin.platforms) || !plugin.platforms.every((v) => typeof v === 'string'))) ||
        typeof plugin.start !== 'function' ||
        !Array.isArray(plugin.requires) ||
        plugin.requires.some((k) => !Object.hasOwn(permissions, k)) ||
        [plugin.dependencies, plugin.optionalDependencies, plugin.conflicts].some(
          (ids) => ids && (!Array.isArray(ids) || !ids.every(validId)),
        )
      )
        throw Error('插件声明无效')
      if (entries().some((item) => item.id === plugin.id)) throw Error('插件 ID 重复')
      const entry = registration(plugin, playback, connect?.(plugin.id))
      entries.update((list) => [...list, entry])
      return () => {
        if (!entries().includes(entry)) return
        entries.update((list) => list.filter((item) => item !== entry))
        entry.retire()
      }
    },
  }
  return { api, entries: () => entries(), find: (id: string) => entries().find((e) => e.id === id) }
}
