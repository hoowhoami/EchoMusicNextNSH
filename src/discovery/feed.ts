import { query } from '../music'
import { normalize, type RawTrack, type Track } from '../model'
export type Feed = { songs: Track[]; subtitle: string; total: number }
type Result = {
  songs: RawTrack[]
  subtitle?: string
  description?: string
  date?: string
  total?: number
  count?: number
}
export async function fetchFeed(key: string): Promise<Feed> {
  let result: Result
  switch (key) {
    case 'fm':
      result = await query('personal_fm', {})
      break
    case 'daily':
      result = await query('everyday_recommend')
      break
    case 'style':
      result = await query('everyday_style_recommend', {})
      break
    case 'new':
      result = await query('top_song')
      break
    default:
      result = await query('discovery_card_single', { card_id: Number(key) })
  }
  const songs = (result.songs || []).map((row) => normalize(row))
  const date = result.date?.match(/^\d{4}-(\d+)-(\d+)/)
  return {
    songs,
    subtitle: [
      date ? Number(date[1]) + '月' + Number(date[2]) + '日' : '',
      result.subtitle || result.description,
    ]
      .filter(Boolean)
      .join(' · '),
    total: result.count ?? result.total ?? songs.length,
  }
}
