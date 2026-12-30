import type { RawTrack, Track } from '../model'
import { normalize } from '../model'

export type Mark = { start: number; length: number }
type Field = { text: string; highlights: Mark[] }
type Presentation = { title: Field; suffix: Field; auxiliary: Field; artists: Field[]; album: Field }
export type SearchRow = RawTrack & { search_presentation?: Presentation }

export function joinFields(fields: Field[], separator: string): Field {
  let text = ''
  const highlights: Mark[] = []
  for (const field of fields) {
    if (!field?.text) continue
    if (text) text += separator
    for (const mark of field.highlights)
      highlights.push({ start: text.length + mark.start, length: mark.length })
    text += field.text
  }
  return { text, highlights }
}

// The Rust API reports UTF-16 ranges. Keep these query-specific values out
// of persisted tracks and the transport, including after filtering or sorting.
const presentation = new WeakMap<Track, Record<'title' | 'artist' | 'album' | 'auxiliary', Field>>()
export function searchTrack(row: SearchRow) {
  const track = normalize(row)
  const info = row.search_presentation
  if (info)
    presentation.set(track, {
      title: joinFields([info.title, info.suffix], ' '),
      artist: joinFields(info.artists, ' / '),
      album: info.album,
      auxiliary: info.auxiliary,
    })
  return track
}
export function display(t: Track, field: 'title' | 'artist' | 'album' | 'auxiliary') {
  return presentation.get(t)?.[field]
}
export function fragments(text: string, ranges: Mark[]) {
  let at = 0
  const parts: { text: string; hit: boolean }[] = []
  for (const { start, length } of ranges) {
    if (start < at || length <= 0 || start + length > text.length) continue
    if (start > at) parts.push({ text: text.slice(at, start), hit: false })
    parts.push({ text: text.slice(start, start + length), hit: true })
    at = start + length
  }
  if (at < text.length) parts.push({ text: text.slice(at), hit: false })
  return parts
}

export function marksOf(track: Track) {
  return presentation.get(track)
}
export function restoreMarks(track: Track, marks: NonNullable<ReturnType<typeof marksOf>>) {
  presentation.set(track, marks)
}
