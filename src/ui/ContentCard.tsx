import { reduceMotion, signal, View } from 'nsh'
import { Skeleton } from 'shadcn-nsh/skeleton'
import { hitArea, rounded } from './hit'
import { Cover, Label, Icon } from './controls'
import { palette as c, metrics } from './theme'
import { clock } from '../model'
import { go } from '../state'

export interface Entry {
  title?: string
  name?: string
  id?: number | string
  duration_ms?: number
  hash?: string
  global_id?: string
  creator?: string
  creator_name?: string
  description?: string
  cover_url?: string
  avatar_url?: string
  artists?: { name: string }[]
  song_count?: number
  album_count?: number
  fans?: number
  published_at?: string
}
export function gridGeometry(width: number, video = false, artist = false) {
  const grid = Math.max(1, width - 2 * metrics.pageInset + 20)
  const columns = Math.max(1, Math.floor(grid / (video ? 240 : 200)))
  const tile = Math.max(1, grid / columns - 20)
  return { columns, tile, stride: tile / (video ? 1.78 : 1) + (artist ? 52 : 70) + 20 }
}

export function describe(item: Entry, kind: string) {
  const artists = item.artists?.map((a) => a.name).join(' / ') || item.creator || ''
  const songs = item.song_count,
    albums = item.album_count,
    fans = item.fans
  const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' • ')
  switch (kind) {
    case 'author':
      return (
        join(songs ? songs + ' 歌曲' : '', albums ? albums + ' 专辑' : '') ||
        (fans ? (fans >= 10000 ? (fans / 10000).toFixed(1) + '万' : fans) + ' 粉丝' : '')
      )
    case 'special':
      return join(item.creator_name || item.creator, songs ? songs + ' 首歌曲' : '')
    case 'album':
      return join(artists, item.published_at)
    case 'audiobook':
      return join(artists, songs ? songs + ' 集' : '')
    case 'mv':
      return artists
    default:
      return item.creator || item.creator_name || item.description || artists
  }
}

export function cardDestination(item: Entry, kind: string) {
  const id = kind === 'mv' ? item.hash : item.global_id || item.id
  if (!id) return
  return {
    key: kind === 'audiobook' ? 'album' : kind,
    kind: kind === 'audiobook' ? kind : undefined,
    title: item.title || item.name || '',
    artwork: item.cover_url || item.avatar_url,
    subtitle: describe(item, kind),
    id: String(id),
  }
}

// The artist directory uses a full-size avatar with one caption. Search keeps
// a square media slot around a smaller avatar and includes a metadata line.
export function ContentCard(p: {
  id: string
  item: Entry
  kind: string
  tile: number
  directory?: boolean
  horizontal?: boolean
  active?: boolean
}) {
  const artist = () => p.kind === 'author',
    video = () => p.kind === 'mv'
  const title = () => p.item.title || p.item.name || ''
  const frame = () => p.tile / (video() ? 1.78 : 1)
  const size = () => (artist() && !p.directory ? Math.min(p.tile * 0.82, 180) : p.tile)
  const height = () => (artist() ? size() : frame())
  const caption = () => (p.directory ? 28 : artist() ? 40 : 58)
  const gap = () => (p.directory ? 12 : 8)
  const total = () => 4 + frame() + gap() + caption()
  const focused = signal(false)
  const area = hitArea(({ x, y }, w, h) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return false
    if (y >= frame() + gap() + 4) return true
    return rounded(
      { x: x - (p.tile - size()) / 2, y: y - 4 - (frame() - height()) / 2 },
      size(),
      height(),
      artist() ? size() / 2 : metrics.control,
    )
  })
  const destination = () => cardDestination(p.item, p.kind)
  function open() {
    const route = destination()
    if (route) go(route)
  }
  return (
    <View style={{ width: p.tile + (p.horizontal ? 0 : 20), height: total() + (p.horizontal ? 0 : 20) }}>
      <View
        testID={p.id}
        role="button"
        accessibilityLabel={title()}
        class="pt-1"
        focusable={!!destination()}
        onFocusIn={() => focused.set(true)}
        onFocusOut={() => focused.set(false)}
        style={{
          width: p.tile,
          height: total(),
          gap: gap(),
          cursor: area.hover() && destination() ? 'pointer' : 'default',
        }}
        {...area.events}
        onPress={area.press(open)}
      >
        <View
          class="items-center justify-center"
          testID={p.id + '-media'}
          style={{
            height: frame(),
            pointerEvents: 'none',
            transform: [{ translateY: area.hover() ? -4 : 0 }],
            transitionProperty: 'transform',
            transitionDuration: reduceMotion() ? 0 : 180,
            transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
          }}
        >
          <Cover
            id={p.id + '-cover'}
            active={p.active}
            url={p.item.cover_url || p.item.avatar_url}
            size={size()}
            height={height()}
            round={artist()}
          />
          {video() && (area.hover() || focused()) && (
            <View
              class="absolute h-9 w-9 rounded-full items-center justify-center"
              style={{ backgroundColor: '#ffffffe6' }}
            >
              <Icon name="play" size={14} color="#000000" />
            </View>
          )}
          {video() && !!p.item.duration_ms && (
            <View
              class="absolute h-5 justify-center bottom-2 right-2 px-[5px] rounded"
              style={{ backgroundColor: '#00000099' }}
            >
              <Label size={11} text={clock(p.item.duration_ms! / 1000)} color="#ffffff" />
            </View>
          )}
          {p.directory && focused() && (
            <View class="absolute inset-0 rounded-full border-2" style={{ borderColor: c().accent }} />
          )}
        </View>
        <View testID={p.id + '-caption'} class="gap-1" style={{ height: caption() }}>
          <View style={{ height: p.directory ? 28 : artist() ? 18 : 36 }}>
            <Label
              text={title()}
              size={p.directory ? 16 : 13}
              lineHeight={p.directory ? 24 : 18}
              center={artist()}
              weight={p.directory ? 400 : 600}
              lines={artist() ? 1 : 2}
            />
          </View>
          {!p.directory && (
            <Label
              size={12}
              lineHeight={18}
              center={artist()}
              text={describe(p.item, p.kind)}
              color={c().secondary}
            />
          )}
        </View>
        {!p.directory && focused() && (
          <View
            class="absolute inset-0 border-2"
            style={{ borderRadius: metrics.card, borderColor: c().accent, pointerEvents: 'none' }}
          />
        )}
      </View>
    </View>
  )
}
export function ContentSkeleton(p: { tile: number; artist?: boolean; video?: boolean }) {
  const size = () => (p.artist ? Math.min(p.tile * 0.82, 180) : p.tile)
  return (
    <View class="pt-1 gap-2" style={{ width: p.tile }} classList={{ 'items-center': !!p.artist }}>
      <View class="items-center justify-center" style={{ height: p.tile / (p.video ? 1.78 : 1) }}>
        <Skeleton
          style={{
            width: size(),
            height: size() / (p.video ? 1.78 : 1),
            borderRadius: p.artist ? size() / 2 : metrics.control,
          }}
        />
      </View>
      <Skeleton class="h-3 w-3/4" />
      <Skeleton class="h-2.5 w-1/2" />
    </View>
  )
}
