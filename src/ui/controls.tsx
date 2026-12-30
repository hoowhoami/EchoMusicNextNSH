import {Glass} from '../ui/Glass'
import { CoverPicture, coverRequest, type coverViewport } from './coverSource'
import { rounded } from './hit'
import { scrollTheme } from './ScrollBar'
import { fragments, type Mark } from '../discovery/searchModel'
import {
  signal,
  fontScale,
  OffscreenCanvas,
  computed,
  reduceMotion,
  windowSize,
  Overlay,
  Scroll,
  Text,
  View,
  type JSX,
  type ViewRef,
  type InputRef,
  type ViewStyle,
} from 'nsh'
import { Spinner } from './Spinner'
import { Slider, Tooltip, Input } from 'nsh/base'
import { outsidePress } from './overlay'
import { Icon as NshIcon } from 'nsh-icon'
import { Badge } from 'shadcn-nsh/badge'
import { Button as ShadcnButton, IconButton as ShadcnIconButton } from 'shadcn-nsh/button'
import { sliderFill } from 'shadcn-nsh/slider'
import { control } from 'shadcn-nsh/theme'
import { icons, type Glyph } from '../icons'
import { metrics as m, palette as c, gainColor, dark, fontFamily, fontWeightOffset, floatingPalette } from './theme'

export function Label(p: {
  animateColor?: boolean
  id?: string
  right?: boolean
  spacing?: number
  center?: boolean
  lineHeight?: number
  marks?: Mark[]
  match?: string
  text: string
  size?: number
  weight?: number
  color?: string
  fill?: boolean
  lines?: number
}) {
  const hit = () => (p.match?.trim() ? p.text.toLowerCase().indexOf(p.match.trim().toLowerCase()) : -1)
  const ranges = () => p.marks ?? (hit() < 0 ? [] : [{ start: hit(), length: p.match!.trim().length }])
  return (
    <Text
      testID={p.id}
      style={{
        ...(p.animateColor
          ? {
              transitionProperty: 'color' as const,
              transitionDuration: reduceMotion() ? 0 : 120,
              transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)' as const,
            }
          : {}),
        letterSpacing: p.spacing,
        textAlign: p.center ? 'center' : p.right ? 'right' : undefined,
        lineHeight: p.lineHeight,
        numberOfLines: p.lines ?? 1,
        fontSize: p.size ?? 13,
        fontFamily: fontFamily() || undefined,
        fontWeight: Math.min(900, (p.weight ?? 400) + fontWeightOffset()),
        color: p.color ?? c().text,
        flex: p.fill ? 1 : undefined,
        minWidth: 0,
        flexShrink: 1,
        textOverflow: 'ellipsis',
      }}
    >
      {ranges().length
        ? fragments(p.text, ranges()).map((part) =>
            part.hit ? <Text style={{ color: c().accent, fontWeight: 600 }}>{part.text}</Text> : part.text,
          )
        : p.text}
    </Text>
  )
}
export function Icon(p: { id?: string; name: Glyph; size?: number; color?: string }) {
  return (
    <NshIcon
      testID={p.id}
      icon={icons[p.name]}
      size={p.size ?? 18}
      class={'text-[' + (p.color ?? c().icon) + ']'}
    />
  )
}
// Keep one slot for four of the widest figures even while a count is
// loading. Recompute from the platform font when accessibility scale changes.
const countMetrics = computed(() => {
  const ctx = new OffscreenCanvas(1, 1).getContext('2d')
  ctx.font = Math.min(900,700+fontWeightOffset()) + ' ' + 10 * fontScale() + 'px ' + (fontFamily() || 'system-ui')
  const measure = (text: string) => ctx.measureText(text).width
  const width = Math.ceil(4 * Math.max(...Array.from('0123456789', measure)))
  return { width, measure }
})
export function InlineCount(p: { animateColor?: boolean; id?: string; count?: number; color?: string }) {
  const scale = computed(() => {
    const { width, measure } = countMetrics()
    return Math.min(1, width / Math.max(1, Math.ceil(measure(String(p.count ?? '')))))
  })
  return (
    <View testID={p.id} class="shrink-0 h-[18px] justify-center" style={{ width: countMetrics().width }}>
      {p.count != null && (
        <View
          class="relative -top-px"
          style={{
            width: Math.ceil(countMetrics().width / scale()),
            transform: [{ scale: scale() }],
            transformOrigin: 'left center',
          }}
        >
          <Label
            id={p.id && p.id + '-text'}
            animateColor={p.animateColor}
            text={String(p.count)}
            size={10}
            weight={700}
            lineHeight={16}
            color={p.color}
          />
        </View>
      )}
    </View>
  )
}
export function Hint(p: { label: string; align?: 'center' | 'end' }) {
  return (
    <Tooltip
      delay={500}
      align={p.align ?? 'center'}
      margin={8}
      offset={6}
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
  hoverColor?: string
}
// Keep both glyphs mounted. Native timing can reverse at any phase, and
// neither a load acknowledgement nor a remount should replay the transition.
function PlayPause(p: { playing: boolean; loading?: boolean; color: string; size: number }) {
  const transition = computed<{ pending: boolean; duration: number }>((previous) => {
    const covered = !!p.loading,
      playing = p.playing
    const reveal = covered || !!previous?.pending
    return {
      pending: covered || (reveal && !playing),
      duration: !previous || reveal || reduceMotion() ? 0 : 180,
    }
  })
  function glyphStyle(pause: boolean): ViewStyle {
    const active = p.playing === pause
    return {
      opacity: !p.loading && active ? 1 : 0,
      transform: [{ translateX: pause ? 0 : 1 }, { scale: active ? 1 : 0.82 }],
      transitionProperty: 'opacity, transform',
      transitionTimingFunction: 'cubic-bezier(0.333333,1,0.666667,1)',
      transitionDuration: transition().duration,
    }
  }
  return (
    <View class="items-center justify-center" style={{ width: p.size, height: p.size }}>
      <View class="absolute" testID="play-glyph" style={glyphStyle(false)}>
        <Icon name="play" size={p.size} color={p.color} />
      </View>
      <View class="absolute" testID="pause-glyph" style={glyphStyle(true)}>
        <Icon name="pause" size={p.size} color={p.color} />
      </View>
      {p.loading && <Spinner id="play-spinner" kind="transport" tint={p.color} />}
    </View>
  )
}
export function IconButton(
  p: ButtonProps & {
    icon: Glyph
    size?: number
    glyph?: number
    width?: number
    round?: boolean
    color?: string
    dashed?: boolean
    scaleFeedback?: boolean
    previewPlay?: boolean
    loading?: boolean
    pin?: boolean
    inverse?: boolean
    hint?: string
    feedback?: 'player' | 'plain' | 'title'
  },
) {
  const hovered = signal(false),
    down = signal(false)
  let missed = false
  const inside = (x: number, y: number) =>
    !(p.dashed || p.previewPlay) ||
    rounded({ x, y }, p.width ?? p.size ?? 34, p.size ?? 34, p.dashed ? 10 : 32)
  const player = p.feedback === 'player'
  const ink = () =>
    p.loading
      ? c().accent
      : ((highlight() ? p.hoverColor : undefined) ??
        p.color ??
        (p.selected || (player && highlight())
          ? p.inverse
            ? '#79baff'
            : c().accent
          : p.inverse
            ? '#ffffffcc'
            : highlight()
              ? c().text
              : c().icon))
  const highlight = () => hovered() && (!p.disabled || p.feedback === 'title')
  return (
    <View
      class="shrink-0"
      onKeyDown={() => {
        missed = false
      }}
      onTouchStartCapture={(e) => {
        missed = !inside(e.locationX, e.locationY)
        down.set(!missed)
      }}
      onTouchEndCapture={() => down.set(false)}
      onTouchCancelCapture={() => {
        missed = false
        down.set(false)
      }}
    >
      <ShadcnIconButton
        variant="ghost"
        hitSlop={0}
        onMouseEnter={(e) => hovered.set(inside(e.position.x, e.position.y))}
        onMouseMove={(e) => hovered.set(inside(e.position.x, e.position.y))}
        onMouseLeave={() => hovered.set(false)}
        ref={p.anchor}
        testID={p.id}
        accessibilityLabel={p.label}
        tooltip={
          p.disabled || p.hint === '' || ['play', 'pause', 'player-play', 'player-pause'].includes(p.icon)
            ? undefined
            : <Hint label={p.hint ?? p.label} />
        }
        disabled={p.disabled}
        focusable={!p.disabled}
        onPress={() => {
          if (!missed) p.press()
          missed = false
        }}
        class="shrink-0"
        style={{
          width: p.width ?? p.size ?? 34,
          height: p.size ?? 34,
          opacity: p.disabled && !p.loading ? (p.feedback === 'title' ? 0.4 : 0.6) : 1,
          cursor: p.disabled ? 'default' : 'pointer',
          borderRadius: p.round ? 32 : p.dashed ? 10 : m.control,
          borderWidth: p.dashed ? 1 : 0,
          borderStyle: p.dashed ? 'dashed' : 'solid',
          borderColor: p.dashed ? c().text + '2e' : c().border,
          backgroundColor: p.previewPlay
            ? c().accent + '1a'
            : !player && p.selected
              ? p.pin
                ? c().accent + '1a'
                : c().selected
              : p.round
                ? p.inverse
                  ? p.loading || highlight()
                    ? '#ffffff1a'
                    : '#ffffff0d'
                  : p.loading || dark()
                    ? c().hover
                    : c().muted
                : 'transparent',
          transitionProperty: 'colors',
          transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
          transitionDuration: reduceMotion() ? 0 : 120,
        }}
        hoverStyle={
          p.previewPlay
            ? { backgroundColor: c().accent + '2e' }
            : player || (p.pin && p.selected)
              ? {}
              : p.feedback === 'plain' || (p.disabled && p.feedback !== 'title')
                ? {}
                : { backgroundColor: c().hover }
        }
        activeStyle={player ? {} : p.feedback === 'plain' ? {} : { backgroundColor: c().selected }}
        focusVisibleStyle={{ borderWidth: 1, borderColor: c().accent }}
      >
        <View
          class="items-center justify-center"
          style={{
            pointerEvents: 'none',
            transform: [
              {
                scale:
                  (!player && !p.previewPlay && !p.scaleFeedback) || p.disabled || reduceMotion()
                    ? 1
                    : down()
                      ? p.round && !p.previewPlay
                        ? 0.95
                        : 0.9
                      : hovered()
                        ? 1.1
                        : 1,
              },
            ],
            transitionProperty: 'transform',
            transitionDuration: reduceMotion() ? 0 : 180,
            transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
          }}
        >
          {player && p.round ? (
            <PlayPause
              playing={p.icon === 'pause'}
              size={p.glyph ?? 20}
              loading={p.loading}
              color={ink()}
            />
          ) : p.loading ? (
            <Spinner id={p.id && p.id + '-spinner'} kind="playback" diameter={p.glyph} tint={p.color ?? ink()} />
          ) : (
            <Icon id={p.id ? p.id + '-icon' : undefined} name={p.icon} size={p.glyph ?? 20} color={ink()} />
          )}
        </View>
      </ShadcnIconButton>
    </View>
  )
}
export function Button(
  p: ButtonProps & {
    icon?: Glyph
    after?: boolean
    iconOnly?: boolean
    small?: boolean
    large?: boolean
    plain?: boolean
    trailing?: boolean
    expanded?: boolean
    optionRole?: 'checkbox' | 'radio'
    primary?: boolean
    danger?: boolean
    minWidth?: number
    fontSize?: number
  },
) {
  const hovered = signal(false)
  const filter = () => p.expanded !== undefined
  const foreground = () =>
    p.primary
      ? '#ffffff'
      : p.danger
        ? '#ef4444'
        : p.selected || p.expanded || (p.plain && !p.disabled && hovered())
          ? c().accent
          : c().text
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
        minWidth: p.minWidth,
        borderWidth: 0,
        height: p.large ? 56 : p.small ? 28 : 36,
        paddingLeft: p.large ? 24 : p.iconOnly ? 0 : p.trailing ? 4 : p.small ? 8 : 12,
        width: p.iconOnly ? 36 : undefined,
        paddingRight: p.large ? 24 : p.iconOnly || p.trailing ? 0 : filter() ? 12 : p.small ? 8 : 12,
        gap: p.small && !filter() ? 6 : 8,
        flexShrink: 1,
        borderRadius: m.control,
        opacity: p.disabled ? (filter() ? 0.5 : 0.6) : 1,
        backgroundColor: p.primary
          ? c().accent
          : p.plain
            ? 'transparent'
            : p.selected || p.expanded
              ? c().accent + '1f'
              : c().muted,
      }}
      role={p.optionRole ?? 'button'}
      accessibilityState={p.optionRole ? { checked: !!p.selected, disabled: !!p.disabled } : undefined}
      onPress={p.press}
      hoverStyle={
        p.disabled || (p.plain && !p.selected)
          ? {}
          : {
              backgroundColor: p.primary
                ? c().accent + 'eb'
                : p.expanded
                  ? c().accent + '1f'
                  : p.selected
                    ? c().accent + '2e'
                    : c().hover,
            }
      }
      activeStyle={{
        backgroundColor: p.primary
          ? c().accent + 'db'
          : p.plain
            ? 'transparent'
            : p.selected
              ? c().accent + '38'
              : c().text + '24',
        scale: reduceMotion() || p.disabled ? 1 : 0.98,
      }}
    >
      <Glass/>
      {p.icon && !p.after && <Icon name={p.icon} size={p.small ? 14 : 16} color={foreground()} />}
      {!p.iconOnly && (
        <Label
          text={p.label}
          size={p.fontSize ?? (p.large ? 15 : filter() && !p.small ? 13 : 12)}
          weight={p.large ? 900 : filter() ? 500 : 600}
          color={foreground()}
        />
      )}
      {filter() && (
        <View
          testID={p.id + '-indicator'}
          style={{
            transform: [{ rotate: p.expanded ? '180deg' : '0deg' }],
            transitionProperty: 'transform',
            transitionDuration: reduceMotion() ? 0 : 120,
          }}
        >
          <Icon name="chevron-down" size={p.small ? 18 : 20} color={c().secondary} />
        </View>
      )}
      {p.icon && p.after && <Icon name={p.icon} size={p.small ? 14 : 16} color={foreground()} />}
    </ShadcnButton>
  )
}
// SongLocateButton is a filled action even when no track is selected.
// Queue controls use a smaller, transparent playback button instead.
export function SongLocateButton(p: { press: () => void; disabled?: boolean }) {
  return (
    <ShadcnIconButton
      testID="song-locate"
      variant="ghost"
      hitSlop={0}
      accessibilityLabel="定位当前播放"
      tooltip={p.disabled ? undefined : <Hint label="定位当前播放" align="end" />}
      disabled={p.disabled}
      focusable={!p.disabled}
      onPress={p.press}
      class="shrink-0"
      style={{
        width: 36,
        height: 36,
        padding: 0,
        borderWidth: 0,
        borderRadius: m.control,
        cursor: p.disabled ? 'default' : 'pointer',
        opacity: 1,
        backgroundColor: c().muted,
        boxShadow: '0 1px 2.4px rgba(0,0,0,0.06)',
        transitionProperty: 'background-color',
        transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
        transitionDuration: reduceMotion() ? 0 : 120,
      }}
      hoverStyle={p.disabled ? {} : { backgroundColor: c().hover }}
      activeStyle={p.disabled ? {} : { backgroundColor: c().text + '24', scale: 1 }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: c().accent, backgroundColor: c().hover }}
    >
      <Icon
        id="song-locate-icon"
        name="current-location"
        size={18}
        color={p.disabled ? c().text + '99' : c().text}
      />
    </ShadcnIconButton>
  )
}
export function Field(p: {
  clearable?: boolean
  large?: boolean
  masked?: boolean
  disabled?: boolean
  digits?: boolean
  centered?: boolean
  height?: number
  inputRef?: (v: InputRef) => void
  composition?: (composing: boolean) => void
  focus?: () => void
  value: string
  change: (v: string) => void
  submit: (v: string) => void
  placeholder: string
  search?: boolean
  filter?: 'standard' | 'results' | 'narrowResults'
  id?: string
}) {
  let editor: InputRef | undefined
  const results = () => p.filter === 'results' || p.filter === 'narrowResults'
  // This is one composite field. The ghost Input from shadcn still draws
  // a focus outline around just its editor, excluding the leading icon.
  return (
    <View
      testID={p.id ? p.id + '-surface' : undefined}
      onFocusIn={p.focus}
      onTouchStartCapture={p.focus}
      class="flex-row items-center"
      style={{
        backgroundColor: c().muted,
        borderRadius: m.control,
        paddingLeft: p.large ? 24 : p.filter === 'standard' ? 12 : 10,
        paddingRight: p.large ? 24 : results() ? 6 : p.filter ? 8 : p.search ? 4 : 10,
        gap: p.large ? 0 : p.search ? 5 : 6,
        transitionProperty: 'background-color',
        transitionDuration: reduceMotion() ? 0 : 120,
        transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
      }}
      focusWithinStyle={{ backgroundColor: c().text + '12' }}
    >
      <Glass/>
      {(p.search || p.filter === 'results') && (
        <Icon
          id={p.id ? p.id + '-icon' : undefined}
          name="search"
          size={results() ? 14 : 15}
          color={results() ? c().icon : c().text + '99'}
        />
      )}
      <Input
        ref={(ref) => {
          editor = ref
          p.inputRef?.(ref)
        }}
        onCompositionChange={(e) => p.composition?.(e.composing)}
        testID={p.id}
        accessibilityLabel={p.placeholder}
        masked={p.masked}
        readonly={p.disabled}
        keyboardType={p.digits ? 'number-pad' : 'default'}
        style={{
          flex: 1,
          textAlign: p.centered ? 'center' : undefined,
          letterSpacing: p.centered ? 4 : undefined,
          fontSize: p.large ? 15 : results() ? 12 : 13,
          fontWeight: p.large || p.search || p.filter === 'standard' ? 500 : 400,
          outlineWidth: 0,
          paddingVertical: 0,
          height: p.height ?? (p.large ? 56 : 30),
          paddingHorizontal: 0,
          borderWidth: 0,
          color: c().text,
          placeholderColor: c().secondary,
        }}
        value={p.value}
        placeholder={p.placeholder}
        onChange={(e) => p.change(e.value)}
        onSubmit={(e) => p.submit(e.text)}
      />
      {p.clearable !== false && !p.disabled && !p.centered && p.value.length > 0 && (
        <IconButton
          label={results() ? '清除筛选' : p.filter ? '清空输入' : '清空'}
          icon="x"
          size={p.large || p.filter === 'standard' ? 24 : p.search ? 22 : 20}
          glyph={p.filter === 'standard' ? 14 : results() ? 10 : p.search ? 12 : 13}
          press={() => {
            p.change('')
            if (p.large || p.filter) editor?.focus()
          }}
        />
      )}
    </View>
  )
}
export function Cover(p: {
  avatarOpacity?: number
  id?: string
  url?: string
  size: number
  height?: number
  round?: boolean
  icon?: Glyph
  active?: boolean
  fixed?: 800 | 1600
}) {
  const request = coverRequest(
    () => p.url,
    () => p.size,
    () => p.height ?? p.size,
    () => p.active !== false,
    () => p.fixed,
  )
  return (
    <View
      testID={p.id}
      class="overflow-hidden items-center justify-center"
      style={{
        width: p.size,
        height: p.height ?? p.size,
        borderRadius: p.round ? p.size / 2 : m.control,
        backgroundColor: c().muted,
      }}
    >
      {!request.loaded() && (
        <Icon name={p.icon ?? 'music'} size={Math.round(p.size * (p.avatarOpacity == null ? 0.46 : 0.6))} color={p.avatarOpacity == null ? c().secondary : c().text + Math.round(p.avatarOpacity * 255).toString(16).padStart(2,'0')} />
      )}
      <CoverPicture id={p.id} request={request} />
    </View>
  )
}
export function Range(p: {
  level?: boolean
  vertical?: boolean
  value: number
  min?: number
  max: number
  label: string
  set: (n: number) => void
  preview?: (n: number) => void
  step?: number
  disabled?: boolean
}) {
  // The shadcn-nsh Slider mirrors the controlled value into two signals
  // in an effect. Use its theme and fill with NSH's native drag/commit state.
  const slider = () => control('slider')
  const hover = signal(false)
  return (
    <>
      {p.level && (
        <View
          testID="volume-track"
          class="absolute left-1.5 right-1.5 h-1 rounded-full"
          style={{ pointerEvents: 'none', backgroundColor: c().text + '1f' }}
        >
          <View
            class="h-full rounded-full"
            style={{
              width: ((Math.min(100, p.value) / 150) * 100 + '%') as `${number}%`,
              backgroundColor: c().accent,
            }}
          />
          <View
            class="absolute right-0 h-full rounded-full"
            style={{ width: '33.333333%', backgroundColor: gainColor() + '24' }}
          >
            <View
              testID="volume-gain-fill"
              class="h-full rounded-full"
              style={{
                width: (Math.max(0, p.value - 100) * 2 + '%') as `${number}%`,
                backgroundColor: gainColor(),
              }}
            />
            <View class="absolute -top-0.5 h-2 w-px" style={{ backgroundColor: c().secondary }} />
          </View>
        </View>
      )}
      <Slider
        testID={p.vertical ? 'band-' + p.label : undefined}
        accessibilityDescription={p.vertical ? p.value.toFixed(1) + ' dB' : undefined}
        onMouseEnter={() => hover.set(true)}
        onMouseLeave={() => hover.set(false)}
        accessibilityLabel={p.label}
        disabled={p.disabled}
        min={p.min ?? 0}
        max={p.max}
        value={p.value}
        step={p.step ?? 1}
        axis={p.vertical ? 'vertical' : 'horizontal'}
        class={p.vertical ? 'flex-1 flex-col items-center' : 'flex-1 justify-center'}
        style={p.vertical ? { width: 28 } : { height: 24 }}
        trackClass="flex-1 justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        trackStyle={
          p.vertical
            ? { width: 28, height: '100%', paddingVertical: slider().thumbWidth / 2, alignItems: 'center' }
            : { height: 24, paddingHorizontal: 6 }
        }
        indicatorClass="rounded-full"
        indicatorStyle={{
          backgroundColor: p.level ? 'transparent' : c().text + (hover() ? '3d' : '2e'),
          ...(p.vertical ? { width: slider().height, height: '100%' as const } : { height: slider().height }),
        }}
        rangeClass={p.level ? 'rounded-full opacity-0' : 'rounded-full bg-primary'}
        rangeStyle={sliderFill(0, 1)}
        thumbClass="rounded-full focus-visible:outline-1 focus-visible:outline-primary"
        thumbStyle={{
          width: p.vertical ? slider().thumbWidth : 12,
          height: p.vertical ? slider().thumbHeight : 12,
          borderWidth: 0.5,
          borderColor: c().text + '3d',
          backgroundColor: '#ffffff',
          opacity: p.disabled ? 0 : 1,
          transitionProperty: 'opacity',
          transitionDuration: reduceMotion() ? 0 : 120,
        }}
        onChange={(event) => {
          p.preview?.(Number(event.value))
        }}
        onChangeEnd={(event) => {
          p.set(Number(event.value))
        }}
      />
    </>
  )
}
export function PageHeading(p: {
  title: string
  subtitle?: string
  children?: JSX.Element
  flowing?: boolean
}) {
  return (
    <View
      class="pt-6 flex-row items-start gap-3"
      style={{
        height: p.flowing ? undefined : p.subtitle ? 108 : 72,
        paddingBottom: p.flowing ? 32 : 0,
        paddingHorizontal: m.pageInset,
      }}
    >
      <View class="flex-1 min-w-0 gap-[5px]">
        <Label
          text={p.title}
          weight={600}
          spacing={p.subtitle ? -0.6 : undefined}
          lineHeight={p.subtitle ? 29 : undefined}
          size={p.subtitle ? 24 : 20}
        />
        {p.subtitle && <Label text={p.subtitle} color={c().secondary} lineHeight={15} size={12} />}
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
        width: Math.min(p.width ?? 360, Math.max(0, windowSize().width - 24)),
        height: p.height,
        maxHeight: Math.max(0, windowSize().height - 24),
        backgroundColor: c().panel,
        borderRadius: m.card,
        boxShadow: floatingPalette().shadow,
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
export function Scroller(p: {
  viewport?: ReturnType<typeof coverViewport>
  bleed?: number
  children: JSX.Element
  id?: string
  content?: ViewStyle
}) {
  return (
    <Scroll
      scrollbar={scrollTheme()}
      onLayout={p.viewport?.layout}
      onScroll={p.viewport?.scroll}
      testID={p.id}
      class="flex-1 min-h-0"
      style={{ marginRight: -(p.bleed ?? 0) }}
      contentStyle={p.bleed ? { ...p.content, paddingRight: p.bleed } : p.content}
    >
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
