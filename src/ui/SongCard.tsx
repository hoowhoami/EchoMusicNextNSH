import { cleanup, signal, View } from 'nsh'
import { Spinner } from './Spinner'
import type { Recommendation, Track } from '../model'
import { song, playing, loading, playPause } from '../music'
import { Cover, Icon, Label, Tag } from './controls'
import { Like } from './SongRow'
import { roundedArea } from './hit'
import { songMenu } from './songMenu'
import { metrics, palette as c } from './theme'

function line(text?: string) {
  return (text ?? '').replace(/\s+/g, ' ').trim()
}

// RecommendationSongRow reserves 82 of the 84 points in a grid cell.
// A single press on the artwork toggles the current song. Row double click
// starts this selection from its own recommendation source.
export function SongCard(p: {
  id: string
  track: Track
  story?: Recommendation
  play: () => void
  open?: () => void
}) {
  const area = roundedArea(metrics.control)
  const focus = signal(false)
  const current = () => song()?.key === p.track.key
  const pending = () => current() && loading()
  const highlighted = () => area.hover() || focus()
  const reason = () => line(p.story?.detail || p.story?.headline)
  const by = () => line(p.story?.curator?.name)
  const label = () => (by() ? by() + ' 推荐 · ' + reason() : reason())
  let timer: ReturnType<typeof setTimeout> | undefined
  cleanup(() => clearTimeout(timer))
  function play() {
    clearTimeout(timer)
    if (pending()) return
    if (current() && !p.open) void playPause()
    else p.play()
  }
  return (
    <View
      testID={p.id}
      class="h-[82px] p-1.5 flex-row gap-2.5 items-center overflow-hidden"
      {...area.events}
      focusable
      accessibilityLabel={p.track.title + ' ' + p.track.artist + ' ' + reason()}
      style={{ borderRadius: metrics.control, backgroundColor: highlighted() ? c().muted : 'transparent' }}
      onFocusIn={() => focus.set(true)}
      onFocusOut={() => focus.set(false)}
      onContextMenu={(e) => {
        if (area.inside(e.position)) songMenu(p.track, e.pagePosition, undefined, () => p.play())
      }}
      onPress={(e) => {
        if (e.clickCount && !area.inside(e.position)) return
        clearTimeout(timer)
        if (e.clickCount === 0 && p.open) p.open()
        else if (e.clickCount === 2 || e.clickCount === 0) {
          if (!pending()) p.play()
        } else if (p.open) timer = setTimeout(p.open, 300)
      }}
    >
      <PlaybackCover
        id={p.id}
        url={p.track.artwork || p.track.cover}
        size={54}
        active={highlighted()}
        current={current()}
        play={play}
      />
      <View class="flex-1 justify-between" style={{ height: reason() ? 54 : 40 }}>
        <View class="flex-row items-center gap-1">
          <Label
            text={line(p.track.title)}
            lineHeight={19}
            weight={600}
            color={current() ? c().accent : c().text}
          />
          {p.track.vip && <Tag text="VIP" color="#e39026" />}
          {p.track.lossless && <Tag text="SQ" color="#06B6D4" />}
        </View>
        <Label text={line(p.track.artist)} size={12} lineHeight={18} color={c().secondary} />
        {!!reason() && <Label text={label()} size={10} lineHeight={15} color={c().secondary} />}
      </View>
      <Like track={p.track} preview />
    </View>
  )
}

export function PlaybackCover(p: {
  id: string
  url: string
  size: number
  height?: number
  kind?: 'feature' | 'group'
  active: boolean
  current: boolean
  disabled?: boolean
  play: () => void
}) {
  const pending = () => p.current && loading()
  const pause = () => p.current && playing()
  const size = () => (p.kind === 'feature' ? 36 : p.kind === 'group' ? 40 : p.size)
  const glyph = () => (p.kind === 'feature' ? 16 : 18)
  const radius = () => (p.kind === 'group' ? 20 : metrics.control)
  const area = roundedArea(radius())
  return (
    <View
      testID={p.id + '-cover'}
      class="items-center justify-center"
      style={{ width: p.size, height: p.height ?? p.size }}
    >
      <Cover url={p.url} size={p.size} height={p.height} />
      {(p.active || pending()) && (
        <View
          {...area.events}
          role="button"
          accessibilityState={{ disabled: !!p.disabled || pending() }}
          testID={p.id + '-play'}
          class="absolute cursor-pointer items-center justify-center"
          accessibilityLabel={pause() ? '暂停' : '播放'}
          style={{ width: size(), height: size(), backgroundColor: '#00000066', borderRadius: radius() }}
          onPress={area.press(() => {
            if (!pending() && !p.disabled) p.play()
          })}
        >
          {pending() ? (
            <Spinner id={p.id + '-spinner'} kind="playback" diameter={glyph()} tint="#ffffff" />
          ) : (
            <Icon
              name={pause() ? 'pause' : 'play'}
              size={glyph()}
              color="#ffffff"
            />
          )}
        </View>
      )}
    </View>
  )
}
