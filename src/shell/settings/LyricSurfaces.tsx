import { platform, View, signal } from 'nsh'
import { Input } from 'nsh/base'
import { displays } from 'nsh/desktop'
import { IconButton } from '../../ui/controls'
import { Select } from '../../ui/Select'
import { floatingPalette as c } from '../../ui/theme'
import { LyricColors } from '../LyricColors'
import { FontRow } from './FontRow'
import { PopupSwitch } from '../PopupControls'
import { PreferenceRow, Rule } from '../PreferenceRow'
import {
  menuStyle as menu, taskStyle as task, changeTask, singleEffective, taskSize,wallAvailable,
  wallStyle as wall,
  changeMenu,
  changeWall,
  changeScreen,
  rates,
  effectiveFps,
} from '../surfaceSettings'

function Spin(p: {
  id: string
  title: string
  hint?: string
  value: number
  min: number
  max: number
  step: number
  change: (n: number) => void
}) {
  const draft = signal<string | null>(null)
  function commit(v?: number) {
    const text = draft()
    draft.set(null)
    if (v === undefined && !text?.trim()) return
    const number = v ?? Number(text)
    if (Number.isFinite(number)) p.change(Math.max(p.min, Math.min(p.max, Math.round(number))))
  }
  return (
    <PreferenceRow title={p.title} hint={p.hint}>
      <View
        class="flex-row items-center rounded-md"
        style={{ width: 130, height: 36, borderWidth: 1, borderColor: c().outline }}
      >
        <IconButton
          id={p.id + '-minus'}
          label={'减少' + p.title}
          icon="minus"
          size={30}
          glyph={14}
          disabled={p.value <= p.min}
          press={() => commit(p.value - p.step)}
        />
        <Input
          testID={p.id}
          accessibilityLabel={p.title}
          value={draft() ?? String(p.value)}
          onChange={(e) => draft.set(e.value)}
          onBlur={() => commit()}
          onSubmit={() => commit()}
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
        <IconButton
          id={p.id + '-plus'}
          label={'增加' + p.title}
          icon="plus"
          size={30}
          glyph={14}
          disabled={p.value >= p.max}
          press={() => commit(p.value + p.step)}
        />
      </View>
    </PreferenceRow>
  )
}
function Choice(p: {
  id: string
  title: string
  hint?: string
  items: string[]
  value: number
  change: (n: number) => void
}) {
  return (
    <PreferenceRow title={p.title} hint={p.hint}>
      <Select
        id={p.id}
        title={p.title}
        width={180}
        choices={p.items.map((label, i) => ({ id: String(i), label }))}
        value={String(p.value)}
        change={(v) => p.change(Number(v))}
      />
    </PreferenceRow>
  )
}
export function MenuOptions() {
  function toggle(k: 'enabled' | 'wordByWord' | 'scrolling', title: string, hint: string) {
    return (
      <PreferenceRow title={title} hint={hint}>
        <PopupSwitch
          id={'menu-' + k}
          label={title}
          checked={menu()[k]}
          change={(v) => changeMenu({ [k]: v })}
        />
      </PreferenceRow>
    )
  }
  function choose(
    k:
      | 'displayMode'
      | 'secondaryContent'
      | 'colorMode'
      | 'secondaryColorMode'
      | 'idleBehavior'
      | 'pauseBehavior',
    title: string,
    items: string[],
    hint: string,
  ) {
    return (
      <Choice
        id={'menu-' + k}
        title={title}
        items={items}
        hint={hint}
        value={menu()[k]}
        change={(v) => changeMenu({ [k]: v })}
      />
    )
  }
  const colors = ['跟随系统', '跟随封面', '自定义']
  return (
    <>
      {toggle('enabled', '启用菜单栏歌词', '在 macOS 菜单栏显示歌词，鼠标移入时显示播放控制')}
      <Rule />
      <Choice
        id="menu-displayMode"
        title="显示模式"
        items={[
          '原文',
          ['译文优先', '音译优先', '副行优先'][menu().secondaryContent],
          '单行双语',
          '双行双语',
        ]}
        hint="没有所选副行时显示原文；双行字号根据菜单栏高度自动调整，副行小于原文"
        value={menu().displayMode}
        change={(displayMode) => changeMenu({ displayMode })}
      />
      <Rule />
      {choose(
        'secondaryContent',
        '副行内容',
        ['译文', '音译', '音译 / 译文'],
        '普通模式可显示音译 / 译文；显示注音时只保留原文与上方注音，隐藏译文',
      )}
      <Rule />
      <Spin
        id="menu-width"
        title="最大宽度"
        hint="固定歌词区域宽度，长句在区域内省略或滚动；菜单栏拥挤时可调小（128 - 800 点）"
        min={128}
        max={800}
        step={20}
        value={menu().maxWidth}
        change={(maxWidth) => changeMenu({ maxWidth })}
      />
      <Rule />
      <FontRow
        id="menu-font"
        title="菜单栏歌词字体"
        hint="跟随全局或单独指定菜单栏歌词的字体"
        value={menu().family}
        change={(family) => changeMenu({ family })}
      />
      <Rule />
      <Spin
        id="menu-size"
        title="歌词字号"
        min={10}
        max={22}
        step={1}
        value={menu().fontSize}
        change={(fontSize) => changeMenu({ fontSize })}
      />
      <Rule />
      <Choice
        id="menu-weight"
        title="歌词字重"
        items={['常规', '中等', '半粗', '粗体']}
        value={menu().fontWeight / 100 - 4}
        change={(v) => changeMenu({ fontWeight: 400 + 100 * v })}
      />
      <Rule />
      {choose('colorMode', '原文颜色', colors, '跟随系统可自动适应菜单栏的深浅外观')}
      {choose(
        'secondaryColorMode',
        '副行颜色',
        colors,
        '译文、音译共用副行颜色；跟随系统时使用菜单栏正文色的80%不透明度',
      )}
      {menu().colorMode === 2 && (
        <PreferenceRow title="自定义原文颜色">
          <LyricColors
            custom={{
              name: '原文颜色',
              value: menu().primaryColor,
              change: (primaryColor) => changeMenu({ primaryColor }),
            }}
          />
        </PreferenceRow>
      )}
      {menu().secondaryColorMode === 2 && (
        <PreferenceRow title="自定义副行颜色">
          <LyricColors
            custom={{
              name: '副行颜色',
              value: menu().secondaryColor,
              change: (secondaryColor) => changeMenu({ secondaryColor }),
            }}
          />
        </PreferenceRow>
      )}
      <Rule />
      <Spin
        id="menu-opacity"
        title="不透明度"
        min={20}
        max={100}
        step={5}
        value={menu().opacity}
        change={(opacity) => changeMenu({ opacity })}
      />
      <Rule />
      {toggle('wordByWord', '逐字进度', '逐字歌词按真实时间着色，普通歌词整行显示')}
      <Rule />
      {toggle('scrolling', '长句滚动', '关闭时省略超出部分；暂停或减少动态效果时停止滚动')}
      <Rule />
      {choose(
        'idleBehavior',
        '无歌词或间奏时',
        ['显示歌名', '保留上一句', '隐藏'],
        '歌词过滤、文字转换和时间偏移沿用通用歌词设置',
      )}
      <Rule />
      {choose('pauseBehavior', '暂停时', ['保持显示', '降低不透明度', '隐藏'], '')}
    </>
  )
}
export function WallOptions() {
  const available = wallAvailable
  function choose(k: 'follow' | 'hidePaused' | 'opaque' | 'palette', title: string, items: string[]) {
    return (
      <Choice
        id={'wall-' + k}
        title={title}
        items={items}
        value={wall()[k]}
        change={(v) => changeWall({ [k]: v })}
      />
    )
  }
  return (
    <>
      <PreferenceRow
        title="启用动态歌词壁纸"
        hint={available() ? '将歌词显示在桌面背景上，可与桌面歌词同时使用' : platform.os==='linux'?'需要 X11 或支持图层协议并安装 gtk4-layer-shell 的 Wayland 桌面':'当前平台暂不支持动态歌词壁纸'}
      >
        <PopupSwitch
          id="enableWallpaper"
          disabled={!available()}
          label="动态歌词壁纸"
          checked={available() && wall().enabled}
          change={(enabled) => changeWall({ enabled })}
        />
      </PreferenceRow>
      {available() && wall().enabled && (
        <>
          {displays().map((display, i) => {
            const config = () => wall().displays[display.id] ?? { enabled: true, fps: 60 }
            const title = display.name || '显示器 ' + (i + 1)
            return (
              <PreferenceRow title={title} hint="壁纸帧率">
                <Select
                  id={'wall-fps-' + i}
                  title={title + ' 壁纸帧率'}
                  width={130}
                  disabled={!config().enabled}
                  value={String(effectiveFps(config().fps, display.refreshRate))}
                  choices={rates(display.refreshRate).map((n) => ({
                    id: String(n),
                    label: n ? n + ' FPS' : '不限制',
                  }))}
                  change={(fps) => changeScreen(display.id, { fps: Number(fps) })}
                />
                <PopupSwitch
                  id={'wall-screen-' + i}
                  label={title}
                  checked={config().enabled}
                  change={(enabled) => changeScreen(display.id, { enabled })}
                />
              </PreferenceRow>
            )
          })}
          {choose('follow', '显示内容', ['仅歌词', '跟随播放页'])}
          {choose('hidePaused', '暂停时', ['暂停壁纸', '隐藏壁纸'])}
          {!wall().follow && (
            <>
              {choose('palette', '配色', ['月白', '暖杏', '天蓝', '薄荷'])}
              {choose('opaque', '桌面背景', ['透出系统壁纸', '使用封面色'])}
              <Spin
                id="wall-dim"
                title="背景压暗（%）"
                min={0}
                max={90}
                step={5}
                value={wall().dim}
                change={(dim) => changeWall({ dim })}
              />
              <Spin
                id="wall-dust"
                title="浮尘数量"
                min={0}
                max={100}
                step={5}
                value={wall().dust}
                change={(dust) => changeWall({ dust })}
              />
            </>
          )}
        </>
      )}
    </>
  )
}

export function TaskOptions(){
 const toggle=(k:'enabled'|'singleLine'|'showTranslation'|'wordByWord',title:string,hint:string,disabled=false)=>(
   <PreferenceRow title={title} hint={hint}>
    <PopupSwitch id={'taskbar-'+k} label={title} checked={!disabled&&task()[k]} disabled={disabled} change={v=>changeTask({[k]:v})}/>
   </PreferenceRow>
 )
 const choose=(k:'position'|'playingDisplay'|'pausedDisplay',title:string,items:string[],hint?:string)=>(
   <Choice id={'taskbar-'+k} title={title} hint={hint} items={items} value={task()[k]} change={v=>changeTask({[k]:v})}/>
 )
 return <>
 {toggle('enabled','启用任务栏歌词','在任务栏空闲区域显示当前歌词，自动避开按钮与托盘')}
 <Rule/>
 {choose('position','显示位置',['自动靠左','自动靠右','固定靠左','固定靠右','手动拖拽','空闲区居中'],'自动模式优先显示在所选一侧，空间不足时换到另一侧。固定模式贴住任务栏边缘，拖拽模式可手动摆放')}
 <Rule/>
 {choose('playingDisplay','播放时显示',['封面','歌词','封面+歌词'])}
 <Rule/>
 {choose('pausedDisplay','暂停时显示',['封面','歌曲','封面+歌曲','封面+歌词'])}
 <Rule/>
 <Spin id="taskbar-width" title="最大宽度" hint="超出空闲区域时自动收缩（160 - 800 像素）" value={task().maxWidth} min={160} max={800} step={20} change={maxWidth=>changeTask({maxWidth})}/>
 <Rule/>
 <Spin id="taskbar-offset" title="歌曲信息偏移高度" hint="展开时歌曲信息向上避开进度条的高度，0 为垂直居中（0 - 6 逻辑像素）" min={0} max={6} step={1} value={task().infoOffset} change={infoOffset=>changeTask({infoOffset})}/>
 <Rule/>
 <FontRow id="taskbar-font" title="任务栏歌词字体" hint="任务栏歌词条使用的字体，跟随全局或单独指定" value={task().family} change={family=>changeTask({family})}/>
 <Rule/>
 <Spin id="taskbar-size" title="歌词字号" hint={singleEffective(task())?'单行字号为 11 至 48 像素，实际大小受任务栏高度限制':'字号为 11 至 22 像素，高度不足时只显示一行'} min={11} max={singleEffective(task())?48:22} step={1} value={taskSize(task())} change={fontSize=>changeTask({fontSize})}/>
 {task().playingDisplay!==0&&<><Rule/>{toggle('singleLine','单行模式','只显示当前歌词，隐藏翻译、音译和下一句')}</>}
 <Rule/>
 {toggle('showTranslation','显示翻译','歌词带翻译时在任务栏内一并显示',singleEffective(task()))}
 <Rule/>
 <LyricColors taskbar/>
 <Rule/>
 {toggle('wordByWord','逐字进度','逐字歌词按时间着色，普通歌词整行高亮')}
 </>
}
