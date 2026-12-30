import { Label } from '../../ui/controls'
import { Select } from '../../ui/Select'
import { engine, setEngine, readerChoices } from '../enginePreferences'
import { NumberRow, SwitchRow } from '../ExtraPreferences'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { floatingPalette as c } from '../../ui/theme'

function Policy(p: { name: keyof typeof readerChoices; title: string; hint: string; labels: string[] }) {
  return (
    <PreferenceRow title={p.title} hint={p.hint}>
      <Select
        id={'engine-' + p.name}
        title={p.title}
        width={180}
        value={engine()[p.name]}
        choices={readerChoices[p.name].map((id, i) => ({ id, label: p.labels[i] }))}
        change={(v) => setEngine({ [p.name]: v })}
      />
    </PreferenceRow>
  )
}
export function Reader() {
  return (
    <>
      <Label text="预读、缓存与输出格式在下次载入歌曲时生效" size={12} color={c().secondary} lines={0} />
      <NumberRow
        name="ahead"
        title="普通预读时长"
        hint="本地播放使用的解复用前读时长"
        min={0}
        max={3600000}
        step={1}
      />
      <Rule />
      <NumberRow
        name="cacheSecs"
        title="网络缓存时长上限"
        hint="与前向缓存上限共同限制网络预读。默认 3600000 秒表示基本不按时长限制"
        min={0}
        max={3600000}
        step={1}
      />
      <Rule />
      <Policy
        name="cache"
        title="网络缓存模式"
        hint="自动时仅网络音频启用更大的数据包缓存"
        labels={['自动', '开启', '关闭']}
      />
      <Rule />
      <SwitchRow
        name="disk"
        title="磁盘缓存"
        hint="缓存模式启用时将音频数据写入临时文件，结束读取后自动清理"
      />
      <Rule />
      <SwitchRow name="pauseCache" title="缓存耗尽时暂停" hint="网络缓存不足时等待，不影响音频输出缓冲" />
      <Rule />
      <NumberRow
        name="wait"
        title="缓存恢复等待"
        hint="进入缓冲后，恢复播放前等待的可播放缓存时长"
        min={0}
        max={3600000}
        step={0.1}
      />
      <Rule />
      <NumberRow
        name="forward"
        title="前向缓存上限"
        hint={
          engine().disk
            ? '限制前向包索引的内存占用，不限制临时文件大小'
            : '解复用数据包队列的前向缓存大小上限'
        }
        min={0}
        max={4096}
        step={8}
        unit="MB"
      />
      <Rule />
      <NumberRow
        name="backward"
        title="回退缓存上限"
        hint={
          engine().disk ? '限制已读包索引的内存占用，不限制临时文件大小' : '保留已读数据包的回退缓存大小上限'
        }
        min={0}
        max={4096}
        step={4}
        unit="MB"
      />
      <Rule />
      <NumberRow
        name="buffer"
        title="音频设备缓冲"
        hint="蓝牙设备可适当调高以减少断续，但会增加响应延迟"
        min={0}
        max={10}
        step={0.05}
      />
      <Rule />
      <Policy
        name="rate"
        title="音频采样率"
        hint="自动时共享输出对齐系统，独占输出优先跟随音源。固定值需要设备支持"
        labels={['自动', '44.1 kHz', '48 kHz', '96 kHz', '192 kHz']}
      />
      <Rule />
      <Policy
        name="channels"
        title="音频声道"
        hint="安全自动会在音效需要立体声时升到双声道"
        labels={['安全自动', '自动', '立体声', '单声道']}
      />
      <Rule />
      <Policy
        name="format"
        title="输出采样格式"
        hint="仅独占输出下生效，普通输出使用系统混音格式"
        labels={['自动', '32-bit Float', '16-bit Integer', '32-bit Integer']}
      />
      <Rule />
      <Policy
        name="gapless"
        title="无缝播放"
        hint="自动时在采样率或声道改变时重新打开输出。优先连续播放时允许重采样"
        labels={['自动', '优先连续播放', '关闭']}
      />
      <Rule />
      <NumberRow
        name="resumeTimeout"
        title="播放恢复超时"
        hint="长时间暂停后恢复播放可能卡住，超时后自动重新加载音频源。设为 0 禁用"
        min={0}
        max={30}
        step={1}
      />
      <Rule />
      <NumberRow
        name="stall"
        title="播放卡死自动恢复"
        hint="进度超过该秒数无推进时重取地址并从断点续播。设为 0 禁用"
        min={0}
        max={60}
        step={1}
      />
      {engine().stall > 0 && (
        <>
          <Rule />
          <NumberRow
            name="stallLimit"
            title="最大自动恢复次数"
            hint="同一首歌连续卡死时最多自动恢复的次数，超过后按设置自动切下一首"
            min={1}
            max={10}
            step={1}
            unit="次"
          />
        </>
      )}
    </>
  )
}
