import { View, type ViewStyle } from 'nsh'
import { Skeleton } from 'shadcn-nsh/skeleton'
import { palette as c } from '../ui/theme'
import { geometry } from './Recommendations'

function Bone(p: { height: number; width: ViewStyle['width']; art?: boolean }) {
  return (
    <Skeleton
      style={{ width: p.width, height: p.height, borderRadius: p.art ? 6 : 4, backgroundColor: c().muted }}
    />
  )
}

// Give pending and loaded sections the same height. Only visible sections
// need animated shapes; distant rows reserve space without pulse timers.
export function RecommendationSkeleton(p: { name: string; width: number; active: boolean }) {
  const vip = p.name === '3006'
  const group = p.name === '3102' || p.name === '3103'
  const composition = group || p.name === '3004'
  const shape = () => geometry(p.width, vip)
  const columns = () => Math.max(1, Math.floor((p.width + 12) / 332))
  const cover = () => (group ? Math.min(116, shape().item * 0.38) : Math.min(190, shape().item * 0.42))
  const height = () => (vip || composition ? shape().height : p.width >= 652 ? 252 : 504)
  return (
    <View testID={'loading-' + p.name} class="overflow-hidden" style={{ height: height() }}>
      {p.active &&
        (vip ? (
          <View class="flex-row gap-3">
            {Array.from({ length: Math.min(6, Math.ceil(p.width / (shape().item + 12))) }, () => (
              <View class="gap-2" style={{ width: shape().item }}>
                <Bone art width="100%" height={shape().sleeve} />
                <Bone width="80%" height={13} />
                <Bone width="50%" height={11} />
              </View>
            ))}
          </View>
        ) : composition ? (
          <View class="flex-row gap-3">
            {Array.from({ length: columns() }, () => (
              <View class="h-full gap-4" style={{ width: shape().item }}>
                <View class="flex-1 flex-row gap-4">
                  <Bone
                    art
                    width={cover()}
                    height={group ? cover() : Math.min(height(), (cover() * 4) / 3)}
                  />
                  <View class="flex-1 gap-3">
                    <Bone width="90%" height={18} />
                    <Bone width="55%" height={12} />
                    <Bone width="80%" height={12} />
                  </View>
                </View>
                {group && [0, 1, 2].map(() => <Bone width="72%" height={13} />)}
              </View>
            ))}
          </View>
        ) : (
          <View class="flex-row flex-wrap -mr-3">
            {[0, 1, 2, 3, 4, 5].map(() => (
              <View
                class="h-21 p-1.5 pr-4.5 flex-row items-center gap-2.5"
                style={{ width: p.width >= 652 ? '50%' : '100%' }}
              >
                <Bone art width={54} height={54} />
                <View class="gap-2 flex-1">
                  <Bone width="72%" height={13} />
                  <Bone width="42%" height={11} />
                </View>
              </View>
            ))}
          </View>
        ))}
    </View>
  )
}
