import { View, signal, reduceMotion } from 'nsh'
import { Icon } from './controls'
import { floatingPalette as c, mix } from './theme'

// Omit press for the indicator inside a checkable row. The entire row then
// owns pointer, keyboard and accessibility activation, including the mark.
export function Check(p: {
  id?: string
  label?: string
  checked: boolean | 'mixed'
  disabled?: boolean
  press?: () => void
}) {
  const hover = signal(false)
  return (
    <View
      testID={p.id}
      role={p.press ? 'checkbox' : undefined}
      focusable={!!p.press && !p.disabled}
      accessibilityLabel={p.label}
      accessibilityState={p.press ? { checked: p.checked, disabled: p.disabled } : undefined}
      onPress={p.disabled ? undefined : p.press}
      onMouseEnter={() => hover.set(true)}
      onMouseLeave={() => hover.set(false)}
      class="items-center justify-center shrink-0"
      style={{
        cursor: p.disabled ? 'default' : 'pointer',
        width: 18,
        height: 18,
        borderRadius: 4,
        opacity: p.disabled ? 0.5 : 1,
        borderWidth: 1,
        backgroundColor: p.checked ? c().accent + (hover() ? '2e' : '1f') : hover() ? c().hover : c().muted,
        // Premultiplied mix of an 18% outline and 35% opaque accent.
        borderColor: p.checked
          ? mix(c().text, c().accent, 0.35 / 0.467) + '77'
          : c().text + (hover() ? '3d' : '2e'),
        transitionProperty: 'background-color, border-color',
        transitionDuration: reduceMotion() ? 0 : 120,
        transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
      }}
      focusVisibleStyle={{ borderColor: c().accent }}
      activeStyle={{ backgroundColor: p.checked ? c().accent + '38' : c().text + '24' }}
    >
      {!!p.checked && <Icon name={p.checked === 'mixed' ? 'minus' : 'check'} size={14} color={c().accent} />}
    </View>
  )
}
