import { Transport } from './settings/Transport'
import { ClearData } from './settings/ClearData'
import { Logs } from './settings/Logs'
import { Backups } from './settings/Backups'
import { AccountTools } from './settings/AccountTools'
import { activeCount, policy } from '../plugins/runtime'
import { openUrl, signal, View, cleanup } from 'nsh'
import { Input } from 'nsh/base'
import { AppData } from 'noxus-native'
import { Button, Label, IconButton } from '../ui/controls'
import { floatingPalette as c } from '../ui/theme'
import { go, toast } from '../state'
import { PreferenceRow, Rule } from './PreferenceRow'
import { engine, setEngine } from './enginePreferences'
import { PopupSwitch } from './PopupControls'

export function SwitchRow(p: {
  name:
    | 'matchTempo'
    | 'resumeAuto'
    | 'resumeCards'
    | 'resumeDetail'
    | 'resumeList'
    | 'resumeSearch'
    | 'pages'
    | 'normalize'
    | 'mvFallback'
    | 'disk'
    | 'pauseCache'
    | 'preventSleep'
    | 'autoplay'
    | 'remember'
    | 'fade'
    | 'autoNext'
    | 'disconnect'
  title: string
  hint?: string
}) {
  return (
    <PreferenceRow title={p.title} hint={p.hint}>
      <PopupSwitch
        id={'engine-' + p.name}
        label={p.title}
        checked={engine()[p.name]}
        change={(v) => setEngine({ [p.name]: v })}
      />
    </PreferenceRow>
  )
}
export function NumberRow(p: {
  name:
    | 'transitionSeconds'
    | 'resumeSeconds'
    | 'pageLimit'
    | 'ahead'
    | 'cacheSecs'
    | 'wait'
    | 'forward'
    | 'backward'
    | 'buffer'
    | 'resumeTimeout'
    | 'stallLimit'
    | 'api'
    | 'stream'
    | 'port'
    | 'stall'
    | 'delay'
    | 'attempts'
    | 'fadeMs'
  title: string
  hint: string
  min: number
  max: number
  step: number
  unit?: string
}) {
  const current = () => engine()[p.name]
  const draft = signal<string | null>(null)
  function commit(v: number) {
    draft.set(null)
    if (Number.isFinite(v))
      void setEngine({
        [p.name]: Math.max(p.min, Math.min(p.max, p.step < 1 ? Number(v.toFixed(6)) : Math.round(v))),
      })
  }
  return (
    <PreferenceRow title={p.title} hint={p.hint}>
      <View
        class="flex-row items-center rounded-md"
        style={{ width: 180, height: 34, borderWidth: 1, borderColor: c().outline }}
      >
        <IconButton
          label={'减少' + p.title}
          size={30}
          glyph={14}
          icon="minus"
          disabled={current() <= p.min}
          press={() => commit(current() - p.step)}
        />
        <Input
          testID={'engine-' + p.name}
          accessibilityLabel={p.title}
          value={draft() ?? String(current())}
          onChange={(e) => draft.set(e.value)}
          onBlur={() => {
            if (draft() !== null) commit(draft()?.trim() ? Number(draft()) : NaN)
          }}
          onSubmit={() => commit(draft()?.trim() ? Number(draft()) : current())}
          style={{
            flex: 1,
            height: 30,
            fontSize: 13,
            textAlign: 'center',
            borderWidth: 0,
            outlineWidth: 0,
            backgroundColor: 'transparent',
            color: c().text,
          }}
        />
        <Label size={12} text={p.unit ?? '秒'} color={c().secondary} />
        <IconButton
          label={'增加' + p.title}
          size={30}
          glyph={14}
          icon="plus"
          disabled={current() >= p.max}
          press={() => commit(current() + p.step)}
        />
      </View>
    </PreferenceRow>
  )
}
export function Network() {
  const agent = signal(engine().agent)
  function update(value: string) {
    if (!/^[\x20-\x7e]{0,512}$/.test(value)) {
      toast('请输入最多 512 个可打印的 ASCII 字符')
      agent.set(engine().agent)
      return
    }
    agent.set(value.trim())
    void setEngine({ agent: value })
  }
  return (
    <>
      <Transport />
      <Rule />
      <NumberRow
        name="api"
        title="酷狗 API 超时"
        hint="接口请求超过该时间后中止，设为 0 使用默认行为"
        min={0}
        max={300}
        step={10}
      />
      <Rule />
      <PreferenceRow
        title="音频 User-Agent"
        hint="用于音频请求，保存后下次加载生效。留空不发送，随机生成后固定使用"
      >
        <View class="gap-2 items-end">
          <Input
            testID="audio-agent"
            accessibilityLabel="音频 User-Agent"
            placeholder="留空不发送 User-Agent"
            value={agent()}
            onChange={(e) => agent.set(e.value)}
            onBlur={() => update(agent())}
            onSubmit={() => update(agent())}
            style={{ height: 34, width: 210, fontSize: 12, color: c().text, paddingHorizontal: 10 }}
          />
          <Button
            label="随机生成"
            press={() => update('Noxus/0.1.0 (' + Math.random().toString(36).slice(2, 10) + ')')}
          />
        </View>
      </PreferenceRow>
      <Rule />
      <NumberRow
        name="stream"
        title="播放器网络超时"
        hint="播放器打开音频直链的网络等待时间"
        min={1}
        max={300}
        step={10}
      />
    </>
  )
}
export function Diagnostics() {
  const stats = signal('正在读取…'),
    confirm = signal(false),
    status = signal('')
  let live = true
  cleanup(() => (live = false))
  async function run(task: () => Promise<void>) {
    try {
      await task()
    } catch (e) {
      if (live) status.set(String(e))
    }
  }
  async function refresh(clear = false) {
    const raw = (await AppData.cacheStats(clear)) as { entries: number; bytes: number }
    if (live) {
      stats.set(raw.entries + ' 条 · ' + (raw.bytes / 1024).toFixed(1) + ' KB')
      confirm.set(false)
    }
  }
  void run(() => refresh())
  return (
    <>
      <SwitchRow name="pages" title="页面缓存" hint="返回页面时恢复之前的状态" />
      <Rule />
      {engine().pages && (
        <>
          <NumberRow
            name="pageLimit"
            title="最大缓存页面数"
            hint="超出后自动清理最久未使用的缓存"
            min={3}
            max={30}
            step={1}
            unit=""
          />
          <Rule />
        </>
      )}
      <Logs />
      <Rule />
      <PreferenceRow title="曲库缓存" hint={'曲库元数据缓存 · ' + stats()}>
        <Button label="刷新" press={() => run(() => refresh())} />
        {confirm() ? (
          <>
            <Button label="取消" press={() => confirm.set(false)} />
            <Button danger label="确认清除缓存" press={() => run(() => refresh(true))} />
          </>
        ) : (
          <Button label="清除缓存" press={() => confirm.set(true)} />
        )}
      </PreferenceRow>
      <Rule />
      <AccountTools />
      <Rule />
      <Backups />
      <Rule />
      <ClearData />
      {!!status() && <Label text={status()} size={12} lines={0} />}
    </>
  )
}

export function Plugins() {
  return (
    <>
      <PreferenceRow
        title="插件管理"
        hint={
          '浏览在线插件源，管理已安装插件和插件设置（' +
          activeCount() +
          '/' +
          policy().items.length +
          ' 个已启用）'
        }
      >
        <Button label="管理面板" press={() => go('plugin-management')} />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="插件文档" hint="了解如何开发和使用插件">
        <Button
          label="查看文档"
          press={() =>
            void openUrl('https://github.com/hoowhoami/Noxus/blob/main/docs/plugin-system.md').catch(() =>
              toast('无法打开链接'),
            )
          }
        />
      </PreferenceRow>
    </>
  )
}
