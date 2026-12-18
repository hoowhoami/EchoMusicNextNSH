import { outsidePress } from '../ui/overlay'
import { QualityOptions } from '../ui/QualityOptions'
import { Player } from 'noxus-native'
import { View, signal, Overlay, type ViewRef } from 'nsh'
import { IconButton, Label, Cover, Range, Button, Panel, Field } from '../ui/controls'
import { metrics as m, palette as c } from '../ui/theme'
import { toggle, close, popup, go, toast } from '../state'
import {
  start,
  queue,
  clearQueue,
  remove,
  mode,
  position,
  duration,
  seek,
  song,
  playing,
  loading,
  skip,
  playPause,
  volume,
  speed,
  command,
  saveSettings,
  deadline,
  lines,
  line,
} from '../music'
import { clock, modes } from '../model'
import { Like } from '../ui/SongRow'
import { Songs, Status } from '../ui/Library'
import { Window } from 'nsh/desktop'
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
        icon={playing() ? 'player-pause' : 'player-play'}
        label={playing() ? '暂停' : '播放'}
        id="play"
        round
        size={38}
        glyph={22}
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
function Queue() {
  const onOutside = outsidePress(close)
  const filter = signal('')
  const filtered = () =>
    queue().filter((t) => (t.title + t.artist).toLowerCase().includes(filter().toLowerCase()))
  return (
    <Overlay
      onCancel={close}
      onPressOutside={onOutside}
      testID="queue-drawer"
      class="absolute right-3 top-15.5 bottom-27 w-95 p-4 gap-2.5"
      style={{ backgroundColor: c().panel, borderRadius: m.card, boxShadow: '0 8px 32px rgba(0,0,0,.18)' }}
    >
      <View class="flex-row items-center gap-2">
        <Label fill text={'播放队列  ' + queue().length} weight={600} size={17} />
        <IconButton
          label="清空队列"
          icon="trash"
          size={28}
          glyph={17}
          disabled={!queue().length}
          press={() => toggle('confirm-clear')}
        />
        <IconButton label="关闭" icon="x" size={28} glyph={17} press={close} />
      </View>
      {popup() === 'confirm-clear' ? (
        <View class="gap-3">
          <Label text="确定清空播放队列？" />
          <Button
            label="确认清空"
            press={() => {
              clearQueue()
              close()
            }}
          />
          <Button label="取消" press={() => toggle('queue')} />
        </View>
      ) : (
        <Field search placeholder="搜索队列" value={filter()} change={filter.set} submit={filter.set} />
      )}
      {filtered().length ? (
        <Songs
          items={filtered()}
          compact
          play={(t) => start(queue(), queue().indexOf(t))}
          remove={(i) => remove(queue().indexOf(filtered()[i]))}
        />
      ) : (
        <Status title={filter() ? '没有匹配的歌曲' : '暂无播放歌曲'} />
      )}
    </Overlay>
  )
}
export function Mini() {
  return (
    <View class="flex-1 px-3.5" style={{ backgroundColor: c().base }}>
      <TitleBar style={{ height: 36 }} />
      <View class="flex-row items-center gap-2.5">
        <Cover size={54} url={song()?.cover} />
        <View class="flex-1 gap-1.5">
          <Label text={song()?.title || '未在播放'} weight={600} />
          <Label text={lines()[line()]?.text || song()?.artist || ''} color={c().secondary} />
        </View>
        <Transport />
      </View>
    </View>
  )
}
export function LyricsStrip() {
  return (
    <View
      desktop={{ windowDrag: true }}
      class="flex-1 items-center justify-center p-3"
      style={{ backgroundColor: c().base }}
    >
      <Label text={lines()[line()]?.text || song()?.title || '未在播放'} size={24} weight={600} />
    </View>
  )
}
export function PlayerBar() {
  const width = signal(908)
  const side = () => Math.min(320, Math.max(120, (width() - 60) / 3.5))
  const selectedMode = () => modes[mode()]
  let qualityAnchor!: ViewRef, sleep!: ViewRef, vol!: ViewRef, rate!: ViewRef, more!: ViewRef
  return (
    <View
      testID="playerbar"
      onLayout={(e) => width.set(e.bounds.size.width)}
      class="mx-1.5 mb-1.5 flex-row items-center px-4.5 gap-3"
      style={{ height: m.player, backgroundColor: c().panel, borderRadius: m.card }}
    >
      <View class="flex-row items-center gap-3" style={{ width: side() }}>
        <View
          onPress={() => {
            if (song()) go('lyrics')
          }}
          accessibilityLabel="打开播放页"
        >
          <Cover size={56} url={song()?.cover} />
        </View>
        <View class="flex-1 gap-1">
          <View
            onPress={() => {
              if (song()) go('lyrics')
            }}
          >
            <Label text={loading() ? '正在加载…' : song()?.title || '未在播放'} size={14} weight={600} />
          </View>
          <View class="flex-row items-center gap-1">
            <Like player track={song()} />
            <Label fill text={song()?.artist || ''} size={12} color={c().secondary} />
          </View>
        </View>
      </View>
      <View class="flex-1 gap-1.5" testID="player-center">
        <View class="flex-row items-center justify-center gap-1.5">
          <IconButton
            feedback="player"
            icon="moon"
            label="定时关闭"
            selected={!!deadline()}
            anchor={(v) => (sleep = v)}
            size={36}
            press={() => toggle('timer')}
          />
          <IconButton
            feedback="player"
            icon={(['repeat', 'repeat-once', 'arrows-shuffle', 'repeat-off'] as const)[mode()]}
            label={selectedMode()}
            size={36}
            press={() => {
              mode.update((n) => (n + 1) % 4)
              saveSettings()
              toast(selectedMode())
            }}
          />
          <Transport />
          <IconButton
            feedback="player"
            icon={volume() ? 'volume' : 'volume-off'}
            label="音量"
            anchor={(v) => (vol = v)}
            size={36}
            press={() => toggle('volume')}
          />
          <IconButton
            feedback="player"
            icon="gauge"
            label="倍速"
            anchor={(v) => (rate = v)}
            size={36}
            press={() => toggle('speed')}
          />
        </View>
        <View class="flex-row items-center gap-3 w-full max-w-120 px-1 self-center">
          <Label text={clock(position())} size={10} color={c().secondary} />
          <Range
            label="播放进度"
            max={duration() || 1}
            value={position()}
            disabled={!duration()}
            set={seek}
          />
          <Label text={clock(duration())} size={10} color={c().secondary} />
        </View>
      </View>
      <View class="flex-row items-center justify-end gap-1 pr-1.5" style={{ width: side() }}>
        <IconButton
          feedback="player"
          icon="wave-sine"
          label="音质"
          id="quality"
          size={36}
          anchor={(v) => (qualityAnchor = v)}
          press={() => toggle('quality')}
        />
        <IconButton
          feedback="player"
          icon="adjustments-horizontal"
          label="音效"
          size={36}
          press={() => go('effects')}
        />
        <IconButton
          feedback="player"
          icon="typography"
          label="桌面歌词"
          size={36}
          press={() =>
            Window.open(LyricsStrip, {
              id: 'strip',
              level: 'floating',
              title: '桌面歌词',
              defaultSize: { width: 640, height: 108 },
            })
          }
        />
        <IconButton
          feedback="player"
          icon="list"
          label="播放队列"
          id="queue"
          size={36}
          press={() => toggle('queue')}
        />
        <IconButton
          feedback="player"
          icon="dots"
          label="播放栏设置"
          anchor={(v) => (more = v)}
          size={36}
          press={() => toggle('player')}
        />
      </View>
      {(popup() === 'queue' || popup() === 'confirm-clear') && <Queue />}
      {popup() === 'quality' && (
        <Panel title="播放音质" anchor={qualityAnchor} placement="top" close={close} width={266}>
          <QualityOptions />
        </Panel>
      )}
      {popup() === 'player' && (
        <Panel title="播放设置" anchor={more} placement="top" close={close} width={208}>
          <Button label="本地音乐" icon="folder-open" press={() => go('local')} />
          <Button label="音质及输出设备" press={() => go('settings')} />
        </Panel>
      )}
      {popup() === 'volume' && (
        <Panel title={'音量  ' + volume() + '%'} placement="top" anchor={vol} width={230} close={close}>
          <View class="h-5.5 flex-row">
            <Range
              label="调整音量"
              value={volume()}
              max={100}
              set={async (value) => {
                if (await command(Player.volume(value))) {
                  volume.set(value)
                  saveSettings()
                }
              }}
            />
          </View>
        </Panel>
      )}
      {popup() === 'speed' && (
        <Panel title="倍速" placement="top" anchor={rate} width={172} close={close}>
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => (
            <Button
              label={value + '×'}
              selected={speed() === value}
              small
              press={async () => {
                if (await command(Player.speed(value))) {
                  speed.set(value)
                  saveSettings()
                  close()
                }
              }}
            />
          ))}
        </Panel>
      )}
      {popup() === 'timer' && (
        <Panel title="定时暂停" placement="top" anchor={sleep} width={180} close={close}>
          {[15, 30, 45, 60, 0].map((n) => (
            <Button
              label={n ? n + ' 分钟' : '取消定时'}
              small
              press={() => {
                deadline.set(n ? Date.now() + n * 60000 : 0)
                close()
                toast(n ? n + ' 分钟后暂停' : '已取消定时')
              }}
            />
          ))}
        </Panel>
      )}
    </View>
  )
}
