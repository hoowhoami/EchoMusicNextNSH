import { palette } from '../ui/theme'
import { cleanup, signal, Scroll, View, windowSize, type JSX } from 'nsh'
import { Frame } from '../account/AccountDialogs'
import { fadePresence } from '../ui/Surface'
import { Label } from '../ui/controls'
import { scrollTheme } from '../ui/Page'
import { Soft } from '../shell/ShellPopup'
import { floatingPalette as c } from '../ui/theme'

export function Host(p: {
  id: string
  title: string
  height?: number
  titleSize?: number
  width: number
  exitDuration?: number
  locked?: boolean
  actions?: () => JSX.Element
  visible: boolean
  close: () => void
  body: () => JSX.Element
}) {
  const phase = fadePresence(() => p.visible, 180, p.exitDuration ?? 120)
  return (
    <>
      {phase.mounted() && (
        <Frame
          height={p.height}
          titleSize={p.titleSize}
          actions={p.actions}
          locked={p.locked}
          phase={phase}
          width={p.width}
          title={p.title}
          id={p.id}
          close={p.close}
        >
          {p.body()}
        </Frame>
      )}
    </>
  )
}
export function Body(p: {
  id: string
  limit?: number
  margin?: number
  reserve?: number
  flush?: boolean
  gap?: number
  children: JSX.Element
  footer?: boolean
}) {
  return (
    <Scroll
      testID={p.id}
      scrollbar={scrollTheme()}
      style={{
        maxHeight:
          Math.min(p.limit ?? 720, windowSize().height - (p.margin ?? 96)) -
          (p.footer === false ? 88 : 140) -
          (p.reserve ?? 0),
        flexShrink: 1,
      }}
      contentStyle={{ paddingRight: 24, paddingVertical: p.flush ? 0 : 4, gap: p.gap ?? 16 }}
    >
      {p.children}
    </Scroll>
  )
}
export function Footer(p: { children: JSX.Element }) {
  return <View class="flex-row items-center justify-end gap-2 mr-6 mt-2">{p.children}</View>
}
export function Failure(p: { text: string; retry?: () => void }) {
  return (
    <>
      {!!p.text && (
        <View class="flex-row items-center gap-2">
          <Label text={p.text} size={12} fill lines={0} color="#e45151" />
          {!!p.retry && <Soft label="重试" press={p.retry!} />}
        </View>
      )}
    </>
  )
}
export function Note(p: { text: string; size?: number }) {
  return <Label text={p.text} size={p.size ?? 13} color={c().secondary} lines={0} />
}
export function Badge(p: { text: string; color?: string }) {
  const tone = () => p.color ?? c().accent
  return (
    <View
      class="rounded px-1 h-4 justify-center shrink-0"
      style={{ backgroundColor: tone() + '1a', borderColor: tone() + '52', borderWidth: 1 }}
    >
      <Label size={10} lineHeight={14} weight={600} text={p.text} color={tone()} />
    </View>
  )
}
export function Pair(p: { name: string; value: string }) {
  return (
    <View class="flex-row items-center gap-3">
      <Label text={p.name} size={12} color={c().secondary} />
      <Label right fill weight={600} size={12} text={p.value} />
    </View>
  )
}
export function Progress(p: { points?: number; base?: number; next?: number; small?: boolean }) {
  const ratio = () => {
    const base = p.base ?? 0
    if (p.next == null || p.points == null || p.next <= base) return 0
    return Math.min(1, Math.max(0, (p.points - base) / (p.next - base)))
  }
  return (
    <View
      class="rounded-full"
      style={{ height: p.small ? 5 : 6, backgroundColor: palette().secondary + '2e' }}
    >
      <View
        testID={p.small ? 'profileConceptProgress' : 'profileGrowthProgress'}
        class="rounded-full h-full"
        style={{ backgroundColor: palette().accent, width: (100 * ratio() + '%') as `${number}%` }}
      />
    </View>
  )
}

// The app-level toast sits behind native dialogs. Keep feedback in the active surface.
export function panelNotice() {
  const text = signal('')
  let timer: ReturnType<typeof setTimeout> | undefined
  cleanup(() => clearTimeout(timer))
  return {
    show(value: string) {
      clearTimeout(timer)
      text.set(value)
      timer = setTimeout(() => text.set(''), 2400)
    },
    render: () => (
      <>
        {!!text() && (
          <View class="absolute left-6 right-6 bottom-20 items-center" style={{ pointerEvents: 'none' }}>
            <View
              class="rounded-lg p-3"
              style={{ backgroundColor: c().panel, boxShadow: c().shadow, maxWidth: '100%' }}
            >
              <Label size={13} lines={2} text={text()} />
            </View>
          </View>
        )}
      </>
    ),
  }
}
