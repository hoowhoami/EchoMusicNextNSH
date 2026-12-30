import { linkedSignal, type Point } from 'nsh'
import { Menu } from 'nsh/desktop'
import { Music } from 'noxus-native'
import { account } from '../music'
import { close, go, playlistRevision } from '../state'

export type Kind = 'owned' | 'collected'
export type Playlist = {
  creator_id?: string
  cloud_list_id: string
  sort_index?: number
  dropped?: boolean
  deleted?: boolean
  kind: string
  title: string
  cover_url: string
  revision?: string
  custom_cover?: boolean
  source_code?: number
  default_kind?: number
  editable?: boolean
  song_count?: number
  global_id?: string
  tags_present?: boolean
  description_present?: boolean
  tags?: string
  description?: string
}
export type Library = { owner: string; total_revision: string; items: Playlist[] }
export const library = linkedSignal<Library | undefined>(() => {
  account()
  return undefined
})
export const modal = linkedSignal<string>(() => {
  account()
  return ''
})
export const writing = linkedSignal(() => {
  account()
  return false
})
export const selection = linkedSignal<{ item: Playlist; revision: string } | undefined>(() => {
  account()
  return undefined
})
export function show(name: string) {
  if (writing() || !account()) return
  close()
  modal.set(name)
}
export function dismiss() {
  if (!writing()) modal.set('')
}
export function refresh() {
  playlistRevision.update((n) => n + 1)
}
export function message(e: unknown) {
  return String(e).replace(/^Error: /, '')
}
export function defaultKey(item: Playlist) {
  return item.kind === 'owned' &&
    item.source_code !== 2 &&
    (item.default_kind === 1 || item.default_kind === 2)
    ? 'default-' + item.default_kind
    : ''
}
export function displayPlaylists(items: Playlist[]) {
  const pinned = (row: Playlist) => Number(row.kind === 'owned' && (row.default_kind ?? 0) > 0)
  return items.filter((row) => row.source_code !== 2).sort(
    (a, b) => pinned(b) - pinned(a) || (a.sort_index ?? 0) - (b.sort_index ?? 0),
  )
}
export function fixed(row: Playlist) {
  return row.source_code === 2 || (row.kind === 'owned' && !!row.default_kind)
}
export function sortName(kind: string) {
  return kind === 'owned' ? '调整自建歌单顺序' : '调整收藏歌单顺序'
}
export type EditorApi = Pick<typeof Music, 'detailLibrary' | 'detailInfo' | 'changePlaylist'>
export async function snapshot(api: EditorApi = Music) {
  const owner = account()
  const value = (await api.detailLibrary()) as Library
  if (!owner || owner !== account() || value.owner !== owner.id) throw Error('账号已切换')
  return {
    ...value,
    items: value.items
      .filter((v) => !v.deleted && !v.dropped)
      .sort((a, b) => (a.sort_index ?? 0) - (b.sort_index ?? 0)),
  }
}
// The list response distinguishes missing metadata from explicitly empty
// fields. Never turn a partial list response into a destructive edit.
export async function editSnapshot(id: string, api: EditorApi) {
  const owner = account()
  const data = await snapshot(api)
  const row = data.items.find((v) => v.cloud_list_id === id)
  if (
    !row ||
    row.kind !== 'owned' ||
    fixed(row) ||
    row.editable === false ||
    row.sort_index == null ||
    row.sort_index < 0 ||
    !data.total_revision
  )
    throw Error('无法确认歌单编辑信息，请重新加载')
  let detail: Pick<Playlist, 'description' | 'tags'> | undefined
  if (row.tags_present === false || row.description_present === false) {
    if (!row.global_id) throw Error('缺少完整歌单信息，请重新加载')
    detail = (await api.detailInfo('playlist', row.global_id)) as Playlist
    if (owner !== account()) throw Error('账号已切换')
    if (!detail || (row.description_present === false && detail.description == null))
      throw Error('无法读取完整歌单信息，请重新加载')
  }
  return {
    revision: data.total_revision,
    owner: data.owner,
    position: row.sort_index,
    row,
    title: row.title,
    description: (row.description_present === false ? detail?.description : row.description) ?? '',
    tags: (row.tags_present === false ? detail?.tags : row.tags) ?? '',
  }
}
export function menu(item: Playlist, point: Point, play: (item: Playlist) => void) {
  const owner = account(),
    snapshot = library()
  if (!owner || !snapshot || !item.cloud_list_id) return
  const owned = item.kind === 'owned'
  const editable = owned && !fixed(item) && item.editable !== false
  const removable = editable || (item.kind === 'collected' && !item.default_kind)
  const action = (label: string, run: () => void) => ({
    label,
    onSelect: () => {
      if (owner === account() && !writing()) run()
    },
  })
  function select(name: string) {
    selection.set({ item, revision: snapshot!.total_revision })
    show(name)
  }
  return Menu.popup(
    [
      action('打开歌单', () =>
        go({
          key: 'cloud-list',
          id: item.cloud_list_id,
          title: item.title,
          artwork: item.cover_url,
        }),
      ),
      action('立即播放', () => play(item)),
      { type: 'separator' },
      editable && action('编辑歌单', () => select('edit')),
      action(sortName(item.kind), () => show(item.kind)),
      owned && action('新建空歌单', () => show('create')),
      owned && action('导入外部歌单', () => show('import')),
      action('刷新歌单', refresh),
      removable && { type: 'separator' },
      editable && action('删除歌单', () => select('remove')),
      removable && !owned && action('取消收藏', () => select('remove')),
    ],
    point,
  )
}
