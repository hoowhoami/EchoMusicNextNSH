import {Glass} from '../ui/Glass'
import { addSong } from '../playlists/add'
import { Surfaces } from '../plugins/Surfaces'
import { platform } from 'nsh'
import { taskStyle,changeTask,wallAvailable,wallStyle,changeWall } from './surfaceSettings'
import { secondaryLines, changeFloating, floatingStyle } from './coverStyle'
import { CompactLyrics } from './CompactLyrics'
import { sameKeys } from '../layout'
import { SleepPanel } from './SleepPanel'
import { arrangement, project, hiddenBadges, arrange, type Zone, type Action } from './playerLayout'
import { PlayerLayoutBoard } from './PlayerLayoutBoard'
import type { Glyph } from '../icons'
import { TrackLink } from '../ui/SongTable'
import { copySong, songMenu, shareHash, shareSong } from '../ui/songMenu'
import { EffectPopup, Accompaniment } from './Equalizer'
import { Progress, LoopPanel } from './PlaybackControls'
import { ShellPopup, MoreHeading, Soft, MenuRow } from './ShellPopup'
import { SpeedPanel, VolumePanel, QualityPanel, ModePanel } from './PlaybackOptions'
import {
  computed,
  reduceMotion,
  Image,
  View,
  signal,
  type ViewRef,
  type WheelEvent,
  Scroll,
  cleanup,
} from 'nsh'
import { IconButton, Label, Cover } from '../ui/controls'
import { appearance, metrics as m, palette as c, floatingPalette } from '../ui/theme'
import {openPlayback} from './shortcuts'
import { playbackPage, toggle, close, popup, go } from '../state'
import {
  artwork,
  like,
  likeState,
  activeQueue,
  setVolume,
  mode,
  quality,
  account,
  gains,
  loop,
  canLoop,
  song,
  playing,
  loading,
  skip,
  playPause,
  volume,
  deadline,
  lines,
  lyricOptions,
  line,
} from '../music'
import { modes } from '../model'

import { Queue } from './QueueDrawer'

import { TitleBar } from 'nsh/base'
export function Transport() {
  return (
    <View class="h-10 flex-row items-center gap-1.5">
      <IconButton
        feedback="player"
        icon="player-skip-back"
        label="上一首"
        size={36}
        disabled={!song()}
        press={() => skip(-1)}
      />
      <IconButton
        feedback="player"
        icon={playing() ? 'pause' : 'play'}
        label={playing() ? '暂停' : '播放'}
        id="play"
        round
        size={38}
        glyph={20}
        loading={loading()}
        disabled={loading() || !song()}
        press={playPause}
      />
      <IconButton
        feedback="player"
        icon="player-skip-forward"
        label="下一首"
        size={36}
        disabled={!song()}
        press={() => skip(1)}
      />
    </View>
  )
}
export function Mini() {
  return (
    <View class="flex-1 px-3.5" style={{ backgroundColor: c().base }}>
      {floatingStyle().blur && !!artwork(800) && (
        <Image
          testID="mini-cover-background"
          class="absolute inset-0"
          src={artwork(800)}
          style={{
            objectFit: 'cover',
            opacity: 0.22,
            maskImage: 'linear-gradient(180deg,#00000029,#0000000d)',
          }}
        />
      )}
      <Surfaces slot="mini.background" />
      <TitleBar style={{ height: 36 }} />
      <View class="flex-row items-center gap-2.5">
        <Cover size={54} fixed={800} url={artwork(800)} />
        <View class="flex-1 gap-1.5">
          {!(secondaryLines().translation || secondaryLines().romanization) && (
            <Label text={song()?.title || '未在播放'} weight={600} />
          )}
          <CompactLyrics mini />
        </View>
        <Transport />
      </View>
    </View>
  )
}
const definitions: Record<Action, [string, Glyph]> = {
  favorite: ['喜欢', 'heart'],
  add: ['添加到', 'text-plus'],
  comments: ['评论', 'message-circle'],
  mv: ['播放 MV', 'brand-youtube'],
  timer: ['定时关闭', 'moon'],
  mode: ['播放模式', 'repeat'],
  prev: ['上一首', 'player-skip-back'],
  play: ['播放', 'play'],
  next: ['下一首', 'player-skip-forward'],
  volume: ['音量', 'volume'],
  speed: ['倍速', 'gauge'],
  skin: ['换肤', 'shirt'],
  quality: ['音质', 'wave-sine'],
  effects: ['音效', 'adjustments-horizontal'],
  strip: ['桌面歌词', 'typography'],
  queue: ['播放队列', 'list'],
  details: ['歌曲详情', 'info-circle'],
  share: ['分享', 'share'],
  'ab-loop': ['AB 循环', 'repeat'],
  accompaniment: ['伴唱', 'microphone-2'],
  wallpaper: ['动态歌词壁纸', 'photo'],
  'taskbar-lyric': ['任务栏歌词','layout-bottombar'],
  cast: ['投放', 'cast'],
}
// EchoBadge.Floating hangs 35% of its own width past the button.
// Measure the localized label independently of the fixed action slot.
function FloatingBadge(p: { action: Action; text: string; full: boolean }) {
  const width = signal(18)
  const active = () => p.action !== 'queue' && p.text !== 'OFF'
  const accent = () => (p.full ? '#79baff' : c().accent)
  const ink = () => (p.full ? '#ffffff' : c().text)
  return (
    <View
      testID={'player-badge-' + p.action}
      onLayout={(e) => width.set(e.bounds.size.width)}
      class="absolute h-[18px] min-w-[18px] px-1 rounded items-center justify-center"
      style={{
        right: -0.35 * width(),
        top: -5,
        pointerEvents: 'none',
        borderWidth: 1,
        backgroundColor: active() ? accent() + '1f' : ink() + '0d',
        borderColor: active() ? accent() + '52' : ink() + '2e',
      }}
    >
      <Label
        text={p.text}
        lineHeight={14}
        size={10}
        weight={600}
        color={active() ? accent() : p.text === 'OFF' ? (p.full ? '#ffffffb3' : c().secondary) : ink()}
      />
    </View>
  )
}
export function PlayerBar(p: { hidden?: boolean; full?: boolean }) {
  const full = !!p.full
  const width = signal(908),
    hover = signal(false)
  const inspectSong = signal(false)
  const showLine = computed(
    () =>
      !full && lyricOptions().player && playing() && !loading() && !inspectSong() && !!lines()[line()]?.text,
  )
  const favorite = likeState(song)
  function visible(key: Action) {
    const t = song()
    switch (key) {
      case 'wallpaper':
        return wallAvailable()
      case 'taskbar-lyric':
        return platform.os === 'windows'
      case 'skin':
        return full
      case 'details':
      case 'comments':
        return !!t
      case 'share':
        return !!shareHash(t)
      case 'add':
        return !!t && !!account()
      case 'mv':
        return !!t && (!!t.videoHash || !!t.versionId || (!t.cloud && t.id > 0))
      default:
        return true
    }
  }
  function badge(key: Action) {
    if (hiddenBadges().includes(key)) return ''
    if (key === 'queue') return activeQueue().count > 99 ? '99+' : String(activeQueue().count)
    if (key === 'quality' && song())
      return (
        ({ standard: 'SD', higher: 'HQ', flac: 'SQ', hi_res: 'HR',viper_tape:'母带',viper_clear:'超清',viper_atmos:'全景' } as Record<string, string>)[quality()] ||
        ''
      )
    if (key === 'effects' && gains().some((v) => v !== 0)) return 'EQ'
    if (key === 'ab-loop') return loop().enabled ? 'ON' : 'OFF'
    if (key === 'strip') return floatingStyle().desktopEnabled ? 'ON' : 'OFF'
    if (key === 'wallpaper') return wallStyle().enabled?'ON':'OFF'
    if (key === 'taskbar-lyric') return taskStyle().enabled?'ON':'OFF'
    return ''
  }
  const projection = computed(() => project(width(), full, visible, arrangement()))
  // Keep resize geometry separate from the membership of each button strip.
  const moreKeys = computed(() => projection().more, { equals: sameKeys })
  const compact = computed(() => projection().compact)
  const edge = () => full || compact()
  const titleAction = () => !!song() && (full || !!(song()?.albumId && song()?.album))
  function titlePress() {
    const t = song()
    if (!t) return
    if (full) void copySong(t)
    else if (t.albumId && t.album)
      go({ key: 'album', title: t.album, id: String(t.albumId), artwork: t.artwork || t.cover })
  }
  let cancelTimerEdit: (() => boolean) | undefined
  let cover!: ViewRef, more!: ViewRef
  async function expand(){
    const b=await cover?.measure()
    if(!b||playbackPage())return
    close()
    playbackPage.set({...b.pagePosition,size:b.bounds.size.width})
  }
  if(!full){
    openPlayback.set(expand)
    cleanup(()=>openPlayback.set(null))
  }
  const anchors: Partial<Record<Action, ViewRef>> = {}
  let anchor: ViewRef | undefined
  function activate(key: Action, overflow = false) {
    const t = song()
    anchor = overflow ? more : anchors[key]
    if (overflow) close()
    switch (key) {
      case 'play':
        return playPause()
      case 'next':
        return skip(1)
      case 'prev':
        return skip(-1)
      case 'add':
        if (t) addSong(t)
        return
      case 'favorite':
        if (t) void like(t)
        return
      case 'details':
      case 'comments':
      case 'mv':
        if (t)
          go({
            key: key === 'comments' ? 'song-comments' : key === 'mv' ? 'mv' : 'song',
            track: t,
            title: t.title,
            id: key === 'mv' ? t.videoHash : undefined,
          })
        return
      case 'share':
        if (t) void shareSong(t)
        return
      case 'cast':
        return toggle('cast-preferences')
      case 'wallpaper':
        return changeWall({enabled:!wallStyle().enabled})
      case 'taskbar-lyric':
        return changeTask({enabled:!taskStyle().enabled})
      case 'strip':
        return changeFloating({desktopEnabled: !floatingStyle().desktopEnabled})
      case 'skin':
        return toggle('cover-settings')
      default:
        toggle(key)
    }
  }
  function label(key: Action) {
    return key === 'play' && playing()
      ? '暂停'
      : key === 'favorite' && favorite()
        ? '取消喜欢'
        : definitions[key][0]
  }
  function glyph(key: Action): Glyph {
    if (key === 'mode') return (['repeat', 'repeat-once', 'arrows-shuffle', 'repeat-off'] as const)[mode()]
    if (key === 'volume') return !volume() ? 'volume-3' : volume() < 50 ? 'volume-2' : 'volume'
    if (key === 'play' && playing()) return 'pause'
    if (key === 'favorite' && favorite()) return 'heart-filled'
    return definitions[key][1]
  }
  function disabled(key: Action) {
    if (key === 'ab-loop') return !canLoop()
    if (key === 'favorite' || key === 'quality') return !song()
    return ['play', 'prev', 'next'].includes(key) && (!song() || loading())
  }
  // Coalesce high-frequency trackpad deltas before issuing an engine command.
  let frame = 0,
    target: number | undefined
  function adjust(e: WheelEvent) {
    if (Math.abs(e.delta.y) <= Math.abs(e.delta.x)) return
    target = Math.min(
      150,
      Math.max(0, (target ?? volume()) - e.delta.y / (e.deltaMode === 'points' ? 20 : 1)),
    )
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0
        const next = target!
        void setVolume(next).finally(() => {
          if (next === target) target = undefined
        })
      })
  }
  cleanup(() => cancelAnimationFrame(frame))
  function action(key: Action, zone: Zone) {
    const icon = (
      <IconButton
        id={key === 'skin' ? '歌词设置' : key}
        inverse={full}
        feedback="player"
        icon={glyph(key)}
        label={label(key)}
        hint={
          key === 'volume'
            ? '音量 ' + Math.round(volume()) + '%' + (volume() > 100 ? ' · 软件增益' : '')
            : key === 'mode'
              ? modes[mode()]
              : key === 'queue'
                ? '播放队列 · ' + activeQueue().count
                : undefined
        }
        size={zone === 'left' ? 28 : key === 'play' ? 38 : 36}
        round={key === 'play'}
        loading={key === 'play' && loading()}
        glyph={20}
        disabled={disabled(key)}
        color={key === 'favorite' && favorite() ? '#ef4444' : undefined}
        selected={
          (key === 'wallpaper' && wallStyle().enabled) ||
          (key === 'taskbar-lyric' && taskStyle().enabled) ||
          (key === 'strip' && floatingStyle().desktopEnabled) ||
          (key === 'timer' && !!deadline()) ||
          (key === 'ab-loop' && loop().enabled) ||
          popup() === key
        }
        anchor={(v) => (anchors[key] = v)}
        press={() => activate(key)}
      />
    )
    if (key === 'volume')
      return (
        <View onWheel={adjust}>
          {icon}
          {volume() > 100 && (
            <View
              testID="boost-mark"
              class="absolute size-[5px] rounded-full"
              style={{
                pointerEvents: 'none',
                right: zone === 'left' ? 2.5 : 6.5,
                top: zone === 'left' ? 3.5 : 7.5,
                backgroundColor: '#f59e0b',
              }}
            />
          )}
        </View>
      )
    if (['queue', 'effects', 'quality', 'ab-loop', 'strip', 'wallpaper', 'taskbar-lyric'].includes(key))
      return (
        <View>
          {icon}
          {!!badge(key) && <FloatingBadge action={key} text={badge(key)} full={full} />}
        </View>
      )
    return icon
  }
  function strip(zone: Exclude<Zone, 'more'>) {
    const keys = computed(() => projection()[zone], { equals: sameKeys })
    // At a capacity boundary, only mount/unmount the actions that moved.
    function Slot(p: { name: Action }) {
      const shown = computed(() => keys().includes(p.name))
      return <>{shown() && action(p.name, zone)}</>
    }
    return (
      <View
        class="flex-row items-center"
        testID={'player-' + zone + '-actions'}
        style={{ gap: zone === 'left' ? 12 : zone === 'center' ? 6 : 4, height: zone === 'left' ? 28 : 40 }}
      >
        {arrangement()[zone].map((key) => (
          <Slot name={key} />
        ))}
      </View>
    )
  }
  // Switching between the list and its board resizes the existing surface.
  // Retain the last page while that surface fades out.
  const editing = computed<boolean>((last) =>
    popup() === 'player' ? false : popup() === 'edit-player' || !!last,
  )
  return (
    <View
      testID="playerbar"
      onLayout={(e) => width.set(e.bounds.size.width)}
      class="flex-row items-center shrink-0"
      accessibilityElementsHidden={p.hidden}
      style={{
        height: m.player,
        marginHorizontal: full ? 0 : 6,
        marginBottom: full ? 0 : 6,
        gap: compact() ? 8 : 12,
        paddingHorizontal: compact() ? 8 : full ? 16 : 18,
        paddingTop: edge() ? 16 : 0,
        backgroundColor: full
          ? 'transparent'
          : c().panel +
            Math.round((255 * appearance().player) / 100)
              .toString(16)
              .padStart(2, '0'),
        borderRadius: full ? 0 : m.card,
        opacity: p.hidden ? 0 : 1,
        pointerEvents: p.hidden ? 'none' : 'auto',
        transitionProperty: 'opacity',
        transitionDuration: reduceMotion() ? 0 : 240,
        transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
      }}
    >
      {!p.hidden&&!full&&<Glass/>}
      {!p.hidden && !full && <Surfaces slot="playerbar.background" />}
      {edge() && (
        <View testID="edge-progress" class="absolute left-0 right-0 top-0 h-4 flex-row">
          <Progress edge />
        </View>
      )}
      <View
        class="flex-row items-center"
        testID="player-left"
        style={{ width: projection().leading, gap: compact() ? 6 : 12 }}
        onContextMenu={(e) => {
          const t = song()
          if (t) songMenu(t, e.pagePosition)
        }}
      >
        {!full && (
          <View
            testID="player-cover"
            ref={(v) => (cover = v)}
            role="button"
            class="cursor-pointer"
            accessibilityLabel="打开播放页"
            onPress={expand}
          >
            <Cover size={projection().size} fixed={800} url={artwork(800)} />
          </View>
        )}
        <View class="flex-1 pt-1 min-w-0 overflow-hidden" style={{ height: full ? 60 : 64 }}>
          <View
            class="flex-row items-center gap-1 overflow-hidden"
            style={{ height: full ? 20 : 24 }}
            onMouseEnter={() => inspectSong.set(true)}
            onMouseLeave={() => inspectSong.set(false)}
            onFocusIn={() => inspectSong.set(true)}
            onFocusOut={() => inspectSong.set(false)}
          >
            {showLine() && <Label text={lines()[line()]?.text ?? ''} size={14} weight={600} fill />}
            <View
              class="flex-row flex-1 items-center gap-1"
              style={{ display: showLine() ? 'none' : 'flex' }}
            >
              <View
                class="shrink min-w-0"
                classList={{ 'cursor-pointer': titleAction() }}
                testID="player-song-title"
                onMouseEnter={() => hover.set(true)}
                onMouseLeave={() => hover.set(false)}
                onPress={titleAction() ? titlePress : undefined}
              >
                <Label
                  text={song()?.title || '未在播放'}
                  size={14}
                  weight={700}
                  color={
                    hover() && titleAction() ? (full ? '#79baff' : c().accent) : full ? '#ffffff' : c().text
                  }
                />
              </View>
              {!!song() && (
                <>
                  <Label text="-" size={14} color={full ? '#ffffffb3' : c().secondary} />
                  <View style={{ maxWidth: '52%' }}>
                    <TrackLink inverse={full} track={song()!} artist />
                  </View>
                </>
              )}
            </View>
          </View>
          <View style={{ marginTop: full ? 4 : 6 }}>{strip('left')}</View>
        </View>
      </View>
      <View class="flex-1 gap-1.5 items-center min-w-0" testID="player-center">
        {strip('center')}
        {!edge() && (
          <View class="flex-row items-center w-full max-w-120 px-1">
            <Progress />
          </View>
        )}
      </View>
      <View
        testID="player-right"
        class="flex-row items-center justify-end gap-1 pr-1.5"
        style={{ width: projection().trailing }}
      >
        {strip('right')}
        <IconButton
          feedback="player"
          inverse={full}
          icon="dots"
          label="更多"
          id="播放栏设置"
          anchor={(v) => (more = v)}
          size={36}
          press={() => toggle('player')}
        />
      </View>
      {popup() === 'queue' && <Queue />}
      <ShellPopup
        id="effect-popup"
        open={popup() === 'effects'}
        anchor={() => anchor}
        width={540}
        limit={460}
        inset={{ height: 460 }}
        body={() => <EffectPopup />}
      />
      <ShellPopup
        id="accompaniment-popup"
        open={popup() === 'accompaniment'}
        anchor={() => anchor}
        width={320}
        inset={{ padding: 20 }}
        body={() => <Accompaniment />}
      />
      <ShellPopup
        id={editing() ? 'player-layout' : 'playerbar-more'}
        open={popup() === 'player' || popup() === 'edit-player'}
        anchor={() => more}
        width={editing() ? 860 : 280}
        limit={editing() ? 620 : 520}
        body={() =>
          editing() ? (
            <>
              <MoreHeading
                text="编辑布局"
                before={
                  <IconButton
                    id="player-layout-back"
                    label="返回更多功能"
                    icon="chevron-left"
                    glyph={18}
                    size={28}
                    press={() => toggle('player')}
                  />
                }
                after={<Soft label="恢复默认" press={() => arrange()} />}
              />
              <View class="px-2 mb-1.5">
                <Label
                  text="拖动按钮调整位置，上方复选框控制徽标显示。"
                  color={floatingPalette().secondary}
                  size={12}
                />
              </View>
              <PlayerLayoutBoard visible={visible} label={label} glyph={glyph} disabled={disabled} />
            </>
          ) : (
            <>
              <MoreHeading
                text="更多功能"
                after={
                  <IconButton
                    id="edit-player-layout"
                    label="编辑播放栏布局"
                    icon="layout-bottombar"
                    size={28}
                    glyph={16}
                    press={() => toggle('edit-player')}
                  />
                }
              />
              <Scroll style={{ maxHeight: 459 }}>
                <View class="gap-[3px]">
                  {moreKeys().map((key) => (
                    <MenuRow
                      id={'more-' + key}
                      title={label(key)}
                      badge={badge(key)}
                      glyph={glyph(key)}
                      disabled={disabled(key)}
                      press={() => activate(key, true)}
                    />
                  ))}
                  {!moreKeys().length && (
                    <Label text="暂无收纳功能" center size={12} weight={600} color={c().secondary} />
                  )}
                </View>
              </Scroll>
            </>
          )
        }
      />
      <ShellPopup
        id="quality-popup"
        open={popup() === 'quality'}
        anchor={() => anchor}
        width={208}
        inset={{ padding: 6 }}
        body={() => <QualityPanel />}
      />
      <ShellPopup
        id="mode-popup"
        open={popup() === 'mode'}
        anchor={() => anchor}
        width={184}
        inset={{ padding: 6 }}
        body={() => <ModePanel />}
      />
      <ShellPopup
        id="volume-popup"
        open={popup() === 'volume'}
        anchor={() => anchor}
        width={320}
        inset={{ padding: 20 }}
        body={() => <VolumePanel />}
      />
      <ShellPopup
        id="ab-popup"
        open={popup() === 'ab-loop' && canLoop()}
        anchor={() => anchor}
        width={372}
        inset={{ padding: 20 }}
        body={() => <LoopPanel />}
      />
      <ShellPopup
        id="speed-popup"
        open={popup() === 'speed'}
        anchor={() => anchor}
        width={360}
        inset={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 }}
        body={() => <SpeedPanel />}
      />
      <ShellPopup
        id="timer-popup"
        onCancel={() => {
          if (!cancelTimerEdit?.()) close()
        }}
        open={popup() === 'timer'}
        anchor={() => anchor}
        width={596}
        limit={650}
        inset={{ padding: 20 }}
        body={() => <SleepPanel registerCancel={(cancel) => (cancelTimerEdit = cancel)} />}
      />
    </View>
  )
}
