import { signal, View } from 'nsh'
import { PopupSwitch } from './PopupControls'
import { Soft } from './ShellPopup'
import { gains, setEqualizer, song, loading } from '../music'
import { Label, Range } from '../ui/controls'
import { floatingPalette } from '../ui/theme'

// EchoMusicNext services/playback/EqualizerPresets.h
const presets = [
  { name: '默认', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: '流行', gains: [3, 3, 2.3, 0.7, -1.4, -4, -4, -3.2, -1.2, 3] },
  { name: '摇滚', gains: [5, 5, 4.3, 3.4, 0.8, -1, -1, -0.6, 1.2, 5] },
  { name: '古典', gains: [4, 4, 3.3, 2.4, 1.3, 0, 0, 0.4, 1.4, 4] },
  { name: '爵士', gains: [3, 3, 2.3, 1.4, 1.7, -1, -1, -0.6, 0.4, 3] },
  { name: '电子', gains: [6, 6, 5.3, 1.8, -1.4, -4, -1.5, 0.8, 2.8, 6] },
  { name: '重金属', gains: [4, 4.1, 5.4, 4.7, 1.1, -2, -0.7, 0.8, 3.2, 4] },
  { name: '民谣', gains: [2, 2, 1.3, 0.4, 0.7, 2, 2, 1.6, 0.6, 2] },
]
const frequencies = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']

function PresetGrid(p: { names: string[]; equalizer?: boolean }) {
  return (
    <View class="gap-2">
      {Array.from({ length: Math.ceil(p.names.length / 3) }, (_, row) => (
        <View class="flex-row gap-2">
          {[0, 1, 2].map((col) => {
            const i = row * 3 + col
            return (
              <View class="flex-1">
                {p.names[i] && (
                  <Soft
                    preset
                    id={(p.equalizer ? 'equalizerPreset-' : 'songEffect-') + i}
                    label={p.names[i]}
                    disabled={!p.equalizer}
                    selected={p.equalizer && gains().every((v, k) => v === presets[i].gains[k])}
                    press={() => {
                      if (p.equalizer) setEqualizer(presets[i].gains)
                    }}
                  />
                )}
              </View>
            )
          })}
        </View>
      ))}
    </View>
  )
}
export function Equalizer() {
  const c = floatingPalette
  function band(index: number, value: number) {
    const next = Math.round(value * 10) / 10
    if (next !== gains()[index]) setEqualizer(gains().map((gain, i) => (i === index ? next : gain)))
  }
  return (
    <View class="gap-3 flex-1 min-h-0">
      <View class="flex-row flex-1 justify-between">
        {frequencies.map((hz, i) => (
          <View class="gap-2 w-7 items-center">
            <Range
              vertical
              label={hz + ' 均衡增益'}
              min={-12}
              max={12}
              step={0.1}
              value={gains()[i]}
              preview={(v) => band(i, v)}
              set={(v) => band(i, v)}
            />
            <Label text={hz} size={10} weight={700} color={c().secondary} />
          </View>
        ))}
      </View>
      <View class="h-px" style={{ backgroundColor: c().subtleBorder }} />
      <PresetGrid equalizer names={presets.map((p) => p.name)} />
    </View>
  )
}

// The current Rust transport has one track. Keep unavailable stems inert
// until there is a mixer, including inside the song effects page.
export function Accompaniment() {
  const c = floatingPalette
  return (
    <View>
      <View class="h-[34px] items-center flex-row gap-1.5">
        <View class="min-w-[26px]">
          <Label text="伴唱" size={13} weight={600} />
        </View>
        <PopupSwitch id="accompaniment-mix" compact disabled checked={false} label="伴唱" change={() => {}} />
      </View>
      <View
        class="h-6 mt-3.5 justify-center items-center"
        accessibilityLabel="人声、原声与伴奏平衡"
        accessibilityState={{ disabled: true }}
        style={{ opacity: 0.5 }}
      >
        <View
          class="absolute left-1.5 right-1.5 h-1 rounded-full"
          style={{ backgroundColor: c().text + '1f' }}
        />
        <View
          class="size-3 rounded-full"
          style={{ borderWidth: 0.5, borderColor: c().text + '3d', backgroundColor: '#ffffff' }}
        />
      </View>
      <View class="h-6 flex-row justify-between">
        {['人声', '原声', '伴奏'].map((text) => (
          <Label text={text} size={11} color={c().secondary} />
        ))}
      </View>
      <View class="h-px mt-1" style={{ backgroundColor: c().outline }} />
      <View class="h-[38px] flex-row gap-1.5 items-center">
        <View class="size-1 rounded-full" style={{ backgroundColor: c().secondary }} />
        <Label
          text={
            !song()
              ? '请先选择歌曲'
              : loading()
                ? '正在加载音轨…'
                : song()?.path
                  ? '请使用曲库歌曲'
                  : '当前音源暂不支持伴唱'
          }
          size={11}
          color={c().secondary}
        />
      </View>
    </View>
  )
}
export function EffectPopup() {
  const c = floatingPalette
  const tab = signal(0)
  return (
    <View class="flex-row flex-1">
      <View testID="effect-sidebar" class="py-3 px-1.5 gap-1" style={{ width: 88 }}>
        <View class="absolute right-0 top-0 bottom-0 w-px" style={{ backgroundColor: c().subtleBorder }} />
        {['歌曲音效', '均衡器', '音效引擎', '我的音效', '音效广场'].map((label, i) => (
          <View
            class="h-8 items-center justify-center rounded-md"
            testID={'effect-tab-' + i}
            role="button"
            accessibilityLabel={label}
            focusable={i < 2}
            accessibilityState={{ disabled: i >= 2, selected: tab() === i }}
            style={{ backgroundColor: tab() === i ? c().accent : 'transparent', opacity: i >= 2 ? 0.5 : 1 }}
            hoverStyle={{ backgroundColor: tab() === i ? c().accent : c().hover }}
            onPress={i < 2 ? () => tab.set(i) : undefined}
          >
            <Label
              text={label}
              lineHeight={20}
              size={13}
              weight={600}
              color={tab() === i ? '#ffffff' : c().secondary}
            />
          </View>
        ))}
      </View>
      <View class="flex-1 px-4 pb-4">
        <View class="h-12 flex-row items-center">
          <Label text={tab() === 1 ? '自定义调节' : '歌曲音效'} weight={700} size={14} lineHeight={21} fill />
          {tab() === 1 && (
            <Soft height={32} strong label="重置" press={() => setEqualizer(presets[0].gains)} />
          )}
        </View>
        {tab() === 1 ? (
          <View class="flex-1 pt-2">
            <Equalizer />
          </View>
        ) : (
          <View class="pt-2 gap-3">
            <View class="rounded-[10px] px-4 py-3" style={{ backgroundColor: c().muted }}>
              <Accompaniment />
            </View>
            <Label text="特色音效" size={13} weight={600} />
            <PresetGrid names={['钢琴', '骨笛', '尤克里里', '唢呐', 'DJ']} />
          </View>
        )}
      </View>
    </View>
  )
}
