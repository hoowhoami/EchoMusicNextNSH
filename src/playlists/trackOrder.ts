import { readSongs, type DetailService, type Row } from '../details/model'

export type OrderRow = { id: string; title: string; subtitle: string }
type Slot = OrderRow & { rank: number; hidden: boolean }

function titleOf(row: Row) {
  const strip = (value?: string) =>
    (value ?? '')
      .trim()
      .replace(/\.(mp3|flac|wav|aac|m4a|ogg|wma|ape)$/i, '')
      .trim()
  return strip((row.song ?? row).title) || strip(row.metadata?.source_file_name ?? row.source_file_name)
}

// The order editor has its own versioned view. Never derive positions from
// the detail table's filtered, deduplicated or partially loaded song rows.
export async function loadTrackOrder(api: DetailService, cloud: string, active: () => boolean) {
  let revision: string | undefined, total: number | undefined
  const seen = new Set<string>(),
    slots: Slot[] = []
  for (let page = 1; ; page++) {
    if (!active()) throw Error('歌单已切换')
    const data = await readSongs(api, 'cloud', cloud, page, 'new')
    if (!active()) throw Error('歌单已切换')
    if (!data.revision || !/^\d+$/.test(data.revision)) throw Error('列表数据不完整，请刷新后重试')
    if (
      (revision != null && revision !== data.revision) ||
      (total != null && data.total != null && total !== data.total)
    ) {
      throw Error('列表在加载期间发生变化，请重新加载')
    }
    revision = data.revision
    total = data.total ?? total
    for (const raw of data.rows) {
      const id = raw.file_id
      if (!id || !/^[1-9]\d*$/.test(id)) throw Error('列表缺少有效的排序标识，请刷新后重试')
      if (seen.has(id)) throw Error('列表包含重复数据，请重新加载')
      seen.add(id)
      const title = titleOf(raw)
      slots.push({
        id,
        title,
        rank: raw.sort_index ?? Number.MAX_SAFE_INTEGER,
        subtitle: ((raw.song ?? raw).artists ?? [])
          .map((v) => v.name.trim())
          .filter(Boolean)
          .join('、'),
        hidden: !title || /(^| - )(未知歌曲|未命名)$/.test(title),
      })
    }
    if (!data.rows.length || (total != null ? slots.length >= total : !data.more)) break
    if (page >= 500) throw Error('列表过大，暂时无法调整顺序')
  }
  if (total != null && slots.length !== total) throw Error('列表数据不完整，请刷新后重试')
  slots.sort((a, b) => a.rank - b.rank)
  const items = slots.filter((v) => !v.hidden)
  return {
    items,
    revision,
    files(ordered: OrderRow[]) {
      let next = 0
      return slots.map((slot) => (slot.hidden ? slot.id : ordered[next++].id))
    },
  }
}
