import { Spinner } from '../ui/Spinner'
import {
  View,
  Overlay,
  reduceMotion,
  windowSize,
  createAnimatedValue,
  effect,
  signal,
  type ViewRef,
  type JSX,
  type ViewStyle,
} from 'nsh'
import { fadePresence } from '../ui/Surface'
import { outsidePress } from '../ui/overlay'
import { floatingPalette as c, mix } from '../ui/theme'
import { Hint, Icon, Label } from '../ui/controls'
import { close } from '../state'
import type { Glyph } from '../icons'

export function popupMotion(open: () => boolean, below: boolean) {
  const phase = fadePresence(open, 180, 120)
  const slide = createAnimatedValue(0)
  effect(() => {
    if (!phase.visible()) return
    slide.set(reduceMotion() ? 0 : below ? -4 : 4)
    if (!reduceMotion()) void slide.timing(0, { duration: 180, easing: [0.16, 1, 0.3, 1] })
  })
  return { phase, slide }
}

// EchoAnchoredPopup keeps the placement and pointer target fixed. Only the
// presentation moves. Retain an outgoing owner through its 120ms fade.
export function ShellPopup(p: {
  id: string
  open: boolean
  anchor: () => ViewRef | undefined
  below?: boolean
  offset?: number
  align?: 'start' | 'center' | 'end'
  onCancel?: () => void
  width: number
  limit?: number
  inset?: ViewStyle
  body: () => JSX.Element
}) {
  const outside = outsidePress(close)
  const { phase, slide } = popupMotion(() => p.open, !!p.below)
  function surface() {
    const anchor = p.anchor()
    return (
      <Overlay
        testID={p.id}
        anchor={anchor}
        align={p.align ?? (p.below ? 'end' : 'center')}
        placement={p.below ? 'bottom' : 'top'}
        margin={12}
        offset={p.offset ?? 8}
        onPressOutside={outside}
        onCancel={p.onCancel ?? close}
        closing={!phase.visible()}
        accessibilityElementsHidden={!phase.visible()}
        onLayout={phase.ready}
        style={{
          width: Math.max(0, Math.min(p.width, windowSize().width - 24)),
          maxHeight: Math.min(p.limit ?? 420, windowSize().height - 24),
          opacity: phase.opacity,
          transform: [{ translateY: slide }],
          pointerEvents: phase.visible() ? 'auto' : 'none',
          backgroundColor: c().panel,
          borderRadius: 10,
          boxShadow: c().shadow,
          ...(p.inset ?? { padding: 8 }),
        }}
      >
        {p.body()}
      </Overlay>
    )
  }
  return <>{phase.mounted() && surface()}</>
}
export function MoreHeading(p: { text: string; before?: JSX.Element; after: JSX.Element }) {
  return (
    <View class="h-[37px] mb-2 shrink-0" style={{ borderBottomWidth: 1, borderColor: c().subtleBorder }}>
      <View class="h-7 pl-2 pr-1 flex-row gap-2 items-center">
        {p.before}
        <Label fill text={p.text} size={13} weight={600} />
        {p.after}
      </View>
    </View>
  )
}
export function Soft(p: {
  label: string
  press: () => void
  selected?: boolean
  small?: boolean
  regular?: boolean
  plain?: boolean
  disabled?: boolean
  height?: number
  fill?: boolean
  strong?: boolean
  name?: string
  preset?: boolean
  weight?: number
  padding?: number
  minimum?: number
  loading?: boolean
  hint?: string
  glyphSize?: number
  before?: Glyph
  after?: Glyph
  tone?: 'danger' | 'outline' | 'ghost'
  id?: string
}) {
  const down = signal(false),
    hover = signal(false),
    focus = signal(false)
  const highlight = () => !p.disabled && (hover() || focus())
  const fill = () => {
    if (p.tone === 'danger') return '#ef4444' + (down() ? '29' : highlight() ? '1f' : '14')
    if (p.plain || p.tone === 'outline') return 'transparent'
    if (p.tone === 'ghost') return highlight() ? c().hover : 'transparent'
    if (p.selected) return c().accent + (down() ? '38' : highlight() ? '2e' : '1f')
    return down() ? c().text + '24' : highlight() ? c().hover : c().muted
  }
  const height = () => (p.preset ? 46 : (p.height ?? 28))
  const padding = () =>
    p.padding ?? (p.small ? 4 : p.preset ? 10 : height() === 36 ? 12 : height() === 32 ? 10 : 8)
  // Reserve one em per full-width Chinese character even with fallback fonts.
  const natural = () =>
    !p.fill && !p.preset && /^[\u4e00-\u9fff]+$/.test(p.label)
      ? p.label.length * 12 + 2 * padding()
      : undefined
  return (
    <View
      testID={p.id}
      role="button"
      accessibilityLabel={p.name ?? p.label}
      tooltip={p.hint && !p.disabled ? <Hint label={p.hint} /> : undefined}
      focusable={!p.disabled}
      accessibilityState={{ disabled: p.disabled, selected: p.selected }}
      style={{
        flex: p.fill ? 1 : undefined,
        height: height(),
        cursor: p.disabled ? 'default' : 'pointer',
        opacity: p.disabled ? 0.6 : 1,
      }}
      onTouchStartCapture={() => down.set(!p.disabled)}
      onTouchEndCapture={() => down.set(false)}
      onTouchCancelCapture={() => down.set(false)}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      onFocusIn={() => focus.set(true)}
      onFocusOut={() => focus.set(false)}
      onPress={p.disabled ? undefined : p.press}
    >
      <View
        testID={p.id && p.id + '-face'}
        class="rounded-md items-center justify-center"
        style={{
          pointerEvents: 'none',
          height: height(),
          minWidth: p.minimum ?? natural(),
          flexDirection: p.before || p.after || p.loading ? 'row' : 'column',
          gap: p.loading || p.glyphSize === 16 ? 8 : 5,
          borderWidth: p.tone === 'outline' ? 1 : 0,
          borderColor: c().border,
          paddingHorizontal: padding(),
          backgroundColor: fill(),
          boxShadow: p.plain || p.tone === 'ghost' ? undefined : '0 1px 2.4px rgba(0,0,0,.06)',
          transform: [{ scale: !reduceMotion() && down() ? 0.98 : 1 }],
          transitionProperty: 'background-color, transform',
          transitionDuration: reduceMotion() ? 0 : 120,
          transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
        }}
      >
        {p.before && !p.loading && <Icon name={p.before} size={p.glyphSize ?? 14} color={p.selected ? c().accent : c().text} />}
        {p.loading && <Spinner diameter={16} tint={c().text} />}
        <Label
          center
          text={p.label}
          size={p.small ? 11 : 12}
          lineHeight={p.preset ? 15 : undefined}
          lines={p.preset ? 2 : 1}
          weight={p.weight ?? (p.small || p.preset || p.strong ? 600 : p.regular ? 400 : 500)}
          color={
            p.tone === 'danger'
              ? mix('#ef4444', c().text, 0.24)
              : p.selected || (p.plain && highlight())
                ? c().accent
                : c().text
          }
        />
        {p.after && <Icon name={p.after} size={14} color={c().text} />}
      </View>
    </View>
  )
}
export function MenuRow(p: {
  id: string
  title: string
  glyph: Glyph
  press: () => void
  disabled?: boolean
  badge?: string
}) {
  const hover = signal(false),
    focus = signal(false)
  const highlight = () => !p.disabled && (hover() || focus())
  return (
    <View
      role="button"
      testID={p.id}
      accessibilityLabel={p.title}
      accessibilityState={{ disabled: p.disabled }}
      focusable={!p.disabled}
      class="h-[38px] flex-row items-center px-2.5 gap-2.5 rounded-md shrink-0"
      style={{
        opacity: p.disabled ? 0.56 : 1,
        backgroundColor: highlight() ? c().hover : 'transparent',
        cursor: p.disabled ? 'default' : 'pointer',
      }}
      onFocusIn={() => focus.set(true)}
      onFocusOut={() => focus.set(false)}
      onMouseEnter={() => hover.set(!p.disabled)}
      onMouseLeave={() => hover.set(false)}
      onPress={p.disabled ? undefined : p.press}
    >
      <View testID={p.id + '-slot'} class="w-[22px] items-center">
        <Icon id={p.id + '-icon'} name={p.glyph} size={19} color={highlight() ? c().accent : c().secondary} />
      </View>
      <Label
        id={p.id + '-label'}
        fill
        text={p.title}
        size={13}
        weight={500}
        color={highlight() ? c().accent : c().text}
      />
      {!!p.badge && <Label text={p.badge} size={10} color={c().secondary} />}
    </View>
  )
}
