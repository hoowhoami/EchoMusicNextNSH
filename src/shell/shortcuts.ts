import { keymap, signal, platform, type KeyEvent } from 'nsh'
import { GlobalShortcut } from 'nsh/desktop'
import { AppData, SystemShell } from 'noxus-native'
import { save, toast, toggle, toggleSidebar, playbackPage, close, type SettingsReader } from '../state'
import {
  playPause,
  skip,
  position,
  duration,
  seek,
  volume,
  setVolume,
  unmuted,
  like,
  song,
  cycleMode,
} from '../music'
import { changeFloating, floatingStyle } from './coverStyle'
import { toggleMain, showMain } from './windowBehavior'

export const commands = [
  ['播放 / 暂停', '切换当前歌曲的播放状态；前台非输入状态也可直接按空格', 'space'],
  ['上一首', '跳转到播放列表中的上一首歌曲', 'left'],
  ['下一首', '跳转到播放列表中的下一首歌曲', 'right'],
  ['快退', '按设置的快退步长回退当前播放进度', 'alt+left'],
  ['快进', '按设置的快进步长前进当前播放进度', 'alt+right'],
  ['音量 +', '将播放器音量提高 5%', 'up'],
  ['音量 -', '将播放器音量降低 5%', 'down'],
  ['静音', '切换播放器静音状态', 'm'],
  ['收藏当前歌曲', '切换播放器当前歌曲的收藏状态', 'l'],
  ['切换播放模式', '在列表循环、单曲循环、随机播放之间切换', 'p'],
  ['Mini 模式切换', '在主窗口和 Mini 模式之间切换', 'i'],
  ['显示 / 隐藏窗口', '切换主窗口的显示和隐藏状态', 'w'],
  ['侧边栏开关', '展开或收起侧边栏', 'b'],
  ['播放页歌词开关', '打开或关闭播放页歌词', 'k'],
  ['桌面歌词开关', '打开或关闭桌面歌词窗口', 'd'],
] as const
export type Column = 'local' | 'global'
export const defaults = {
  enabled: false,
  prompt: true,
  suppress: true,
  local: commands.map(([, , key]) => 'mod+' + key),
  global: commands.map(([, , key]) => (key === 'w' ? 'mod+alt+s' : 'mod+shift+' + key)),
}
export const bindings = signal(defaults),
  recording = signal<{ row: number; column: Column } | null>(null),
  registrationErrors = signal<number[]>([]),
  notice = signal('')
export const openPlayback = signal<null | (() => void)>(null)
export const dismissPlayback = signal<null | (() => void)>(null)
export async function restoreKeys(read: SettingsReader) {
  const raw = await read('key-bindings', defaults)
  const list = (k: Column) =>
    defaults[k].map((fallback, i) => {
      const v = raw[k]?.[i]
      if (typeof v !== 'string' || v.length > 40) return fallback
      if (!v) return ''
      try {
        keymap.label(v)
        return v
      } catch {
        return fallback
      }
    })
  bindings.set({
    enabled: raw.enabled === true,
    prompt: raw.prompt !== false,
    suppress: raw.suppress !== false,
    local: list('local'),
    global: list('global'),
  })
}
export function changeKeys(patch: Partial<typeof defaults>) {
  bindings.set({ ...bindings(), ...patch })
  save('key-bindings', bindings())
  notice.set('')
  recording.set(null)
}
export function resetKeys(row?: number) {
  const reset = (k: Column) =>
    bindings()[k].map((v, i) => (row === undefined || row === i ? defaults[k][i] : v))
  changeKeys({ local: reset('local'), global: reset('global') })
}
export function assign(row: number, column: Column, value: string) {
  const list = bindings()[column].slice()
  const duplicate = value ? list.findIndex((k, i) => i !== row && k === value) : -1
  if (duplicate >= 0) {
    if (bindings().prompt) notice.set('该快捷键已分配给“' + commands[duplicate][0] + '”')
    return
  }
  list[row] = value
  changeKeys({ [column]: list })
}
const arrows: Record<string, string> = { left: '←', right: '→', up: '↑', down: '↓' }
const names: Record<string, string> = {
  left: 'Left',
  right: 'Right',
  up: 'Up',
  down: 'Down',
  space: 'Space',
  enter: 'Enter',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End',
  tab: 'Tab',
  insert: 'Insert',
}
export function bindingLabel(v: string, apple = platform.os === 'macos') {
  if (!v) return ''
  const parts = v.split('+'),
    key = parts.pop()!
  const mods: Record<string, string> = apple
    ? { mod: '⌘', shift: '⇧', alt: '⌥', ctrl: '⌃' }
    : { mod: 'Ctrl', shift: 'Shift', alt: 'Alt', cmd: 'Win' }
  return [...parts.map((p) => mods[p] ?? p), (apple && arrows[key]) || names[key] || key.toUpperCase()].join(
    apple ? '' : '+',
  )
}
// Shortcuts are resolved by the host before the focused view. Install
// only for the lifetime of the recorder, including synthetic key events.
function captureBinding() {
  const table: Record<string, () => void> = {}
  const keys = [
    ...'abcdefghijklmnopqrstuvwxyz0123456789,./;[]-=',
    'space',
    'enter',
    'escape',
    'delete',
    'backspace',
    'tab',
    'insert',
    ...Object.keys(names),
    ...Array.from({ length: 24 }, (_, i) => 'f' + (i + 1)),
  ]
  const apple = platform.os === 'macos'
  const reserved = apple ? ['mod+q', 'mod+h', 'mod+alt+h', 'mod+m', 'mod+ctrl+f'] : ['mod+q', 'alt+f4', 'f11']
  for (let mask = 0; mask < 16; mask++) {
    const mods = ['mod', 'shift', 'alt', apple ? 'ctrl' : 'cmd'].filter((_, i) => mask & (1 << i))
    for (const key of keys) {
      const chord = [...mods, key].join('+')
      if (reserved.includes(chord)) continue
      table[chord] = () => {
        const at = recording()
        if (!at) return
        if (['escape', 'delete', 'backspace'].includes(key)) return assign(at.row, at.column, '')
        if (!mask && (key.length === 1 || key === 'space'))
          return notice.set('普通按键快捷键至少需要包含一个修饰键')
        assign(at.row, at.column, chord)
      }
    }
  }
  return keymap.bind(table, { when: 'always', overFocused: true })
}
export function recordKey(e: KeyEvent) {
  const at = recording()
  if (!at || e.repeat || e.isComposing) return
  const m = e.modifiers,
    mac = platform.os === 'macos'
  let key = e.key.toLowerCase().replace(/^arrow/, '')
  if (['escape', 'backspace', 'delete'].includes(key)) return assign(at.row, at.column, '')
  if (key === ' ') key = 'space'
  if (/^Key[A-Z]$|^Digit[0-9]$/.test(e.code)) key = e.code.slice(-1).toLowerCase()
  if (!key || ['control', 'meta', 'alt', 'shift', 'unidentified', 'altgraph'].includes(key)) return
  const mods = [
    (mac ? m.platform : m.control) && 'mod',
    m.shift && 'shift',
    m.alt && 'alt',
    mac ? m.control && 'ctrl' : m.platform && 'cmd',
  ].filter(Boolean)
  if (!mods.length && (key.length === 1 || key === 'space')) {
    notice.set('普通按键快捷键至少需要包含一个修饰键')
    return
  }
  const sequence = [...mods, key].join('+')
  try {
    keymap.label(sequence)
  } catch {
    notice.set('此按键无法用于快捷键')
    return
  }
  assign(at.row, at.column, sequence)
}
export function invoke(row: number, mini: () => void) {
  const track = song()
  switch (row) {
    case 0:
      return playPause()
    case 1:
      return skip(-1)
    case 2:
      return skip(1)
    case 3:
    case 4:
      return seek(Math.min(duration(), Math.max(0, position() + (row === 3 ? -5 : 5))))
    case 5:
    case 6:
      return setVolume(Math.max(0, Math.min(150, volume() + (row === 5 ? 5 : -5))))
    case 7:
      return setVolume(volume() ? 0 : unmuted())
    case 8:
      if (track) return like(track)
      return
    case 9:
      return cycleMode()
    case 10:
      return mini()
    case 11:
      return toggleMain()
    case 12:
      return toggleSidebar()
    case 13: {
      close()
      if (playbackPage()) {
        dismissPlayback()?.()
        return
      }
      showMain()
      openPlayback()?.()
      return
    }
    case 14:
      return changeFloating({ desktopEnabled: !floatingStyle().desktopEnabled })
  }
}

type Registry = Pick<typeof GlobalShortcut, 'register' | 'unregister'>
export function registerGlobal(
  registry: Registry,
  keys: string[],
  run: (i: number) => void,
  fail: (i: number) => void,
) {
  let live = true
  const held = new Set<string>()
  keys.forEach((key, i) => {
    if (!key) return
    if (held.has(key)) {
      fail(i)
      return
    }
    held.add(key)
    void (async () => {
      try {
        if (
          await registry.register(key, () => {
            if (live) run(i)
          })
        )
          return
      } catch {}
      if (live) fail(i)
    })()
  })
  return () => {
    live = false
    for (const key of held) registry.unregister(key)
  }
}
export function preferenceKeys(mini: () => void) {
  const prefs = bindings()
  queueMicrotask(() => registrationErrors.set([]))
  if (recording()) {
    const capture = captureBinding()
    const mac = platform.os === 'macos' && !AppData.isolatedHost()
    if (mac) SystemShell.commandM(true)
    return () => {
      capture()
      if (mac) SystemShell.commandM(false)
    }
  }
  const run = (i: number) => {
    void invoke(i, mini)
  }
  const local: Record<string, () => void> = { 'mod+,': () => toggle('settings') }
  const remove: Array<() => void> = []
  prefs.local.forEach((k, i) => {
    if (k) local[k] = () => run(i)
  })
  if (prefs.suppress)
    for (const key of ['up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown']) {
      for (const prefix of ['', 'shift+']) local[prefix + key] ??= () => {}
    }
  for (const [key, handler] of Object.entries(local)) {
    try {
      remove.push(
        keymap.bind(key, handler, { scope: 'app', when: 'notEditing', passThrough: !prefs.suppress }),
      )
    } catch {
      if (key !== 'mod+m') queueMicrotask(() => notice.set('系统已保留 ' + bindingLabel(key)))
    }
  }
  remove.push(keymap.bind('space', () => run(0), { scope: 'app', when: 'notEditing', overFocused: true }))
  if (platform.os === 'macos' && prefs.local.includes('mod+m') && !AppData.isolatedHost()) {
    SystemShell.commandM(true)
    remove.push(() => SystemShell.commandM(false))
  }
  if (prefs.enabled && !AppData.isolatedHost())
    remove.push(
      registerGlobal(GlobalShortcut, prefs.global, run, (i) => {
        registrationErrors.update((v) => [...v, i])
        if (prefs.prompt) {
          const message = '无法注册全局快捷键 ' + bindingLabel(prefs.global[i]) + '，请检查是否已被占用'
          notice.set(message)
          toast(message)
        }
      }),
    )
  return () => remove.forEach((fn) => fn())
}
