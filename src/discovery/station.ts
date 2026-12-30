import { signal } from 'nsh'
import { Music } from 'noxus-native'
import { clock, normalize, unique, type RawTrack, type Track } from '../model'
import { save, type SettingsReader } from '../state'

export const modes = ['红心', '小众', '速览', '电台']
export const ranges = ['口味', '风格', '探索']
export const poolLabels = ['根据口味', '根据风格', '探索']
export type Selection = { mode: number; pool: number }
export const selection = signal<Selection>({ mode: 0, pool: 0 })
export const stationTitle = (mode: number) => modes[mode] + ' Radio'
type Response = {
  songs: (RawTrack & { personal_fm?: { mark?: string; similarity?: string } })[]
  mark_list?: string
}
type Display = { reason?: string; chips: string[]; mark?: string }
export type Station = Selection & {
  user: string
  revision: number
  tracks: Track[]
  info: Map<string, Display>
  marks: string
}
export const station = signal<Station | null>(null)
export async function restoreStation(read: SettingsReader) {
  const saved = await read('personal-fm', { mode: 0, pool: 0 })
  if (modes[saved.mode] && ranges[saved.pool] && Number.isInteger(saved.mode) && Number.isInteger(saved.pool))
    selection.set(saved)
}

function decode(response: Response, base: Station): Station {
  const info = new Map(base.info)
  const rows = response.songs.map((row) => {
    const track = normalize(row)
    const meta = row.metadata
    const quality = meta?.resources
      ?.map((r) =>
        r.quality === 'high' ? 'Hi-Res' : r.quality === 'flac' ? 'SQ' : r.quality === '320' ? 'HQ' : '',
      )
      .filter(Boolean)
      .at(-1)
    const similarity = row.personal_fm?.similarity
    info.set(track.key, {
      reason: meta?.recommendation?.headline,
      mark: row.personal_fm?.mark,
      chips: [
        track.duration ? clock(track.duration).replace(/^0/, '') : '',
        quality ?? '',
        meta?.language ?? '',
        similarity ? '相似度' + similarity : '',
      ].filter(Boolean),
    })
    return track
  })
  const tracks = unique([...base.tracks, ...rows])
  return { ...base, tracks, info, marks: response.mark_list ?? base.marks }
}
export function previewStation(raw: unknown, choice: Selection, user: string, revision: number) {
  const data = decode(raw as Response, {
    mode: choice.mode,
    pool: choice.pool,
    user,
    revision,
    marks: '',
    tracks: [],
    info: new Map(),
  })
  if (!data.tracks.length) throw Error('暂无推荐内容')
  return data
}
export function rememberStation(next: Station) {
  if (next.mode !== selection().mode || next.pool !== selection().pool) {
    selection.set({ mode: next.mode, pool: next.pool })
    save('personal-fm', selection())
  }
  station.set(next)
}

// Feedback belongs to the account and station that produced this track.
// A refresh, account switch or a different playback source can supersede it.
export async function advanceStation(
  base: Station,
  track: Track,
  seconds: number,
  remaining: number,
  natural: boolean,
  disliked: boolean,
) {
  const raw = (await Music.query('fm_advance', {
    user: base.user,
    query: {
      mode: ['normal', 'small', 'peak', 'radio'][base.mode],
      song_pool_id: base.pool,
      action: disliked ? 'garbage' : 'play',
      hash: track.hash,
      songid: track.audioId || track.id || undefined,
      cur_mark: base.info.get(track.key)?.mark ?? '',
      mark_list: base.marks,
      playtime: Math.max(0, Math.floor(seconds)),
      remain_songcnt: remaining,
      is_overplay: !disliked && (natural || (track.duration > 0 && seconds >= track.duration - 2)),
    },
  })) as Response
  const updated = decode(raw, base)
  const fresh = updated.tracks.slice(base.tracks.length)
  if (disliked) updated.tracks = updated.tracks.filter((t) => t.key !== track.key)
  // Keep just a sliding preview. SQLite owns the played history.
  const index = updated.tracks.findIndex((t) => t.key === track.key)
  if (index > 8) updated.tracks = updated.tracks.slice(index - 8)
  const keep = new Set(updated.tracks.map((t) => t.key))
  for (const key of updated.info.keys()) if (!keep.has(key)) updated.info.delete(key)
  return { updated, fresh }
}
