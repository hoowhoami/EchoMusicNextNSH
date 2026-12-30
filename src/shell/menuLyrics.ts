import { effect, computed, cleanup, platform, reduceMotion } from 'nsh'
import { Application } from 'nsh/desktop'
import { SystemShell, AppData } from 'noxus-native'
import { lyricIndex, type Line } from '../model'
import { playing, song, likeState, mode, speed, loading, lyricClock, lines } from '../music'
import { agreementAccepted } from '../state'
import { fontFamily } from '../ui/theme'
import { visibleLyrics } from './lyricFilter'
import { rubyUnits } from './lyricSchedule'
import { secondaryLines, floatingStyle, changeFloating } from './coverStyle'
import { artworkPalette } from './artworkPalette'
import { changeMenu, menuStyle, type MenuStyle } from './surfaceSettings'
import { hidden, showMain, windowBehavior } from './windowBehavior'
import { invoke, bindings, recording, assign } from './shortcuts'

export function menuContent(
  p: MenuStyle,
  rows: Line[],
  time: number,
  title: string,
  isPlaying: boolean,
  asRuby: boolean,
  source = rows,
) {
  if (!p.enabled || (!isPlaying && p.pauseBehavior === 2)) return null
  const latest = lyricIndex(source, time)
  const idx = lyricIndex(rows, time)
  let row: Line | undefined = rows[idx]
  if (
    p.idleBehavior !== 1 &&
    row &&
    (source[latest] !== row || (row.duration && row.duration > 0 && row.time + row.duration <= time))
  )
    row = undefined
  if (!row?.text && p.idleBehavior === 2) return null
  const ruby =
    row && asRuby && p.displayMode >= 2 && p.secondaryContent !== 0
      ? rubyUnits(row).map(({ text, ruby }) => ({ text, ruby }))
      : []
  const tail = ruby.length
    ? ''
    : [
        p.secondaryContent !== 0 && row?.romanization?.trim(),
        p.secondaryContent !== 1 && row?.translation?.trim(),
      ]
        .filter(Boolean)
        .join(' / ')
  const subOnly = p.displayMode === 1 && !!tail
  const primary = subOnly ? tail : (row?.text || title) + (p.displayMode === 2 && tail ? ' · ' + tail : '')
  const words = !subOnly && row?.words?.some((w) => w.duration > 0) ? row.words : []
  return {
    primary,
    secondary: p.displayMode >= 2 ? tail : '',
    subOnly,
    ruby,
    words,
    alpha: (p.opacity / 100) * (!isPlaying && p.pauseBehavior === 1 ? 0.45 : 1),
    line: JSON.stringify([title, row?.time, primary]),
  }
}

export function nativeSurfaces(entered: () => boolean, mini: () => void) {
  if (platform.os !== 'macos' || AppData.isolatedHost()) return
  const favorite = likeState(() => (menuStyle().enabled ? song() : undefined))
  let active = true
  async function events() {
    while (active) {
      const code = await SystemShell.nextAction()
      if (code < 0 || !active) return
      if (!entered() || !agreementAccepted()) continue
      switch (code) {
        case 0:
        case 1:
        case 2:
        case 3:
        case 4:
          if (song()) void invoke([9, 1, 0, 2, 8][code], mini)
          break
        case 5:
          showMain()
          break
        case 6:
          showMain('menubar-preferences')
          break
        case 7:
          changeMenu({ enabled: false })
          break
        case 8:
          void invoke(14, mini)
          break
        case 9:
          showMain('desktop-preferences')
          break
        case 10:
          Application.quit()
          break
        case 11:
          changeFloating({ locked: !floatingStyle().locked })
          break
        case 15:
          const editing = recording()
          if (editing) assign(editing.row, editing.column, 'mod+m')
          else void invoke(bindings().local.indexOf('mod+m'), mini)
          break
      }
    }
  }
  void events()
  const snapshot = computed(() => {
    const p = menuStyle()
    if (!entered() || !agreementAccepted() || !p.enabled || (hidden() && windowBehavior().hideMenu))
      return null
    const now = lyricClock()
    const text = menuContent(
      p,
      visibleLyrics(),
      now,
      song()?.title || 'Noxus',
      playing(),
      secondaryLines().ruby,
      lines(),
    )
    if (!text) return null
    const color = (n: number, hex: string) => (n === 1 ? artworkPalette().accent : n === 2 ? hex : '')
    return {
      time: now,
      rate: playing() && !loading() ? speed() : 0,
      content: {
        ...p,
        ...text,
        family: p.family || fontFamily(),
        ink: color(p.colorMode, p.primaryColor),
        subInk: color(p.secondaryColorMode, p.secondaryColor),
        motion: !reduceMotion(),
        playing: playing(),
        favorite: favorite(),
        mode: mode(),
        track: !!song(),
        desktop: floatingStyle().desktopEnabled,
        locked: floatingStyle().locked,
      },
    }
  })
  const shown = computed(() => !!snapshot())
  effect(() => {
    const data = snapshot()
    SystemShell.publish(data ? JSON.stringify(data) : '')
  })
  cleanup(() => {
    active = false
    SystemShell.publish('')
    SystemShell.stop()
  })
  return shown
}
