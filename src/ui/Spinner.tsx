import { Canvas, reduceMotion, View } from 'nsh'

// Next uses a bare arc on the transport, Tabler loader-2 on playback
// buttons, and a quarter turn over a faint track for other busy states.
export function Spinner(p: {
  id?: string
  kind?: 'transport' | 'playback'
  diameter?: number
  tint: string
}) {
  const size = () => p.diameter ?? (p.kind === 'transport' ? 16 : p.kind === 'playback' ? 18 : 28)
  return (
    <View
      testID={p.id}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      style={{
        width: size(),
        height: size(),
        flexShrink: 0,
        pointerEvents: 'none',
        animationName: reduceMotion() ? 'none' : 'spin',
        animationDuration: p.kind === 'playback' ? 900 : 800,
        animationTimingFunction: 'linear',
        animationIterationCount: 'infinite',
      }}
    >
      <Canvas
        style={{ width: size(), height: size() }}
        draw={(ctx) => {
          const center = size() / 2
          function arc(radius: number, start: number, end: number) {
            ctx.beginPath()
            ctx.arc(center, center, radius, start * Math.PI, end * Math.PI)
            ctx.stroke()
          }
          ctx.strokeStyle = p.tint
          if (p.kind === 'transport') {
            ctx.lineWidth = size() / 8
            arc((size() * 7) / 16, 0, 1.5)
          } else if (p.kind === 'playback') {
            ctx.lineWidth = size() / 12
            ctx.lineCap = 'round'
            arc((size() * 9) / 24, 0, 1.5)
          } else {
            ctx.lineWidth = (size() * 3) / 28
            const radius = (size() * 12.5) / 28
            ctx.globalAlpha = 0.18
            arc(radius, 0, 2)
            ctx.globalAlpha = 1
            arc(radius, -0.75, -0.25)
          }
        }}
      />
    </View>
  )
}
