import { linkedSignal, resource } from 'nsh'
import { account } from '../music'
import { read, save } from '../state'

type Row = {
  kind: string
  cloud_list_id: string
  source_code?: number
  custom_cover?: boolean
  revision?: string
  cover_url?: string
}
type Cached = { key: string; url: string }
const published = linkedSignal(() => {
  account()
  return new Map<string, string>()
})

// Match the library's exact account, cloud ID and track revision. SQLite holds
// one URL per visited list. A custom cover always supersedes that derived URL.
function key(row?: Row) {
  const owner = account()
  if (!owner || !row?.revision || row.kind !== 'owned' || row.source_code !== 1 || row.custom_cover) return ''
  return 'playlist-cover/' + owner.id + '/' + row.cloud_list_id
}

export function playlistArtwork(row: () => Row | undefined) {
  const version = () => {
    const item = row(),
      name = key(item)
    return name ? name + '/' + item!.revision : ''
  }
  const cached = resource(
    () => {
      const name = key(row())
      return name && !published().has(version()) ? name : null
    },
    (name) => read<Cached | null>(name, null),
  )
  return () => {
    const id = version()
    const stored = cached()
    return published().get(id) ?? (id && stored?.key === id ? stored.url : row()?.cover_url)
  }
}

export function publishCover(row: Row, revision: string, url: string) {
  const name = key(row)
  if (!name || row.revision !== revision || !/^https?:\/\/[^/]+\//i.test(url)) return
  const id = name + '/' + revision
  if (published().get(id) === url) return
  const recent = new Map(published())
  recent.set(id, url)
  if (recent.size > 64) recent.delete(recent.keys().next().value!)
  published.set(recent)
  void save(name, { key: id, url })
}
