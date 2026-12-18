import {
  signal,
  reduceMotion,
  Image,
  Overlay,
  Scroll,
  Text,
  View,
  type JSX,
  type ViewRef,
  type ViewStyle,
} from 'nsh'
import { Slider, Tooltip } from 'nsh/base'
import { outsidePress } from './overlay'
import { Icon as NshIcon } from 'nsh-icon'
import { Badge } from 'shadcn-nsh/badge'
import { Button as ShadcnButton, IconButton as ShadcnIconButton } from 'shadcn-nsh/button'
import { Input } from 'shadcn-nsh/input'
import { sliderFill } from 'shadcn-nsh/slider'
import { control } from 'shadcn-nsh/theme'
import { icons, type Glyph } from '../icons'
import { metrics as m, palette as c } from './theme'

export function Label(p: {
  text: string
  size?: number
  weight?: number
  color?: string
  fill?: boolean
  lines?: number
}) {
  return (
    <Text
      style={{
        numberOfLines: p.lines ?? 1,
        fontSize: p.size ?? 13,
        fontWeight: p.weight ?? 400,
        color: p.color ?? c().text,
        flex: p.fill ? 1 : undefined,
        minWidth: 0,
        flexShrink: 1,
        textOverflow: 'ellipsis',
      }}
    >
      {p.text}
    </Text>
  )
}
export function Icon(p: { name: Glyph; size?: number; color?: string }) {
  return <NshIcon icon={icons[p.name]} size={p.size ?? 18} class={'text-[' + (p.color ?? c().icon) + ']'} />
}
export function Hint(p: { label: string }) {
  return (
    <Tooltip
      delay={500}
      style={{
        backgroundColor: c().panel,
        borderColor: c().border,
        borderWidth: 1,
        paddingHorizontal: 9,
        paddingVertical: 6,
        borderRadius: m.control,
      }}
    >
      <Label text={p.label} size={12} />
    </Tooltip>
  )
}
type ButtonProps = {
  label: string
  press: () => void
  disabled?: boolean
  selected?: boolean
  id?: string
  anchor?: (v: ViewRef) => void
}
export function IconButton(
  p: ButtonProps & {
    icon: Glyph
    size?: number
    glyph?: number
    round?: boolean
    color?: string
    dashed?: boolean
    feedback?: 'player' | 'plain' | 'title'
  },
) {
  const hovered = signal(false)
  const player = p.feedback === 'player'
  const highlight = () => hovered() && (!p.disabled || p.feedback === 'title')
  return (
    <ShadcnIconButton
      variant="ghost"
      hitSlop={0}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      ref={p.anchor}
      testID={p.id}
      accessibilityLabel={p.label}
      tooltip={<Hint label={p.label} />}
      disabled={p.disabled}
      focusable={!p.disabled}
      onPress={p.press}
      class="shrink-0"
      style={{
        width: p.size ?? 34,
        height: p.size ?? 34,
        opacity: p.disabled ? (player ? 0.6 : 0.4) : 1,
        cursor: p.disabled ? 'default' : 'pointer',
        borderRadius: p.round ? 32 : p.dashed ? 10 : m.control,
        borderWidth: p.dashed ? 1 : 0,
        borderStyle: p.dashed ? 'dashed' : 'solid',
        borderColor: c().border,
        backgroundColor: !player && p.selected ? c().selected : p.round ? c().muted : 'transparent',
        transitionProperty: player ? 'transform' : 'colors',
        transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
        transitionDuration: reduceMotion() ? 0 : player ? 180 : 120,
      }}
      hoverStyle={
        player
          ? { scale: p.disabled || reduceMotion() ? 1 : 1.1 }
          : p.feedback === 'plain' || (p.disabled && p.feedback !== 'title')
            ? {}
            : { backgroundColor: c().hover }
      }
      activeStyle={
        player
          ? { scale: reduceMotion() ? 1 : p.round ? 0.95 : 0.9 }
          : p.feedback === 'plain'
            ? {}
            : { backgroundColor: c().selected }
      }
      focusVisibleStyle={{ borderWidth: 1, borderColor: c().accent }}
    >
      <Icon
        name={p.icon}
        size={p.glyph ?? 20}
        color={
          p.color ?? (p.selected || (player && highlight()) ? c().accent : highlight() ? c().text : c().icon)
        }
      />
    </ShadcnIconButton>
  )
}
export function Button(p: ButtonProps & { icon?: Glyph; small?: boolean; plain?: boolean }) {
  const hovered = signal(false)
  const foreground = () => (p.selected || (p.plain && !p.disabled && hovered()) ? c().accent : c().text)
  return (
    <ShadcnButton
      variant="ghost"
      hitSlop={0}
      size={p.small ? 'sm' : 'md'}
      testID={p.id}
      ref={p.anchor}
      disabled={p.disabled}
      accessibilityLabel={p.label}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      class="flex-row items-center justify-center gap-1.5 transition duration-120 ease-[cubic-bezier(0.2,0,0,1)]"
      classList={{ 'cursor-pointer': !p.disabled, 'transition-none': reduceMotion() }}
      style={{
        minHeight: 0,
        borderWidth: 0,
        height: p.small ? 28 : 36,
        paddingHorizontal: p.small ? 8 : 12,
        borderRadius: m.control,
        opacity: p.disabled ? 0.4 : 1,
        backgroundColor: p.selected ? c().selected : p.plain ? 'transparent' : c().muted,
      }}
      onPress={p.press}
      hoverStyle={p.disabled || p.plain ? {} : { backgroundColor: c().hover }}
      activeStyle={{ scale: reduceMotion() || p.disabled ? 1 : 0.98 }}
    >
      {p.icon && <Icon name={p.icon} size={15} />}
      <Label text={p.label} size={12} weight={600} color={foreground()} />
    </ShadcnButton>
  )
}
export function Field(p: {
  value: string
  change: (v: string) => void
  submit: (v: string) => void
  placeholder: string
  search?: boolean
  id?: string
}) {
  return (
    <View
      class="flex-row items-center h-7.5 gap-1.5 px-2.5"
      style={{ backgroundColor: c().muted, borderRadius: m.control }}
    >
      {p.search && <Icon name="search" size={14} color={c().secondary} />}
      <Input
        testID={p.id}
        variant="ghost"
        accessibilityLabel={p.placeholder}
        style={{
          flex: 1,
          fontSize: 13,
          height: 30,
          paddingHorizontal: 0,
          borderWidth: 0,
          color: c().text,
          placeholderColor: c().secondary,
        }}
        value={p.value}
        placeholder={p.placeholder}
        onValueChange={(value) => p.change(value)}
        onSubmit={(e) => p.submit(e.text)}
      />
      {p.value.length > 0 && (
        <IconButton label="清空" icon="x" size={20} glyph={13} press={() => p.change('')} />
      )}
    </View>
  )
}
export function Cover(p: { url?: string; size: number; round?: boolean; icon?: Glyph }) {
  return (
    <View
      class="overflow-hidden items-center justify-center"
      style={{
        width: p.size,
        height: p.size,
        borderRadius: p.round ? p.size / 2 : m.control,
        backgroundColor: c().muted,
      }}
    >
      <Icon name={p.icon ?? 'music'} size={Math.round(p.size * 0.46)} color={c().secondary} />
      {!!p.url && (
        <Image src={p.url} class="absolute" style={{ width: p.size, height: p.size, objectFit: 'cover' }} />
      )}
    </View>
  )
}
export function Range(p: {
  value: number
  min?: number
  max: number
  label: string
  set: (n: number) => void
  step?: number
  disabled?: boolean
}) {
  // shadcn-nsh 0.21's Slider mirrors the controlled value into two signals
  // in an effect. Use its theme and fill with NSH's native drag/commit state.
  const slider = () => control('slider')
  return (
    <Slider
      accessibilityLabel={p.label}
      disabled={p.disabled}
      min={p.min ?? 0}
      max={p.max}
      value={p.value}
      step={p.step ?? 1}
      class="flex-1 justify-center"
      style={{ height: slider().band }}
      trackClass="flex-1 justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      trackStyle={{ height: slider().band, paddingHorizontal: slider().thumbWidth / 2 }}
      indicatorClass="rounded-full"
      indicatorStyle={{
        backgroundColor: control('track').face,
        boxShadow: control('track').shadow,
        height: slider().height,
      }}
      rangeClass="rounded-full bg-primary"
      rangeStyle={sliderFill(0, 1)}
      thumbClass={
        'rounded-full focus-visible:outline-1 focus-visible:outline-primary' +
        (reduceMotion()
          ? ''
          : ' transition-transform duration-120 data-dragging:scale-[' +
            slider().thumbDraggingWidth / slider().thumbWidth +
            ']')
      }
      thumbStyle={{
        ...slider().thumbStyle,
        width: slider().thumbWidth,
        height: slider().thumbHeight,
        opacity: p.disabled ? 0 : 1,
      }}
      onChangeEnd={(event) => p.set(Number(event.value))}
    />
  )
}
export function PageHeading(p: { title: string; subtitle?: string; children?: JSX.Element }) {
  return (
    <View
      class="pt-6 flex-row items-start gap-3"
      style={{ height: p.subtitle ? 108 : 72, paddingHorizontal: m.pageInset }}
    >
      <View class="flex-1 gap-[5px]">
        <Label text={p.title} weight={600} size={p.subtitle ? 24 : 20} />
        {p.subtitle && <Label text={p.subtitle} color={c().secondary} size={12} />}
      </View>
      {p.children}
    </View>
  )
}
export function Panel(p: {
  title: string
  action?: JSX.Element
  offset?: number
  anchor?: ViewRef
  align?: 'start' | 'end'
  placement?: 'bottom' | 'top' | 'right'
  width?: number
  height?: number
  close: () => void
  children: JSX.Element
  id?: string
}) {
  const onOutside = outsidePress(p.close)
  return (
    <Overlay
      testID={p.id}
      anchor={p.anchor}
      align={p.align ?? 'end'}
      placement={p.placement ?? 'bottom'}
      offset={p.offset ?? 8}
      margin={12}
      onPressOutside={onOutside}
      onCancel={p.close}
      class="p-4 gap-3"
      style={{
        width: p.width ?? 360,
        height: p.height,
        backgroundColor: c().panel,
        borderWidth: 1,
        borderColor: c().border,
        borderRadius: m.dialog,
        boxShadow: '0 8px 32px rgba(0,0,0,0.14)',
      }}
    >
      <View class="flex-row items-center gap-2">
        <Label text={p.title} fill size={p.action ? 15 : 18} weight={600} />
        {p.action}
        <IconButton icon="x" label="关闭" size={28} glyph={18} press={p.close} />
      </View>
      {p.children}
    </Overlay>
  )
}
export function Scroller(p: { children: JSX.Element; id?: string; content?: ViewStyle }) {
  return (
    <Scroll testID={p.id} class="flex-1 min-h-0" contentStyle={p.content}>
      {p.children}
    </Scroll>
  )
}

export function Tag(p: { text: string; color: string }) {
  return (
    <Badge
      size="sm"
      variant="outline"
      class={'shrink-0 text-[' + p.color + ']'}
      style={{
        height: 17,
        paddingHorizontal: 4,
        borderWidth: 1,
        borderColor: p.color + '55',
        backgroundColor: p.color + '14',
      }}
    >
      {p.text}
    </Badge>
  )
}
