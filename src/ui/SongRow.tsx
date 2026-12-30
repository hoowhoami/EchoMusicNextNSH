import { songMenu } from './songMenu'
import { View } from 'nsh'
import { type Track, clock } from '../model'
import { likeState, like, song, enqueue } from '../music'
import { IconButton, Cover, Label, Tag } from './controls'
import { palette as c, metrics as m } from './theme'
export function Like(p: {
  track?: Track
  preview?: boolean
  compact?: boolean
  player?: boolean
  favorite?: boolean
}) {
  const membership = likeState(() => (p.favorite ? undefined : p.track))
  const active = () => p.favorite || membership()
  return (
    <IconButton
      feedback={p.player ? 'player' : 'plain'}
      label={active() ? '取消喜欢' : '喜欢'}
      size={p.player || p.compact ? 28 : 32}
      icon={active() ? 'heart-filled' : 'heart'}
      glyph={p.compact ? 16 : p.player ? 20 : 21}
      disabled={!p.track}
      scaleFeedback={p.compact}
      color={p.preview || p.compact || active() ? '#ef4444' : undefined}
      hoverColor={p.preview || p.compact ? '#dc2626' : undefined}
      press={() => {
        if (p.track) like(p.track)
      }}
    />
  )
}
export function SongRow(p: {
  imageActive?: boolean
  track: Track
  play: () => void
  remove?: (track: Track) => void
}) {
  return (
    <View
      class="flex-row items-center px-1.5 gap-2.5 transition-colors duration-120"
      testID={'song-item-' + p.track.key}
      onContextMenu={(e) =>
        songMenu(p.track, e.pagePosition, p.remove ? { label: '从播放队列移除', run: p.remove } : undefined)
      }

      style={{ height: 60, marginBottom: 2, borderRadius: m.control }}
      hoverStyle={{ backgroundColor: c().muted }}
    >
      <View role="button" class="flex-1 flex-row items-center gap-2.5 cursor-pointer h-full" onPress={p.play}>
        <Cover active={p.imageActive} url={p.track.artwork || p.track.cover} size={46} />
        <View class="flex-1 gap-[3px]">
          <View class="flex-row items-center gap-1">
            <Label
              fill
              text={p.track.title}
              weight={600}
              color={song()?.key === p.track.key ? c().accent : c().text}
            />
            {p.track.vip && <Tag text="VIP" color="#e39026" />}
            {p.track.lossless && <Tag text="SQ" color="#159eb8" />}
          </View>
          <Label
            text={p.track.excerpt || p.track.artist || p.track.album || '本地音乐'}
            size={12}
            color={c().secondary}
          />
        </View>
        <Label text={clock(p.track.duration)} size={11} color={c().secondary} />
      </View>
      <Like track={p.track} />
      {p.remove ? (
        <IconButton icon="x" label="移除" size={30} glyph={16} press={() => p.remove?.(p.track)} />
      ) : (
        <IconButton
          icon="playlist-add"
          label="加入队列"
          size={30}
          glyph={18}
          press={() => enqueue(p.track)}
        />
      )}
    </View>
  )
}

// A cold jump can outrun SQLite. Match the drawer cell height so the
// scrollbar and drag hit targets don't move while the payload arrives.
export function DrawerSongPlaceholder(p: { batch?: boolean }) {
  const size = p.batch ? 42 : 46
  return (
    <View
      class="flex-row items-center gap-3"
      style={{ height: p.batch ? 64 : 56, paddingLeft: p.batch ? 40 : 72, paddingRight: 40 }}
    >
      <View style={{ width: size, height: size, borderRadius: 8, backgroundColor: c().muted }} />
      <View class="flex-1 gap-2">
        <View class="h-3 w-[64%] rounded-md" style={{ backgroundColor: c().muted }} />
        <View class="h-2.5 w-[38%] rounded-md" style={{ backgroundColor: c().muted }} />
      </View>
    </View>
  )
}
