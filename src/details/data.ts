import {PageMemory} from '../pageMemory'
import { playlistArtwork, publishCover } from '../playlists/covers'
import { cleanup, computed, effect, resource, signal } from 'nsh'
import { Music, type CommentPage } from 'noxus-native'
import { normalize } from '../model'
import { account } from '../music'
import { artistBlockRevision, current, revision, playlistRevision, type Route } from '../state'
import { continuation } from '../discovery/paging'
import { songWriter, type Snapshot as SongSnapshot } from '../ui/songDataset'
import { songTable } from '../ui/SongTable'
import { stickyPage } from '../ui/Page'
import { cardWriter, cardSource, type CardSet } from '../ui/cardDataset'
import type { Entry } from '../ui/ContentCard'
import {
  libraryEntry,
  more,
  project,
  readSongs,
  creatorKey,
  type Info,
  type Word,
  type Snapshot,
  type Relation,
  type PageData,
  type DetailService,
} from './model'

type Saved = {
  tab: string
  songOrder: string
  albumOrder: string
  word: string
  positions: Map<string, number>
  filter: string
  sort: number
  wordFilter: string
  wordSort: number
  albumFilter: string
}
const states = new PageMemory<Route, Saved>()
export function details(api: DetailService = Music, signedIn = () => !!account()) {
  const route = current(),
    id = route.id || '',
    saved = states.get(route)
  const artist = route.key === 'author',
    cloud = route.key === 'cloud-list',
    album = route.key === 'album',
    book = route.kind === 'audiobook',
    playlist = !artist && !album
  const songLabel = book ? '节目' : '歌曲',
    labels = artist ? ['歌曲', '专辑', '热词'] : [songLabel, '评论']
  const width = signal(920),
    tab = signal(saved?.tab ?? songLabel),
    songOrder = signal(saved?.songOrder ?? 'new'),
    albumOrder = signal(saved?.albumOrder ?? 'new')
  const main = () => tab() === songLabel,
    words = () => tab() === '热词',
    albums = () => tab() === '专辑',
    comments = () => tab() === '评论'
  const generation = signal(0),
    version = () => [revision(), generation()] as const
  const library = resource(
    () => (signedIn() && !artist ? [version(), cloud ? playlistRevision() : 0] : null),
    async () => (await api.detailLibrary()) as Snapshot,
  )
  const relation = resource(
    () => (signedIn() && artist ? [revision(), artistBlockRevision()] : null),
    async () => (await api.artistRelation(id)) as Relation,
  )
  const local = () => (cloud ? libraryEntry(route, {}, library()) : undefined)
  const meta = resource(
    () =>
      album && !book
        ? null
        : cloud && !local()?.global_id
          ? null
          : { version: version(), id: cloud ? local()!.global_id! : id },
    async (p) =>
      (await api.detailInfo(artist ? 'artist' : album ? 'album' : 'playlist', p.id)) as Info | null,
  )
  const section = artist ? 'artist' : book ? 'episodes' : album ? 'album' : cloud ? 'cloud' : 'playlist'
  type Stored = Omit<Awaited<ReturnType<typeof readSongs>>, 'rows'> & {
    snapshot: SongSnapshot
    autoCover?: { url: string; rank: number }
    invalid: number
    files: Map<string, string>
    ordered: { key: string; file_id?: string; rank: number }[]
  }
  function reader(kind: string, order: () => string) {
    const writer = songWriter()
    return async (n: number, previous?: Stored): Promise<Stored> => {
      const db = previous?.snapshot.db ?? writer.start()
      const { rows, ...meta } = await readSongs(api, kind, id, n, order())
      if (previous?.revision && meta.revision && previous.revision !== meta.revision)
        throw Error('歌单已更新，请刷新页面')
      const result = project(rows, playlist, cloud)
      const files = new Map(previous?.files)
      const ordered = previous?.ordered.slice() ?? []
      let autoCover = previous?.autoCover
      let ranks: Map<string, number> | undefined
      if (cloud) {
        // Only retain the earliest valid artwork across sorted pages.
        for (const row of result.ordered) {
          const rank = row.sort_index ?? row.file_sort_index ?? Number.MAX_SAFE_INTEGER
          if (autoCover && autoCover.rank <= rank) break
          const url = (row.song ?? row).cover_url
          if (url && /^https?:\/\/[^/]+\//i.test(url)) {
            autoCover = { url, rank }
            break
          }
        }
        for (const [key, file] of result.files) if (!files.has(key)) files.set(key, file)
        const entries = result.ordered.map((row) => ({
          key: normalize(row).key,
          file_id: row.file_id,
          rank: row.sort_index ?? row.file_sort_index ?? Number.MAX_SAFE_INTEGER,
        }))
        const rank = new Map(entries.map((e) => [e.file_id, e.rank]))
        ranks = new Map(
          result.tracks.map((t) => [t.key, rank.get(files.get(t.key)) ?? Number.MAX_SAFE_INTEGER]),
        )
        ordered.push(...entries)
        ordered.sort((a, b) => a.rank - b.rank)
      }
      const snapshot = await writer.put(db, result.tracks, previous?.snapshot, ranks)
      return {
        ...meta,
        autoCover,
        detail: previous?.detail ?? meta.detail,
        revision: previous?.revision ?? meta.revision,
        total: meta.total ?? previous?.total,
        invalid: (previous?.invalid ?? 0) + result.invalid,
        files,
        ordered,
        snapshot,
      }
    }
  }
  const read = reader(section, songOrder)
  const first = resource(
    () => [version(), songOrder()],
    () => read(1),
  )
  const append = (_: Stored, next: Stored) => next
  const songs = continuation(() => (first.state() === 'ready' ? first() : undefined), read, append)
  const info = computed<Info>(() => ({ ...meta(), ...first()?.detail, ...local() }))
  const entry = computed(() => libraryEntry(route, info(), library()))
  const owned = () => {
    const row = entry()
    return playlist && row?.kind === 'owned' && row.source_code === 1 &&
      !!row.cloud_list_id && row.creator_id === library()?.owner && library()?.owner === account()?.id
  }
  const editable = () => owned() && entry()?.editable !== false && !entry()?.default_kind
  const title = () =>
    local()?.title ||
    info().name ||
    info().title ||
    route.title ||
    (artist ? '歌手' : book ? '有声' : album ? '专辑' : '歌单')
  const cloudCover = playlistArtwork(local)
  if (cloud)
    effect(() => {
      const row = local(),
        page = songs.result(),
        owner = account()
      if (!row || !page?.autoCover || page.more || !page.revision || library()?.owner !== owner?.id) return
      let active = true
      const { revision, autoCover } = page
      void Promise.resolve().then(() => {
        if (active && owner === account()) publishCover(row, revision, autoCover.url)
      })
      return () => {
        active = false
      }
    })
  const artwork = () => cloudCover() || info().avatar_url || info().cover_url || route.artwork || ''
  // Acknowledgements refer to file IDs. A later upload of the same song
  // has a new file ID and must survive an earlier removal.
  const removed = signal(new Set<string>())
  const projection = computed(() => {
    const result = songs.result()
    if (!result || !removed().size || !cloud) return result
    const ordered = result.ordered.filter((v) => !v.file_id || !removed().has(v.file_id))
    const files = new Map(ordered.flatMap((v) => v.file_id ? [[v.key, v.file_id] as const] : []))
    const excluded = new Set<number>()
    let i = 0
    for (const key of result.snapshot.keys) {
      if (result.files.has(key) && !files.has(key)) excluded.add(i)
      i++
    }
    const slots = result.snapshot.slots.filter((slot) => !excluded.has(slot))
    return { ...result, files, ordered, total: ordered.length, snapshot: { ...result.snapshot, slots, excluded } }
  })
  const total = () => projection()?.total ?? info().song_count ?? projection()?.snapshot.slots.length ?? 0
  function acknowledge(files: string[]) {
    removed.update((old) => new Set([...old, ...files]))
  }
  const canRemove = () => {
    const page = songs.result()
    return owned() && cloud && !!page?.revision && !page.more &&
      (page.total == null || page.total === page.ordered.length)
  }
  const table = songTable(
    () => [],
    false,
    saved,
    () => projection()?.snapshot,
  )
  const albumFilter = signal(saved?.albumFilter ?? '')
  const albumStore = cardWriter('album')
  const readAlbums = async (n: number, prev?: { cards: CardSet }) => {
    const db = prev?.cards.db ?? albumStore.start()
    const data = (await api.detailPage('albums', id, n, albumOrder())) as PageData<Entry>
    const start = prev?.cards.length ?? 0
    const cards = await albumStore.put(db, data.items, start)
    return { cards, total: data.total, more: more(data, n, 30) && cards.length > start }
  }
  const albumFirst = resource(
    () => (albums() ? [version(), albumOrder()] : null),
    () => readAlbums(1),
  )
  const albumPages = continuation(
    () => (albumFirst.state() === 'ready' ? albumFirst() : undefined),
    (n, prev) => readAlbums(n, prev),
    (prev, next) => ({ ...next, total: next.total ?? prev.total }),
  )
  const albumRequest = computed(() => {
    const cards = albumPages.result()?.cards,
      text = albumFilter().trim()
    return text && cards ? { cards, text } : null
  })
  const albumMatches = resource(albumRequest, async (req) => {
    const { db, length } = req.cards
    const slots = await db.matches(length, req.text)
    return { req, source: cardSource(db, slots.length, 0, slots) }
  })
  const albumRows = computed(() =>
    albumRequest()
      ? albumMatches()?.req === albumRequest()
        ? albumMatches()?.source
        : undefined
      : albumPages.result()?.cards,
  )
  const directory = resource(
    () => (words() ? revision() : null),
    async () =>
      ((await api.detailInfo('words', id)) as { words: Word[] }).words.filter((item) => item.word?.trim()),
  )
  const chosen = signal(saved?.word ?? '')
  const word = () => directory()?.find((item) => item.word === chosen())?.word || directory()?.[0]?.word || ''
  const readWords = reader('word', word)
  const wordFirst = resource(
    () => (words() && word() ? [word(), revision()] : null),
    () => readWords(1),
  )
  const wordPages = continuation(
    () => (wordFirst.state() === 'ready' ? wordFirst() : undefined),
    readWords,
    append,
  )
  const wordTable = songTable(
    () => [],
    false,
    {
      filter: saved?.wordFilter ?? '',
      sort: saved?.wordSort ?? 0,
    },
    () => wordPages.result()?.snapshot,
  )
  const commentId = () =>
    album ? id : info().global_id || info().creator_global_id || creatorKey(info()) || (!cloud ? id : '')
  const readComments = (n: number) => api.detailComments(commentId(), album, n)
  const commentFirst = resource(
    () => (comments() && commentId() ? [commentId(), revision()] : null),
    () => readComments(1),
  )
  const commentPages = continuation(
    () => (commentFirst.state() === 'ready' ? commentFirst() : undefined),
    readComments,
    (prev: CommentPage, next: CommentPage) => {
      const seen = new Set(prev.comments.map((item) => item.id))
      const added = next.comments.filter((item) => !item.id || !seen.has(item.id))
      return {
        ...next,
        total: next.total ?? prev.total,
        comments: [...prev.comments, ...added],
        more: next.more && added.length > 0,
      }
    },
  )
  const songTab = () => main() || words()
  const activeTable = () => (words() ? wordTable : table)
  const currentPages = () => (words() ? wordPages : songs)
  const activeRoute = () =>
    words() ? { key: 'artist-word', id: id + '/' + word(), title: '热词 · ' + word() } : route
  const positions = saved?.positions ?? new Map<string, number>()
  const wordHeight = signal(0)
  const page = stickyPage(
    () => 176,
    () => 56,
    () => 56 + (songTab() ? 44 : 0) + (words() ? wordHeight() : comments() ? 20 : 0),
    positions.get(tab()),
  )
  function switchTab(next: string) {
    if (next === tab()) return
    positions.set(tab(), page.offset())
    page.top()
    tab.set(next)
    page.restoreOnLayout(positions.get(next) ?? 0)
  }
  function order(next: string) {
    page.top()
    if (albums()) {
      albumFilter.set('')
      albumOrder.set(next)
    } else {
      table.filter('')
      table.sort.set(0)
      songOrder.set(next)
    }
  }
  function selectWord(value: string) {
    page.top()
    if (value === word()) return
    wordTable.filter('')
    wordTable.sort.set(0)
    chosen.set(value)
  }
  function reload() {
    page.top()
    generation.update((v) => v + 1)
  }
  cleanup(() => {
    positions.set(tab(), page.offset())
    states.set(route, {
      tab: tab(),
      positions,
      songOrder: songOrder(),
      albumOrder: albumOrder(),
      word: chosen(),
      albumFilter: albumFilter(),
      filter: table.search(),
      sort: table.sort(),
      wordFilter: wordTable.search(),
      wordSort: wordTable.sort(),
    })
  })
  return {
    api,
    route,
    id,
    artist,
    cloud,
    album,
    book,
    playlist,
    songLabel,
    labels,
    width,
    tab,
    songOrder,
    albumOrder,
    main,
    words,
    albums,
    comments,
    library,
    relation,
    meta,
    first,
    songs,
    info,
    entry,
    owned,
    editable,
    title,
    artwork,
    total,
    projection,
    canRemove,
    acknowledge,
    table,
    albumFilter,
    albumFirst,
    albumPages,
    albumRows,
    albumMatches,
    directory,
    word,
    wordFirst,
    wordPages,
    wordHeight,
    commentFirst,
    commentPages,
    songTab,
    activeTable,
    currentPages,
    activeRoute,
    page,
    switchTab,
    order,
    selectWord,
    reload,
    signedIn,
  }
}
export type Detail = ReturnType<typeof details>
