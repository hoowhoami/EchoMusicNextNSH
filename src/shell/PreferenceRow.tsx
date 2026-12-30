import { signal, View, type JSX } from 'nsh'
import { Label } from '../ui/controls'
import { floatingPalette as c } from '../ui/theme'
export function PreferenceRow(p: { title: string; hint?: string; children: JSX.Element }) {
  const width = signal(500),
    actions = signal(0)
  const stack = () => width() < 160 + actions()
  return (
    <View
      onLayout={(e) => width.set(e.bounds.size.width)}
      classList={{ 'flex-row items-center gap-6': !stack(), 'gap-1': stack() }}
    >
      <View class="py-1 gap-1 min-w-0" classList={{ 'flex-1': !stack() }}>
        <Label text={p.title} size={13} weight={600} lines={0} />
        {!!p.hint && <Label text={p.hint} size={12} color={c().secondary} lines={0} />}
      </View>
      <View
        class="flex-row items-center justify-end flex-wrap gap-3 shrink-0"
        style={{ maxWidth: width() }}
        classList={{ 'self-end': stack() }}
        onLayout={(e) => actions.set(e.bounds.size.width)}
      >
        {p.children}
      </View>
    </View>
  )
}
export function Rule() {
  return <View class="h-px" style={{ backgroundColor: c().text + '1f' }} />
}
