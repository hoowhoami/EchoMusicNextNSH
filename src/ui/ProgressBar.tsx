import { computed, reduceMotion, signal, View, type GestureResponderEvent, type MouseEvent } from 'nsh'
import { palette as c } from './theme'

// One fixed hit plane for the entire track. The changing fill, handle and
// preview never receive pointer events or influence its layout.
export function ProgressBar(p: {
  id: string
  label: string
  value: number
  max: number
  disabled: boolean
  compact: boolean
  inverse?: boolean
  preview: (v: number) => void
  commit: (v: number) => void
  cancel: () => void
  hover: (v: number | null) => void
  measure: (width: number) => void
}) {
  const width = signal(0),
    focused = signal(false),
    over = signal(false),
    dragging = signal(false)
  const ratio = computed(() => Math.min(1, Math.max(0, p.value / Math.max(0.001, p.max))))
  const show = () => !p.disabled && (over() || dragging() || focused())
  const handle = () => 6 + ratio() * Math.max(0, width() - 12)
  const clamp = (n: number) => Math.min(p.max, Math.max(0, n))
  const value = (x: number) => clamp(((x - 6) / Math.max(1, width() - 12)) * p.max)
  function hover(e: MouseEvent) {
    over.set(true)
    p.hover(value(e.position.x))
  }
  let grab = 0
  function begin(e: GestureResponderEvent) {
    grab = Math.abs(e.locationX - handle()) <= 6 ? e.locationX - handle() : 0
    dragging.set(true)
    p.preview(value(e.locationX - grab))
  }
  function move(e: GestureResponderEvent) {
    if (dragging()) p.preview(value(e.locationX - grab))
  }
  function commit(e: GestureResponderEvent) {
    if (!dragging()) return
    dragging.set(false)
    if (p.disabled) return p.cancel()
    const target = value(e.locationX - grab)
    if (over()) p.hover(target)
    p.commit(target)
  }
  function cancel() {
    dragging.set(false)
    p.cancel()
  }
  function step(dir: number) {
    if (!p.disabled) p.commit(clamp(p.value + dir * 5))
  }
  return (
    <View
      testID={p.id}
      class="flex-1 justify-center"
      role="adjustable"
      accessibilityLabel={p.label}
      focusable={!p.disabled}
      accessibilityValue={{ min: 0, max: p.max, now: p.value }}
      accessibilityState={{ disabled: p.disabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.actionName === 'increment' ? 1 : -1)}
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') step(-1)
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') step(1)
      }}
      style={{
        height: p.compact ? 16 : 24,
        cursor: p.disabled ? 'default' : 'pointer',
        opacity: p.disabled ? 0.5 : 1,
      }}
      onLayout={(e) => {
        width.set(e.bounds.size.width)
        p.measure(e.bounds.size.width)
      }}
      onMouseEnter={hover}
      onMouseMove={hover}
      onMouseLeave={() => {
        over.set(false)
        p.hover(null)
      }}
      onStartShouldSetResponder={() => !p.disabled}
      onResponderGrant={begin}
      onResponderMove={move}
      onResponderRelease={commit}
      onResponderTerminate={cancel}
      onResponderTerminationRequest={() => false}
    >
      <View
        testID={p.id + '-track'}
        class="h-1 rounded-full"
        style={{
          pointerEvents: 'none',
          backgroundColor: (p.inverse ? '#ffffff' : c().text) + (over() ? '3d' : '2e'),
        }}
      >
        <View
          testID={p.id + '-fill'}
          class="h-full rounded-full"
          style={{ width: width() * ratio(), backgroundColor: c().accent }}
        />
      </View>
      <View
        testID={p.id + '-thumb'}
        class="absolute w-3 h-3 rounded-full"
        style={{
          pointerEvents: 'none',
          left: handle() - 6,
          opacity: show() ? 1 : 0,
          backgroundColor: '#ffffff',
          borderWidth: focused() ? 1 : 0.5,
          borderColor: focused() ? c().accent : c().text + '3d',
          transitionProperty: 'opacity',
          transitionDuration: reduceMotion() ? 0 : 120,
        }}
      />
    </View>
  )
}
