import { OptionPicker } from '../ui/OptionPicker'
import { hitArea, rounded } from '../ui/hit'
import { computed, View, signal, type Signal } from 'nsh'
import { Carousel } from '../ui/Carousel'
import type { Track } from '../model'
import { activeQueue, playPause, song } from '../music'
import { go } from '../state'
import { Button, Cover, Label } from '../ui/controls'
import { Like } from '../ui/SongRow'
import { songMenu } from '../ui/songMenu'
import { PlaybackCover } from '../ui/SongCard'
import { palette as c, metrics, mix, dark } from '../ui/theme'
import { emptyTrack } from '../ui/trackSource'
import { playPreview, type Preview, type Slide } from './preview'
import type { Group, StyleGroup } from './feed'

export function StyleFilter(p: {
  groupIndex: Signal<number>
  groups: StyleGroup[]
  selected: string[]
  change: (ids: string[]) => void
}) {
  const summary = () =>
    p.groups
      .flatMap((g) => g.child.filter((t) => p.selected.includes(t.id)).map((t) => t.name))
      .join(' / ') || '默认推荐'
  return (
    <OptionPicker
      groupIndex={p.groupIndex}
      small
      multiple
      id="style-filters"
      dialogId="style-options"
      prefix="style-tag-"
      title="推荐偏好"
      label={'筛选：' + summary()}
      value={p.selected}
      choices={p.groups.map((g) => ({
        heading: g.name,
        items: g.child.map((t) => ({ id: t.id, label: t.name })),
      }))}
      change={p.change}
    />
  )
}

export function geometry(width: number, vip: boolean) {
  const columns = Math.max(1, Math.floor((width + 12) / 332))
  const item = vip ? Math.min(206, Math.floor(width * 0.48)) : Math.max(0, (width + 12) / columns - 12)
  const sleeve = Math.ceil(item * 1.34)
  return { item, sleeve, height: vip ? sleeve + 8 + 37 : 240 }
}

// Keep the text active, while cutting the transparent corners out of
// the sleeve or artwork itself (EchoRoundedHitMask.includeSurroundings).
function mediaHover(width: () => number, height: () => number, radius = 6) {
  const focus = signal(false)
  const area = hitArea((pt) => pt.x >= width() || pt.y >= height() || rounded(pt, width(), height(), radius))
  return {
    active: () => focus() || area.hover(),
    inside: area.inside,
    events: {
      ...area.events,
      focusable: true,
      onFocusIn: () => focus.set(true),
      onFocusOut: () => focus.set(false),
    },
  }
}

function Feature(p: {
  name: string
  feed: Preview
  slide?: Slide
  index: number
  vip: boolean
  width: number
  sleeve: number
}) {
  const t = () => p.slide?.track ?? emptyTrack
  const story = () => p.slide?.story
  const reason = () => story()?.detail || story()?.headline || ''
  const author = () => story()?.curator?.name || ''
  const width = () =>
    p.vip ? Math.max(0, Math.min(p.width - 40, p.sleeve - 100)) : Math.min(190, p.width * 0.42)
  const height = () => (p.vip ? width() : Math.min(240, (width() * 4) / 3))
  const area = mediaHover(
    () => (p.vip ? p.width : width()),
    () => (p.vip ? p.sleeve : height()),
    p.vip ? 10 : 6,
  )
  const current = () => song()?.key === t().key
  const play = () => (current() ? void playPause() : void playPreview(p.feed, p.name, p.index, t()))
  const art = () => (
    <View class={p.vip ? 'self-center' : 'self-start'}>
      {p.vip && (
        <View
          class="absolute left-[7px] top-[5px] rounded-sm"
          style={{
            width: width(),
            height: Math.max(0, width() - 10),
            backgroundColor: c().accent + (dark() ? '24' : '14'),
          }}
        />
      )}
      <PlaybackCover
        id={'feature-' + p.name + '-' + p.index}
        size={width()}
        height={height()}
        kind="feature"
        active={area.active()}
        current={current()}
        url={story()?.artwork_url || t().artwork || t().cover}
        play={play}
      />
    </View>
  )
  const heading = () => (
    <View style={{ gap: p.vip ? 4 : 7 }}>
      <View class="flex-row gap-1 items-center">
        <Label text={t().title} size={p.vip ? 14 : 17} weight={p.vip ? 500 : 600} fill />
        <Like track={t()} preview />
      </View>
      <Label text={t().artist} size={12} color={c().secondary} />
    </View>
  )
  return (
    <View
      testID={'feature-' + p.index}
      {...area.events}
      style={{ width: p.width }}
      class="h-full"
      onContextMenu={(e) => {
        if (area.inside(e.position)) songMenu(t(), e.pagePosition, undefined, play)
      }}
    >
      {p.vip ? (
        <View class="gap-2">
          <View
            class="p-4 gap-1"
            style={{
              height: p.sleeve,
              backgroundColor: mix(
                mix(c().base, c().text, dark() ? 0.06 : 0.045),
                c().accent,
                dark() ? 0.12 : 0.07,
              ),
              borderRadius: metrics.card,
            }}
          >
            {heading()}
            <View class="flex-1 justify-center">{art()}</View>
          </View>
          <View class="gap-1 h-[37px]">
            <Label text={reason().replace(/\s+/g, ' ')} size={12} lineHeight={18} />
            <Label
              lineHeight={15}
              text={author() ? author() + ' 推荐' : ''}
              size={10}
              color={c().secondary}
            />
          </View>
        </View>
      ) : (
        <View class="flex-row gap-4 items-start">
          {art()}
          <View class="flex-1 gap-[7px] h-full">
            {heading()}
            {!!reason() && (
              <>
                <View class="flex-1" />
                <Label text={reason()} lines={4} color={c().secondary} />
              </>
            )}
            <View class="flex-1" />
            {!!author() && (
              <View class="flex-row gap-1.5 items-center">
                <Cover size={20} round url={story()?.curator?.avatar_url} />
                <Label text={author()} size={10} color={c().secondary} />
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  )
}

export function groupTracks(songs: Track[], group: Group) {
  return songs.slice(group.start_index, group.start_index + group.song_count)
}
export function canOpenGroup(key: string, group: Group) {
  return group.song_count > 0 && (key !== '3103' || (group.id != null && String(group.id).length > 0))
}
export function openGroup(key: string, group: Group) {
  if (!canOpenGroup(key, group)) return
  if (key === 'new') return go('new')
  go({
    key,
    id: group.id == null ? group.title : String(group.id),
    title: group.title,
    subtitle: group.description,
    artwork: group.cover_url,
  })
}
const emptyGroup: Group = { title: '', description: '', start_index: 0, song_count: 0 }
function ThemeGroup(p: { name: string; feed: Preview; slide?: Slide; index: number; width: number }) {
  const group = () => p.slide?.group ?? emptyGroup
  const items = () => p.slide?.preview ?? []
  const play = (i?: number) =>
    playPreview(p.feed, p.name, i, i === undefined ? undefined : items()[i], group())
  const color = () => (/^#[a-f0-9]{6}$/i.test(group().color || '') ? group().color : c().accent)
  const width = () => Math.min(180, p.width * 0.36)
  const height = signal(210)
  const area = mediaHover(width, height)
  const current = () =>
    activeQueue().source.key === p.name + '/' + String(group().id ?? group().title) &&
    activeQueue().source.title === group().title
  return (
    <View
      {...area.events}
      class="h-full flex-row gap-[18px] items-start"
      style={{ width: p.width }}
      testID={'group-' + p.index}
    >
      <PlaybackCover
        id={'group-' + p.index}
        url={group().cover_url || items()[0]?.artwork || items()[0]?.cover || ''}
        size={width()}
        height={height()}
        kind="group"
        active={area.active()}
        disabled={!canOpenGroup(p.name, group())}
        current={current()}
        play={() => (current() ? void playPause() : void play())}
      />
      <View class="flex-1 gap-[9px]" onLayout={(e) => height.set(Math.min(240, e.bounds.size.height))}>
        <View class="flex-row gap-2 items-center">
          <Label text={group().title} size={21} lineHeight={31} weight={600} color={color()} fill />
          {p.feed.groups > 1 && (
            <Button
              small
              plain
              after
              trailing
              id={'group-more-' + p.index}
              disabled={!canOpenGroup(p.name, group())}
              label="更多"
              icon="chevron-right"
              press={() => openGroup(p.name, group())}
            />
          )}
        </View>
        {!!group().description && (
          <Label text={group().description} size={13} lines={2} color={c().secondary} />
        )}
        {items().map((track, i) => (
          <View
            testID={'group-' + p.index + '-track-' + i}
            role="button"
            class="gap-px cursor-pointer"
            onContextMenu={(e) => songMenu(track, e.pagePosition)}
            onPress={() => {
              if (canOpenGroup(p.name, group())) void play(i)
            }}
          >
            <Label text={track.title} size={14} weight={500} />
            <Label text={track.artist} size={11} color={c().secondary} />
          </View>
        ))}
      </View>
    </View>
  )
}

export function RecommendationCarousel(p: {
  name: string
  feed: Preview
  width: number
  hovered: boolean
  positions: Map<string, number>
}) {
  const vip = p.name === '3006'
  const group = () => p.feed.groups > 0
  const size = computed(() => geometry(p.width, vip))
  const count = () => p.feed.slides.length
  const width = () => (group() && count() === 1 ? p.width : size().item)
  return (
    <Carousel
      name={p.name}
      source={p.feed.slides}
      width={p.width}
      item={width()}
      gap={12}
      height={size().height}
      positions={p.positions}
      hovered={p.hovered}
      render={(index, slide) =>
        group() ? (
          <ThemeGroup feed={p.feed} name={p.name} index={index()} slide={slide()} width={width()} />
        ) : (
          <Feature
            name={p.name}
            feed={p.feed}
            index={index()}
            slide={slide()}
            width={width()}
            vip={vip}
            sleeve={size().sleeve}
          />
        )
      }
    />
  )
}
