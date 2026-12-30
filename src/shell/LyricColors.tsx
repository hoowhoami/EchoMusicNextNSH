import {taskStyle,changeTask,taskDark} from './surfaceSettings'
import {taskInk} from './taskbarGeometry'
import { InkSpectrum } from './InkSpectrum'
import { Icon as NshIcon } from 'nsh-icon'
import { Palette } from 'nsh-icon-tabler'
import { artworkPalette } from './artworkPalette'
import { computed, signal, View, windowSize, Scroll, reduceMotion, type ViewRef } from 'nsh'
import { Input } from 'nsh/base'
import { Button, Icon, IconButton, Label } from '../ui/controls'
import { floatingPalette as c } from '../ui/theme'
import { Modal } from '../ui/Surface'
import { PreferenceRow, Rule } from './PreferenceRow'
import {
  globalInk,
  inkFor,
  setInk,
  styleFor,
  compactInk,
  resolveInk,
  type InkScope,
  type Ink,
} from './coverStyle'

const names = { played: '已播字色', unplayed: '未播字色', subtitle: '副行颜色' }
const presets = [
  '#31cfa1',
  '#b9b9b9',
  '#ffffff',
  '#ffd166',
  '#ef476f',
  '#118ab2',
  '#8b5cf6',
  '#f97316',
  '#22c55e',
  '#60a5fa',
  '#f43f5e',
  '#0f172a',
]
function normalize(s: string) {
  const hex = s.trim().replace(/^#/, '').toLowerCase()
  if (!/^(?:[a-f0-9]{3}|[a-f0-9]{6})$/.test(hex)) return ''
  return (
    '#' +
    (hex.length === 3
      ? Array.from(hex)
          .map((v) => v + v)
          .join('')
      : hex)
  )
}
export function LyricColors(p: {
  taskbar?:boolean
  scope?: InkScope
  slot?: keyof Ink
  custom?: { name: string; value: string; change: (color: string) => void }
}) {
  const scope = () => p.scope ?? 'page'
  const saved = () => p.taskbar?taskStyle():inkFor(scope())
  const update = (patch: Partial<Ink>) => p.taskbar?changeTask(patch):setInk(scope(), patch)
  const prefix = () => p.taskbar?'taskbar-':(scope() === 'page' ? '' : scope() + '-')
  const dynamic = signal(false)
  const label = () => (p.slot && p.slot !== 'subtitle' ? '封面主题色' : '跟随封面取色')
  const key = signal<keyof Ink>('played'),
    open = signal(false),
    draft = signal('')
  const value = computed(() => (dynamic() ? artworkPalette().accent : normalize(draft())))
  const resolved = computed(() => {
    if(p.taskbar)return taskInk(taskStyle(),taskDark(),c().accent,artworkPalette().accent)
    const name = scope()
    if (name === 'mini' || name === 'desktop') return compactInk(name, c().text)
    return name === 'page' ? resolveInk('cover', globalInk()) : resolveInk(name, globalInk(), styleFor(name))
  })
  let anchor!: ViewRef
  const spectrum = signal(false)
  const cancel = () => {
    spectrum.set(false)
    open.set(false)
  }
  const width = () => Math.min(380, windowSize().width * 0.92)
  const chip = () => (width() - 48 - 40) / 6
  const edit = (hex: string) => {
    dynamic.set(false)
    draft.set(hex)
  }
  function choose(k: keyof Ink) {
    key.set(k)
    dynamic.set(saved()[k] === 'cover')
    draft.set(resolved()[k].slice(0, 7))
    open.set(true)
  }
  function commit() {
    if (!value()) return
    if (p.custom) p.custom.change(value())
    else update({ [key()]: dynamic() ? 'cover' : value() })
    cancel()
  }
  function swatch(k: keyof Ink) {
    return (
      <View class="flex-row items-center gap-2">
        {!p.slot && k !== 'subtitle' && (
          <Label text={names[k]} size={13} weight={600} color={c().secondary} />
        )}
        <View
          testID={prefix() + 'ink-' + k}
          role="button"
          focusable
          accessibilityLabel={'选择' + names[k]}
          class="cursor-pointer rounded-lg"
          style={{
            width: 32,
            height: 32,
            borderWidth: 1,
            borderColor: c().outline,
            backgroundColor: resolved()[k],
          }}
          onPress={() => choose(k)}
        />
      </View>
    )
  }
  return (
    <>
      {p.custom ? (
        <Button
          label={p.custom.value}
          press={() => {
            draft.set(p.custom!.value)
            open.set(true)
          }}
        />
      ) : p.slot ? (
        <View class="flex-row items-center gap-2">
          {swatch(p.slot)}
          <IconButton
            icon="refresh"
            label={'重置' + names[p.slot]}
            size={28}
            glyph={14}
            press={() => update({ [p.slot!]: '' })}
          />
        </View>
      ) : (
        <>
          <PreferenceRow
            title={!p.taskbar && scope() === 'page' ? '全局歌词颜色' : '文字颜色'}
            hint={
              !p.taskbar && scope() === 'page'
                ? '默认歌词颜色，皮肤中单独设置的颜色优先'
                : '分别设置已播与未播字色，也可跟随封面取色'
            }
          >
            <View class="items-end gap-2">
              <View class="flex-row items-center gap-4">
                {swatch('played')}
                {swatch('unplayed')}
              </View>
              <View style={{ opacity: saved().played || saved().unplayed ? 1 : 0 }}>
                <Button
                  label="重置"
                  disabled={!saved().played && !saved().unplayed}
                  press={() => update({ played: '', unplayed: '' })}
                />
              </View>
            </View>
          </PreferenceRow>
          <Rule />
          <PreferenceRow title="副行颜色" hint="译文、音译等副行使用的颜色，可单独设置或跟随封面">
            {swatch('subtitle')}
            <IconButton
              icon="refresh"
              label="重置副行颜色"
              size={28}
              glyph={14}
              press={() => update({ subtitle: '' })}
            />
          </PreferenceRow>
        </>
      )}
      <Modal
        id="lyric-color-picker"
        open={open()}
        width={width()}
        height={Math.min((p.custom ? 215 : 285) + chip() * 2, windowSize().height - 48)}
        close={cancel}
      >
        {() => (
          <View class="flex-1 px-5 py-4 gap-3.5">
            <View class="flex-row items-center justify-between">
              <Label text={p.custom?.name ?? '选择' + names[key()]} size={16} weight={600} />
              <IconButton icon="x" label="关闭颜色选择" size={30} glyph={14} press={cancel} />
            </View>
            <Scroll
              class="flex-1 min-h-0"
              contentStyle={{ gap: 14, paddingHorizontal: 4, paddingVertical: 2 }}
            >
              <View class="flex-row gap-2.5 items-center">
                <View
                  ref={(v) => (anchor = v)}
                  testID="ink-spectrum-open"
                  focusable
                  role="button"
                  accessibilityLabel="打开颜色选择器"
                  onPress={() => spectrum.set(!spectrum())}
                  class="rounded-lg cursor-pointer"
                  style={{ width: 36, height: 36, backgroundColor: value() || c().muted }}
                />
                <Input
                  testID="lyric-hex"
                  accessibilityLabel="十六进制颜色"
                  value={dynamic() ? label() : draft()}
                  onChange={(e) => {
                    dynamic.set(false)
                    draft.set(e.value)
                  }}
                  onSubmit={commit}
                  style={{
                    flex: 1,
                    height: 36,
                    fontSize: 13,
                    fontWeight: 500,
                    fontFamily: dynamic() ? undefined : 'monospace',
                    paddingHorizontal: 12,
                    color: c().text,
                    backgroundColor: c().muted,
                    borderRadius: 8,
                  }}
                />
              </View>
              <View class="gap-2">
                {[0, 6].map((start) => (
                  <View class="flex-row gap-2">
                    {presets.slice(start, start + 6).map((color, i) => (
                      <View
                        class="flex-1 items-center justify-center rounded-lg cursor-pointer"
                        testID={'ink-preset-' + (start + i)}
                        role="checkbox"
                        accessibilityState={{ checked: !dynamic() && value() === color }}
                        accessibilityLabel={'颜色 ' + color}
                        focusable
                        hoverStyle={{ transform: [{ scale: reduceMotion() ? 1 : 1.06 }] }}
                        style={{
                          height: chip(),
                          backgroundColor: color,
                          borderWidth: 1,
                          borderColor: c().outline,
                          transitionProperty: 'transform',
                          transitionDuration: reduceMotion() ? 0 : 150,
                          transitionTimingFunction: 'cubic-bezier(.25,.1,.25,1)',
                        }}
                        onPress={() => {
                          dynamic.set(false)
                          draft.set(color)
                        }}
                      >
                        {!dynamic() && value() === color && (
                          <Icon
                            name="check"
                            size={16}
                            color={
                              ['#ef476f', '#118ab2', '#8b5cf6', '#0f172a'].includes(color)
                                ? '#ffffff'
                                : '#1d1d1f'
                            }
                          />
                        )}
                      </View>
                    ))}
                  </View>
                ))}
              </View>
              {!p.custom && (
                <View
                  testID="ink-follow"
                  class="flex-row items-center gap-3 px-3 rounded-lg cursor-pointer"
                  focusable
                  role="checkbox"
                  accessibilityState={{ checked: dynamic() }}
                  accessibilityLabel={label() + '，自动使用当前封面提取色'}
                  hoverStyle={{ transform: [{ translateY: reduceMotion() ? 0 : -1 }] }}
                  onPress={() => dynamic.set(true)}
                  style={{
                    height: 56,
                    transitionProperty: 'transform, background-color, border-color',
                    transitionDuration: reduceMotion() ? 0 : 120,
                    backgroundColor: dynamic() ? c().accent.slice(0, 7) + '1a' : c().muted,
                    borderWidth: 1,
                    borderColor: dynamic() ? c().accent : c().outline,
                  }}
                >
                  <View
                    class="rounded-lg items-center justify-center"
                    style={{
                      width: 34,
                      height: 34,
                      backgroundImage:
                        'linear-gradient(135deg,#ff5f6d,#ffc371 30%,#24c6dc 60%,' +
                        artworkPalette().accent +
                        ')',
                    }}
                  >
                    {dynamic() ? (
                      <Icon name="check" size={16} color="#ffffff" />
                    ) : (
                      <NshIcon icon={Palette} size={12} class="text-white" />
                    )}
                  </View>
                  <View class="flex-1">
                    <Label text={label()} size={13} lineHeight={19.5} weight={600} color={c().text} />
                    <Label text="自动使用当前封面提取色" size={11} lineHeight={16.5} color={c().secondary} />
                  </View>
                </View>
              )}
            </Scroll>
            {spectrum() && (
              <InkSpectrum anchor={anchor} value={value()} edit={edit} close={() => spectrum.set(false)} />
            )}
            <View class="flex-row items-end justify-end gap-2">
              <Button label="取消" press={cancel} />
              <Button label="确定" selected disabled={!value()} press={commit} />
            </View>
          </View>
        )}
      </Modal>
    </>
  )
}
