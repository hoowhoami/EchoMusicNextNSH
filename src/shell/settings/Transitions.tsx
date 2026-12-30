import { engine, setEngine, transitionModes } from '../enginePreferences'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { Select } from '../../ui/Select'
import { NumberRow, SwitchRow } from '../ExtraPreferences'
const names = ['节奏融合', '自然衔接', '淡入淡出', '跳过首尾静音', '关闭']
const hints = [
  '结合节拍与段落选择衔接位置，自动调整混音',
  '保持歌曲原速，自动选择衔接位置与时长',
  '按设定时长交叠播放，前曲渐弱、后曲渐强',
  '跳过首尾静音，直接衔接下一首',
  '保留完整首尾，播放结束后切换下一首',
]
export function Transitions() {
  const disabled = () => engine().gapless === 'no'
  return (
    <>
      <PreferenceRow
        title="歌曲过渡"
        hint={
          disabled()
            ? '无缝播放关闭时不使用歌曲过渡，可在播放引擎中调整'
            : hints[transitionModes.indexOf(engine().transition)]
        }
      >
        <Select
          id="song-transition"
          width={180}
          disabled={disabled()}
          title="歌曲过渡"
          choices={transitionModes.map((id, i) => ({ id, label: names[i] }))}
          value={engine().transition}
          change={(transition) => setEngine({ transition })}
        />
      </PreferenceRow>
      {!disabled() && engine().transition === 'fade' && (
        <>
          <Rule />
          <NumberRow
            name="transitionSeconds"
            title="过渡时长"
            hint="调整两首歌交叠淡入淡出的时间"
            min={0}
            max={15}
            step={1}
          />
        </>
      )}
      {!disabled() && engine().transition === 'automix-pro' && (
        <>
          <Rule />
          <SwitchRow
            name="matchTempo"
            title="对齐节拍"
            hint="将当前歌曲尾声微调到下一首的速度，关闭时保持原速"
          />
        </>
      )}
    </>
  )
}
