import {
  keymap,
  untracked,
  computed,
  createAnimatedValue,
  effect,
  Overlay,
  reduceMotion,
  signal,
  View,
  windowSize,
  type JSX,
  type ViewRef,
} from 'nsh'
import { IconButton, Label } from './controls'
import { outsidePress } from './overlay'
import { externalProfile,dark, metrics, palette as c, floatingPalette } from './theme'

// Keep a surface mounted only until the exit completes. A new opening
// invalidates the previous exit, including an interrupted native animation.
export function fadePresence(wanted: () => boolean, enter = 180, exit = 140) {
  const retained = signal(false)
  const opacity = createAnimatedValue(0)
  const visible = computed(wanted)
  const mounted = computed(() => visible() || (!reduceMotion() && retained()))
  effect(() => {
    const show = visible(),
      instant = reduceMotion()
    if (!show && !untracked(retained)) return
    let active = true
    if (instant) opacity.set(show ? 1 : 0)
    const animation = instant
      ? Promise.resolve()
      : opacity.timing(show ? 1 : 0, {
          duration: show ? enter : exit,
          easing: show ? [0.16, 1, 0.3, 1] : [0.4, 0, 1, 1],
        })
    if (!show)
      void animation.then(() => {
        if (active) retained.set(false)
      })
    return () => {
      active = false
    }
  })
  return {
    visible,
    mounted,
    opacity,
    ready: () => {
      if (visible()) retained.set(true)
    },
  }
}

export function Dialog(p: {
  id: string
  open: boolean
  title: string
  close: () => void
  width: number
  anchor?: ViewRef
  children: JSX.Element
}) {
  const phase = fadePresence(() => p.open)
  const available = signal(0)
  const outside = outsidePress(p.close)
  const width = () => Math.min(p.width, Math.max(0, windowSize().width - 32))
  const anchored = () => !!p.anchor
  const height = () =>
    Math.max(120, Math.min(windowSize().height - 24, available() || windowSize().height - 128))
  const body = () => (
    <View
      class="pl-6 py-6 gap-2"
      testID={p.open ? p.id : p.id + '-leaving'}
      onLayout={phase.ready}
      style={{
        width: width(),
        height: anchored() ? height() : undefined,
        maxHeight: windowSize().height - 24,
        backgroundColor: externalProfile()?.floatingFrost?c().panel+'df':c().panel,
        backdropFilter:externalProfile()?.floatingFrost?'blur(24px)':undefined,
        borderRadius: metrics.card,
        boxShadow: floatingPalette().shadow,
      }}
    >
      <View class="h-8 flex-row items-center gap-3 mr-6">
        <Label text={p.title} size={18} lineHeight={28} weight={700} fill />
        <IconButton icon="x" label="关闭" size={32} glyph={14} press={p.close} />
      </View>
      {p.children}
    </View>
  )
  return (
    <>
      {phase.mounted() && (
        <Overlay
          anchor={p.anchor}
          placement="bottom"
          align="end"
          offset={8}
          margin={anchored() ? 12 : 0}
          onPosition={(e) => {
            if (anchored()) available.set(e.available.height)
          }}
          onCancel={p.close}
          onPressOutside={outside}
          closing={!p.open}
          accessibilityElementsHidden={!p.open}
          classList={{ 'absolute inset-0 items-center justify-center': !anchored() }}
          style={{ opacity: phase.opacity, pointerEvents: p.open ? 'auto' : 'none' }}
        >
          {!anchored() && (
            <View
              class="absolute inset-0"
              onPress={p.close}
              style={{ backgroundColor: dark() ? '#0000005c' : '#0000004d' }}
            />
          )}
          {body()}
        </Overlay>
      )}
    </>
  )
}

export function Tabs(p: {
  id: string
  labels: string[]
  counts?: (number | undefined)[]
  selected: number
  choose: (i: number) => void
  compact?: boolean
  radio?: string
  media?: boolean
  disabled?: boolean
}) {
  const width = signal(0)
  const inset = () => (p.compact ? 3 : 4)
  const item = () => Math.max(0, (width() - 2 * inset() + 4) / Math.max(1, p.labels.length) - 4)
  const hover = signal(-1)
  const buttons: ViewRef[] = []
  const focused = signal(-1)
  effect(() => {
    const i = focused(),
      n = p.labels.length
    if (i < 0 || !n || p.disabled) return
    const left = () => choose((i + n - 1) % n)
    const right = () => choose((i + 1) % n)
    return keymap.bind(
      {
        left,
        right,
        home: () => choose(0),
        end: () => choose(n - 1),
        ...(p.radio ? { up: left, down: right } : {}),
      },
      { forFocus: true, when: 'notEditing', repeat: true },
    )
  })
  function choose(index: number) {
    if (p.disabled) return
    buttons[index]?.focus()
    if (index !== p.selected) p.choose(index)
  }
  return (
    <View
      testID={p.id}
      role={p.radio ? 'radiogroup' : 'tablist'}
      accessibilityLabel={p.radio}
      class="flex-row gap-1 overflow-hidden rounded-[6px]"
      onLayout={(e) => width.set(e.bounds.size.width)}
      style={{
        height: p.compact ? 32 : 44,
        padding: inset(),
        backgroundColor: p.media ? '#ffffff24' : c().muted,
      }}
    >
      <View
        testID={p.id + '-selection'}
        class="absolute rounded-[6px]"
        style={{
          pointerEvents: 'none',
          left: inset(),
          top: inset(),
          bottom: inset(),
          width: item(),
          backgroundColor: p.media ? '#ffffff38' : c().selected,
          transform: [{ translateX: (item() + 4) * p.selected }],
          transitionProperty: 'transform',
          transitionDuration: reduceMotion() ? 0 : 180,
          transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)',
        }}
      />
      {p.labels.map((label, i) => (
        <View
          testID={p.id + '-' + i}
          accessibilityLabel={p.counts?.[i] == null ? label : label + ' ' + p.counts[i]}
          role={p.radio ? 'radio' : 'tab'}
          ref={(v) => (buttons[i] = v)}
          onFocusIn={() => focused.set(i)}
          onFocusOut={() => {
            if (focused() === i) focused.set(-1)
          }}
          focusable={!p.disabled}
          accessibilityState={{
            selected: i === p.selected,
            checked: p.radio ? i === p.selected : undefined,
            disabled: !!p.disabled,
          }}
          onMouseEnter={() => hover.set(i)}
          onMouseLeave={() => hover.set(-1)}
          onPress={() => choose(i)}
          class="flex-1 justify-center items-center rounded-[6px]"
          classList={{ 'flex-row gap-0.5': !!p.counts }}
          style={{
            opacity: p.disabled ? 0.35 : 1,
            cursor: p.disabled ? 'default' : 'pointer',
            backgroundColor:
              !p.disabled && hover() === i && i !== p.selected
                ? p.media
                  ? '#ffffff1a'
                  : c().muted
                : 'transparent',
          }}
        >
          <Label
            text={label}
            size={p.compact ? 12 : 13}
            weight={600}
            color={
              p.media
                ? i === p.selected
                  ? '#ffffff'
                  : hover() === i
                    ? '#ffffff'
                    : '#ffffffbd'
                : i === p.selected
                  ? c().accent
                  : hover() === i
                    ? c().text
                    : c().secondary
            }
          />
          {p.counts?.[i] != null && (
            <Label
              id={p.id + '-count-' + i}
              text={String(p.counts[i])}
              size={10}
              weight={600}
              color={i === p.selected ? c().accent : c().secondary}
            />
          )}
        </View>
      ))}
    </View>
  )
}

// The content factory lives inside the retained branch. After the last exit
// frame the whole subtree, including subscriptions and nested menus, retires.
export function Modal(p: {
  id: string
  open: boolean
  close: () => void
  cancel?: () => void
  width: number
  height: number
  drawer?: boolean
  // Native child dialogs live outside the overlay. Their presses must not
  // dismiss the parent. The full-window dimmer still handles backdrop clicks.
  nativeDialogs?: boolean
  children: () => JSX.Element
}) {
  const phase = fadePresence(() => p.open, p.drawer ? 240 : 180, 140)
  const outside = outsidePress(p.close)
  const narrow = () => windowSize().width <= 420
  const shift = phase.opacity.mul(-16).add(16)
  return (
    <>
      {phase.mounted() && (
        <Overlay
          class="absolute inset-0 items-center justify-center"
          onCancel={p.cancel ?? p.close}
          onPressOutside={p.nativeDialogs?undefined:outside}
          closing={!p.open}
          accessibilityElementsHidden={!p.open}
          style={{ opacity: phase.opacity, pointerEvents: p.open ? 'auto' : 'none' }}
        >
          <View
            testID={p.id + '-dimmer'}
            class="absolute inset-0"
            onPress={p.close}
            style={{
              backgroundColor: p.drawer
                ? dark()
                  ? '#00000047'
                  : '#00000033'
                : dark()
                  ? '#0000005c'
                  : '#0000004d',
            }}
          />
          <View
            testID={p.open ? p.id : p.id + '-leaving'}
            onLayout={phase.ready}
            class="overflow-hidden"
            classList={{ absolute: !!p.drawer }}
            style={{
              width: p.width,
              height: p.height,
              borderRadius: metrics.card,
              backgroundColor: externalProfile()?.floatingFrost?c().panel+'df':c().panel,
        backdropFilter:externalProfile()?.floatingFrost?'blur(24px)':undefined,
              boxShadow: floatingPalette().shadow,
              ...(p.drawer
                ? { right: narrow() ? 8 : 12, top: narrow() ? 50 : 62, transform: [{ translateX: shift }] }
                : {}),
            }}
          >
            {p.children()}
          </View>
        </Overlay>
      )}
    </>
  )
}
