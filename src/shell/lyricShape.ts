import { Player } from 'noxus-native'
import { fontScale, type TextLayoutLine } from 'nsh'
import type { Line } from '../model'

type Word = NonNullable<Line['words']>[number]
type Cluster = [start: number, left: number, right: number, rtl: boolean]
type Row = [baseRTL: boolean, clusters: Cluster[]]
const cache = new Map<string, Row>()
function shape(text: string, paragraph: string, size: number, family: string, weight: number) {
  const em = size * fontScale()
  const key = JSON.stringify([text, paragraph, em, family, weight])
  let result = cache.get(key)
  if (!result) {
    result = JSON.parse(Player.lyricShape(text, paragraph, family, em, weight)) as Row
    if (cache.size >= 192) cache.delete(cache.keys().next().value!)
    cache.set(key, result)
  }
  return result
}
type Fragment = {
  word: Word
  i: number
  j: number
  count: number
  last: boolean
  emphasis: boolean
  rtl: boolean
  baseRTL: boolean
  label: string
  x: number
  y: number
  w: number
  origin: number
  clip: number
  lineWidth: number
}

// NSH reports actual wrapped rows. Drive the sweep in logical order but draw
// each slice at its shaped visual position, keeping the full context for
// joining scripts, kerning, fallback fonts, and ligatures across timestamps.
export function splitLyrics(
  rows: Pick<TextLayoutLine, 'bounds' | 'text'>[],
  words: Word[],
  size: number,
  animate: boolean,
  family: string,
  weight: number,
  measure: (s: string) => number,
) {
  const widths = words.map(() => 0)
  const counts = words.map(() => 0)
  let text = ''
  const ranges = words.map((word) => {
    const start = text.length
    text += word.text
    const part = word.text.trim()
    const emphasis =
      animate &&
      word.duration >= 1 &&
      (/^[\u2e80-\uffff]+$/.test(part) || (part.length >= 2 && part.length <= 7))
    return { start, end: text.length, emphasis }
  })
  const fragments: Fragment[] = []
  let at = 0,
    advance = 0,
    i = 0
  for (const row of rows) {
    const start = text.indexOf(row.text, at)
    if (start < 0 || !row.text) continue
    at = start + row.text.length
    const [baseRTL, clusters] = shape(row.text, text, size, family, weight)
    const lineWidth = row.bounds.size.width
    if (!clusters.length || lineWidth <= 0) continue
    // Portable hosts return visual indices, and measure advances locally.
    let cells = clusters
    if (clusters[0][2] < 0) {
      cells = clusters.map(([a, x, _, rtl], k) => [
        a,
        x,
        measure(row.text.slice(a, clusters[k + 1]?.[0])),
        rtl,
      ])
      let pos = 0
      for (const cell of [...cells].sort((a, b) => a[1] - b[1])) {
        cell[1] = pos
        pos += cell[2]
        cell[2] = pos
      }
    }
    const extent = cells.reduce((m, c) => Math.max(m, c[2]), 0)
    if (!extent) continue
    const scale = lineWidth / extent
    let prev: Fragment | undefined
    for (let k = 0; k < cells.length; k++) {
      const [offset, x, right, rtl] = cells[k]
      const a = start + offset,
        b = start + (cells[k + 1]?.[0] ?? row.text.length)
      while (i < ranges.length && ranges[i].end <= a) i++
      if (i >= ranges.length) break
      const w = (right - x) * scale
      if (w <= 0) continue
      // A ligature has one outline, even when its syllables have separate times.
      for (let j = i; j < ranges.length && ranges[j].start < b; j++) {
        const span = Math.min(ranges[j].end, b) - Math.max(ranges[j].start, a)
        widths[j] += (w * span) / (b - a)
      }
      const { emphasis } = ranges[i]
      const clip = x * scale
      const adjacent = prev && Math.abs(rtl ? prev.clip - clip - w : prev.clip + prev.w - clip) < 0.01
      if (prev && !emphasis && prev.i === i && prev.rtl === rtl && adjacent) {
        prev.w += w
        if (rtl) {
          prev.clip = clip
          prev.x = row.bounds.origin.x + clip
        }
      } else {
        prev = {
          word: words[i],
          i,
          j: counts[i]++,
          count: 1,
          last: i === words.length - 1,
          emphasis,
          label: row.text,
          baseRTL,
          rtl,
          clip,
          lineWidth,
          x: row.bounds.origin.x + clip,
          y: row.bounds.origin.y,
          w,
          origin: advance,
        }
        fragments.push(prev)
      }
      advance += w
    }
  }
  for (const f of fragments) f.count = counts[f.i]
  return { widths, fragments }
}
