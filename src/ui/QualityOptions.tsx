import { quality, saveSettings } from '../music'
import { toast } from '../state'
import { Options } from './Library'

const levels = ['standard', 'higher', 'flac', 'hi_res']
const labels = ['标准', '高品', '无损', 'Hi-Res']
export function QualityOptions() {
  return (
    <Options
      labels={labels}
      value={labels[levels.indexOf(quality())]}
      change={(label) => {
        quality.set(levels[labels.indexOf(label)])
        saveSettings()
        toast('下次加载歌曲时生效')
      }}
    />
  )
}
