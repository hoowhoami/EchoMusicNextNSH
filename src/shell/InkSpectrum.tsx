import { Overlay, keymap, cleanup, signal, View, type GestureResponderEvent, type ViewRef } from 'nsh'
import { outsidePress } from '../ui/overlay'
import { floatingPalette } from '../ui/theme'

const clamp = (n: number) => Math.min(1, Math.max(0, n))

function hsv(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const v = Math.max(r, g, b),
    d = v - Math.min(r, g, b)
  const h = !d ? 0 : r === v ? (g - b) / d : g === v ? 2 + (b - r) / d : 4 + (r - g) / d
  return { h: ((h + 6) % 6) / 6, s: v ? d / v : 0, v }
}

export function spectrumHex(h: number, s: number, v: number) {
  return (
    '#' +
    [5, 3, 1]
      .map((offset) => {
        const k = (offset + 6 * h) % 6
        return Math.round(255 * v * (1 - s * clamp(Math.min(k, 4 - k))))
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}

// Hue belongs to the current edit. Retain it when dragging through gray or black.
export function InkSpectrum(p: {
  anchor: ViewRef
  value: string
  close: () => void
  edit: (value: string) => void
}) {
  const point = signal(hsv(p.value || '#0071e3'))
  const width = 239,
    height = 159
  function update(h: number, s: number, v: number) {
    point.set({ h: clamp(h), s: clamp(s), v: clamp(v) })
    p.edit(spectrumHex(point().h, point().s, point().v))
  }
  const hueActive = signal(false)
  function nudge(x: number, y: number, step = 0.01) {
    const { h, s, v } = point()
    if (hueActive()) update(h + x / 360, s, v)
    else update(h, s + x * step, v + y * step)
  }
  function jump(h: number) {
    if (hueActive()) update(h, point().s, point().v)
  }
  cleanup(
    keymap.bind(
      {
        left: () => nudge(-1, 0),
        right: () => nudge(1, 0),
        up: () => nudge(0, 1),
        down: () => nudge(0, -1),
        'shift+left': () => nudge(-1, 0, 0.1),
        'shift+right': () => nudge(1, 0, 0.1),
        'shift+up': () => nudge(0, 1, 0.1),
        'shift+down': () => nudge(0, -1, 0.1),
        home: () => jump(0),
        end: () => jump(1),
      },
      { forFocus: true, when: 'notEditing' },
    ),
  )
  function control(strip: boolean) {
    let handle!: ViewRef
    const focus = signal(false)
    function drag(e: GestureResponderEvent) {
      const { h, s, v } = point()
      if (strip) update(e.locationX / width, s, v)
      else update(h, e.locationX / width, 1 - e.locationY / height)
    }
    return (
      <View
        testID={strip ? 'ink-hue' : 'ink-sv'}
        role="adjustable"
        focusable
        accessibilityLabel={strip ? '色相' : '饱和度与明度'}
        onFocusIn={() => {
          focus.set(true)
          hueActive.set(strip)
        }}
        onFocusOut={() => focus.set(false)}
        onStartShouldSetResponder={() => true}
        ref={(v) => (handle = v)}
        onResponderGrant={(e) => {
          hueActive.set(strip)
          handle.focus()
          drag(e)
        }}
        onResponderMove={drag}
        onResponderTerminationRequest={() => false}
        class="rounded-lg cursor-pointer"
        style={{
          height: strip ? 16 : 160,
          backgroundImage: strip
            ? 'linear-gradient(90deg,#ff0000,#ffff00,#00ff00,#00ffff,#0000ff,#ff00ff,#ff0000)'
            : 'linear-gradient(90deg,#ffffff,' + spectrumHex(point().h, 1, 1) + ')',
        }}
      >
        <View
          class="absolute inset-0 rounded-lg"
          style={{
            pointerEvents: 'none',
            backgroundImage: strip ? undefined : 'linear-gradient(180deg,#00000000,#000000)',
            borderColor: floatingPalette().accent,
            borderWidth: focus() ? 2 : 0,
          }}
        />
        <View
          class="absolute"
          style={{
            pointerEvents: 'none',
            left: strip ? point().h * width - 4 : point().s * width - 6,
            top: strip ? -2 : (1 - point().v) * height - 6,
            width: strip ? 8 : 12,
            height: strip ? 20 : 12,
            borderRadius: strip ? 3 : 6,
            borderWidth: 2,
            borderColor: '#ffffff',
            boxShadow: '0 0 0 1px #00000099',
          }}
        />
      </View>
    )
  }
  return (
    <Overlay
      anchor={p.anchor}
      placement="bottom"
      align="start"
      offset={6}
      margin={12}
      onCancel={p.close}
      onPressOutside={outsidePress(p.close)}
    >
      <View
        testID="ink-spectrum"
        class="rounded-xl"
        style={{
          width: 264,
          height: 214,
          padding: 12,
          gap: 14,
          backgroundColor: floatingPalette().panel,
          boxShadow: floatingPalette().shadow,
        }}
      >
        {control(false)}
        {control(true)}
      </View>
    </Overlay>
  )
}
