import { View } from 'nsh'
import { Label } from './controls'
import { palette as c } from './theme'

// user_cloud keeps the wire spelling of the provider's available-space field.
export type CloudCounters = {
  max_size?: number | null
  availble_size?: number | null
  used_size?: number | null
}
export function capacity(counters?: CloudCounters) {
  const max = counters?.max_size,
    available = counters?.availble_size
  if (max == null || max < 0) return
  const used = available == null ? counters?.used_size : max - available
  if (used == null) return
  return { max, used: Math.max(0, used), ratio: max > 0 ? Math.max(0, Math.min(1, used / max)) : 0 }
}
export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (bytes >= 1024 && i < units.length - 1) {
    bytes /= 1024
    i++
  }
  return bytes.toFixed(!i || bytes >= 100 ? 0 : bytes >= 10 ? 1 : 2) + ' ' + units[i]
}
export function CloudCapacity(p: { counters?: CloudCounters }) {
  const data = () => capacity(p.counters)
  return (
    <>
      {data() && (
        <View class="w-full max-w-[232px] gap-1.5">
          <View class="h-4 flex-row items-center justify-between">
            <Label text={'已用 ' + formatBytes(data()!.used)} color={c().secondary} weight={600} size={11} />
            <Label text={formatBytes(data()!.max)} color={c().secondary} weight={600} size={11} />
          </View>
          <View
            class="h-1 rounded-sm"
            role="progressbar"
            testID="cloud-capacity"
            accessibilityLabel="云盘容量使用率"
            accessibilityValue={{ min: 0, max: 100, now: data()!.ratio * 100 }}
            style={{ backgroundColor: c().muted }}
          >
            <View
              class="h-1 rounded-sm"
              testID="cloud-usage"
              style={{ width: `${data()!.ratio * 100}%`, backgroundColor: c().accent }}
            />
          </View>
        </View>
      )}
    </>
  )
}
