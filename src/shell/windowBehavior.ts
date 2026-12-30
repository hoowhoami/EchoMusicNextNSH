import { AppData } from 'noxus-native'
import { MediaSession, signal, effect, cleanup, platform, untracked } from 'nsh'
import { Application, Tray, currentWindow, windows } from 'nsh/desktop'
import { agreementAccepted, popup, save, type SettingsReader } from '../state'
import { playing, playPause, skip, song, position, duration } from '../music'
import { icons } from '../icons'
import { changeFloating, floatingStyle } from './coverStyle'

const defaults = {
  fullscreenButton: true,
  taskProgress: false,
  closeToTray: true,
  startMinimized: false,
  hideMenu: false,
  hideDock: false,
}
export const windowBehavior = signal(defaults)
export function validateBehavior(raw: Partial<typeof defaults> | undefined) {
  return {
    fullscreenButton: raw?.fullscreenButton !== false,
    taskProgress: raw?.taskProgress === true,
    closeToTray: raw?.closeToTray !== false,
    startMinimized: raw?.startMinimized === true,
    hideMenu: raw?.hideMenu === true,
    hideDock: raw?.hideDock === true,
  }
}
export async function restoreBehavior(read: SettingsReader) {
  windowBehavior.set(validateBehavior(await read('window-behavior', defaults)))
}
export function changeBehavior(patch: Partial<typeof defaults>) {
  windowBehavior.set(validateBehavior({ ...windowBehavior(), ...patch }))
  save('window-behavior', windowBehavior())
}

export const hidden = signal(false)
export function toggleMain() {
  const main = windows().find((w) => w.id === 'main')
  if (!main?.state()?.visible || hidden()) return showMain()
  hidden.set(true)
  main.hide()
}
export function showMain(id?: string) {
  const main = windows().find((w) => w.id === 'main')
  hidden.set(false)
  main?.focus()
  if (id) popup.set(id)
}
// One owner for the tray, so the desktop escape action survives main-window
// hiding and is removed as soon as the desktop window closes or unlocks.
export function windowBehaviorEvents(entered: () => boolean, lyricTray?: () => boolean) {
  const main = currentWindow()
  if (platform.os === 'windows') {
    effect(() => {
      const d = duration()
      main.set({
        progress:
          windowBehavior().taskProgress && song() && d > 0
            ? { value: Math.min(1, Math.max(0, position() / d)), state: playing() ? 'normal' : 'paused' }
            : null,
      })
    })
  }
  if (!AppData.isolatedHost()) {
    effect(() => {
      const track = entered() && agreementAccepted() ? song() : null
      if (!track) return
      MediaSession.metadata = { title: track.title, artist: track.artist, album: track.album }
      MediaSession.setActionHandler('play', () => {
        if (!playing()) void playPause()
      })
      const pause = () => {
        if (playing()) void playPause()
      }
      MediaSession.setActionHandler('pause', pause)
      MediaSession.setActionHandler('stop', pause)
      return () => {
        MediaSession.metadata = null
        for (const key of ['play', 'pause', 'stop'] as const) MediaSession.setActionHandler(key, null)
      }
    })
    effect(() => {
      MediaSession.playbackState =
        entered() && agreementAccepted() && song() ? (playing() ? 'playing' : 'paused') : 'none'
    })
    cleanup(() => {
      MediaSession.playbackState = 'none'
    })
  }
  const hide = () => {
    hidden.set(true)
    main.hide()
  }
  cleanup(
    main.on('closePress', () => {
      if (entered() && agreementAccepted() && windowBehavior().closeToTray) hide()
      else Application.quit()
    }),
  )
  cleanup(Application.on('reopen', () => showMain()))
  cleanup(
    main.on('focusChange', ({ focused }) => {
      if (focused) hidden.set(false)
    }),
  )
  let started = false
  effect(() => {
    if (started || !entered()) return
    started = true
    if (untracked(agreementAccepted) && untracked(windowBehavior).startMinimized) queueMicrotask(hide)
  })
  effect(() => {
    if (platform.os !== 'macos' || !hidden() || !windowBehavior().hideDock) return
    AppData.setDockHidden(true)
    return () => AppData.setDockHidden(false)
  })
  cleanup(() => Tray.set(null))
  effect(() => {
    if (
      lyricTray?.() ||
      !entered() ||
      !agreementAccepted() ||
      (hidden() && platform.os === 'macos' && windowBehavior().hideMenu)
    ) {
      Tray.set(null)
      return
    }
    const { desktopEnabled, locked } = floatingStyle()
    Tray.set({
      icon: icons.music,
      tooltip: 'Noxus',
      onClick: () => showMain(),
      menu: [
        { label: '显示主窗口', onSelect: () => showMain() },
        { type: 'separator' },
        { label: '上一首', onSelect: () => skip(-1) },
        { label: playing() ? '暂停' : '播放', onSelect: () => playPause() },
        { label: '下一首', onSelect: () => skip(1) },
        { type: 'separator' },
        {
          label: '桌面歌词',
          checked: desktopEnabled,
          onSelect: () => changeFloating({ desktopEnabled: !desktopEnabled }),
        },
        desktopEnabled && {
          label: locked ? '解锁桌面歌词' : '锁定桌面歌词',
          onSelect: () => changeFloating({ locked: !locked }),
        },
        { label: '桌面歌词设置', onSelect: () => showMain('desktop-preferences') },
        { type: 'separator' },
        { label: '退出程序', onSelect: () => Application.quit() },
      ],
    })
  })
}
