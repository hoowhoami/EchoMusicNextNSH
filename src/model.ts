export interface Track {
  key: string
  title: string
  artist: string
  album: string
  cover: string
  duration: number
  id: number
  hash: string
  albumId: number
  artistId?: number
  audioId?: number
  path?: string
  cloud?: boolean
  excerpt?: string
  vip?: boolean
  lossless?: boolean
}
interface Song {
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
  metadata?: { audio_id?: number; resources?: { quality?: string }[] }
}
export type RawTrack = Song & { song?: Song; excerpt?: string; source_file_name?: string }
export function cover(url?: string) {
  return (url || '').replace('{size}', '240').replace(/^http:/, 'https:')
}
export function normalize(row: RawTrack, cloud = false): Track {
  const song = row.song ?? row
  const hash = song.hash || ''
  const id = Number(song.id) || 0
  return {
    key: (cloud ? 'cloud:' : 'song:') + (id || hash),
    id,
    hash,
    title: song.title || row.source_file_name || '未知歌曲',
    artist: song.artists?.map((a) => a.name).join(' / ') || '',
    artistId: song.artists?.[0]?.id,
    album: song.album_title || '',
    albumId: Number(song.album_id) || 0,
    cover: cover(song.cover_url),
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
  time: number
  authoredTime: number
  authoredOffset: number
  seekTime: number
  duration: number
  text: string
  words: { time: number; authoredTime: number; duration: number; text: string }[]
}
export function lyricIndex(lines: readonly Pick<Line, 'time'>[], seconds: number) {
  let low = 0,
    high = lines.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (lines[mid].time <= seconds) low = mid + 1
    else high = mid
  }
  return low - 1
}
