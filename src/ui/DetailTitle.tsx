import { View } from 'nsh'
import { Label } from './controls'
import { mix, palette as c } from './theme'

export function detailCoverSize(width: number, progress: number, below = width < 530) {
  const expanded = below ? Math.min(102, Math.max(64, (width - 48) * 0.26)) : 150
  return 32 + (expanded - 32) * (1 - progress)
}

export function DetailTag(p: { text: string; type?: boolean; id?: string }) {
  return (
    <View
      testID={p.id}
      class="shrink-0 min-w-[18px] h-[18px] justify-center items-center px-[5px] rounded-[4px]"
      style={{ backgroundColor: c().selected }}
    >
      <Label
        text={p.text}
        spacing={p.type ? 0.3 : undefined}
        color={c().accent}
        weight={600}
        size={10}
        lineHeight={16}
      />
      <View
        class="absolute inset-0 border rounded-[4px]"
        style={{ borderColor: mix(c().border, c().accent, 0.24), pointerEvents: 'none' }}
      />
    </View>
  )
}

// SongDetailHeader reserves the trailing tag throughout the fade. Only the
// title may shrink, even while the artwork and the actions change size.
export function DetailTitle(p: {
  id: string
  text: string
  type: string
  progress: number
  trailing?: number
  below?: boolean
}) {
  const size = () => 24 - 6.5 * p.progress
  const height = () => size() * 1.25 * (1 - p.progress) + 32 * p.progress
  return (
    <View
      testID={p.id + '-title'}
      class="flex-row items-center gap-3 shrink-0"
      style={{ height: height(), paddingRight: p.trailing ?? 0 }}
    >
      <Label id={p.id + '-title-text'} fill text={p.text} size={size()} weight={700} lineHeight={height()} />
      {!!p.type && (!p.below || p.progress < 0.72) && (
        <View class="shrink-0" style={{ opacity: Math.max(0, 1 - p.progress * 3.5) }}>
          <DetailTag id={p.id + '-type'} type text={p.type.toUpperCase()} />
        </View>
      )}
    </View>
  )
}
