import { computed, View } from 'nsh'
import { Icon, Label } from './controls'
import { accent, metrics } from './theme'

// DiscoveryThemedCover derives both stops in HSL, including the 20° hue
// shift. Convert the two stops only when the user changes the accent.
const gradient = computed(() => {
  const color = accent()
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
  const high = Math.max(r, g, b),
    low = Math.min(r, g, b),
    span = high - low
  const light = (high + low) / 2
  const s = span ? span / (1 - Math.abs(2 * light - 1)) : 0
  const l = Math.max(0.35, Math.min(0.5, light))
  const h =
    span === 0
      ? 0
      : (60 * ((high === r ? (g - b) / span : high === g ? 2 + (b - r) / span : 4 + (r - g) / span) + 6)) %
        360
  function rgb(hue: number, saturation: number, lightness: number) {
    const a = saturation * Math.min(lightness, 1 - lightness)
    return (
      '#' +
      [0, 8, 4]
        .map((n) => {
          const k = (n + hue / 30) % 12
          return Math.round(255 * (lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
            .toString(16)
            .padStart(2, '0')
        })
        .join('')
    )
  }
  return (
    'linear-gradient(135deg, ' +
    rgb(h, Math.min(0.9, s), l) +
    ', ' +
    rgb(h + 20, Math.min(0.7, s * 0.75), l + 0.2) +
    ')'
  )
})
export function ThemedCover(p: {
  size: number
  day?: string
  icon?: 'gift' | 'trophy' | 'cloud' | 'heartbeat' | 'shopping-bag'
}) {
  return (
    <View
      testID="discovery-cover"
      class="items-center justify-center overflow-hidden"
      style={{ width: p.size, height: p.size, borderRadius: metrics.control, backgroundImage: gradient() }}
    >
      <View
        class="absolute rounded-full"
        style={{ left: '13%', top: '11%', width: '26%', height: '26%', backgroundColor: '#ffffff24' }}
      />
      <View
        class="absolute rounded-full"
        style={{ left: '59%', top: '58%', width: '36%', height: '36%', backgroundColor: '#ffffff1a' }}
      />
      <View
        class="absolute"
        style={{ width: '46%', height: '46%', borderRadius: p.size * 0.115, backgroundColor: '#ffffff2e' }}
      />
      {p.icon ? (
        <Icon name={p.icon} size={p.size * 0.42} color="#ffffff" />
      ) : (
        <Label
          text={p.day ?? ''}
          size={p.size * ((p.day?.length ?? 0) > 1 ? 0.33 : 0.375)}
          weight={800}
          color="#fffffff0"
        />
      )}
    </View>
  )
}
