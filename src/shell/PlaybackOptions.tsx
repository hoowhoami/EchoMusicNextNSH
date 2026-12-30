import {availableLevels} from './quality'
import {engine} from './enginePreferences'
import { signal, View, Scroll, windowSize, cleanup } from 'nsh'
import { Player } from 'noxus-native'
import {
  command,
  volume,
  setVolume,
  outputGain,
  unmuted,
  speed,
  saveSettings,
  loading,
  song,
  quality,
  mode,
  cycleMode,
} from '../music'
import { close, toast } from '../state'
import { modes } from '../model'
import { IconButton, Label, Range, Icon } from '../ui/controls'
import { floatingPalette as c, gainColor } from '../ui/theme'
import { PopupTag } from './PopupControls'
import { Soft } from './ShellPopup'

// Keep the drag readout synchronous, and coalesce native writes within a frame.
function liveRange(commit: (value: number) => Promise<void>) {
  const preview = signal<number | null>(null)
  let frame = 0
  let writing = false,
    pending: number | undefined
  async function flush() {
    frame = 0
    if (writing) return
    writing = true
    while (pending !== undefined) {
      const value = pending
      pending = undefined
      await commit(value)
    }
    writing = false
    preview.set(null)
  }
  function update(value: number) {
    preview.set(value)
    pending = value
    if (!frame && !writing) frame = requestAnimationFrame(flush)
  }
  cleanup(() => {
    if (frame) {
      cancelAnimationFrame(frame)
      void flush()
    }
  })
  return { preview, update }
}
export function VolumePanel() {
  const info = signal(false),
    hover = signal(false)
  const control = liveRange(setVolume)
  const percent = () => Math.round(control.preview() ?? volume())
  const boosted = () => percent() > 100
  const gain = () => outputGain().toFixed(1)
  const status = () =>
    boosted() ? '增益可能影响音质' : outputGain() ? '输出增益补偿 +' + gain() + ' dB' : '标准音量'
  const detail = () => {
    if (!boosted()) return outputGain() ? '音量参考点 100%' : '原始增益参考 100%'
    const db = (20 * Math.log10(percent() / 100)).toFixed(1)
    return outputGain() ? '音量 +' + db + ' dB · 补偿 +' + gain() + ' dB' : '当前额外增益 +' + db + ' dB'
  }
  return (
    <View testID="volume-panel">
      <View class="flex-row items-center gap-1.5 h-[34px]">
        <View class="min-w-[26px]">
          <Label id="volume-heading" text="音量" weight={600} size={13} />
        </View>
        <IconButton
          id="volume-mute"
          feedback="plain"
          size={28}
          glyph={16}
          icon={percent() ? 'volume-2' : 'volume-off'}
          label={percent() ? '静音' : '取消静音'}
          press={() => control.update(percent() ? 0 : unmuted())}
        />
        <View class="flex-1" />
        <View class="flex-row items-baseline gap-[3px]" testID="volume-value">
          <Label text={String(percent())} lineHeight={34} size={26} />
          <Label text="%" size={11} lineHeight={17} color={c().secondary} />
        </View>
      </View>
      <View class="mt-3.5 h-6 flex-row items-center">
        <Range
          level
          label="调整音量"
          max={150}
          value={percent()}
          preview={control.update}
          set={control.update}
        />
      </View>
      <View class="h-6 flex-row px-1.5 justify-between">
        <Label text="0" size={11} color={c().secondary} />
        <View
          testID="volume-reference"
          role="button"
          focusable
          accessibilityLabel="设为 100% 音量"
          class="absolute h-[22px] w-[38px] justify-center cursor-pointer"
          style={{ left: '66.66667%', marginLeft: -21 }}
          onMouseEnter={() => hover.set(true)}
          onMouseLeave={() => hover.set(false)}
          onFocusIn={() => hover.set(true)}
          onFocusOut={() => hover.set(false)}
          onPress={() => control.update(100)}
        >
          <Label center text="100" size={11} color={hover() ? c().accent : c().secondary} />
        </View>
        <Label text="150" size={11} color={c().secondary} />
      </View>
      <View class="mt-1 h-px" style={{ backgroundColor: c().outline }} />
      <View testID="volume-status" class="h-[38px] flex-row items-center gap-1.5">
        <View
          class="size-1 rounded-full"
          style={{ backgroundColor: boosted() ? gainColor() : c().secondary }}
        />
        <Label text={status()} size={11} color={c().secondary} fill />
        {boosted() && (
          <View
            role="button"
            class="px-1 h-7 justify-center cursor-pointer"
            accessibilityLabel="将音量调回 100%"
            focusable
            onPress={() => control.update(100)}
          >
            <Label text="调回 100%" size={11} weight={600} color={c().accent} />
          </View>
        )}
        <IconButton
          size={28}
          glyph={14}
          id="volume-info"
          icon="info-circle"
          label={info() ? '收起音量说明' : '音量与软件增益说明'}
          press={() => info.update((v) => !v)}
        />
      </View>
      {info() && (
        <View class="gap-2.5">
          <View class="h-px" style={{ backgroundColor: c().outline }} />
          <Label
            size={11}
            lineHeight={18}
            lines={0}
            color={c().secondary}
            text={
              outputGain()
                ? '输出增益补偿会与音量叠加。调回 100% 仍保留补偿，可在「播放体验」中调低。'
                : '100% 为原始增益。更高音量通过软件放大，可能影响音质；出现破音时请调低。'
            }
          />
          <Label size={11} lineHeight={18} color={c().secondary} text={detail()} />
        </View>
      )}
    </View>
  )
}
export function SpeedPanel() {
  const hover = signal(false)
  const control = liveRange(async (value) => {
    if (await command(Player.speed(value))) {
      speed.set(value)
      saveSettings()
    }
  })
  const rate = () => control.preview() ?? speed()
  const presets = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]
  // Qt GridLayout distributes the 292 pt left after six gaps according to
  // each preset label's natural width. Keep that distribution on resize.
  const columns = [41, 48, 38, 46, 38, 40, 41]
  function row(values: number[], pad = 0) {
    return (
      <View class="flex-row gap-1.5">
        {values.map((n) => (
          <View class="min-w-0" style={{ flex: values.length === 7 ? columns[presets.indexOf(n)] : 1 }}>
            <Soft
              id={'speed-preset-' + n}
              small
              label={(Number.isInteger(n) ? n.toFixed(1) : n) + 'x'}
              selected={Math.abs(rate() - n) < 0.01}
              press={() => control.update(n)}
            />
          </View>
        ))}
        {!!pad && <View class="flex-1" />}
      </View>
    )
  }
  return (
    <View class="gap-3">
      <View class="h-[22px] flex-row items-center gap-[5px]">
        <Label text="倍速播放" size={11} weight={700} color={c().secondary} fill />
        <View
          testID="speed-reset"
          role="button"
          focusable
          accessibilityLabel="重置播放倍速"
          class="w-11 h-[22px] justify-center cursor-pointer"
          onMouseEnter={() => hover.set(true)}
          onMouseLeave={() => hover.set(false)}
          onFocusIn={() => hover.set(true)}
          onFocusOut={() => hover.set(false)}
          onPress={() => control.update(1)}
        >
          <Label
            text={hover() ? '重置' : rate().toFixed(2) + 'x'}
            center
            size={11}
            weight={600}
            color={hover() ? c().accent : c().secondary}
          />
        </View>
      </View>
      <View testID="speed-slider-row" class="h-6 flex-row gap-2 items-center">
        <Label text="0.1" size={10} weight={600} color={c().secondary} />
        <Range
          label="播放倍速"
          min={0.1}
          max={5}
          step={0.1}
          value={rate()}
          preview={control.update}
          set={control.update}
        />
        <Label text="5x" size={10} weight={600} color={c().secondary} />
      </View>
      {windowSize().width < 364 ? (
        <View class="gap-1.5">
          {row(presets.slice(0, 4))}
          {row(presets.slice(4), 1)}
        </View>
      ) : (
        row(presets)
      )}
    </View>
  )
}
export const modeIcons = ['repeat', 'repeat-once', 'arrows-shuffle', 'repeat-off'] as const
export function ModePanel() {
  return (
    <View class="gap-0.5">
      {[3, 0, 2, 1].map((i) => (
        <View
          testID={'mode-' + i}
          class="h-9 flex-row gap-2.5 items-center rounded-md px-2.5 cursor-pointer"
          role="button"
          accessibilityLabel={modes[i]}
          accessibilityState={{ selected: i === mode() }}
          focusable
          style={{ backgroundColor: i === mode() ? c().muted : 'transparent' }}
          hoverStyle={{ backgroundColor: i === mode() ? c().muted : c().hover }}
          onPress={() => {
            cycleMode(i)
            close()
          }}
        >
          <Icon
            id={'mode-icon-' + i}
            size={20}
            name={modeIcons[i]}
            color={i === mode() ? c().accent : c().icon}
          />
          <Label
            id={'mode-label-' + i}
            fill
            size={12}
            lineHeight={18}
            text={modes[i]}
            color={i === mode() ? c().accent : c().text}
          />
          <View class="size-3.5">
            {i === mode() && <Icon id="mode-check" name="check" color={c().accent} size={14} />}
          </View>
        </View>
      ))}
    </View>
  )
}
export function QualityPanel() {
  const locked = () => !song() || !!song()?.path || !!song()?.cloud || loading()
  return (
    <Scroll style={{ maxHeight: windowSize().height - 138 }}>
      <View class="gap-0.5">
        <View class="mx-2.5 mt-1.5 mb-2.5 gap-1">
          <Label text="音质选择" lineHeight={17} size={12} weight={700} />
          <Label
            size={11}
            lineHeight={16}
            color={c().secondary}
            text={
              !song()
                ? '暂无歌曲'
                : loading()
                  ? '正在切换音质…'
                  : song()?.path
                    ? '本地音乐'
                    : song()?.cloud
                      ? '音乐云盘'
                      : '播放音质'
            }
          />
        </View>
        {availableLevels(engine().viper).map(([key, label, tag, color]) => (
          <View
            class="h-[52px] flex-row items-center gap-2 px-2.5 rounded-md"
            role="button"
            accessibilityLabel={label}
            testID={'quality-' + key}
            focusable={!locked()}
            accessibilityState={{ disabled: locked(), selected: key === quality() }}
            style={{
              opacity: locked() ? 0.5 : 1,
              cursor: locked() ? 'default' : 'pointer',
              backgroundColor: key === quality() ? c().muted : 'transparent',
            }}
            hoverStyle={{ backgroundColor: key === quality() ? c().muted : c().hover }}
            onPress={
              locked()
                ? undefined
                : () => {
                    quality.set(key)
                    saveSettings()
                    toast('下次加载歌曲时生效')
                  }
            }
          >
            <View class="flex-1">
              <Label
                text={label}
                size={13}
                lineHeight={20}
                weight={600}
                color={key === quality() ? c().accent : c().text}
              />
              <Label text=" " size={11} lineHeight={16} color={c().secondary} />
            </View>
            <PopupTag id={'quality-tag-' + key} tint={color} text={tag} />
            <View class="w-3.5">
              {key === quality() && <Icon name="check" size={14} color={c().accent} />}
            </View>
          </View>
        ))}
      </View>
    </Scroll>
  )
}
