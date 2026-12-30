import { CardDataset } from 'noxus-native'
import { cleanup } from 'nsh'
import type { RangeSource } from './dataWindow'
import type { Entry } from './ContentCard'

export type CardSet<T = Entry> = RangeSource<T> & { db: CardDataset }
export function cardSource<T = Entry>(
  db: CardDataset,
  length: number,
  offset = 0,
  ids?: number[],
): CardSet<T> {
  return {
    length,
    db,
    series: !ids && offset === 0 ? db : undefined,
    read: async (start, size) =>
      (await db.read(
        ids ? ids.slice(start, start + size) : Array.from({ length: size }, (_, i) => offset + start + i),
      )) as T[],
  }
}
export function cardWriter(mode: '' | 'album' | 'search' = '') {
  let live: CardDataset | undefined,
    closed = false
  const clear = () => {
    live?.dispose()
    live = undefined
  }
  cleanup(() => {
    closed = true
    clear()
  })
  function start() {
    if (closed) throw Error('列表已关闭')
    clear()
    live = new CardDataset()
    return live
  }
  async function put(db: CardDataset, items: Entry[], start = 0) {
    // Keep the per-call serialization bounded even for unpaged artist directories.
    let length = start
    for (let i = 0; i < Math.max(1, items.length); i += 256) {
      if (closed || db !== live) throw Error('列表已切换')
      length = await db.put(length, items.slice(i, i + 256), mode)
    }
    return cardSource(db, length)
  }
  // Retain offsets, not the response arrays, when switching tabs locally.
  async function sections(db: CardDataset, groups: { label: string; items: Entry[] }[]) {
    const all = await put(
      db,
      groups.flatMap((g) => g.items),
    )
    let start = 0
    return {
      all,
      groups: groups.map(({ label, items }) => {
        const source = cardSource(db, items.length, start)
        start += items.length
        return { label, source }
      }),
    }
  }
  return { start, put, sections, clear }
}
