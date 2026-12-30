import { effect, keymap, View, reduceMotion, signal, cleanup, type InputRef } from 'nsh'
import { Input } from 'nsh/base'
import { floatingPalette as c, mix } from '../ui/theme'
import { Icon, Label } from '../ui/controls'

const ease = 'cubic-bezier(0.2,0,0,1)'

export function PopupSwitch(p: {
  id: string
  label: string
  compact?: boolean
  checked: boolean
  disabled?: boolean
  change: (checked: boolean) => void
}) {
  const hover = signal(false)
  const size = () => (p.compact ? 20 : 24)
  const inset = () => (p.compact ? 3 : 4)
  const motion = () => (reduceMotion() ? 0 : 120)
  return (
    <View
      testID={p.id}
      role="switch"
      accessibilityLabel={p.label}
      focusable={!p.disabled}
      accessibilityState={{ checked: p.checked, disabled: p.disabled }}
      onPress={p.disabled ? undefined : () => p.change(!p.checked)}
      onMouseEnter={() => hover.set(!p.disabled)}
      onMouseLeave={() => hover.set(false)}
      style={{
        flexShrink: 0,
        width: p.compact ? 36 : 44,
        height: size(),
        borderRadius: size() / 2,
        backgroundColor: p.checked ? c().accent : c().text + (hover() ? '3d' : '2f'),
        borderWidth: 1,
        borderColor: p.checked ? c().accent : mix(c().border, c().text, hover() ? 0.36 : 0.26),
        cursor: p.disabled ? 'default' : 'pointer',
        opacity: p.disabled ? 0.6 : 1,
        transitionProperty: 'colors',
        transitionDuration: motion(),
        transitionTimingFunction: ease,
      }}
      focusVisibleStyle={{ borderColor: c().accent }}
    >
      <View
        testID={p.id + '-knob'}
        class="absolute rounded-full"
        style={{
          pointerEvents: 'none',
          backgroundColor: '#ffffff',
          width: size() - 2 * inset(),
          height: size() - 2 * inset(),
          left: inset() - 1,
          top: inset() - 1,
          transform: [{ translateX: p.checked ? (p.compact ? 16 : 20) : 0 }],
          transitionProperty: 'transform',
          transitionDuration: motion(),
          transitionTimingFunction: ease,
        }}
      />
    </View>
  )
}

// EchoLabelSurface uses a 1-point ring drawn inside the natural text padding.
export function PopupTag(p: { id: string; text: string; small?: boolean; tint?: string; muted?: boolean }) {
  const tint = () => p.tint ?? c().accent
  return (
    <View
      testID={p.id}
      class="rounded items-center justify-center shrink-0"
      style={{
        height: p.small ? 22 : 18,
        minWidth: 18,
        paddingHorizontal: p.small ? 6 : 4,
        borderWidth: 1,
        borderColor: p.muted ? c().text + '2e' : mix(c().border, tint(), 0.24 / (0.24 + 0.76 * 0.76)) + 'd0',
        backgroundColor: p.muted ? c().muted : tint() + (p.tint ? '1a' : '1f'),
      }}
    >
      <Label
        size={p.small ? 11 : 10}
        weight={600}
        text={p.text}
        color={p.muted ? c().secondary : p.tint ? mix(p.tint, c().text, 0.32) : c().accent}
      />
    </View>
  )
}

// Keep an incomplete edit out of the running timer until submit or focus loss.
export function MinuteSpin(p: {
  registerCancel: (cancel: (() => boolean) | undefined) => void
  value: number
  change: (value: number) => void
}) {
  return (
    <SpinBox
      id="timer-input"
      label="自定义分钟数"
      registerCancel={p.registerCancel}
      value={p.value}
      maximum={180}
      change={p.change}
      increase="增加一分钟"
      decrease="减少一分钟"
    />
  )
}

export function SpinBox(p: {
  id: string
  label: string
  increase: string
  decrease: string
  registerCancel?: (cancel: (() => boolean) | undefined) => void
  value: number
  maximum: number
  disabled?: boolean
  suffix?: string
  small?: boolean
  submit?: (value: number) => void
  registerCommit?: (commit: () => number) => void
  change: (value: number) => void
}) {
  const draft = signal<string | null>(null)
  let field!: InputRef
  const value = () => draft() ?? String(p.value)
  const number = () => Math.min(p.maximum, Math.max(1, Number(value() || p.value)))
  function set(next: number) {
    draft.set(null)
    const n = Math.max(1, Math.min(p.maximum, next))
    if (n !== p.value) p.change(n)
  }
  function commit() {
    const next = number()
    if (draft() !== null) set(next)
    return next
  }
  p.registerCommit?.(commit)
  const focused = signal(false)
  effect(() => {
    if (focused() && !p.disabled)
      return keymap.bind(
        { up: () => set(number() + 1), down: () => set(number() - 1) },
        { when: 'always', repeat: true },
      )
  })
  p.registerCancel?.(() => {
    if (!focused()) return false
    draft.set(null)
    field.blur()
    return true
  })
  cleanup(() => p.registerCancel?.(undefined))
  let repeat: ReturnType<typeof setTimeout> | undefined
  function stop() {
    clearTimeout(repeat)
    repeat = undefined
  }
  cleanup(stop)
  function arrow(step: number) {
    const disabled = () => !!p.disabled || (step > 0 ? number() >= p.maximum : number() <= 1)
    let held = false
    function tick() {
      held = true
      set(number() + step)
      if (!disabled()) repeat = setTimeout(tick, 100)
    }
    return (
      <View
        role="button"
        accessibilityLabel={step > 0 ? p.increase : p.decrease}
        accessibilityState={{ disabled: disabled() }}
        class="flex-1 justify-center items-center"
        style={{
          borderTopWidth: step < 0 ? 1 : 0,
          borderColor: c().outline,
          opacity: disabled() ? 0.4 : 1,
          cursor: disabled() ? 'default' : 'pointer',
        }}
        hoverStyle={{ backgroundColor: disabled() ? 'transparent' : c().hover }}
        activeStyle={{ backgroundColor: c().text + '24' }}
        onTouchStartCapture={() => {
          stop()
          held = false
          if (!disabled()) repeat = setTimeout(tick, 400)
        }}
        onTouchCancelCapture={stop}
        onTouchEndCapture={stop}
        onPress={() => {
          if (!held && !disabled()) set(number() + step)
          held = false
        }}
      >
        <Icon name={step > 0 ? 'chevron-up' : 'chevron-down'} size={12} />
      </View>
    )
  }
  return (
    <View
      testID={p.id === 'timer-input' ? '定时分钟' : p.id + '-surface'}
      class="flex-row rounded-md overflow-hidden"
      style={{
        width: p.small ? 92 : 110,
        height: p.small ? 32 : 36,
        opacity: p.disabled ? 0.5 : 1,
        borderWidth: 1,
        borderColor: c().border,
        backgroundColor: c().muted,
      }}
      focusWithinStyle={{ borderColor: c().accent }}
    >
      <Input
        ref={(v) => (field = v)}
        testID={p.id}
        readonly={p.disabled}
        accessibilityLabel={p.label}
        style={{
          flex: 1,
          paddingHorizontal: 0,
          paddingLeft: 11,
          height: p.small ? 30 : 34,
          borderWidth: 0,
          outlineWidth: 0,
          fontSize: p.small ? 12 : 13,
          fontWeight: 500,
          color: c().text,
        }}
        value={value()}
        onChange={({ value: v }) => draft.set(v.replace(/[^0-9]/g, '').slice(0, String(p.maximum).length))}
        onFocusIn={() => focused.set(true)}
        onFocusOut={() => {
          focused.set(false)
          commit()
        }}
        onSubmit={() => {
          const accepted = commit()
          field.blur()
          p.submit?.(accepted)
        }}
      />
      {p.suffix && (
        <View class="justify-center pr-2">
          <Label size={11} text={p.suffix} color={c().secondary} />
        </View>
      )}
      <View style={{ width: p.small ? 22 : 28, borderLeftWidth: 1, borderColor: c().outline }}>
        {arrow(1)}
        {arrow(-1)}
      </View>
    </View>
  )
}
