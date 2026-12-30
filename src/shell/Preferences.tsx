import { Affinity } from './settings/Affinity'
import { Transitions } from './settings/Transitions'
import { Effects } from './settings/Effects'
import { devicePrefs, appliedOutput, chooseInput, applyOutput, airPlay, sharedServer } from './audioDevices'
import { CastOutputs } from '../plugins/Providers'
import { disconnect } from '../plugins/remote'
import { MenuOptions, WallOptions, TaskOptions } from './settings/LyricSurfaces'
import { About } from './settings/About'
import { Shortcuts } from './settings/Shortcuts'
import { FontRow } from './settings/FontRow'
import { Reader } from './settings/Reader'
import { Application } from 'nsh/desktop'
import { changeBehavior, windowBehavior as windowPrefs } from './windowBehavior'
import { LyricColors } from './LyricColors'
import { PreferenceRow, Rule } from './PreferenceRow'
import { SwitchRow, NumberRow, Network, Diagnostics, Plugins } from './ExtraPreferences'
import { engine, setEngine } from './enginePreferences'
import {
  createAnimatedValue,
  platform,
  linkedSignal,
  computed,
  untracked,
  effect,
  fontScale,
  reduceMotion,
  Scroll,
  setFontScale,
  signal,
  View,
  windowSize,
  type InputRef,
  type JSX,
  type ScrollRef,
} from 'nsh'
import { filterError } from './lyricFilter'
import { dynamic } from './PlaybackBackground'
import { Input } from 'nsh/base'
import { Player } from 'noxus-native'
import type { Glyph } from '../icons'
import { close, defaultSearch, go, popup, save, saveShell, rememberWindow } from '../state'
import {
  lyricOptions,
  setLyricOptions,
  lyricProfile,
  pick,
  saveSettings,
  setLyricProfile,
  singleSelection,
} from '../music'
import { Button, Icon, IconButton, Label, Range } from '../ui/controls'
import { Modal } from '../ui/Surface'
import { Select } from '../ui/Select'
import { scrollTheme } from '../ui/Page'
import {
  floatingPalette as c,
  fontFamily,
  fontWeightOffset,
  softwareScheme,
  textScale,
  syncAppearance,
} from '../ui/theme'
import { PopupSwitch } from './PopupControls'
import { resolutions } from './quality'
import { QualityOptions } from '../ui/QualityOptions'
import { GainControl } from './PlaybackControls'
import {
  background,
  floatingStyle,
  changeFloating,
  floatingDefaults,
  backgrounds,
  changeBackground,
  type Background,
  secondaryLines,
  toggleSecondary,
} from './coverStyle'

const sections = [
  [
    'interface',
    '界面与外观',
    'eye',
    '深浅色模式 跟随系统 浅色 深色 界面缩放 全屏按钮 搜索框默认推荐词 全局字体 字号 字重 font 主题',
  ],
  [
    'window',
    '窗口与系统',
    'settings',
    '窗口行为 任务栏播放进度 记住窗口大小 窗口位置 关闭行为 最小化到托盘 彻底退出程序 开机自启动 启动时最小化到托盘 后台运行时在 Dock 栏中隐藏 后台运行时在菜单栏中隐藏',
  ],
  [
    'playback',
    '播放体验',
    'player-play',
    '音质 开启蝰蛇音质 母带 超清 全景声 默认 MV 画质 音频播放失败时尝试 MV 音频 域名亲和性 查看分数 过渡时长 歌曲过渡 节奏融合 自然衔接 对齐节拍 跳过首尾静音 音量均衡 参考响度 队列 增益补偿 音量 收藏 dB 淡入淡出 自动跳过错误 启动时自动播放 记住播放进度 定位后自动续播 显示续播卡 播放提示停留时间 失败后切换延迟 最大自动切换次数 防止系统休眠',
  ],
  [
    'player',
    '播放引擎',
    'cpu',
    '播放 本地音乐 文件 普通预读时长 网络缓存时长上限 网络缓存模式 磁盘缓存 缓存耗尽时暂停 缓存恢复等待 前向缓存上限 回退缓存上限 音频设备缓冲 音频采样率 音频声道 输出采样格式 无缝播放 优先连续播放 播放恢复超时 播放卡死自动恢复 最大自动恢复次数',
  ],
  ['spatialAudio', '音效管理', 'adjustments', '音效文件 管理文件 歌手音效 耳机音效 本地导入 均衡器 混响模式'],
  [
    'lyric',
    '歌词设置',
    'typography',
    '时间偏移 吸附 微调步长 通用 逐字 校准 颜色 跟随全局 系统默认 播放页歌词字体 全局歌词颜色 跟随封面取色 任务栏歌词 自动靠左 自动靠右 固定靠左 固定靠右 手动拖拽 空闲区居中 显示位置 播放时显示 暂停时显示 歌曲信息偏移高度 单行模式 显示翻译 菜单栏歌词 显示模式 副行内容 最大宽度 歌词字号 歌词字重 原文颜色 副行颜色 不透明度 逐字进度 长句滚动 无歌词或间奏时 暂停时 动态歌词壁纸 显示内容 配色 桌面背景 背景压暗 浮尘数量 壁纸帧率 Mini 歌词 主歌词字号 副歌词字号 文字字重 文字对齐 置顶显示 锁定时显示解锁按钮 显示布局 横排 竖排 文字阴影 柔和 标准 清晰 下一行预览 行间距 文字粗体 封面模糊背景 文字颜色 已播字色 未播字色 副行颜色 动态歌词 背景样式 背景帧率 FPS 不限制 纯色 封面模糊 封面柔焦 背景律动 流沙 极光 水光 星河 沙丘 低频脉动 暂停时冻结背景 桌面歌词 文字转换 翻译 音译 音译样式 注音 独立一行 歌词过滤 过滤表达式 简体 繁体',
  ],
  [
    'shortcuts',
    '快捷键',
    'keyboard',
    '播放 暂停 上一首 下一首 快退 快进 音量 静音 收藏 播放模式 Mini 窗口 侧边栏 歌词 全局快捷键 冲突提示 屏蔽默认按键行为',
  ],
  ['audioDevice', '音频设备', 'device-speaker', '输入设备 输出设备 系统默认 独占 设备断开时暂停'],
  ['cast', '投放', 'cast', 'DLNA AirPlay'],
  ['plugins', '插件', 'puzzle', '扩展 插件管理 管理面板 在线插件源 已安装插件 插件设置 插件文档'],
  [
    'network',
    '网络设置',
    'cloud',
    '安全 DNS DoH 自定义 Cloudflare Google DNSPod 直接连接 网络代理 代理规则 不代理地址 本机 HTTP 代理端口 音频 User-Agent 播放器网络超时 酷狗 API 超时',
  ],
  [
    'experimental',
    '实验性功能',
    'flask',
    '页面缓存 最大缓存页面数 日志级别 API 响应体日志 临时诊断日志 故障诊断 清除缓存 清除应用数据 创建备份 恢复备份 备份与恢复 用户信息 导入用户信息 重置设备身份 用户ID 鉴权头 token t1 mid guid dfid mac 运行日志 历史记录 诊断包',
  ],
  [
    'about',
    '关于',
    'info-circle',
    '自动检查更新 检查预发布版本 当前版本 更新日志 发布说明 项目源码 免责声明 查看声明 GitHub',
  ],
] as const
type Category = (typeof sections)[number]
const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, '')
function Options(p: {
  id: string
  title: string
  options: readonly string[]
  index: number
  choose: (index: number) => void
}) {
  return (
    <Select
      id={p.id}
      title={p.title}
      width={180}
      choices={p.options.map((label, i) => ({ label, id: String(i) }))}
      value={String(p.index)}
      change={(id) => p.choose(Number(id))}
    />
  )
}
const sizes = [80, 90, 100, 110, 125, 150]
const modes = ['system', 'light', 'dark'] as const
const profiles = ['original', 't2s', 's2t', 's2t-variants', 's2tw', 's2hk']
function Interface() {
  return (
    <>
      <PreferenceRow title="深浅色模式" hint="主题跟随软件设置时生效。自定义背景保留所选文字颜色。">
        <Options
          id="appearance-mode"
          title="深浅色模式"
          options={['跟随系统', '浅色', '深色']}
          index={modes.indexOf(softwareScheme())}
          choose={(i) => {
            softwareScheme.set(modes[i])
            syncAppearance()
            saveShell()
          }}
        />
      </PreferenceRow>
      <Rule />
      <FontRow
        global
        id="global-font"
        title="全局字体"
        hint="应用到软件内所有区域的字体"
        value={fontFamily()}
        change={(v) => {
          fontFamily.set(v)
          saveShell()
        }}
      />
      <Rule />
      <PreferenceRow title="全局字号" hint="缩放软件内所有文字（80% - 150%）">
        <Options
          id="global-size"
          title="全局字号"
          options={sizes.map((s) => s + '%')}
          index={sizes.indexOf(textScale())}
          choose={(i) => {
            textScale.set(sizes[i])
            setFontScale(sizes[i] / 100)
            saveShell()
          }}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="全局字重" hint="整体调整软件内文字的粗细">
        <Options
          id="global-weight"
          title="全局字重"
          options={['标准', '偏粗', '加粗', '特粗']}
          index={fontWeightOffset() / 100}
          choose={(i) => {
            fontWeightOffset.set(i * 100)
            saveShell()
          }}
        />
      </PreferenceRow>
      <Rule />
      {platform.os !== 'macos' && (
        <>
          <PreferenceRow title="全屏按钮" hint="在标题栏显示全屏按钮">
            <PopupSwitch
              id="settingsFullscreenButton"
              label="全屏按钮"
              checked={windowPrefs().fullscreenButton}
              change={(fullscreenButton) => changeBehavior({ fullscreenButton })}
            />
          </PreferenceRow>
          <Rule />
        </>
      )}
      <PreferenceRow title="搜索框默认推荐词" hint="在搜索框显示默认推荐词，可能有广告">
        <PopupSwitch
          label="搜索框默认推荐词"
          id="default-search"
          checked={defaultSearch()}
          change={(v) => {
            defaultSearch.set(v)
            save('defaultSearch', v)
          }}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="个性主题">
        <Button label="主题中心" icon="shirt" press={() => go('themes')} />
      </PreferenceRow>
    </>
  )
}
type Endpoint = { name: string; description: string }
function endpointChoices(items: Endpoint[], value: string) {
  const choices = [
    { id: '', label: '系统默认' },
    ...items.filter((d) => d.name).map((d) => ({ id: d.name, label: d.description || d.name })),
  ]
  if (value && !items.some((d) => d.name === value)) choices.push({ id: value, label: value + '（不可用）' })
  return choices
}
function Devices(p: { cast?: boolean }) {
  const devices = signal<Endpoint[]>([]),
    inputs = signal<Endpoint[]>([]),
    error = signal('')
  const load = async () => {
    try {
      devices.set(await Player.devices())
      error.set('')
    } catch (e) {
      error.set(String(e))
    }
  }
  const loadInputs = async () => {
    try {
      inputs.set(await Player.inputs())
    } catch (e) {
      error.set(String(e))
    }
  }
  const current = () =>
    devices().find((d) => d.name === appliedOutput())?.description || appliedOutput() || '系统默认'
  const selected = () => devicePrefs().output
  const exclusive = () => devicePrefs().exclusive
  const choose = (name: string, mode: boolean, temporary = false) =>
    applyOutput(name, mode, temporary)
      .then(() => {
        error.set('')
        return true
      })
      .catch((e) => {
        error.set(String(e))
        return false
      })
  const stop = () => choose(selected(), exclusive())
  const enabled = computed(() => !p.cast || engine().cast)
  effect(() => {
    if (!enabled()) return
    void load()
    if (!p.cast) void loadInputs()
    if (p.cast) {
      const timer = setInterval(load, 5000)
      return () => clearInterval(timer)
    }
  })
  return (
    <>
      {p.cast && (
        <>
          <PreferenceRow title="启用投放" hint="显示系统 AirPlay 输出和已授权插件提供的投放设备。">
            <PopupSwitch
              id="cast-enabled"
              label="启用投放"
              checked={enabled()}
              change={async (cast) => {
                if (!cast) {
                  if (airPlay() && !(await stop())) return
                  disconnect()
                }
                void setEngine({ cast })
              }}
            />
          </PreferenceRow>
          <Rule />
        </>
      )}
      {!p.cast ? (
        <>
          <PreferenceRow title="输入设备" hint="用于听歌识曲等需要录音的功能">
            <Select
              id="audio-input"
              width={180}
              title="输入设备"
              value={devicePrefs().input}
              choices={endpointChoices(inputs(), devicePrefs().input)}
              opened={loadInputs}
              change={chooseInput}
            />
          </PreferenceRow>
          <Rule />
          <PreferenceRow title="输出设备" hint={'选择音频播放输出设备\n当前使用：' + current()}>
            <Select
              id="audio-output"
              width={180}
              title="输出设备"
              value={selected()}
              choices={endpointChoices(devices(), selected())}
              opened={load}
              change={(name) => void choose(name, exclusive())}
            />
          </PreferenceRow>
          <Rule />
        </>
      ) : (
        enabled() && (
          <>
            <PreferenceRow title="当前输出" hint={current()}>
              {airPlay() && <Button label="停止投放" press={stop} />}
              <Button label="查看可用设备" icon="refresh" press={load} />
            </PreferenceRow>
            {devices()
              .filter((d) => /airplay/i.test(d.description + ' ' + d.name))
              .map((d) => (
                <Button
                  label={d.description || d.name}
                  selected={appliedOutput() === d.name}
                  press={() => choose(d.name, false, true)}
                />
              ))}
          </>
        )
      )}
      {p.cast && enabled() && <CastOutputs />}
      {p.cast && enabled() && !devices().some((d) => /airplay/i.test(d.description + ' ' + d.name)) && (
        <Label text="当前没有系统可用的 AirPlay 输出" color={c().secondary} size={12} />
      )}
      {!p.cast && (
        <>
          <PreferenceRow
            title="独占音频设备"
            hint={
              sharedServer(selected())
                ? '当前设备使用系统音频服务，不支持独占'
                : '绕过系统混音器，开启后其他应用可能无法发声'
            }
          >
            <PopupSwitch
              id="exclusive"
              label="独占音频设备"
              disabled={sharedServer(selected())}
              checked={exclusive()}
              change={(v) => choose(selected(), v)}
            />
          </PreferenceRow>
          <Rule />
          <SwitchRow name="disconnect" title="设备断开时暂停" hint="当前输出设备断开后暂停播放" />
        </>
      )}
      {!!error() && <Label text={error()} color={c().secondary} lines={0} />}
    </>
  )
}
function Timing(p: { step?: boolean }) {
  const value = () => (p.step ? lyricOptions().step : lyricOptions().offset)
  const title = () => (p.step ? '单曲微调步长' : '全局歌词时间偏移')
  const tick = signal<number | null>(null)
  const set = (n: number) => {
    tick.set(null)
    setLyricOptions(p.step ? { step: n } : { offset: n })
  }
  return (
    <PreferenceRow title={title()}>
      <View class="flex-row items-center gap-2" style={{ width: 214 }}>
        <Range
          min={p.step ? 100 : -20000}
          max={p.step ? 5000 : 20000}
          step={100}
          label={title()}
          value={value()}
          preview={tick.set}
          set={set}
        />
        <View class="w-14 items-end">
          <Label size={12} text={((tick() ?? value()) / 1000).toFixed(1) + ' 秒'} />
        </View>
        <IconButton
          icon="refresh"
          size={28}
          glyph={14}
          label={'重置' + title()}
          press={() => set(p.step ? 100 : 0)}
        />
      </View>
    </PreferenceRow>
  )
}
function Group(p: { title: string; icon: Glyph; children: JSX.Element }) {
  return (
    <View class="gap-4">
      <View class="flex-row items-center gap-3">
        <Icon name={p.icon} size={20} color={c().accent} />
        <Label text={p.title} size={15} weight={600} />
      </View>
      <View class="rounded-[10px] p-5 gap-5" style={{ backgroundColor: c().muted }}>
        {p.children}
      </View>
    </View>
  )
}
function LyricFilter() {
  const saved = computed(() => lyricOptions().pattern)
  const draft = linkedSignal(saved)
  function submit() {
    if (draft() !== saved()) setLyricOptions({ pattern: draft() })
  }
  return (
    <>
      <PreferenceRow title="歌词过滤" hint="过滤制作信息、版权声明等非歌词内容，在播放页和桌面歌词中生效">
        <PopupSwitch
          id="lyric-filter"
          label="歌词过滤"
          checked={lyricOptions().filter}
          change={(filter) => setLyricOptions({ filter })}
        />
      </PreferenceRow>
      {lyricOptions().filter && (
        <PreferenceRow title="过滤表达式" hint={filterError() || '正则表达式，留空使用默认规则'}>
          <Input
            testID="lyric-filter-pattern"
            accessibilityLabel="过滤表达式"
            value={draft()}
            placeholder="默认过滤规则"
            onChange={(e) => draft.set(e.value.slice(0, 4096))}
            onSubmit={submit}
            onBlur={submit}
            style={{ height: 34, width: 190, fontSize: 12, paddingHorizontal: 10, color: c().text }}
          />
          <Button
            label="恢复默认"
            press={() => {
              draft.set('')
              submit()
            }}
          />
        </PreferenceRow>
      )}
    </>
  )
}
function FloatingOptions(p: { mini?: boolean }) {
  const scope = p.mini ? 'mini' : 'desktop'
  const family = p.mini ? 'miniFamily' : 'desktopFamily'
  const alignment = p.mini ? 'miniAlign' : 'desktopAlign'
  const title = p.mini ? 'Mini 歌词字体' : '桌面歌词字体'
  const weights = [400, 600, 780]
  function toggle(k: 'showUnlock' | 'blur' | 'preview' | 'top' | 'bold', label: string, hint: string) {
    return (
      <PreferenceRow title={label} hint={hint}>
        <PopupSwitch
          id={scope + '-' + k}
          label={label}
          checked={floatingStyle()[k]}
          change={(v) => changeFloating({ [k]: v })}
        />
      </PreferenceRow>
    )
  }
  function step(k: 'size' | 'secondary' | 'gap', label: string, hint: string, min: number, max: number) {
    const current = () => floatingStyle()[k]
    const draft = signal<string | null>(null)
    function commit() {
      const n = Number(draft())
      if (draft()?.trim() && Number.isFinite(n)) changeFloating({ [k]: n })
      draft.set(null)
    }
    return (
      <PreferenceRow title={label} hint={hint}>
        <View
          class="flex-row items-center justify-between rounded-lg"
          style={{ width: 130, height: 34, borderWidth: 1, borderColor: c().outline }}
        >
          <IconButton
            label={'减少' + label}
            size={30}
            glyph={14}
            icon="minus"
            disabled={current() <= min}
            press={() => changeFloating({ [k]: current() - 1 })}
          />
          <Input
            testID={'mini-' + k}
            accessibilityLabel={label}
            value={draft() ?? String(current())}
            onBlur={commit}
            onSubmit={commit}
            onChange={(e) => draft.set(e.value)}
            style={{ flex: 1, height: 32, fontSize: 13, textAlign: 'center', color: c().text }}
          />
          <IconButton
            label={'增加' + label}
            size={30}
            glyph={14}
            icon="plus"
            disabled={current() >= max}
            press={() => changeFloating({ [k]: current() + 1 })}
          />
        </View>
      </PreferenceRow>
    )
  }
  function align() {
    return (
      <PreferenceRow title="文字对齐" hint={p.mini ? 'Mini 模式歌词的对齐方式' : '选择桌面歌词的对齐方式'}>
        <Options
          id={scope + '-align'}
          title="文字对齐"
          options={['左对齐', '居中', '右对齐', '交替'].slice(0, p.mini ? 3 : 4)}
          index={floatingStyle()[alignment]}
          choose={(i) => changeFloating({ [alignment]: i })}
        />
      </PreferenceRow>
    )
  }
  return (
    <>
      {!p.mini && (
        <>
          {toggle('top', '置顶显示', '关闭后歌词窗口不会始终覆盖其他窗口和全屏应用')}
          <Rule />
          {toggle('showUnlock', '锁定时显示解锁按钮', '关闭后可从托盘菜单或此处解锁')}
          <Rule />
          {floatingStyle().locked && (
            <>
              <PreferenceRow title="桌面歌词已锁定" hint="解锁后可拖动歌词窗口并使用控制按钮">
                <Button label="解锁" press={() => changeFloating({ locked: false })} />
              </PreferenceRow>
              <Rule />
            </>
          )}
          <PreferenceRow title="显示布局" hint="选择桌面歌词的排列方式">
            <Options
              id="desktop-layout"
              title="显示布局"
              options={['横排', '竖排']}
              index={Number(floatingStyle().vertical)}
              choose={(i) => changeFloating({ vertical: i === 1 })}
            />
          </PreferenceRow>
          <Rule />
          {toggle('preview', '下一行预览', '未显示翻译和音译时预览下一行歌词')}
          <Rule />
        </>
      )}
      <FontRow
        id={scope + '-family'}
        title={title}
        hint={
          p.mini
            ? 'Mini 模式歌词使用的字体，跟随全局或单独指定'
            : '桌面歌词窗口使用的字体，跟随全局或单独指定'
        }
        value={floatingStyle()[family]}
        change={(v) => changeFloating({ [family]: v })}
      />
      <Rule />
      {!p.mini && (
        <>
          {align()}
          <Rule />
          <PreferenceRow title="文字阴影" hint="提升歌词在不同桌面背景上的可读性">
            <Options
              id="desktop-shadow"
              title="文字阴影"
              options={['关闭', '柔和', '标准', '清晰']}
              index={floatingStyle().shadow}
              choose={(shadow) => changeFloating({ shadow })}
            />
          </PreferenceRow>
          <Rule />
          {toggle('bold', '文字粗体', '使用加粗字重显示歌词')}
          <Rule />
        </>
      )}
      <LyricColors scope={scope} />
      {p.mini && (
        <>
          <Rule />
          {step('size', '主歌词字号', 'Mini 模式主歌词文字大小', 12, 22)}
          <Rule />
          {step('secondary', '副歌词字号', '翻译和音译的文字大小', 10, 18)}
          <Rule />
          {step('gap', '行间距', '主歌词与副歌词之间的间距', 0, 12)}
          <Rule />
          <PreferenceRow title="文字字重" hint="Mini 模式歌词的文字粗细">
            <Options
              id="mini-weight"
              title="文字字重"
              options={['常规', '半粗', '加粗']}
              index={weights.indexOf(floatingStyle().weight)}
              choose={(i) => changeFloating({ weight: weights[i] })}
            />
          </PreferenceRow>
          <Rule />
          {align()}
          <Rule />
          {toggle('blur', '封面模糊背景', '使用当前封面的柔和背景')}
          <Rule />
          <PreferenceRow title="排版与背景" hint="恢复默认字号、字重、行距、对齐和背景">
            <Button
              label="恢复默认"
              press={() => {
                const { size, secondary, gap, weight, miniAlign, blur } = floatingDefaults
                changeFloating({ size, secondary, gap, weight, miniAlign, blur })
              }}
            />
          </PreferenceRow>
        </>
      )}
    </>
  )
}
function LyricPreferences(p: { desktopAt: (y: number, target?: string) => void }) {
  return (
    <>
      <Group title="通用" icon="music-share">
        <PreferenceRow
          title="播放栏动态歌词"
          hint="播放时在歌名和歌手的位置显示当前歌词，鼠标悬停时恢复歌曲信息"
        >
          <PopupSwitch
            id="dynamic-lyrics"
            label="播放栏动态歌词"
            checked={lyricOptions().player}
            change={(player) => setLyricOptions({ player })}
          />
        </PreferenceRow>
        <Rule />
        <PreferenceRow
          title="歌词吸附"
          hint="调整进度时，距下一句 2.5 秒内对齐下一句，否则回到当前句首，最多回退 10 秒"
        >
          <PopupSwitch
            id="snap-lyrics"
            label="歌词吸附"
            checked={lyricOptions().snap}
            change={(snap) => setLyricOptions({ snap })}
          />
        </PreferenceRow>
        {(['translation', 'romanization'] as const).map((k, i) => (
          <>
            <Rule />
            <PreferenceRow title={i ? '显示音译' : '显示翻译'} hint={i ? '有音译时显示' : '有翻译时显示'}>
              <PopupSwitch
                id={'lyric-' + k}
                label={i ? '显示音译' : '显示翻译'}
                checked={secondaryLines()[k]}
                change={() => toggleSecondary(k)}
              />
            </PreferenceRow>
          </>
        ))}
        <Rule />
        <PreferenceRow title="音译样式" hint="各歌词视图显示音译的方式">
          <Options
            id="romanization-style"
            title="音译样式"
            options={['独立一行', '注音']}
            index={Number(secondaryLines().ruby)}
            choose={(i) => {
              if (secondaryLines().ruby !== !!i) toggleSecondary('ruby')
            }}
          />
        </PreferenceRow>
        <Rule />
        <PreferenceRow title="歌词文字转换" hint="对歌词文本进行简繁转换">
          <Options
            id="lyric-conversion"
            title="歌词文字转换"
            options={['原文', '简体', '繁体', '繁体异体字', '台湾繁体', '香港繁体']}
            index={profiles.indexOf(lyricProfile())}
            choose={(i) => setLyricProfile(profiles[i])}
          />
        </PreferenceRow>
        <Rule />
        <Timing />
        <Rule />
        <Timing step />
        <Rule />
        <LyricFilter />
      </Group>
      <Group title="播放页" icon="play">
        <FontRow
          id="lyric-family"
          title="播放页歌词字体"
          hint="播放页歌词使用的字体，跟随全局或单独指定"
          value={lyricOptions().family}
          change={(family) => setLyricOptions({ family })}
        />
        <Rule />
        <LyricColors />
        <Rule />
        <PreferenceRow title="背景样式" hint="选择纯色、封面效果或随专辑配色变化的动态背景">
          <Select
            id="playback-background"
            title="背景样式"
            width={180}
            value={background()}
            choices={Object.entries(backgrounds).map(([id, label]) => ({ id, label }))}
            change={(k) => changeBackground(k as Background)}
          />
        </PreferenceRow>
        {dynamic() && (
          <>
            <Rule />
            <PreferenceRow title="背景帧率" hint="选择“不限制”时，动态背景跟随屏幕刷新率，可能增加耗电">
              <Select
                id="background-fps"
                title="背景帧率"
                width={180}
                value={String(lyricOptions().fps)}
                choices={[
                  { id: '30', label: '30 FPS' },
                  { id: '60', label: '60 FPS' },
                  { id: '0', label: '不限制' },
                ]}
                change={(v) => setLyricOptions({ fps: Number(v) })}
              />
            </PreferenceRow>
            {background() === 'flow' && (
              <>
                <Rule />
                <PreferenceRow title="低频脉动" hint="让背景随音乐低频轻微缩放">
                  <PopupSwitch
                    id="bass-pulse"
                    label="低频脉动"
                    checked={lyricOptions().bass}
                    change={(bass) => setLyricOptions({ bass })}
                  />
                </PreferenceRow>
              </>
            )}
            <Rule />
            <PreferenceRow title="暂停时冻结背景">
              <PopupSwitch
                id="freeze-background"
                label="暂停时冻结背景"
                checked={lyricOptions().freeze}
                change={(freeze) => setLyricOptions({ freeze })}
              />
            </PreferenceRow>
          </>
        )}
      </Group>
      <View testID="desktop-section" onLayout={(e) => p.desktopAt(e.bounds.origin.y)}>
        <Group title="桌面歌词" icon="device-desktop">
          <PreferenceRow title="桌面歌词">
            <PopupSwitch
              id="desktop-lyrics-switch"
              label="桌面歌词"
              checked={floatingStyle().desktopEnabled}
              change={(desktopEnabled) => changeFloating({ desktopEnabled })}
            />
          </PreferenceRow>
          <Rule />
          <FloatingOptions />
        </Group>
      </View>
      {platform.os === 'windows' && (
        <View testID="taskbar-section" onLayout={(e) => p.desktopAt(e.bounds.origin.y, 'taskbar')}>
          <Group title="任务栏歌词" icon="layout-bottombar"><TaskOptions /></Group>
        </View>
      )}
      {platform.os === 'macos' && (
        <View testID="menu-section" onLayout={(e) => p.desktopAt(e.bounds.origin.y, 'menubar')}>
          <Group title="菜单栏歌词" icon="layout-navbar">
            <MenuOptions />
          </Group>
        </View>
      )}
      <Group title="Mini 歌词" icon="picture-in-picture">
        <FloatingOptions mini />
      </Group>
      <Group title="动态歌词壁纸" icon="photo">
        <WallOptions />
      </Group>
    </>
  )
}
function WindowOptions() {
  const login = signal(false),
    busy = signal(true),
    failure = signal('')
  async function syncLogin(value?: boolean) {
    busy.set(true)
    failure.set('')
    try {
      if (value !== undefined) await Application.setLaunchAtLogin(value)
      login.set(await Application.launchAtLogin())
      if (value !== undefined && value !== login()) failure.set('开机自启动未生效，请检查系统登录项设置')
    } catch (error) {
      failure.set('无法访问系统登录项，' + String(error))
    } finally {
      busy.set(false)
    }
  }
  void syncLogin()
  return (
    <View class="gap-6">
      <Group title="窗口行为" icon="picture-in-picture">
        <PreferenceRow title="记住窗口大小" hint="下次启动时恢复窗口大小和位置">
          <PopupSwitch
            label="记住窗口大小"
            id="remember-window"
            checked={rememberWindow()}
            change={(v) => {
              rememberWindow.set(v)
              saveShell()
            }}
          />
        </PreferenceRow>
        <Rule />
        <PreferenceRow title="关闭行为" hint="点击窗口关闭按钮时的应用行为">
          <Options
            id="close-behavior"
            title="关闭行为"
            options={['最小化到托盘', '彻底退出程序']}
            index={windowPrefs().closeToTray ? 0 : 1}
            choose={(i) => changeBehavior({ closeToTray: i === 0 })}
          />
        </PreferenceRow>
      </Group>
      {platform.os === 'macos' && (
        <Group title="系统集成" icon="settings">
          <PreferenceRow
            title="后台运行时在 Dock 栏中隐藏"
            hint="关闭窗口后隐藏 Dock 图标，恢复窗口时重新显示，仅在「最小化到托盘」时生效"
          >
            <PopupSwitch
              id="hide-dock"
              label="后台运行时在 Dock 栏中隐藏"
              checked={windowPrefs().hideDock}
              disabled={!windowPrefs().closeToTray}
              change={(hideDock) => changeBehavior({ hideDock })}
            />
          </PreferenceRow>
          <Rule />
          <PreferenceRow
            title="后台运行时在菜单栏中隐藏"
            hint="关闭窗口后隐藏菜单栏图标及歌词，恢复窗口时按歌词开关重新显示；仅在「最小化到托盘」时生效"
          >
            <PopupSwitch
              id="hide-menu"
              label="后台运行时在菜单栏中隐藏"
              checked={windowPrefs().hideMenu}
              disabled={!windowPrefs().closeToTray}
              change={(hideMenu) => changeBehavior({ hideMenu })}
            />
          </PreferenceRow>
          {windowPrefs().hideMenu && windowPrefs().hideDock && (
            <Label
              text="最小化到托盘且两个图标均隐藏时，可通过 Finder、Spotlight 或显示窗口全局快捷键恢复。"
              color={c().secondary}
              size={12}
            />
          )}
        </Group>
      )}
      {platform.os === 'windows' && (
        <Group title="系统集成" icon="settings">
          <PreferenceRow title="任务栏播放进度" hint="在任务栏显示播放进度">
            <PopupSwitch
              id="task-progress"
              label="任务栏播放进度"
              checked={windowPrefs().taskProgress}
              change={(taskProgress) => changeBehavior({ taskProgress })}
            />
          </PreferenceRow>
        </Group>
      )}
      <Group title="启动行为" icon="play">
        <PreferenceRow title="开机自启动" hint="登录系统时自动启动应用">
          <PopupSwitch
            id="auto-launch"
            label="开机自启动"
            checked={login()}
            disabled={busy()}
            change={(v) => void syncLogin(v)}
          />
        </PreferenceRow>
        <Rule />
        <PreferenceRow title="启动时最小化到托盘" hint="启动后隐藏主窗口，在托盘中运行">
          <PopupSwitch
            id="start-minimized"
            label="启动时最小化到托盘"
            checked={windowPrefs().startMinimized}
            change={(startMinimized) => changeBehavior({ startMinimized })}
          />
        </PreferenceRow>
        {!!failure() && <Label text={failure()} color="#ef4444" size={12} />}
      </Group>
    </View>
  )
}
function Body(p: { section: Category }) {
  const key = p.section[0]
  if (key === 'network') return <Network />
  if (key === 'experimental') return <Diagnostics />
  if (key === 'plugins') return <Plugins />
  if (key === 'cast') return <Devices cast />
  if (key === 'interface') return <Interface />
  if (key === 'playback')
    return (
      <>
        <PreferenceRow title="播放时载入队列" hint="单击或双击播放歌曲时，选择要载入的歌曲范围">
          <Options
            id="queue-mode"
            title="播放时载入队列"
            options={[fontScale() > 1.25 ? '当前列表' : '当前歌曲所在列表', '仅当前歌曲']}
            index={singleSelection() ? 1 : 0}
            choose={(i) => {
              singleSelection.set(i === 1)
              saveSettings()
            }}
          />
        </PreferenceRow>
        <Rule />
        <SwitchRow
          name="autoplay"
          title="启动时自动播放"
          hint={engine().autoplay ? '打开应用后自动播放上次的歌曲' : '打开应用后保持暂停'}
        />
        <Rule />
        <SwitchRow
          name="remember"
          title="记住播放进度"
          hint="普通歌曲只记最近一首。专辑、有声、歌手和歌单分别保存进度，续播时回退 3 秒。"
        />
        {engine().remember && (
          <>
            <Rule />
            <SwitchRow
              name="resumeAuto"
              title="定位后自动续播"
              hint={
                engine().resumeAuto
                  ? '点击续播记录后，跳到上次听的歌曲并继续播放'
                  : '点击续播记录后，只定位到上次听的歌曲'
              }
            />
            <Rule />
            <SwitchRow
              name="resumeCards"
              title="显示续播卡"
              hint="在选定的页面提示上次听到的位置，关闭后仍可在播放历史中查看"
            />
            {engine().resumeCards && (
              <>
                <SwitchRow name="resumeSearch" title="搜索结果中显示匹配的续播卡" />
                <SwitchRow name="resumeDetail" title="进入详情页时显示续播卡" />
                <SwitchRow name="resumeList" title="在歌曲列表中播放时提示续播" />
                {engine().resumeList && (
                  <NumberRow
                    name="resumeSeconds"
                    title="播放提示停留时间"
                    hint=""
                    min={3}
                    max={60}
                    step={1}
                  />
                )}
              </>
            )}
          </>
        )}
        <Rule />
        <QualityOptions />
        <Rule />
        <Transitions />
        <Rule />
        <SwitchRow name="fade" title="播放淡入淡出" hint="播放、恢复时淡入，暂停时淡出" />
        {engine().fade && (
          <>
            <Rule />
            <NumberRow
              title="淡入淡出时长"
              name="fadeMs"
              hint="每次淡入或淡出的时长，0 毫秒表示立即切换"
              unit="ms"
              min={0}
              max={3000}
              step={50}
            />
          </>
        )}
        <Rule />
        <SwitchRow name="normalize" title="音量均衡" hint="自动平衡不同歌曲的播放响度" />
        {engine().normalize && (
          <>
            <Rule />
            <PreferenceRow title="参考响度" hint="设定歌曲的目标响度，仅对带有响度信息的音源生效">
              <View class="flex-row items-center gap-2" style={{ width: 192 }}>
                <Range
                  label="参考响度"
                  max={12}
                  step={1}
                  value={20 + engine().reference}
                  set={(v) => void setEngine({ reference: v - 20 })}
                />
                <Label size={12} text={engine().reference + ' LUFS'} />
              </View>
            </PreferenceRow>
          </>
        )}
        <Rule />
        <GainControl />
        <Rule />
        <PreferenceRow title="默认 MV 画质" hint="新打开的 MV 默认使用此画质">
          <Options
            id="default-resolution"
            title="默认 MV 画质"
            index={resolutions.indexOf(engine().mvResolution)}
            options={resolutions.map((v) => v + 'P')}
            choose={(i) => void setEngine({ mvResolution: resolutions[i] })}
          />
        </PreferenceRow>
        <Rule />
        <SwitchRow
          name="mvFallback"
          title="音频播放失败时尝试 MV 音频"
          hint="尝试曲库 MV 音轨并从头播放，可能与原曲版本不同"
        />
        <Rule />
        <Affinity />
        <Rule />
        <SwitchRow name="autoNext" title="自动跳过错误" hint="音频播放失败后自动切换到下一首" />
        {engine().autoNext && (
          <>
            <Rule />
            <NumberRow
              name="delay"
              title="失败后切换延迟"
              hint="给用户留出确认失败状态的时间，再自动切换"
              min={0}
              max={600}
              step={1}
            />
            <Rule />
            <NumberRow
              name="attempts"
              title="最大自动切换次数"
              hint="连续失败时最多自动尝试的次数，避免无限跳歌"
              min={1}
              max={999}
              step={1}
              unit="次"
            />
          </>
        )}
        {platform.os === 'macos' && (
          <>
            <Rule />
            <SwitchRow name="preventSleep" title="防止系统休眠" hint="播放音乐时阻止系统进入睡眠" />
          </>
        )}
      </>
    )
  if (key === 'player')
    return (
      <>
        <Reader />
        <Rule />
        <PreferenceRow title="本地音乐">
          <Button label="添加本地音乐" icon="folder-open" press={pick} />
          <Button label="查看本地音乐" press={() => go('local')} />
        </PreferenceRow>
      </>
    )
  if (key === 'spatialAudio')
    return (
      <>
        <Effects />
        <Rule />
        <PreferenceRow title="均衡器">
          <Button label="音效" icon="adjustments-horizontal" press={() => go('effects')} />
        </PreferenceRow>
      </>
    )

  if (key === 'audioDevice') return <Devices />
  if (key === 'shortcuts') return <Shortcuts />
  return <About />
}
function Categories(p: {
  options: Category[]
  current: string
  choose: (key: string) => void
  compact: boolean
  small: boolean
}) {
  let scroll: ScrollRef | undefined
  const offset = signal(0),
    width = signal(0)
  // Keep a common stride even when a search hides the longest category.
  // Allow for the 16pt glyph, 6pt gap and two 8pt insets in small windows.
  const longest = Math.max(...sections.map(([, label]) => label.length))
  const smallWidth = () => Math.max(100, 40 + Math.ceil(longest * 12 * fontScale()))
  // Keep Next's 116pt compact tab unless enlarged type needs more room.
  const outer = signal(0)
  const tabWidth = () => Math.max(116, smallWidth())
  const available = () => Math.max(0, outer() - 80)
  const gutter = () =>
    Math.max(0, (available() - Math.max(1, Math.floor((available() + 3) / stride())) * stride() + 3) / 2)
  const stride = () => tabWidth() + 3
  const end = () => Math.max(0, p.options.length * stride() - 3 - width())
  const move = (delta: number) =>
    scroll?.scrollTo({ x: Math.max(0, Math.min(end(), offset() + stride() * delta)), animated: false })
  effect(() => {
    const i = p.options.findIndex((t) => t[0] === p.current)
    if (!p.compact || !width() || i < 0) return
    const left = i * stride()
    const current = untracked(offset)
    if (left < current || left + tabWidth() > current + width()) {
      const x = Math.max(0, Math.min(left, Math.max(current, left + tabWidth() - width())))
      scroll?.scrollTo({ x, animated: false })
    }
  })
  return (
    <View
      class="py-1"
      onLayout={(e) => outer.set(e.bounds.size.width)}
      classList={{ 'flex-row items-center h-[46px] pr-2': p.compact, 'pl-1 pr-4': !p.compact }}
      style={{ width: p.compact ? undefined : p.small ? smallWidth() + 20 : 188 }}
    >
      {p.compact && (
        <IconButton
          label="上一组设置"
          icon="chevron-left"
          size={36}
          disabled={offset() <= 0}
          press={() => move(-1)}
        />
      )}
      <Scroll
        ref={(v) => (scroll = v)}
        horizontal={p.compact}
        testID="settings-navigation"
        style={{ marginHorizontal: p.compact ? gutter() : 0 }}
        class="flex-1"
        scrollbar={false}
        onLayout={(e) => width.set(e.bounds.size.width)}
        onScroll={(e) => offset.set(e.offset.x)}
      >
        <View class="gap-[3px]" classList={{ 'flex-row': p.compact }}>
          {p.options.map(([id, label, icon]) => (
            <CategoryButton
              id={id}
              label={label}
              icon={icon}
              active={p.current === id}
              width={p.compact ? tabWidth() : undefined}
              small={p.small}
              choose={p.choose}
            />
          ))}
        </View>
      </Scroll>
      {p.compact ? (
        <IconButton
          label="下一组设置"
          icon="chevron-right"
          size={36}
          disabled={offset() >= end()}
          press={() => move(1)}
        />
      ) : (
        <View class="absolute right-0 inset-y-0 w-px" style={{ backgroundColor: c().subtleBorder }} />
      )}
    </View>
  )
}
function CategoryButton(p: {
  id: string
  label: string
  icon: Glyph
  active: boolean
  width?: number
  small: boolean
  choose: (id: string) => void
}) {
  const hover = signal(false)
  return (
    <View
      role="button"
      accessibilityLabel={p.label}
      accessibilityState={{ selected: p.active }}
      focusable
      testID={'settings-' + p.id}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      onPress={() => p.choose(p.id)}
      class="flex-row items-center h-[38px] rounded-md"
      style={{
        width: p.width,
        paddingHorizontal: p.small ? 8 : 12,
        gap: p.small ? 6 : 10,
        cursor: 'pointer',
        backgroundColor: p.active ? c().accent + '24' : hover() ? c().hover : 'transparent',
      }}
    >
      <Icon
        id={'settings-' + p.id + '-icon'}
        name={p.icon}
        size={16}
        color={p.active ? c().accent : hover() ? c().text : c().secondary}
      />
      <Label
        text={p.label}
        size={p.small ? 12 : 13}
        weight={600}
        color={p.active ? c().accent : hover() ? c().text : c().secondary}
      />
    </View>
  )
}
function SettingsContent(p: { width: number; initial: string; cancelRef: (fn: () => void) => void }) {
  const progress = createAnimatedValue(0),
    expansion = signal(0)
  const query = signal(''),
    expanded = signal(false),
    chosen = signal(['desktop', 'menubar', 'taskbar'].includes(p.initial) ? 'lyric' : p.initial)
  let locateDesktop = ['desktop', 'menubar', 'taskbar'].includes(p.initial)
  effect(() => {
    const target = expanded() ? 1 : 0
    if (reduceMotion()) {
      progress.set(target)
      return
    }
    let stopped = false
    async function sample() {
      const value = await progress.getValue()
      if (stopped) return
      expansion.set(value)
      if (value !== target) requestAnimationFrame(sample)
    }
    void progress.timing(target, { duration: target ? 250 : 200, easing: [0.4, 0, 0.2, 1] })
    requestAnimationFrame(sample)
    return () => {
      stopped = true
    }
  })
  const filtered = computed(() =>
    sections.filter(([key, title, , words]) => normalize(key + title + words).includes(normalize(query()))),
  )
  const entry = computed(() => filtered().find((s) => s[0] === chosen()) ?? filtered()[0])
  const compact = () => p.width < 560,
    small = () => p.width <= 640
  let input: InputRef | undefined, content: ScrollRef | undefined
  const clear = () => {
    query.set('')
    chosen.set('interface')
    expanded.set(false)
    input?.blur()
  }
  p.cancelRef(() => (expanded() ? clear() : close()))
  function select(id: string) {
    chosen.set(id)
    content?.scrollTo({ y: 0, animated: false })
  }
  effect(() => {
    entry()
    content?.scrollTo({ y: 0, animated: false })
  })
  return (
    <>
      <View class="h-[54px] px-5 flex-row items-center gap-2.5">
        <Label text="偏好设置" size={18} weight={700} />
        {!small() && <Label text="全局设置" size={11} color={c().secondary} />}
        <View class="flex-1" />
        <View class="h-[30px] items-end" style={{ width: Math.min(236, p.width / 3) }}>
          <View
            class="absolute right-0 flex-row items-center rounded-md overflow-hidden"
            style={{
              width:
                30 + (Math.min(236, p.width / 3) - 30) * (reduceMotion() ? Number(expanded()) : expansion()),
              opacity: progress,
              pointerEvents: expanded() ? 'auto' : 'none',
              backgroundColor: c().muted,
            }}
          >
            <Input
              ref={(v) => (input = v)}
              testID="settings-search"
              accessibilityLabel="搜索设置"
              placeholder="搜索设置"
              value={query()}
              onChange={(e) => {
                query.set(e.value)
                chosen.set('')
              }}
              onBlur={() => {
                if (!query().trim()) expanded.set(false)
              }}
              style={{
                flex: 1,
                height: 30,
                fontSize: 12,
                fontWeight: 500,
                paddingHorizontal: 12,
                paddingVertical: 0,
                borderWidth: 0,
                outlineWidth: 0,
                color: c().text,
                placeholderColor: c().secondary,
              }}
            />
            {!!query() && (
              <IconButton
                label="清空搜索"
                icon="x"
                size={24}
                glyph={14}
                press={() => {
                  query.set('')
                  chosen.set('interface')
                  input?.focus()
                }}
              />
            )}
          </View>
          {!expanded() && (
            <IconButton
              id="settings-search-open"
              icon="search"
              label="搜索设置"
              size={30}
              glyph={18}
              press={() => {
                expanded.set(true)
                requestAnimationFrame(() => input?.focus())
              }}
            />
          )}
        </View>
        <IconButton icon="x" label="关闭设置" size={30} glyph={18} press={close} />
      </View>
      <View
        class="flex-1 min-h-0 mt-1"
        classList={{ 'flex-row': !compact() }}
        style={{ marginLeft: small() ? 8 : 16, marginBottom: small() ? 10 : 16 }}
      >
        <Categories
          options={filtered()}
          current={entry()?.[0] ?? ''}
          compact={compact()}
          small={small()}
          choose={select}
        />
        <Scroll
          ref={(v) => (content = v)}
          class="flex-1 min-h-0"
          testID="settings-content"
          scrollbar={scrollTheme()}
          contentStyle={{ paddingLeft: 18, paddingRight: 16, paddingTop: 14, paddingBottom: 20 }}
        >
          {entry() ? (
            <View class="gap-7" testID={'section-' + entry()![0]}>
              {entry()![0] === 'lyric' ? (
                <LyricPreferences
                  desktopAt={(y, target = 'desktop') => {
                    if (!locateDesktop || p.initial !== target || y <= 0) return
                    locateDesktop = false
                    content?.scrollTo({ y, animated: false })
                  }}
                />
              ) : entry()![0] === 'window' ? (
                <WindowOptions />
              ) : (
                <Group icon={entry()![2]} title={entry()![1]}>
                  {bodyFor(entry()!)}
                </Group>
              )}
            </View>
          ) : (
            <View class="items-center justify-center gap-3 h-56">
              <Icon name="search" size={22} />
              <Label text="没有找到匹配的设置" weight={500} />
              <Button label="清空搜索" press={clear} />
            </View>
          )}
        </Scroll>
      </View>
    </>
  )
}
function bodyFor(section: Category) {
  return <Body section={section} />
}
export function Preferences() {
  let cancel = close
  const width = () => Math.min(820, windowSize().width - (windowSize().width <= 640 ? 16 : 48))
  return (
    <Modal
      id="preferences"
      nativeDialogs
      open={[
        'settings',
        'desktop-preferences',
        'menubar-preferences',
        'taskbar-preferences',
        'lyric-preferences',
        'plugins-preferences',
        'cast-preferences',
      ].includes(popup())}
      width={width()}
      height={Math.min(620, windowSize().height - (windowSize().width <= 640 ? 32 : 96))}
      close={close}
      cancel={() => cancel()}
    >
      {() => (
        <SettingsContent
          width={width()}
          initial={popup().endsWith('-preferences') ? popup().split('-')[0] : 'interface'}
          cancelRef={(v) => (cancel = v)}
        />
      )}
    </Modal>
  )
}
