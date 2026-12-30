import { computed, effect, signal } from 'nsh'
import { Player } from 'noxus-native'
import { lines, lyricOptions } from '../music'
import { type Line } from '../model'

// Only presentation views observe the filtered rows. The copy dialog,
// candidates, per-track adjustments and snap times use the source document.
const pattern = computed(() => (lyricOptions().filter ? lyricOptions().pattern : null))
const result = signal<{ source: Line[]; pattern: string; visible: Line[]; error: string } | null>(null)
const match = computed(() => {
  const value = result()
  return value?.source === lines() && value.pattern === pattern() ? value : null
})
export const visibleLyrics = computed(() => match()?.visible ?? lines())
export const filterError = computed(() => match()?.error ?? '')
export function watchLyricFilter() {
  effect(() => {
    const rule = pattern()
    if (rule === null) return
    const source = lines()
    let active = true
    Player.filterLyrics(
      rule,
      source.map((line) => line.text),
    )
      .then((ids) => {
        if (!active) return
        const omit = new Set(ids)
        result.set({ source, pattern: rule, visible: source.filter((_, i) => !omit.has(i)), error: '' })
      })
      .catch((e) => {
        if (active) result.set({ source, pattern: rule, visible: source, error: String(e) })
      })
    return () => {
      active = false
    }
  })
}
