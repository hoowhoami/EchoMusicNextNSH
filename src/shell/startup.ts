import { restoreRecords } from '../resume'
import { restoreEffects } from './effects'
import { restoreDevices } from './audioDevices'
import { restoreLogs, logEvent } from './diagnostics'
import { restoreUpdates, checkAtStartup } from './settings/About'
import { restoreSurfaces } from './surfaceSettings'
import { restoreKeys } from './shortcuts'
import { restoreBehavior } from './windowBehavior'
import { watchArtworkPalette } from './artworkPalette'
import { restoreFlow } from '../discovery/flowSource'
import { restoreStation } from '../discovery/station'
import { cleanup, effect, platform, signal } from 'nsh'
import { watchLyricFilter } from './lyricFilter'
import { AppData, Player, Session } from 'noxus-native'
import { engine, restoreEngine } from './enginePreferences'
import { initMusic, restoreAccount, playPause, playing } from '../music'
import { restore, type SettingsReader } from '../state'
import { restoreBar } from './playerLayout'
import { restoreCoverStyle } from './coverStyle'

const messages = {
  storage: '正在初始化本地存储...',
  runtime: '正在初始化音乐引擎...',
  device: '正在注册设备信息...',
  account: '正在恢复账号...',
  playback: '正在检查播放引擎...',
  finishing: '引擎就绪，正在开启音乐世界...',
  entered: '正在打开页面...',
  closing: '正在退出...',
}
type Stage = keyof typeof messages
const hints = {
  device: '可继续进入，部分在线功能受限。',
  playback: '可继续进入，播放功能暂不可用。',
}
type Failure = { stage: Stage; message: string; hint: string }

export function startup() {
  watchLyricFilter()
  watchArtworkPalette()
  if (platform.os === 'macos') {
    effect(() => Player.playbackActivity(playing() && engine().preventSleep))
    cleanup(() => Player.playbackActivity(false))
  }
  const stage = signal<Stage>('storage')
  const failure = signal<Failure | null>(null)
  const presented = signal(false)
  let attempt = 0
  let timer: number | undefined
  function fail(message: string) {
    ++attempt
    clearTimeout(timer)
    const key = stage()
    logEvent('启动失败 · ' + messages[key], -2)
    failure.set({ stage: key, message, hint: key === 'device' || key === 'playback' ? hints[key] : '' })
  }
  function enter() {
    clearTimeout(timer)
    stage.set('entered')
    logEvent('已进入主界面')
    checkAtStartup()
  }
  async function start(limited?: Stage) {
    const id = ++attempt
    const active = () => id === attempt
    function begin(next: Stage) {
      clearTimeout(timer)
      stage.set(next)
      logEvent(messages[next], 1)
      timer = setTimeout(() => {
        if (active()) fail(messages[next] + '超时，请重试')
      }, 30000)
    }
    // Settings are optional, but a failed database read must never be
    // mistaken for a clean install. Stop late reads before publishing them.
    const read: SettingsReader = async (key, fallback) => {
      const raw = await AppData.read(key)
      if (!active()) throw Error('启动已取消')
      return JSON.parse(raw ?? 'null') ?? fallback
    }
    failure.set(null)
    if (limited === 'playback') return enter()
    try {
      if (limited !== 'device') {
        begin('storage')
        await Promise.all([
          restoreLogs(read),
          restoreRecords(read),
          restore(read),
          restoreStation(read),
          restoreFlow(read),
          restoreBar(read),
          restoreCoverStyle(read),
          restoreBehavior(read),
          restoreUpdates(read),
          restoreKeys(read),
          restoreSurfaces(read),
          restoreEngine(read).then(() => (active() ? initMusic(read, active) : undefined)),
        ])
        if (!active()) return
        begin('runtime')
        const registered = await Session.prepare()
        if (!active()) return
        if (!registered) {
          begin('device')
          await Session.registerDevice()
          if (!active()) return
        }
      }
      begin('account')
      await restoreAccount(active)
      if (!active()) return
      begin('playback')
      await Player.prepare()
      if (active()) await restoreDevices(read)
      if (active()) await restoreEffects(read)
      if (!active()) return
      clearTimeout(timer)
      stage.set('finishing')
      timer = setTimeout(() => {
        if (active()) {
          enter()
          if (engine().autoplay) void playPause()
        }
      }, 200)
    } catch (cause) {
      if (!active()) return
      const message = cause instanceof Error ? cause.message : String(cause)
      if (stage() === 'storage') fail('无法打开本地数据：' + message)
      else if (stage() === 'playback') fail('播放引擎初始化失败')
      else fail(message)
    }
  }
  return {
    stage,
    failure,
    status: () => messages[stage()],
    entered: () => stage() === 'entered',
    presented,
    // Begin outside the window render effect. Theme reads during restore
    // must not subscribe the root to future appearance changes.
    start: () =>
      queueMicrotask(() => {
        if (!attempt) void start()
      }),
    retry: () => {
      if (failure()) void start()
    },
    force: () => {
      const error = failure()
      if (error?.hint) void start(error.stage)
    },
    stop: () => {
      ++attempt
      clearTimeout(timer)
      stage.set('closing')
      failure.set(null)
    },
  }
}
export type Startup = ReturnType<typeof startup>
