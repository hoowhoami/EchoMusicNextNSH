import { ProgressBar } from '../ui/ProgressBar'
import { fontScale, signal, linkedSignal, View } from 'nsh'
import { PopupSwitch, PopupTag } from './PopupControls'
import { Soft } from './ShellPopup'
import {
  canLoop,
  configureLoop,
  duration,
  lines,
  combinedOffset,
  progressTarget,
  loop,
  outputGain,
  position,
  seek,
  setOutputGain,
  song,
} from '../music'
import { editPoint, validLoop } from '../loop'
import { clock, lyricIndex } from '../model'
import { Button, Label, Range } from '../ui/controls'
import { palette as c, floatingPalette } from '../ui/theme'

export function GainControl() {
  const preview = signal<number | null>(null)
  return (
    <View class="gap-2">
      <View class="flex-row items-center gap-3">
        <Label text="输出增益补偿" weight={600} fill />
        <Label text={'+' + (preview() ?? outputGain()).toFixed(1) + ' dB'} color={c().accent} weight={600} />
        <Button small label="重置增益" disabled={!outputGain()} press={() => setOutputGain(0)} />
      </View>
      <View class="h-6 flex-row gap-3 items-center">
        <Label text="0 dB" size={12} color={c().secondary} />
        <Range
          label="输出增益补偿"
          max={6}
          step={0.1}
          value={outputGain()}
          preview={preview.set}
          set={(v) => {
            preview.set(null)
            void setOutputGain(v)
          }}
        />
        <Label text="+6 dB" size={12} color={c().secondary} />
      </View>
      <Label text="补偿会与本地音量叠加，出现破音时请调低。" color={c().secondary} size={12} />
    </View>
  )
}
function time(ms: number) {
  return ms < 0 ? '--:--.-' : clock(ms / 1000) + '.' + Math.floor((ms % 1000) / 100)
}
export function Progress(p: { preview?: (v: number | null) => void; edge?: boolean }) {
  const visible = () => canLoop() && (loop().enabled || !!p.preview)
  const width = signal(0)
  const hovered = signal<number | null>(null)
  const pending = linkedSignal<number | null>(() => {
    song()
    return null
  })
  let held: ReturnType<typeof song> | undefined
  const candidate = () => pending() ?? hovered()
  const tip = () => Math.max(0, Math.min(duration(), candidate() ?? 0))
  const lyric = () =>
    lines()[lyricIndex(lines(), progressTarget(tip()) + combinedOffset() / 1000)]?.text || ''
  const enabled = () => !!song() && canLoop()
  const toX = (seconds: number) => (width() * seconds) / Math.max(duration(), 0.001)
  const a = () => toX(loop().a / 1000),
    b = () => toX(loop().b / 1000)
  const condensed = () => b() - a() < 6
  function preview(value: number) {
    if (!held) held = song()
    pending.set(value)
    p.preview?.(value)
  }
  function release(value: number) {
    const valid = enabled() && (!held || held === song())
    held = undefined
    pending.set(null)
    p.preview?.(null)
    if (valid) void seek(progressTarget(value))
  }
  const showTime = () => !p.edge && !p.preview
  // Both clocks reserve the same space so the track stays centered at large text sizes.
  const clockWidth = () => Math.ceil(36 * Math.max(1, fontScale()))
  return (
    <View class="flex-1 flex-row items-center gap-3">
      {showTime() && (
        <View class="items-end" style={{ width: clockWidth() }}>
          <Label
            text={clock(pending() ?? position())}
            size={10}
            weight={500}
            color={c().secondary}
          />
        </View>
      )}
      <View class="flex-1 flex-row items-center">
        <ProgressBar
          id={p.preview ? 'ab-progress' : 'player-progress'}
          compact={!p.preview}
          inverse={p.edge}
          label={p.preview ? '循环进度' : '播放进度'}
          max={duration() || 1}
          value={pending() ?? position()}
          disabled={!enabled()}
          preview={preview}
          commit={release}
          cancel={() => {
            held = undefined
            pending.set(null)
            p.preview?.(null)
          }}
          measure={width.set}
          hover={hovered.set}
        />
        {visible() && (
          <View
            class="absolute left-0 right-0 h-1 justify-center"
            style={{
              pointerEvents: 'none',
              bottom: '50%',
              marginBottom: 4,
              opacity: loop().enabled ? 1 : 0.55,
            }}
          >
            {validLoop(loop()) && (
              <View
                class="absolute rounded-full"
                style={{
                  left: condensed() ? Math.max(0, (a() + b()) / 2 - 3) : a(),
                  width: condensed() ? 6 : b() - a(),
                  height: condensed() ? 3 : 2,
                  backgroundColor: c().accent,
                }}
              />
            )}
            {[a(), b()].map(
              (x) =>
                x >= 0 && (
                  <View
                    class="absolute w-0.5 h-1 rounded-full"
                    style={{ left: Math.max(0, Math.min(width() - 2, x - 1)), backgroundColor: c().accent }}
                  />
                ),
            )}
          </View>
        )}
        {enabled() && candidate() !== null && (
          <View
            class="absolute bottom-6 items-center"
            style={{
              pointerEvents: 'none',
              width: 220,
              left: Math.max(-12, Math.min(width() - 208, toX(tip()) - 110)),
            }}
          >
            <View
              testID="seek-tip"
              class="px-2.5 py-1.5 rounded-md items-center gap-1"
              style={{
                maxWidth: 220,
                backgroundColor: c().panel,
                borderColor: c().border,
                borderWidth: 1,
                boxShadow: '0 3px 10px rgba(0,0,0,.12)',
              }}
            >
              <Label size={12} text={clock(tip()) + ' / ' + clock(duration())} />
              {!!lyric() && <Label size={12} text={lyric()} color={c().secondary} />}
            </View>
          </View>
        )}
      </View>
      {showTime() && (
        <View style={{ width: clockWidth() }}>
          <Label text={clock(duration())} size={10} weight={500} color={c().secondary} />
        </View>
      )}
    </View>
  )
}
function PointRow(p: { point: 'a' | 'b' }) {
  const c = floatingPalette
  const end = p.point === 'b'
  const suffix = end ? 'B' : 'A'
  const value = () => loop()[p.point]
  const length = () => Math.round(duration() * 1000)
  const update = (ms: number | null) => configureLoop(editPoint(loop(), p.point, ms, length()))
  return (
    <View class="gap-[9px]">
      <View class="flex-row gap-2 items-center">
        <PopupTag id={'ab-tag-' + suffix} text={suffix} small muted={value() < 0} />
        <Label text={end ? '终点' : '起点'} fill weight={600} />
        <Label text={time(value())} weight={600} size={15} color={value() < 0 ? c().secondary : c().accent} />
      </View>
      <View class="flex-row items-center gap-2 justify-between">
        <Soft
          fill
          strong
          height={36}
          label="设为当前"
          name={end ? '将终点设为当前时间' : '将起点设为当前时间'}
          id={'abMark' + suffix}
          selected={value() < 0}
          press={() => update(position() * 1000)}
        />
        <Soft
          fill
          strong
          height={36}
          label="−0.1 秒"
          id={'abEarlier' + suffix}
          disabled={value() <= 0}
          press={() => update(value() - 100)}
        />
        <Soft
          fill
          strong
          height={36}
          label="+0.1 秒"
          id={'abLater' + suffix}
          disabled={value() < 0 || value() >= length() - (end ? 0 : 1)}
          press={() => update(value() + 100)}
        />
        <Soft
          strong
          height={36}
          plain
          label="清除"
          id={'abClear' + suffix}
          disabled={value() < 0}
          press={() => update(null)}
        />
      </View>
    </View>
  )
}
export function LoopPanel() {
  const c = floatingPalette
  const preview = signal<number | null>(null)
  const current = () => preview() ?? position()
  const hint = () =>
    loop().a < 0
      ? '请设置起点 A'
      : loop().b < 0
        ? '请设置终点 B'
        : !validLoop(loop())
          ? '终点 B 必须晚于起点 A'
          : '循环时长 ' + (loop().b - loop().a) / 1000 + ' 秒'
  return (
    <View testID="ab-loop" class="gap-3">
      <View class="flex-row gap-2.5 items-center">
        <Label text="AB 循环" size={15} weight={600} />
        <PopupSwitch
          compact
          id="abLoopSwitch"
          label="启用 AB 循环"
          disabled={!validLoop(loop())}
          checked={loop().enabled}
          change={(enabled) => configureLoop({ ...loop(), enabled })}
        />
        <Label text={hint()} right fill weight={500} lines={0} color={c().secondary} size={12} />
      </View>
      <View class="gap-1">
        <View class="flex-row items-center gap-3">
          <Label
            text={
              lines()[lyricIndex(lines(), current() + combinedOffset() / 1000)]?.text || song()?.title || ''
            }
            fill
            weight={500}
            color={c().secondary}
          />
          <Label text={time(Math.round(current() * 1000))} weight={600} />
        </View>
        <View class="h-6 flex-row items-center">
          <Progress preview={preview.set} />
        </View>
      </View>
      <PointRow point="a" />
      <View class="h-px" style={{ backgroundColor: c().subtleBorder }} />
      <PointRow point="b" />
    </View>
  )
}
