import type { Music } from 'noxus-native'
import { normalize, type Track, type RawTrack } from '../model'
import type { Route } from '../state'
export type DetailService = Pick<
  typeof Music,
  | 'detailInfo'
  | 'detailPage'
  | 'detailComments'
  | 'detailLibrary'
  | 'artistRelation'
  | 'changeArtist'
  | 'collectDetail'
  | 'changePlaylist'
>
export type Credit = { name: string; id?: number | string; avatar_url?: string }
export type Info = {
  id?: number | string
  name?: string
  avatar_url?: string
  title?: string
  description?: string
  cover_url?: string
  artists?: Credit[]
  language?: string
  publisher?: string
  published_at?: string
  category?: string
  summary?: string
  tags?: string | string[]
  style?: string
  duration_ms?: number
  rating?: number
  rating_count?: number
  fans?: number
  video_urls?: string[]
  birthday?: string
  mv_count?: number
  album_count?: number
  song_count?: number
  global_id?: string
  creator_global_id?: string
  creator_id?: string
  creator_list_id?: string
  creator_name?: string
  creator_avatar_url?: string
  created_at_seconds?: number
}
export type LibraryEntry = Info & {
  cloud_list_id: string
  kind: string
  source_code?: number
  custom_cover?: boolean
  editable?: boolean
  default_kind?: number
  revision?: string
  deleted?: boolean
  dropped?: boolean
}
export type Snapshot = { owner: string; total_revision: string; items: LibraryEntry[] }
export type Relation = { owner: string; following: boolean; blocked: boolean }
export type Word = { word: string; frequency?: number }
export type Row = RawTrack & { file_id?: string; sort_index?: number; file_sort_index?: number }
export type PageData<T> = { items: T[]; page_size?: number; total?: number }
export type Result = { page?: PageData<Row>; detail?: Info; revision?: string } & Partial<PageData<Row>>
export function message(error: unknown) {
  return error instanceof Error ? error.message : String(error ?? '')
}
export function more<T>(data: PageData<T>, page: number, size: number) {
  return (
    data.items.length > 0 &&
    (data.total == null
      ? data.items.length >= (data.page_size || size)
      : page * (data.page_size || size) < data.total)
  )
}
export function creatorKey(info: Info) {
  return info.creator_id && info.creator_list_id
    ? 'collection_3_' + info.creator_id + '_' + info.creator_list_id + '_0'
    : ''
}
export function libraryEntry(route: Route, info: Info, library?: Snapshot) {
  const rows = library?.items.filter((row) => !row.deleted && !row.dropped) ?? []
  if (route.key === 'cloud-list') return rows.find((row) => row.cloud_list_id === route.id)
  const album = route.key === 'album'
  const keys = (value: Info) =>
    [value.global_id, value.creator_global_id, ...(album ? [value.id, value.creator_list_id] : [])]
      .filter(Boolean)
      .map(String)
  const ids = keys(info)
  const matches = rows.filter(
    (row) =>
      album === (row.source_code === 2) &&
      (album ||
        !row.creator_global_id ||
        !info.creator_global_id ||
        row.creator_global_id === info.creator_global_id),
  )
  return (
    matches.find((row) => keys(row).some((key) => ids.includes(key))) ??
    (!album && info.creator_id && info.creator_list_id
      ? matches.find(
          (row) => row.creator_id === info.creator_id && row.creator_list_id === info.creator_list_id,
        )
      : undefined)
  )
}
export function shareText(route: Route, info: Info, title: string, sharer: string) {
  const artist = route.key === 'author',
    album = route.key === 'album'
  const type = artist ? 'artist' : album ? 'album' : 'playlist'
  const global = info.global_id || '',
    creator = info.creator_global_id || ''
  const id =
    artist || album
      ? route.id
      : [global, creator].find((v) => v.startsWith('collection_')) ||
        creatorKey(info) ||
        global ||
        creator ||
        (route.key === 'special' ? route.id : '')
  if (!id || !/^[a-zA-Z0-9._-]+$/.test(id)) return ''
  const url =
    'https://hoowhoami.github.io/EchoMusicNext/share/?id=' + encodeURIComponent(id) + '&type=' + type
  return (
    (sharer.trim() || 'EchoMusic') +
    ' 给你分享了' +
    (artist ? '歌手' : album ? '专辑' : '歌单') +
    '「' +
    title +
    '」，快去看看吧\n' +
    url
  )
}

export async function readSongs(
  api: DetailService,
  section: string,
  id: string,
  page: number,
  order: string,
) {
  const response = (await api.detailPage(section, id, page, order)) as Result
  const data = response.page ?? (response as PageData<Row>)
  if (!Array.isArray(data.items)) throw Error('无法读取歌曲列表')
  const size =
    section === 'playlist'
      ? 200
      : section === 'cloud'
        ? 300
        : section === 'artist' || section === 'word'
          ? 100
          : 30
  return {
    detail: response.detail,
    revision: response.revision,
    rows: data.items,
    total: data.total,
    more: more(data, page, size),
  }
}
export function project(rows: Row[], playlist: boolean, cloud: boolean) {
  const ordered = cloud
    ? rows
        .slice()
        .sort(
          (a, b) =>
            (a.sort_index ?? a.file_sort_index ?? Infinity) - (b.sort_index ?? b.file_sort_index ?? Infinity),
        )
    : rows
  const seen = new Set<string>(),
    tracks: Track[] = [],
    files = new Map<string, string>()
  let invalid = 0
  for (const raw of ordered) {
    const item = normalize(raw)
    if (playlist && !item.hash.trim()) {
      invalid++
      continue
    }
    if (seen.has(item.key)) continue
    seen.add(item.key)
    tracks.push(item)
    if (raw.file_id) files.set(item.key, raw.file_id)
  }
  return { tracks, invalid, files, ordered }
}
