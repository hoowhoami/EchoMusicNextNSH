import { chooseFlow,flowKey,flowCursor } from './flowSource'
import { CardDataset, SongDataset } from 'noxus-native'
import { cleanup } from 'nsh'
import type { Track, Recommendation } from '../model'
import { playSingle, playSource, singleSelection } from '../music'
import { cardSource } from '../ui/cardDataset'
import type { RangeSource } from '../ui/dataWindow'
import type { Feed, Group, fetchFeed } from './feed'

export type Slide = { track?: Track; story?: Recommendation; group?: Group; preview?: Track[] }
export type Preview = Pick<Feed, 'title' | 'subtitle' | 'total' | 'styles'> & {
  length: number
  groups: number
  only?: Group
  slides: RangeSource<Slide>
  songs: SongDataset
}
function songSlides(db: SongDataset, length: number): RangeSource<Slide> {
  return {
    length,
    read: async (start, size) =>
      (await db.read(Array.from({ length: size }, (_, i) => start + i))) as Slide[],
  }
}

// The page owns the databases. Reordering sections changes their view owners,
// but does not refetch data or keep the original response alive.
export function previewsForPage(source: typeof fetchFeed) {
  type Pending = { revision: number; tags: string; result: Promise<Preview>; dispose: () => void }
  const cache = new Map<string, Pending>()
  function remove(name: string) {
    cache.get(name)?.dispose()
    cache.delete(name)
  }
  cleanup(() => {
    for (const key of cache.keys()) remove(key)
  })
  function request(name: string, ids: string[], revision: number) {
    const tags = ids.join(',')
    const old = cache.get(name)
    if (old && old.tags === tags && old.revision === revision) return old.result
    remove(name)
    const songs = new SongDataset()
    let cards: CardDataset | undefined,
      closed = false
    function dispose() {
      closed = true
      songs.dispose()
      cards?.dispose()
    }
    const result = source(name, ids).then(async (feed): Promise<Preview> => {
      if (closed) throw Error('推荐已切换')
      const { title, subtitle, total, styles, groups } = feed
      const length = feed.songs.length
      for (let start = 0; start < length; start += 256) {
        await songs.put(
          start,
          feed.songs.slice(start, start + 256).map((track, i) => ({ track, story: feed.stories[start + i] })),
        )
      }
      if (closed) throw Error('推荐已切换')
      let slides = songSlides(songs, length)
      if (groups.length) {
        cards = new CardDataset()
        for (let start = 0; start < groups.length; start += 64) {
          await cards.put(
            start,
            groups.slice(start, start + 64).map((group) => ({
              group,
              preview: feed.songs.slice(group.start_index, group.start_index + Math.min(3, group.song_count)),
            })),
            '',
          )
        }
        slides = cardSource<Slide>(cards, groups.length)
      }
      return {
        title,
        subtitle,
        total,
        styles,
        songs,
        length,
        slides,
        groups: groups.length,
        only: groups.length === 1 ? groups[0] : undefined,
      }
    })
    cache.set(name, { revision, tags, result, dispose })
    result.catch(() => {
      if (cache.get(name)?.result === result) remove(name)
    })
    return result
  }
  return { request, remove }
}

// Only the selected slot range travels to the queue, including tracks that
// have never been displayed. A single-song preference still uses the clicked row.
export function playPreview(feed: Preview, key: string, index?: number, track?: Track, group?: Group) {
  const route = group ? { key, id: String(group.id ?? group.title), title: group.title } : { key }
  if(key===flowKey) {
    const choice={mode:'standard',scene:''}
    chooseFlow(choice)
    flowCursor.set({choice,page:2,hashes:[]})
    index ??= 0
  } else if (index !== undefined && track && singleSelection()) return playSingle(track, route)
  const start = group?.start_index ?? 0
  const length = group ? Math.min(group.song_count, feed.length - start) : feed.length
  const db = feed.songs
  return playSource(
    {
      length,
      transfer: (target) =>
        db.transfer(
          Array.from({ length }, (_, i) => start + i),
          target,
        ),
    },
    index,
    route,
  )
}
