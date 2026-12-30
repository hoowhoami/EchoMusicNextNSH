import { Music } from 'noxus-native'
import { signal } from 'nsh'
import { normalize, unique, type RawTrack } from '../model'
import { save, type SettingsReader } from '../state'

export const flowKey = '3107'
export const flowTitle = '概念免费听'
export const flowModes = [
  { id: 'standard', label: '标准模式' },
  { id: 'classic', label: '经典模式' },
]
export type Scene = { id: string; name: string; tagid?: number }
export type FlowChoice = { mode: string; scene: string }
export type Cursor = { choice: FlowChoice; page: number; hashes: string[]; tag?: number; end?: boolean }
export const flowChoice = signal<FlowChoice>({ mode: 'standard', scene: '' })
export const flowCursor = signal<Cursor | null>(null)
export function chooseFlow(next: FlowChoice) {
  flowChoice.set(next)
  save('discover-flow', next)
}
export async function restoreFlow(read: SettingsReader) {
  const value = await read('discover-flow', { mode: 'standard', scene: '' })
  if (flowModes.some((m) => m.id === value.mode) && typeof value.scene === 'string') flowChoice.set(value)
}
export async function scenes() {
  const rows = (await Music.query('ai_free_scene', null)) as Scene[]
  return rows.filter(
    (s) => s.id && s.name && ((s.tagid && s.tagid > 0) || ['red_heart_radio', 'niche_radio'].includes(s.id)),
  )
}
export async function nextBatch(cursor: Cursor) {
  const { choice, page, tag, hashes } = cursor
  const classic = choice.mode === 'classic'
  const radio = ['red_heart_radio', 'niche_radio'].includes(choice.scene)
  const raw = (await (classic
    ? Music.query('home_discover', { page_size: 4 })
    : radio
      ? Music.query('personal_fm', { mode: choice.scene === 'niche_radio' ? 'small' : 'normal' })
      : tag
        ? Music.query('ai_free_scene_recommend', { tagid: tag, filter_list: hashes })
        : Music.query('ai_recommend_song', { page }))) as {
    items?: { song: RawTrack }[]
    songs?: RawTrack[]
    is_end?: number
  }
  const tracks = unique(
    (classic ? raw.items?.map((item) => item.song) : raw.songs)?.map((row) => normalize(row)) ?? [],
  )
  return {
    tracks,
    cursor: {
      ...cursor,
      page: page + 1,
      end: raw.is_end === 1,
      hashes: [...hashes, ...tracks.map((t) => t.hash).filter(Boolean)].slice(-200),
    },
  }
}
