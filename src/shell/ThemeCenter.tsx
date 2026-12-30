import { preview,registered,selectedTheme,currentTheme, ThemeSurface, PluginThemes } from '../plugins/Surfaces'
import { policy, setTheme, messageOf } from '../plugins/runtime'
import { toast } from '../state'
import { cleanup, effect, computed, Image, Scroll, signal, View, windowSize } from 'nsh'
import { AppData } from 'noxus-native'
import { artwork } from '../music'
import { saveShell } from '../state'
import { Icon, IconButton, Label, Range, Button } from '../ui/controls'
import { Modal } from '../ui/Surface'
import { scrollTheme } from '../ui/Page'
import {
  externalProfile,liquid,appearance,
  backgroundPreview,
  builtin,
  dark,
  defaultProfile,
  mix,
  palette as c,
  profiles,
  syncAppearance,
  type Builtin,
  type Profile,
} from '../ui/theme'
import { PreferenceRow } from './PreferenceRow'
import { PopupSwitch } from './PopupControls'
import { Select } from '../ui/Select'

const themes = {
  echo: ['Echo', '简约清爽，让音乐成为主角。'],
  solid: ['纯色', '以精选主题色铺展柔和色盘。'],
  custom: ['自定义', '使用本地图片打造专属背景。'],
}
const keys: Builtin[] = ['echo', 'solid', 'custom']
const tints = ['#0071e3', '#00936b', '#dd5c6d', '#9660cf', '#be6e21', '#6b9bd1', '#64748b', '#0891b2']
const modes = ['inherit', 'default', 'system', 'light', 'dark'] as const
function previewTheme(profile: Profile | null) {
  backgroundPreview.set(profile)
  syncAppearance()
}
function choose(key: Builtin) {
  preview.set('')
  if (policy().theme) void setTheme('').catch(e => toast(messageOf(e)))
  builtin.set(key)
  syncAppearance()
  saveShell()
}
// Only the path is persisted. Share one read across the editor, preview and
// theme card, without asking NSH for general access to local files.
const pictures = new Map<string,Promise<string>>()
function picture(uri:string){
  if(!pictures.has(uri)){
    const result = AppData.themePicture(false).then(data=>{
      const pair=data as [string,string]|null
      if(!pair||pair[0]!==uri)throw Error('无法恢复背景图片')
      return pair[1]
    })
    pictures.set(uri,result)
    result.catch(()=>{if(pictures.get(uri)===result)pictures.delete(uri)})
  }
  return pictures.get(uri)!
}
function Picture(p: { profile: Profile; failed?: () => void }) {
  const uri=computed(()=>p.profile.image)
  const loaded=signal({uri:'',src:''})
  effect(()=>{
    const path=uri()
    if(!path)return
    let alive=true
    void picture(path).then(src=>{if(alive)loaded.set({uri:path,src})},()=>{if(alive)p.failed?.()})
    return ()=>{alive=false}
  })
  const pos = () => p.profile.x + '% ' + p.profile.y + '%'
  return (
    <View class="absolute inset-0 overflow-hidden" style={{ pointerEvents: 'none' }}>
      {loaded().uri===uri()&&!!loaded().src&&<Image
        src={loaded().src}
        class="absolute inset-0"
        onError={p.failed}
        style={{
          objectFit: 'cover',
          objectPosition: pos(),
          transformOrigin: pos(),
          transform: [{ scale: p.profile.zoom / 100 }],
        }}
      />}
    </View>
  )
}
export function ThemeBackground() {
  effect(()=>{
     const t=selectedTheme(),profile=t?.config()??null,glass=t?.material==='liquidGlass'&&!backgroundPreview()
     let active=true
     queueMicrotask(()=>{
       if(!active)return
       externalProfile.set(profile)
       liquid.set(glass)
       syncAppearance()
     })
     return ()=>{active=false}
  })
  const custom = () => !!backgroundPreview() || (!currentTheme()&&builtin() === 'custom')
  return (
    <View class="absolute inset-0" style={{ pointerEvents: 'none' }}>
      {currentTheme() && !liquid() && !backgroundPreview() ? <ThemeSurface /> : custom() && !!appearance().image ? (
        <>
          <Picture profile={appearance()} />
          <View
            class="absolute inset-0"
            style={{ backgroundColor: c().base, opacity: 0.25 + appearance().shade * 0.0075 }}
          />
        </>
      ) : appearance().atmosphere && !!artwork(800) ? (
        <Image
          src={artwork(800)}
          class="absolute inset-0"
          style={{ objectFit: 'cover', opacity: 0.12, filter: 'blur(72px)' }}
        />
      ) : null}
    </View>
  )
}
export function SelectionBadge(p: { id: string }) {
  return (
    <View
      testID={p.id}
      class="absolute right-2 top-2 w-5 h-5 rounded items-center justify-center"
      style={{
        backgroundColor: mix(c().panel, c().accent, 0.12),
        borderColor: mix(c().border, c().accent, 0.35),
        borderWidth: 1,
      }}
    >
      <Icon name="check" size={14} color={c().accent} />
    </View>
  )
}
function Thumbnail(p: { theme: Builtin; width: number }) {
  const w = () => p.width,
    h = () => w() / 1.6
  const x = () => 18 + (w() - 24) * 0.23,
    main = () => w() - x() - 12
  const player = () => (main() * 64) / 360,
    tile = () => (main() - 28) / 3
  const base = () => (dark() ? '#171718' : '#f6f6f6')
  const tint = () => (p.theme === 'solid' ? profiles().solid.seed : '#0071e3')
  const fill = () => (p.theme === 'solid' ? mix(base(), tint(), 0.25) : base())
  function bar(left: number, top: number, width: number, height: number, opacity: number, color = c().text) {
    return (
      <View
        class="absolute rounded-full"
        style={{ left, top, width, height, backgroundColor: color, opacity }}
      />
    )
  }
  return (
    <View
      testID={'theme-thumbnail-' + p.theme}
      class="rounded-md overflow-hidden items-center justify-center"
      style={{ width: w(), height: h(), backgroundColor: fill(), pointerEvents: 'none' }}
    >
      {p.theme === 'custom' ? (
        profiles().custom.image ? (
          <Picture profile={profiles().custom} />
        ) : (
          <Icon name="photo" size={32} color={c().secondary} />
        )
      ) : (
        <>
          <View
            class="absolute"
            style={{ left: w() * 0.08, top: h() * 0.16, width: w() * 0.13, height: h() * 0.68 }}
          >
            {bar(0, 0, w() * 0.0975, w() * 0.0975, 0.17, c().secondary)}
            {[0, 1, 2, 3].map((i) =>
              bar(
                0,
                h() * 0.68 * (0.38 + i * 0.18),
                w() * 0.13 * (i % 2 ? 0.7 : 1),
                h() * 0.034,
                i ? 0.2 : 0.45,
              ),
            )}
          </View>
          {bar(x() - 4, 12, 0.5, h() - 24, 0.2, c().secondary)}
          {bar(x() + 9, 21, (main() - 18) * 0.6, 7, 0.13, c().secondary)}
          {bar(x() + 9, 34, (main() - 18) * 0.35, 4, 0.72)}
          {[0, 1, 2].map((i) => (
            <View
              class="absolute rounded"
              style={{
                left: x() + 9 + i * (tile() + 5),
                top: 44,
                width: tile(),
                height: Math.max(0, Math.min(tile(), h() - player() - 62)),
                backgroundImage: 'linear-gradient(90deg,' + tint() + ',' + fill() + ')',
              }}
            />
          ))}
          <View
            class="absolute bottom-3 rounded-md justify-center"
            style={{ left: x(), width: main(), height: player(), backgroundColor: c().panel }}
          >
            <View
              class="absolute"
              style={{
                left: player() * 0.2,
                width: player() * 0.6,
                height: player() * 0.6,
                backgroundColor: tint(),
                borderRadius: player() * 0.15,
              }}
            />
            {bar(player(), player() * 0.44, main() - player() * 2, player() * 0.12, 0.12)}
            {bar(player(), player() * 0.44, (main() - player() * 2) * 0.38, player() * 0.12, 1, tint())}
            <View class="absolute" style={{ right: player() * 0.25 }}>
              <Icon name="player-play" size={player() * 0.55} />
            </View>
          </View>
        </>
      )}
      {!currentTheme() && builtin() === p.theme && <SelectionBadge id={'theme-selected-' + p.theme} />}
    </View>
  )
}
function ThemeCard(p: { theme: Builtin; width: number; edit: (key: Builtin) => void }) {
  const key = p.theme,
    [name, description] = themes[key]
  return (
    <View
      role="checkbox"
      focusable
      accessibilityLabel={name}
      accessibilityState={{ checked: builtin() === key }}
      testID={'theme-card-' + key}
      class="rounded-[10px] p-2.5 cursor-pointer"
      style={{ width: p.width, backgroundColor: c().muted }}
      focusVisibleStyle={{ outlineWidth: 2, outlineColor: c().accent }}
      onPress={() => (key === 'custom' && !profiles().custom.image ? p.edit(key) : choose(key))}
    >
      <Thumbnail theme={key} width={p.width - 20} />
      <View class="flex-row items-center mt-2.5 mb-1 h-8 gap-1">
        <Label text={name} size={14} weight={600} lineHeight={32} fill />
        <IconButton
          icon="settings"
          id={'theme-edit-' + key}
          label="主题设置"
          size={32}
          glyph={18}
          press={() => p.edit(key)}
        />
      </View>
      <View style={{ height: 38.4 }}>
        <Label text={description} size={12} lines={2} lineHeight={19.2} color={c().secondary} />
      </View>
    </View>
  )
}
function Colors(p: { seed?: boolean; selected: string; choose: (hex: string) => void }) {
  return (
    <View class="flex-row gap-2 flex-wrap">
      {tints.map((hex) => (
        <View
          testID={(p.seed ? 'seed-' : 'swatch-') + hex.slice(1)}
          accessibilityLabel={hex}
          focusable
          role="radio"
          accessibilityState={{ checked: hex === p.selected }}
          class="w-6 h-6 rounded-full items-center justify-center cursor-pointer"
          style={{ backgroundColor: hex }}
          onPress={() => p.choose(hex)}
        >
          {hex === p.selected && <Icon name="check" size={16} color="#ffffff" />}
        </View>
      ))}
    </View>
  )
}
function Adjustment(p: {
  label: string
  value: number
  min?: number
  max?: number
  set: (n: number) => void
}) {
  const preview = signal<number | null>(null)
  return (
    <View class="flex-row items-center h-9 gap-3">
      <Label text={p.label} weight={600} />
      <Range
        label={p.label}
        min={p.min ?? 0}
        max={p.max ?? 100}
        step={1}
        value={p.value}
        preview={preview.set}
        set={(v) => {
          preview.set(null)
          p.set(v)
        }}
      />
      <View class="w-12 items-end">
        <Label size={12} text={Math.round(preview() ?? p.value) + '%'} />
      </View>
    </View>
  )
}
function Editor(p: { theme: Builtin; close: () => void; split: boolean }) {
  const key = p.theme,
    custom = key === 'custom',
    error = signal(''),
    draft = signal(profiles()[key])
  let alive = true
  cleanup(() => {
    alive = false
  })
  const value = () => (custom ? draft() : profiles()[key])
  function patch(update: Partial<Profile>) {
    const next = { ...value(), ...update }
    if (custom) {
      draft.set(next)
      previewTheme(next)
    } else {
      profiles.set({ ...profiles(), [key]: next })
      syncAppearance()
      saveShell()
    }
  }
  async function load() {
    try {
      const chosen=await AppData.themePicture(true) as [string,string]|null
      if(!chosen||!alive)return
      error.set('')
      const [uri,src]=chosen
      for(const name of pictures.keys())if(name!==profiles().custom.image)pictures.delete(name)
      pictures.set(uri,Promise.resolve(src))
      patch({ image: uri, x: 50, y: 50, zoom: 100 })
    } catch (reason) {
      if (alive) error.set(String(reason))
    }
  }
  function imagePanel() {
    let last: { x: number; y: number } | undefined
    let frame = { width: 1, height: 1 }
    const clamp = (n: number) => Math.max(0, Math.min(100, n))
    function zoom(delta: number) {
      if (value().image) patch({ zoom: Math.max(100, Math.min(300, Math.round(value().zoom + delta))) })
    }
    return (
      <View class="gap-3" classList={{ 'flex-1': p.split, 'h-80': !p.split }}>
        <View
          testID="theme-crop"
          class="flex-1 items-center justify-center gap-3 overflow-hidden rounded-[10px]"
          style={{ backgroundColor: c().muted, cursor: value().image ? 'grab' : 'default' }}
          onLayout={(e) => {
            frame = e.bounds.size
          }}
          onPinch={(e) => zoom(value().zoom * e.delta)}
          onWheel={(e) => zoom(-e.delta.y * (e.deltaMode === 'lines' ? 4 : 0.25))}
          onTouchStart={(e) => {
            last = { x: e.pageX, y: e.pageY }
          }}
          onTouchEnd={() => {
            last = undefined
          }}
          onTouchCancel={() => {
            last = undefined
          }}
          onTouchMove={(e) => {
            if (!last || !value().image) return
            const factor = Math.max(0.25, value().zoom / 100 - 1)
            patch({
              x: clamp(value().x + ((last.x - e.pageX) * 100) / (frame.width * factor)),
              y: clamp(value().y + ((last.y - e.pageY) * 100) / (frame.height * factor)),
            })
            last = { x: e.pageX, y: e.pageY }
          }}
        >
          {value().image ? (
            <Picture profile={value()} failed={() => error.set('图片无法加载，请重新选择')} />
          ) : (
            <>
              <Icon name="photo" size={32} />
              <Button label="选择本地图片" press={load} />
            </>
          )}
        </View>
        {!!error() && <Label text={error()} color="#dc4747" lines={2} />}
        {!!value().image && (
          <View class="flex-row gap-2">
            <Button label="选取整图" press={() => patch({ zoom: 100, x: 50, y: 50 })} />
            <Button label="重新选图" press={load} />
          </View>
        )}
      </View>
    )
  }
  return (
    <View class="flex-1 pl-6 py-6 gap-2">
      <View class="flex-row items-center h-8 mr-6">
        <Label text={themes[key][0] + ' 设置'} fill size={18} weight={700} lineHeight={28} />
        <IconButton label="关闭" icon="x" size={32} glyph={14} press={p.close} />
      </View>
      <View class="flex-1 min-h-0 flex-row gap-5">
        {p.split && imagePanel()}
        <Scroll
          testID="theme-options"
          class="flex-1"
          scrollbar={scrollTheme()}
          contentStyle={{ paddingRight: 24 }}
        >
          <View class="gap-2.5">
            {custom && !p.split && imagePanel()}
            {custom && !!value().image && (
              <>
                <Adjustment
                  label="图片缩放"
                  value={value().zoom}
                  min={100}
                  max={300}
                  set={(zoom) => patch({ zoom })}
                />
                <Adjustment label="水平位置" value={value().x} set={(x) => patch({ x })} />
                <Adjustment label="垂直位置" value={value().y} set={(y) => patch({ y })} />
              </>
            )}
            {key === 'solid' && (
              <PreferenceRow title="皮肤颜色">
                <Colors seed selected={value().seed} choose={(seed) => patch({ seed })} />
              </PreferenceRow>
            )}
            <PreferenceRow title="深浅色模式">
              <Select
                id="theme-mode"
                title="深浅色模式"
                width={180}
                value={value().mode}
                choices={modes.map((id, i) => ({
                  id,
                  label: ['跟随软件设置', '主题默认', '跟随系统', '浅色', '深色'][i],
                }))}
                change={(mode) => patch({ mode: mode as Profile['mode'] })}
              />
            </PreferenceRow>
            <PreferenceRow title="强调色">
              <Colors selected={value().accent} choose={(color) => patch({ accent: color })} />
            </PreferenceRow>
            {!custom && (
              <PreferenceRow title="背景氛围">
                <PopupSwitch
                  id="theme-atmosphere"
                  label="背景氛围"
                  checked={value().atmosphere}
                  change={(atmosphere) => patch({ atmosphere })}
                />
              </PreferenceRow>
            )}
            <Adjustment label="背景遮罩" value={value().shade} set={(shade) => patch({ shade })} />
            <Adjustment label="播放栏遮罩" value={value().player} set={(player) => patch({ player })} />
          </View>
        </Scroll>
      </View>
      <View class="flex-row items-center justify-end gap-2.5 mr-6 mt-2">
        <Button
          label="恢复默认"
          press={() => {
            error.set('')
            patch({ ...defaultProfile(), image: value().image })
          }}
        />
        {custom && (
          <Button
            label="还原"
            press={() => {
              error.set('')
              draft.set(profiles().custom)
              previewTheme(null)
            }}
          />
        )}
        {(custom || key !== builtin()) && (
          <Button
            label={custom ? '应用' : '应用此主题'}
            primary
            disabled={custom && (!value().image || !!error())}
            press={() => {
              if (custom) profiles.set({ ...profiles(), custom: value() })
              previewTheme(null)
              choose(key)
              p.close()
            }}
          />
        )}
      </View>
    </View>
  )
}
function PluginEditor(p: { theme: import('../plugins/Scenes').Registered; close: () => void }) {
  const t = p.theme,
    cfg = t.config
  return (
    <View class="flex-1 p-5 gap-3">
      <View class="flex-row items-center">
        <Label fill size={18} weight={700} text={t.name + ' 设置'} />
        <IconButton icon="x" label="关闭" press={p.close} />
      </View>
      <Scroll class="flex-1" scrollbar={scrollTheme()} contentStyle={{ gap: 12 }}>
        {t.animated && (
          <>
            <PreferenceRow title="动态效果">
              <PopupSwitch
                id="theme-motion"
                label="动态效果"
                checked={cfg().enabled}
                change={(enabled) => t.patch({ enabled })}
              />
            </PreferenceRow>
            <Label text={'动画速度 · ' + cfg().speed.toFixed(1) + ' 倍'} />
            <Range
              min={0.5}
              max={2}
              step={0.1}
              value={cfg().speed}
              label="动画速度"
              set={(speed) => t.patch({ speed })}
            />
          </>
        )}
        <PreferenceRow title="深浅色模式">
          <Select
            id="plugin-theme-mode"
            title="深浅色模式"
            width={180}
            value={cfg().mode}
            choices={modes.map((id, i) => ({
              id,
              label: ['跟随软件设置', '主题默认', '跟随系统', '浅色', '深色'][i],
            }))}
            change={(mode) =>
              t.patch({ mode: mode === 'default' ? t.init().mode : (mode as Profile['mode']) })
            }
          />
        </PreferenceRow>
        <PreferenceRow title="强调色">
          <Colors selected={cfg().accent} choose={(accent) => t.patch({ accent })} />
        </PreferenceRow>
        {!t.animated && (
          <PreferenceRow title="背景氛围">
            <PopupSwitch
              id="plugin-atmosphere"
              label="背景氛围"
              checked={cfg().atmosphere}
              change={(atmosphere) => t.patch({ atmosphere })}
            />
          </PreferenceRow>
        )}
        <Adjustment label="背景遮罩" value={cfg().shade} set={(shade) => t.patch({ shade })} />
        <Adjustment label="播放栏遮罩" value={cfg().player} set={(player) => t.patch({ player })} />
        <Adjustment
          label="窗口不透明度"
          min={35}
          value={cfg().opacity}
          set={(opacity) => t.patch({ opacity })}
        />
        <PreferenceRow title="窗口毛玻璃">
          <PopupSwitch
            id="plugin-window-frost"
            label="窗口毛玻璃"
            checked={cfg().frost}
            change={(frost) => t.patch({ frost })}
          />
        </PreferenceRow>
        <PreferenceRow title="弹出层毛玻璃">
          <PopupSwitch
            id="plugin-floating-frost"
            label="弹出层毛玻璃"
            checked={cfg().floatingFrost}
            change={(floatingFrost) => t.patch({ floatingFrost })}
          />
        </PreferenceRow>
      </Scroll>
      <View class="flex-row justify-end gap-2">
        <Button label="恢复默认" press={() => t.patch(t.init())} />
        <Button
          primary
          label="应用此主题"
          press={() => {
            void setTheme(t.key).catch((e) => toast(messageOf(e)))
            p.close()
          }}
        />
      </View>
    </View>
  )
}
export function ThemeCenter() {
 const editingPlugin=signal('')
 const plugin=()=>registered().find(t=>t.key===editingPlugin())
 function closePlugin(){preview.set('');editingPlugin.set('')}
  const width = signal(920),
    editing = signal<Builtin>('echo'),
    open = signal(false)
  const tile = () => {
    const row = width() - 48 + 18
    return row / Math.max(1, Math.floor(row / 218)) - 18
  }
  function edit(key: Builtin) {
    editing.set(key)
    if (key === 'custom') previewTheme(profiles().custom)
    open.set(true)
  }
  function close() {
    previewTheme(null)
    open.set(false)
  }
  cleanup(() => previewTheme(null))
  const custom = () => editing() === 'custom'
  const editorWidth = () => Math.min(custom() ? 980 : 520, windowSize().width - 32)
  const editorHeight = () =>
    Math.min(windowSize().height - 80, custom() ? 682 : editing() === 'solid' ? 448 : 398)
  return (
    <View
      class="flex-1 pt-[26px] pb-5"
      testID="theme-center"
      onLayout={(e) => width.set(e.bounds.size.width)}
    >
      <View class="mx-6 gap-2 mb-5">
        <Label text="个性主题" size={28} weight={650} spacing={-0.5} lineHeight={34} />
        <View class="flex-row items-center gap-1.5">
          <View
            testID="theme-accent"
            class="w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: c().accent }}
          />
          <Label
            id="theme-current"
            text={
              (backgroundPreview() ? '预览中 · ' : '正在使用 · ') +
              (!backgroundPreview() && currentTheme()?.name || themes[backgroundPreview() ? 'custom' : builtin()][0])
            }
            size={12}
            lineHeight={15}
            color={c().secondary}
          />
        </View>
      </View>
      <Scroll
        testID="theme-catalog"
        class="flex-1 mt-0.5"
        scrollbar={scrollTheme()}
        contentStyle={{ paddingHorizontal: 24 }}
      >
        <View class="flex-row gap-4 items-center mb-3.5">
          <Label text="静态" size={14} weight={600} />
          <View class="h-px flex-1" style={{ backgroundColor: c().border }} />
        </View>
        <View class="flex-row flex-wrap" style={{ columnGap: 18, rowGap: 24 }}>
          {keys.map((theme) => (
            <ThemeCard theme={theme} width={tile()} edit={edit} />
          ))}
        </View>
      <PluginThemes width={tile()} edit={key=>{editingPlugin.set(key);preview.set(key)}}/>
      <Modal id="plugin-appearance" open={!!plugin()} close={closePlugin} width={Math.min(620,windowSize().width-36)} height={Math.min(550,windowSize().height-48)}>
      {()=> <>{plugin()&&<PluginEditor theme={plugin()!} close={closePlugin}/>}</>}
      </Modal>
      </Scroll>
      <Modal id="theme-settings" open={open()} close={close} width={editorWidth()} height={editorHeight()}>
        {() => (
          <Editor
            theme={editing()}
            close={close}
            split={custom() && editorWidth() > 600 && editorHeight() >= 440}
          />
        )}
      </Modal>
    </View>
  )
}
