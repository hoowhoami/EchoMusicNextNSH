import {
  cleanup,
  untracked,
  computed,
  createAnimatedValue,
  effect,
  reduceMotion,
  resource,
  signal,
  View,
} from 'nsh'
import { Music } from 'noxus-native'
import { Spinner } from '../ui/Spinner'
import {
  modes,
  ranges,
  poolLabels,
  station,
  previewStation,
  selection,
  stationTitle,
  rememberStation,
} from './station'
import { FmPageBody } from './FmPageBody'
import { activeQueue, loading, playContext, playing, playPause, dislikeFm, song, account } from '../music'
import { go, revision } from '../state'
import { Button, Cover, Icon, IconButton, Label, Hint } from '../ui/controls'
import { Tabs } from '../ui/Surface'
import { roundedArea } from '../ui/hit'
import { palette as c, mix } from '../ui/theme'
import { songMenu } from '../ui/songMenu'
import type { Track } from '../model'

export type FmSource = typeof Music.fmPreview
function Vinyl(p: { track?: Track; index: number; spin: boolean; active: boolean; play: () => void }) {
  const area = roundedArea(88)
  const angle = createAnimatedValue(0)
  const arrive = createAnimatedValue(1)
  const shift = createAnimatedValue(0)
  const scale = createAnimatedValue(1)
  let spinning = false
  effect(() => {
    const enabled = p.active && !reduceMotion()
    const run = enabled && p.spin
    let cancelled = false
    if (run && !spinning)
      void angle.keyframes([0, 360], { duration: 3000, easing: 'linear', iterations: 'infinite' })
    else if (!enabled) angle.set(0)
    else if (spinning)
      void angle.stop().then(({ value }) => {
        if (!cancelled)
          void angle.timing(value >= 180 ? 360 : 0, { duration: 420, easing: [0.33, 1, 0.68, 1] })
      })
    spinning = run
    return () => {
      cancelled = true
    }
  })
  let previous: string | undefined
  effect(() => {
    const key = p.track?.key
    if (previous && key && key !== previous && p.active && !reduceMotion()) {
      arrive.set(0)
      shift.set(40)
      scale.set(0.82)
      for (const v of [arrive, scale, shift])
        void v.timing(v === shift ? 0 : 1, { duration: 480, easing: [0.42, 0, 0.58, 1] })
    }
    previous = key
  })
  return (
    <View
      {...area.events}
      testID={'fm-disc-' + p.index}
      role="button"
      accessibilityLabel={p.track?.title}
      class="w-44 h-44"
      focusable={!!p.track}
      tooltip={p.track ? <Hint label={p.track.title + ' - ' + p.track.artist} /> : undefined}
      onPress={area.press(p.play)}
      onContextMenu={(e) => {
        if (p.track && area.inside(e.position)) songMenu(p.track, e.pagePosition, undefined, p.play)
      }}
    >
      <View class="flex-1" style={{ opacity: arrive, transform: [{ translateX: shift }, { scale }] }}>
        <View
          class="flex-1 rounded-full p-[7px]"
          style={{
            backgroundColor: '#15191e',
            boxShadow: '0 8px 18px #050c142e',
            backgroundImage:
              'linear-gradient(135deg, ' +
              mix(c().base, '#000000', 0.42) +
              ', ' +
              mix(c().base, '#000000', 0.68) +
              ' 54%, ' +
              mix(c().base, '#000000', 0.5) +
              ')',
            transform: [{ translateY: area.hover() ? -2 : 0 }],
            transitionProperty: 'transform',
            transitionDuration: reduceMotion() ? 0 : 180,
          }}
        >
          <View style={{ transform: [{ rotate: angle }] }}>
            <Cover size={162} round active={p.active} url={p.track?.artwork || p.track?.cover} />
          </View>
        </View>
      </View>
    </View>
  )
}
export function PersonalFm(p: { width: number; active: boolean; detail?: boolean; source?: FmSource }) {
  const choice = signal({ ...untracked(selection), change: false, reset: false })
  let alive = true,
    serial = 0
  cleanup(() => {
    alive = false
  })
  const title = () => stationTitle(display().mode)
  const narrow = () => p.width < 460
  const poster = () => Math.min(248, Math.max(0, p.width - 88))
  const count = () => 1 + Math.max(0, Math.min(3, Math.floor((p.width - poster() - 88) / 204)))
  const user = computed(() => account()?.id ?? '')
  const saved = () => (station()?.user === user() ? station() : null)
  const preview = resource(
    () => ({ ...choice(), version: revision(), owner: user() }),
    async ({ mode, pool, change, reset, version, owner }, { signal: abort }) => {
      const request = ++serial
      const previous = untracked(saved)
      if (
        !reset &&
        previous &&
        previous.revision === version &&
        previous.mode === mode &&
        previous.pool === pool
      )
        return previous
      const playingBefore = untracked(song)
      const raw = p.source ? await p.source(mode, pool, change) : await Music.fmPreview(mode, pool, change)
      const result = previewStation(raw, { mode, pool }, owner, version)
      if (alive && !abort.aborted && request === serial && user() === owner && revision() === version) {
        rememberStation(result)
        if (reset && playingBefore && song() === playingBefore && activeQueue().source.key === 'fm')
          void playContext(result.tracks, 0, { key: 'fm', title: stationTitle(mode) })
      }
      return result
    },
  )
  const display = () => (preview.error() ? (saved() ?? choice()) : choice())
  const tracks = () => saved()?.tracks ?? []
  function choose(mode: number, pool: number, change: boolean, force = false) {
    if (busy() || (!force && display().mode === mode && display().pool === pool)) return
    choice.set({ mode, pool, change, reset: true })
  }
  // Keep the slots mounted on refresh. Only changes in the number of
  // visible records should recreate the row and its native animations.
  const slots = computed(() => Math.min(count(), tracks().length || 3))
  const currentIndex = computed(() =>
    activeQueue().source.key === 'fm' ? tracks().findIndex((t) => t.key === song()?.key) : -1,
  )
  const current = () => tracks()[Math.max(0, currentIndex())]
  const busy = () => preview.loading() || (currentIndex() >= 0 && loading())
  const live = () => currentIndex() >= 0 && playing()
  function play(track?: Track) {
    if (!track || busy()) return
    const i = tracks().indexOf(track)
    if (i === currentIndex()) void playPause()
    else if (i >= 0) void playContext(tracks(), i, { key: 'fm', title: title() })
  }
  const pool = (pinned = false) => (
    <View
      style={{
        width: p.detail
          ? Math.min(280, pinned ? p.width / 2 : Math.max(0, p.width - 170))
          : Math.min(240, p.width),
      }}
    >
      <Tabs
        compact={!p.detail || pinned}
        id="fm-pool"
        radio="私人 FM 歌曲范围"
        labels={ranges}
        selected={display().pool}
        disabled={busy()}
        choose={(pool) => choose(display().mode, pool, true)}
      />
    </View>
  )
  const button = roundedArea(26)
  const hero = () => (
    <View class="h-64 justify-center" testID="fm-hero">
      <View class="absolute top-10 flex-row gap-7" style={{ left: poster() - 88 }}>
        {Array.from({ length: slots() }, (_, i) => {
          const track = () => tracks()[(Math.max(0, currentIndex()) + i) % tracks().length]
          return (
            <Vinyl
              index={i}
              active={p.active}
              track={track()}
              spin={i === 0 && live()}
              play={() => play(track())}
            />
          )
        })}
      </View>
      <View
        testID="fm-poster"
        class="h-[248px] p-4 overflow-hidden"
        style={{
          width: poster(),
          borderRadius: 10,
          backgroundColor: '#0b1620',
          backgroundImage:
            'radial-gradient(circle at 16% 18%, ' +
            c().accent +
            '47, ' +
            c().accent +
            '00 30%), linear-gradient(160deg, ' +
            mix('#0b1620', c().accent, 0.3) +
            ', ' +
            mix('#0b1620', c().accent, 0.4) +
            ' 56%, #0b1620)',
        }}
      >
        <View
          class="absolute inset-0"
          style={{ borderWidth: 1, borderColor: '#ffffff14', borderRadius: 10, pointerEvents: 'none' }}
        />
        <Tabs
          media
          labels={modes}
          id="fm-mode"
          radio="私人 FM 模式"
          selected={display().mode}
          disabled={busy()}
          choose={(mode) => choose(mode, display().pool, false)}
        />
        <View class="flex-1" />
        <View class="mt-3">
          <Label text={title()} size={28} lineHeight={28} weight={800} spacing={-1.12} color="#ffffff" />
        </View>
        <View class="flex-1" />
        <View class="mt-2.5">
          <Label
            text={
              current()
                ? current().title + ' · ' + current().artist
                : ['猜你喜欢', '小众推荐', '速览推荐', '电台推荐'][display().mode] +
                  ' · ' +
                  ['根据口味', '根据风格', '探索'][display().pool]
            }
            size={14}
            weight={600}
            color="#ffffffcc"
          />
        </View>
        <View class="flex-1" />
        <View class="mt-[18px] flex-row gap-2.5 items-center">
          <View class="flex-1 flex-row gap-1.5 items-center overflow-hidden">
            {[11, 17, 8, 19, 13, 18, 9, 14, 8, 15].map((h) => (
              <View class="w-[3px] rounded-full" style={{ height: h, backgroundColor: '#ffffff66' }} />
            ))}
          </View>
          <IconButton
            id="fm-dislike"
            size={34}
            glyph={24}
            disabled={busy() || !current()}
            icon="heart-off"
            feedback="plain"
            color="#ffffffdb"
            hoverColor="#ffffff"
            label="不喜欢"
            press={() =>
              currentIndex() < 0 ? choose(display().mode, display().pool, false, true) : dislikeFm()
            }
          />
          <View
            {...button.events}
            role="button"
            testID="fm-play"
            accessibilityLabel={live() ? '暂停私人 FM' : '播放私人 FM'}
            focusable={!busy()}
            class="w-[52px] h-[52px] rounded-full justify-center items-center cursor-pointer"
            onPress={button.press(() => play(current()))}
            style={{ backgroundColor: c().accent }}
            hoverStyle={{ backgroundColor: mix(c().accent, c().text, 0.12) }}
          >
            {busy() ? (
              <Spinner id="fm-spinner" diameter={18} tint="#ffffff" />
            ) : (
              <Icon name={live() ? 'pause' : 'play'} size={18} color="#ffffff" />
            )}
          </View>
        </View>
      </View>
    </View>
  )
  const error = () => String(preview.error() ?? '').replace(/^Error: /, '')
  if (p.detail)
    return (
      <FmPageBody
        active={p.active}
        title={title()}
        range={poolLabels[display().pool]}
        current={current()}
        info={saved()?.info.get(current()?.key ?? '')}
        pool={pool}
        hero={hero}
        error={error()}
        retry={() => preview.refetch()}
      />
    )
  return (
    <>
      <View class="gap-2" testID="card-header-fm">
        <View class="flex-row items-center gap-3">
          <Label text="私人 FM" size={15} weight={600} />
          {!narrow() && pool()}
          <View class="flex-1" />
          <Button
            id="card-more-fm"
            small
            plain
            label="更多"
            icon="chevron-right"
            after
            press={() => go('fm')}
          />
        </View>
        {narrow() && pool()}
      </View>
      {!!error() && (
        <View class="flex-row items-center gap-2">
          <Label fill text={error()} color={c().secondary} />
          <Button label="重试" id="fm-retry" press={() => preview.refetch()} />
        </View>
      )}
      {(!error() || !!current()) && hero()}
    </>
  )
}
