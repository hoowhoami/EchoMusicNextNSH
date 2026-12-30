import { dailyDate } from './dailyModel'
import { query } from '../music'
import { normalize, type RawTrack, type Track, type Recommendation } from '../model'
export type StyleGroup = { name: string; child: { id: string; name: string; default?: number }[] }
export type Group = {
  id?: number | string
  title: string
  description: string
  cover_url?: string
  color?: string
  start_index: number
  song_count: number
}
export type Feed = {
  songs: Track[]
  title?: string
  subtitle: string
  total: number
  groups: Group[]
  styles: StyleGroup[]
  stories: Recommendation[]
}
type Result = {
  songs: RawTrack[]
  title?: string
  groups?: (Group | StyleGroup)[]
  subtitle?: string
  description?: string
  date?: string
  total?: number
  count?: number
}
export async function fetchFeed(key: string, tags: string[] = [], tag?: string): Promise<Feed> {
  let result: Result
  switch (key) {
    case 'fm':
      result = await query('personal_fm', {})
      break
    case 'daily':
      result = await query('everyday_recommend')
      break
    case 'style':
      result = await query('everyday_style_recommend', { tag_ids: tags })
      break
    case 'new':
      result = await query('top_song')
      break
    default:
      result = await query('discovery_card_single', {
        card_id: Number(key),
        ...(key === '3103' && tag ? { tagid: tag, detail: true } : {}),
      })
  }
  return parseFeed(result)
}
export function parseFeed(result: Result): Feed {
  const rows = result.songs || []
  const songs = rows.map((row) => normalize(row))
  const date = dailyDate(result.date).match(/^\d{4}-(\d+)-(\d+)/)
  return {
    songs,
    title: result.title,
    stories: rows.map((row) => row.metadata?.recommendation ?? {}),
    groups: (result.groups ?? []).filter(
      (g): g is Group =>
        'start_index' in g && g.start_index >= 0 && g.start_index < songs.length && g.song_count > 0,
    ),
    styles: (result.groups ?? []).filter((g): g is StyleGroup => 'child' in g && g.child.length > 0),
    subtitle: [
      date ? Number(date[1]) + '月' + Number(date[2]) + '日' : '',
      result.subtitle || result.description,
    ]
      .filter(Boolean)
      .join(' · '),
    total: result.count ?? result.total ?? songs.length,
  }
}
