export interface Track {
  key: string
  videoHash?: string
  versionId?: string
  title: string
  artist: string
  album: string
  cover: string
  artwork?: string
  duration: number
  id: number
  hash: string
  albumId: number
  albumKey?: string
  artistId?: number
  audioId?: number
  path?: string
  cloud?: boolean
  excerpt?: string
  vip?: boolean
  lossless?: boolean
}
export interface Recommendation {
  headline?: string
  detail?: string
  artwork_url?: string
  curator?: { name?: string; avatar_url?: string }
}
interface Song {
  song_id?: string | number
  id: string
  hash: string
  title: string
  artists?: { id?: number; name: string }[]
  album_id: string
  album_title?: string
  cover_url?: string
  duration_ms?: number
  privilege?: number
  audio_id?: number
  metadata?: {
    source_file_name?: string
    language?: string
    videos?: { hash?: string }[]
    recommendation?: Recommendation
    cloud_source?: { song_id?: string | number }
    audio_id?: number
    resources?: { quality?: string }[]
  }
}
export type RawTrack = Song & {
  kmr_album_audio_id?: number | string
  song?: Song
  excerpt?: string
  source_file_name?: string
}
export function cover(url?: string) {
  return (url || '').replace('{size}', '240').replace(/^http:/, 'https:')
}
export function normalize(row: RawTrack, cloud = false): Track {
  const song = row.song ?? row
  const hash = song.hash || ''
  const id = Number(song.id) || 0
  const source = song.metadata?.cloud_source ?? row.metadata?.cloud_source
  const versionId =
    [
      song.song_id,
      row.song_id,
      source?.song_id,
      cloud ? row.kmr_album_audio_id : undefined,
      !cloud && !source ? song.id : undefined,
    ]
      .map((value) => String(value ?? '').replace(/^0+/, ''))
      .find((value) => /^[1-9][0-9]*$/.test(value)) ?? ''
  return {
    key: (cloud ? 'cloud:' : 'song:') + ((!cloud && versionId) || id || hash),
    id,
    videoHash: (row.metadata?.videos ?? song.metadata?.videos)?.find(
      (v) => v.hash && /^[a-f0-9]{32}$/i.test(v.hash),
    )?.hash,
    versionId,
    hash,
    title: song.title || row.source_file_name || '未知歌曲',
    artist: song.artists?.map((a) => a.name).join(' / ') || '',
    artistId: song.artists?.[0]?.id,
    album: song.album_title || '',
    albumId: Number(song.album_id) || 0,
    albumKey: song.album_id && !Number.isSafeInteger(Number(song.album_id)) ? String(song.album_id) : undefined,
    cover: cover(song.cover_url),
    artwork: song.cover_url?.replace(/^http:/, 'https:'),
    duration: (song.duration_ms || 0) / 1000,
    audioId: row.audio_id || row.metadata?.audio_id || 0,
    cloud,
    excerpt: row.excerpt,
    vip: song.privilege === 10,
    lossless: row.metadata?.resources?.some((r) => r.quality === 'flac'),
  }
}
export function unique(tracks: Track[]) {
  const seen = new Set<string>()
  return tracks.filter((t) => !seen.has(t.key) && seen.add(t.key))
}
export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds || 0))
  return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
export const modes = ['列表循环', '单曲循环', '随机播放', '顺序播放']
export function nextIndex(index: number, count: number, mode: number, step: number, auto: boolean) {
  if (!count) return -1
  if (auto && mode === 1) return index
  if (auto && mode === 3 && index === count - 1) return -1
  if (mode === 2 && count > 1) return (index + 1 + Math.floor(Math.random() * (count - 1))) % count
  return (index + step + count) % count
}
export interface Line {
  duration?: number
  time: number
  text: string
  translation?: string
  romanization?: string
  words?: { time: number; duration: number; text: string }[]
}
// A KRC language table is indexed by source row, before filtering or sorting.
function languageRows(raw: string, lines: Line[]) {
  const tag = raw.match(/^\[language:([^\]\r\n]+)\]\r?$/m)?.[1]
  if (!tag || tag.length > 2 * 1024 * 1024) return
  try {
    const decoded = atob(tag)
    const bytes = new Uint8Array(decoded.length)
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i)
    const content = JSON.parse(new TextDecoder().decode(bytes))?.content
    if (!Array.isArray(content)) return
    for (const entry of content) {
      if (
        !entry ||
        Number(entry.language ?? 0) !== 0 ||
        !['0', '1'].includes(String(entry.type)) ||
        !Array.isArray(entry.lyricContent)
      )
        continue
      const key = Number(entry.type) === 1 ? 'translation' : 'romanization'
      for (let i = 0; i < Math.min(lines.length, entry.lyricContent.length); i++) {
        const parts = entry.lyricContent[i]
        if (!Array.isArray(parts) || !parts.every((part) => typeof part === 'string')) continue
        const text = parts.join('').trim()
        if (text) lines[i][key] = text
      }
    }
  } catch {
    // A bad optional language tag should not hide a usable primary line.
  }
}
export function parseLyrics(raw: string): Line[] {
  const lines: Line[] = []
  const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0)
  for (const line of raw.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const krc = line.match(/^\[(\d+),(\d+)\](.*)/)
    if (krc) {
      const time = (+krc[1] - offset) / 1000
      const words = Array.from(krc[3].matchAll(/<(\d+),(\d+),\d+>([^<]*)/g), (m) => ({
        time: time + Number(m[1]) / 1000,
        duration: Number(m[2]) / 1000,
        text: m[3],
      }))
      lines.push({ time, duration: +krc[2] / 1000, words, text: words.length ? words.map((w) => w.text).join('') : krc[3] })
      continue
    }
    const stamps = /\[(\d+):(\d{1,2})(?:[.:](\d+))?\]/g
    const text = line.replace(stamps, '').trim()
    if (text)
      for (const m of line.matchAll(stamps))
        lines.push({
          time: Number(m[1]) * 60 + Number(m[2]) + Number('0.' + (m[3] || 0)) - offset / 1000,
          text,
        })
  }
  languageRows(raw, lines)
  return lines.filter((l) => l.text.trim()).sort((a, b) => a.time - b.time)
}
export function lyricIndex(lines: Line[], seconds: number) {
  let low = 0,
    high = lines.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (lines[mid].time <= seconds) low = mid + 1
    else high = mid
  }
  return low - 1
}

// Match LyricModel::snapIndexAt, including the exact-onset and end-of-track cases.
export function snapTime(onsets: number[], position: number, duration: number) {
  if (position <= 0 || position >= duration) return position
  let lo = 0,
    hi = onsets.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (onsets[mid] < position) lo = mid + 1
    else hi = mid
  }
  const next = onsets[lo],
    previous = onsets[lo - 1]
  if (next < duration && next - position <= 2.5) return next
  return previous >= 0 && position - previous <= 10 ? previous : position
}
