import { signal } from 'nsh'
import { type SettingsReader, save } from '../state'

export const zones = ['left', 'center', 'right', 'more'] as const
export type Zone = (typeof zones)[number]
export const defaults = {
  left: ['favorite', 'add', 'comments', 'mv'],
  center: ['timer', 'mode', 'prev', 'play', 'next', 'volume', 'speed'],
  right: ['skin', 'quality', 'effects', 'strip', 'queue'],
  more: ['details', 'share', 'ab-loop', 'accompaniment', 'wallpaper', 'taskbar-lyric', 'cast'],
} as const
export type Action = (typeof defaults)[Zone][number]
type Order = Record<Zone, readonly Action[]>
export const arrangement = signal<Order>(defaults)
export const hiddenBadges = signal<Action[]>([])
export function setBadge(key: Action, show: boolean) {
  hiddenBadges.update((keys) => (show ? keys.filter((k) => k !== key) : [...keys, key]))
  save('player-badges', hiddenBadges())
}
export async function restoreBar(read: SettingsReader) {
  const hidden = await read<Action[]>('player-badges', [])
  if (Array.isArray(hidden)) hiddenBadges.set(hidden)
  const saved = await read<Order>('player-layout', defaults)
  if (!saved || !zones.every((z) => Array.isArray(saved[z]))) return
  // Layouts saved before the Windows action was added keep their custom order.
  if (!zones.some((z)=>saved[z].includes('taskbar-lyric'))) {
    const more=[...saved.more]
    more.splice(more.includes('wallpaper')?more.indexOf('wallpaper')+1:more.length,0,'taskbar-lyric')
    saved.more=more
  }
  const keys = zones.flatMap((z) => saved[z])
  const expected = zones.flatMap((z) => defaults[z] as readonly Action[])
  if (keys.length === expected.length && expected.every((k) => keys.includes(k))) arrangement.set(saved)
}
export function arrange(order: Order = defaults) {
  if (order === defaults) {
    hiddenBadges.set([])
    save('player-badges', [])
  }
  arrangement.set(order)
  save('player-layout', order)
}
export function place(key: Action, zone: Zone, index: number) {
  const next = { ...arrangement() }
  for (const z of zones) next[z] = next[z].filter((k) => k !== key)
  const target = [...next[zone]]
  target.splice(index, 0, key)
  next[zone] = target
  arrange(next)
}

// Next measures capacity independently from the currently mounted projection.
// Reserve the transport first. Never shift other actions to fill a short row.
export function project(
  width: number,
  full: boolean,
  visible: (key: Action) => boolean,
  order: Order = defaults,
) {
  const compact = width < 560
  const right = width >= 382 ? 82 : 42
  const left = Math.max(0, Math.min(174, width - right - 32 - 122))
  const side = Math.min(320, Math.max(120, (width - 60) / 3.5))
  const budget = compact ? width - left - right - 32 : full ? width - 256 : width - 60 - side * 2
  const available = (zone: Zone) => order[zone].filter(visible)
  function take(zone: Zone, cap: number) {
    const list = available(zone)
    const priority: Action[] = ['play', 'prev', 'next']
    const chosen = new Set(
      [...priority.filter((k) => list.includes(k)), ...list.filter((k) => !priority.includes(k))].slice(
        0,
        Math.max(0, Math.floor(cap)),
      ),
    )
    return list.filter((k) => chosen.has(k))
  }
  const center = take('center', (budget + 4) / 42)
  const centerSize = Math.max(0, center.length * 42 - 6 + (center.includes('play') ? 2 : 0))
  const region = full ? Math.max(0, (width - 56 - centerSize) / 2) : side
  const leading = compact ? left : region
  const trailing = compact ? right : region
  const size = compact && left < 120 ? 40 : 56
  const main = {
    left: take('left', (leading - (full ? 0 : size + (compact ? 6 : 12)) + 12) / 40),
    center,
    right: take('right', (trailing - 42) / 40),
  }
  const more = [...available('more')]
  for (const z of ['left', 'center', 'right'] as const)
    more.push(...available(z).filter((k) => !main[z].includes(k)))
  return { ...main, more, leading, trailing, compact, size }
}
