import { quality, saveSettings } from '../music'
import { availableLevels } from '../shell/quality'
import { engine, setEngine } from '../shell/enginePreferences'
import { PreferenceRow, Rule } from '../shell/PreferenceRow'
import { PopupSwitch } from '../shell/PopupControls'
import { Select } from './Select'
export function QualityOptions() {
  function change(v: string) {
    quality.set(v)
    saveSettings()
  }
  return (
    <>
      <PreferenceRow title="默认音质" hint="与播放栏同步。自动降低音质时保留你的选择。">
        <Select
          id="default-quality"
          title="默认音质"
          width={180}
          value={quality()}
          choices={availableLevels(engine().viper).map(([id, , , , label]) => ({ id, label }))}
          change={change}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="开启蝰蛇音质" hint="显示蝰蛇母带、超清和全景声，仍需歌曲支持及对应权益">
        <PopupSwitch
          id="viper-enabled"
          label="开启蝰蛇音质"
          checked={engine().viper}
          change={(v) => {
            if (!v && quality().startsWith('viper_')) change('standard')
            void setEngine({ viper: v })
          }}
        />
      </PreferenceRow>
    </>
  )
}
