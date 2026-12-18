import { View } from 'nsh'
import { type Track, clock } from '../model'
import { favorites, like, song, enqueue } from '../music'
import { IconButton, Cover, Label, Tag } from './controls'
import { palette as c, metrics as m } from './theme'
export function Like(p: { track?: Track; preview?: boolean; player?: boolean }) {
  const active = () => favorites().some((item) => item.key === p.track?.key)
  return (
    <IconButton
      feedback={p.player ? 'player' : 'plain'}
      label={active() ? '取消喜欢' : '喜欢'}
      size={32}
      icon={active() ? 'heart-filled' : 'heart'}
      glyph={21}
      disabled={!p.track}
      color={p.preview || active() ? '#ff3b43' : undefined}
      press={() => {
        if (p.track) like(p.track)
      }}
    />
  )
}
export function SongRow(p: { track: Track; play: () => void; preview?: boolean; remove?: () => void }) {
  return (
    <View
      class="flex-row items-center px-1.5 gap-2.5 transition-colors duration-120"
      classList={{ 'mb-0.5': !p.preview }}
      style={{ height: p.preview ? 82 : 60, borderRadius: m.control }}
      hoverStyle={{ backgroundColor: c().muted }}
    >
      <View role="button" class="flex-1 flex-row items-center gap-2.5 cursor-pointer h-full" onPress={p.play}>
        <Cover url={p.track.cover} size={p.preview ? 54 : 46} />
        <View class="flex-1 gap-[3px]">
          <View class="flex-row items-center gap-1">
            <Label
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
        {!p.preview && <Label text={clock(p.track.duration)} size={11} color={c().secondary} />}
      </View>
      <Like track={p.track} preview={p.preview} />
      {!p.preview &&
        (p.remove ? (
          <IconButton icon="x" label="移除" size={30} glyph={16} press={p.remove} />
        ) : (
          <IconButton
            icon="playlist-add"
            label="加入队列"
            size={30}
            glyph={18}
            press={() => enqueue(p.track)}
          />
        ))}
    </View>
  )
}
