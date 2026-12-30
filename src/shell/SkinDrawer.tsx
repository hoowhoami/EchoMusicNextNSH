import { LyricColors } from './LyricColors'
import { Scroll, View, signal, windowSize, type JSX } from 'nsh'
import { close, popup, toggle } from '../state'
import { Modal } from '../ui/Surface'
import { scrollTheme } from '../ui/Page'
import { Select } from '../ui/Select'
import { IconButton, Label, Range, Button, Icon } from '../ui/controls'
import { floatingPalette as c, mix } from '../ui/theme'
import { PopupSwitch } from './PopupControls'
import {
  skin,
  skins,
  type Skin,
  background,
  backgrounds,
  type Background,
  changeBackground,
  changeSkin,
  styleFor,
  changeStyle,
  resetSkin,
  controlsFor,
  changeControls,
  coverStyle,
  changeCoverStyle,
} from './coverStyle'

function Sample(p: { name: Skin; width: number }) {
  const key = p.name,
    simple = key === 'lyric',
    centered = simple || key === 'portrait'
  const h = () => (p.width * 9) / 16
  const x = () => (centered ? 16 : key === 'fullCover' ? p.width * 0.52 : 56)
  return (
    <View
      class="rounded-md overflow-hidden justify-center"
      style={{
        pointerEvents: 'none',
        height: h(),
        backgroundImage:
          key === 'ktv'
            ? 'linear-gradient(150deg,#322047,#925079,#101327)'
            : 'linear-gradient(135deg,' + (key === 'fullCover' ? '#bf5838' : '#1b1f27') + ',#101216)',
      }}
    >
      {key === 'cover' && (
        <View
          class="absolute left-3 rounded-md"
          style={{
            width: 34,
            height: 34,
            backgroundImage: 'linear-gradient(135deg,#5b8def,#8b5cf6,#ec4899)',
          }}
        />
      )}
      {key === 'ktv' ? (
        <>
          <View
            class="absolute self-center rounded"
            style={{ top: h() * 0.15, width: 22, height: 22, backgroundColor: '#eddbfb' }}
          />
          <View class="absolute self-center items-center gap-[5px] bottom-[10px]">
            <View class="rounded-sm" style={{ width: 84, height: 5, backgroundColor: '#ffffff83' }}>
              <View class="h-full bg-white rounded-sm" style={{ width: 51 }} />
            </View>
            <View class="rounded" style={{ width: 58, height: 3, backgroundColor: '#ffffff70' }} />
          </View>
        </>
      ) : key === 'photoWall' ? (
        <>
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
            <View
              class="absolute rounded-sm"
              style={{
                left: 5 + ((i % 4) * (p.width - 10)) / 4,
                top: 5 + (Math.floor(i / 4) * (h() - 10)) / 3,
                width: (p.width - 10) / 4 - 2,
                height: (h() - 10) / 3 - 2,
                backgroundColor: ['#6a405a', '#36587f', '#334048', '#945f3e', '#344969'][i % 5],
              }}
            />
          ))}
          <View class="absolute self-center items-center gap-1">
            {[0.2, 0.29, 0.24].map((n) => (
              <View
                class="rounded"
                style={{
                  width: p.width * n,
                  height: 4,
                  backgroundColor: n === 0.29 ? '#ffffff' : '#ffffff75',
                }}
              />
            ))}
          </View>
        </>
      ) : (
        <View
          class="absolute gap-[5px]"
          classList={{ 'items-center': centered }}
          style={{ left: x(), right: centered ? 16 : 12, bottom: key === 'portrait' ? 12 : undefined }}
        >
          {(simple ? [0.5, 0.78, 0.6, 0.4] : [0.8, 0.55, 0.65]).map((n) => (
            <View
              class="rounded-sm"
              style={{
                width: Math.max(0, (p.width - x() - (centered ? 16 : 12)) * n),
                height: n === 0.78 ? 6 : 4,
                backgroundColor: simple
                  ? n === 0.78
                    ? '#ffffffe6'
                    : '#ffffff2e'
                  : n === 0.55
                    ? '#ffffff66'
                    : '#ffffff38',
              }}
            />
          ))}
        </View>
      )}
      {skin() === key && (
        <View
          class="absolute right-2 top-2 w-5 h-5 items-center justify-center rounded"
          style={{ backgroundColor: mix(c().panel, c().accent, 0.12) }}
        >
          <Icon name="check" size={14} color={c().accent} />
        </View>
      )}
    </View>
  )
}
function Catalog(p: { width: number; edit: (s: Skin) => void }) {
  const cell = () => (p.width - 32) / 2
  return (
    <>
      {skin() !== 'portrait' && skin() !== 'ktv' && (
        <View class="px-4 py-3 flex-row items-center">
          <Label fill size={13} weight={500} text="背景样式" />
          <Select
            id="lyric-background"
            title="背景样式"
            value={background()}
            width={152}
            choices={Object.entries(backgrounds).map(([id, label]) => ({ id, label }))}
            change={(key) => changeBackground(key as Background)}
          />
        </View>
      )}
      <Scroll
        testID="skin-catalog"
        class="flex-1 min-h-0"
        scrollbar={scrollTheme()}
        contentStyle={{ padding: 16 }}
      >
        {(['cover', 'lyric', 'photoWall'] as Skin[]).map((_, row) => (
          <View class="flex-row gap-2 items-start" style={{ height: ((cell() - 30) * 9) / 16 + 58 }}>
            {(Object.keys(skins) as Skin[]).slice(row * 2, row * 2 + 2).map((key) => (
              <View
                class="rounded-lg gap-1"
                style={{ width: cell() - 8, padding: 11, backgroundColor: c().muted }}
                hoverStyle={{ backgroundColor: c().hover }}
              >
                <View
                  class="absolute inset-0 cursor-pointer"
                  role="button"
                  focusable
                  accessibilityLabel={skins[key]}
                  accessibilityState={{ selected: skin() === key }}
                  testID={'lyric-skin-' + key}
                  onPress={() => (skin() === key ? p.edit(key) : changeSkin(key))}
                />
                <View
                  class="absolute inset-0 rounded-lg"
                  style={{
                    pointerEvents: 'none',
                    borderWidth: 1,
                    borderColor: skin() === key ? c().accent : c().outline,
                  }}
                />
                <Sample name={key} width={cell() - 30} />
                <View class="flex-row items-center" style={{ pointerEvents: 'box-none' }}>
                  <View class="flex-1" style={{ pointerEvents: 'none' }}>
                    <Label text={skins[key]} weight={600} size={13} lineHeight={20} />
                  </View>
                  <IconButton
                    id={'lyric-skin-settings-' + key}
                    label={skins[key] + '设置'}
                    size={28}
                    glyph={14}
                    icon="settings"
                    press={() => p.edit(key)}
                  />
                </View>
              </View>
            ))}
          </View>
        ))}
      </Scroll>
    </>
  )
}
function Row(p: { title: string; hint?: string; children: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-4 p-3 min-h-[52px]">
      <View class="flex-1 gap-1">
        <Label text={p.title} weight={500} size={13} lineHeight={20} lines={2} />
        {!!p.hint && <Label text={p.hint} size={11} lines={0} lineHeight={16.5} color={c().secondary} />}
      </View>
      {p.children}
    </View>
  )
}
function Section(p: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-2">
      <Label text={p.title} size={14} weight={600} />
      <View class="rounded-lg" style={{ backgroundColor: c().muted }}>
        {p.children}
      </View>
    </View>
  )
}
function Adjust(p: {
  title: string
  min: number
  max: number
  step: number
  value: number
  set: (n: number) => void
  unit: string
}) {
  const preview = signal<number | null>(null)
  return (
    <Row title={p.title}>
      <View class="flex-row items-center gap-1" style={{ width: 164 }}>
        <Range
          label={p.title}
          value={p.value}
          min={p.min}
          max={p.max}
          step={p.step}
          preview={preview.set}
          set={(n) => {
            p.set(n)
            preview.set(null)
          }}
        />
        <View class="w-12 items-end">
          <Label text={Math.round(preview() ?? p.value) + p.unit} size={12} />
        </View>
      </View>
    </Row>
  )
}
function Options(p: { name: Skin }) {
  const s = () => styleFor(p.name)
  function adjust(
    k:
      | 'scale'
      | 'spacing'
      | 'secondary'
      | 'align'
      | 'fade'
      | 'weight'
      | 'opacity'
      | 'interval'
      | 'wallScale'
      | 'wallSpeed'
      | 'lift',
    title: string,
    min: number,
    max: number,
    step: number,
    unit = '%',
  ) {
    return (
      <Adjust
        title={title}
        min={min}
        max={max}
        step={step}
        unit={unit}
        value={s()[k]}
        set={(n) => changeStyle(p.name, { [k]: n })}
      />
    )
  }
  function check(
    k: 'autoTrim' | 'blur' | 'spring' | 'zoom' | 'hide' | 'fallback' | 'carousel' | 'video' | 'hideControls',
    title: string,
    hint?: string,
  ) {
    return (
      <Row title={title} hint={hint}>
        <PopupSwitch
          id={'lyric-' + k}
          label={title}
          checked={s()[k]}
          change={(v) => changeStyle(p.name, { [k]: v })}
        />
      </Row>
    )
  }
  function color(k: 'played' | 'unplayed' | 'subtitle', title: string) {
    const hint = {
      played: '歌曲已播放部分与逐字高亮',
      unplayed: '未播放歌词的颜色',
      subtitle: '译文、音译等副行，默认沿用全局设置',
    }
    return (
      <Row title={title} hint={hint[k]}>
        <LyricColors scope={p.name} slot={k} />
      </Row>
    )
  }
  return (
    <Scroll
      testID="skin-options"
      class="flex-1 min-h-0"
      scrollbar={scrollTheme()}
      contentStyle={{ padding: 16, gap: 18 }}
    >
      {p.name === 'portrait' && (
        <Section title="写真背景">
          {adjust('opacity', '背景透明度', 10, 100, 5)}
          {check('carousel', '自动轮播', '有多张写真时自动切换')}
          {s().carousel && adjust('interval', '轮播间隔', 5, 60, 5, ' 秒')}
          {check('fallback', '无写真时展示封面', '使用歌曲封面填充背景')}
        </Section>
      )}
      {p.name === 'ktv' && (
        <Section title="视频">
          {check('video', 'KTV 背景视频', '登录并开启动效后，优先显示 MV，其次是背景视频')}
          <>
            <Row title="视频清晰度">
              <Select
                disabled={!s().video}
                id="ktv-quality"
                title="视频清晰度"
                width={164}
                value={String(s().quality)}
                choices={['标清', '高清', '超清', '原画'].map((label, i) => ({ id: String(i + 1), label }))}
                change={(v) => changeStyle(p.name, { quality: Number(v) })}
              />
            </Row>
            <Row title="视频填充方式">
              <Select
                disabled={!s().video}
                id="ktv-fit"
                title="视频填充方式"
                width={164}
                value={s().fit ? 'fit' : 'fill'}
                choices={[
                  { id: 'fill', label: '铺满窗口' },
                  { id: 'fit', label: '完整显示' },
                ]}
                change={(v) => changeStyle(p.name, { fit: v === 'fit' })}
              />
            </Row>
          </>
        </Section>
      )}
      {p.name === 'photoWall' && (
        <Section title="照片墙">
          {adjust('wallSpeed', '滚动速度', 0, 200, 10)}
          {adjust('wallScale', '卡片大小', 50, 150, 10)}
          {adjust('lift', '悬浮高度', 0, 40, 1, '')}
        </Section>
      )}
      {p.name === 'cover' && (
        <Section title="封面显示">
          <Row title="封面交互" hint="为封面添加压花玻璃效果，移动鼠标时倾斜，按住左键时下压">
            <PopupSwitch
              id="cover-interaction"
              label="封面交互"
              checked={coverStyle().interactive}
              change={(interactive) => changeCoverStyle({ interactive })}
            />
          </Row>
        </Section>
      )}
      {p.name === 'fullCover' && (
        <Section title="封面显示">
          {check('autoTrim', '自动裁切留白', '裁去上下对称的留白或四周的纯色细边')}
        </Section>
      )}
      <Section title="歌词显示">
        <Row
          title={p.name === 'portrait' ? '歌词自动收起' : '自动收起控制栏'}
          hint={
            p.name === 'portrait'
              ? '无操作后保留当前句与翻译、音译'
              : '无操作时隐藏底部控制栏，移动鼠标即可恢复'
          }
        >
          <PopupSwitch
            id="idle-controls"
            label={p.name === 'portrait' ? '歌词自动收起' : '自动收起控制栏'}
            checked={controlsFor(p.name).collapse}
            change={(collapse) => changeControls(p.name, { collapse })}
          />
        </Row>
        {controlsFor(p.name).collapse && (
          <Adjust
            title="收起延迟"
            min={5}
            max={60}
            step={1}
            unit=" 秒"
            value={controlsFor(p.name).delay}
            set={(delay) => changeControls(p.name, { delay })}
          />
        )}
        {p.name === 'portrait' && check('hideControls', '收起时隐藏控制栏', '移动鼠标恢复操作')}
        {p.name !== 'ktv' && (
          <>
            {adjust('align', '对齐位置', 0, 100, 5)}
            {check('hide', '隐藏已播放')}
          </>
        )}
        {color('subtitle', '副行颜色')}
        {color('played', '已播字色')}
        {color('unplayed', '未播字色')}
      </Section>
      <Section title="歌词样式">
        {adjust('scale', '字号', 70, 140, 10)}
        {adjust('weight', '字重', 100, 900, 100, '')}
        {adjust('spacing', '歌词句间距', 50, 200, 10)}
        {adjust('secondary', '主副歌词间距', 0, 200, 10)}
      </Section>
      <Section title="歌词动画">
        {p.name !== 'ktv' && (
          <>
            {check('spring', '弹簧动画')}
            {check('blur', '模糊律动')}
            {check('zoom', '缩放律动')}
          </>
        )}
        {adjust('fade', '渐变宽度', 5, 100, 5)}
      </Section>
      <Button label="恢复全部默认" press={() => resetSkin(p.name)} />
    </Scroll>
  )
}
function Browser(p: { width: number }) {
  const editing = signal<Skin | null>(null)
  return (
    <>
      <View
        class="flex-row items-center gap-3 px-6 pt-4 pb-[14px]"
        style={{ borderBottomWidth: 1, borderColor: c().border }}
      >
        <View class="flex-1 gap-0.5">
          <Label text={editing() ? '皮肤设置' : '换肤'} size={16} weight={800} />
          {!!editing() && <Label text={skins[editing()!]} size={12} color={c().secondary} />}
        </View>
        <View class="flex-row gap-2">
          {editing() && (
            <IconButton
              size={32}
              glyph={14}
              icon="chevron-left"
              label="返回换肤"
              press={() => editing.set(null)}
            />
          )}
          <IconButton
            size={32}
            glyph={14}
            icon="settings"
            label="全局设置"
            press={() => toggle('lyric-preferences')}
          />
          <IconButton size={32} glyph={14} icon="x" label="关闭皮肤设置" press={close} />
        </View>
      </View>
      {editing() ? <Options name={editing()!} /> : <Catalog width={p.width} edit={editing.set} />}
    </>
  )
}
export function SkinDrawer() {
  const narrow = () => windowSize().width <= 420
  const width = () => Math.min(360, windowSize().width - (narrow() ? 16 : 24))
  return (
    <Modal
      id="cover-settings"
      open={popup() === 'cover-settings'}
      drawer
      width={width()}
      height={windowSize().height - (narrow() ? 50 : 62) - 88 - (narrow() ? 8 : 12)}
      close={close}
    >
      {() => <Browser width={width()} />}
    </Modal>
  )
}
