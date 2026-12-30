import { signal, View } from 'nsh'
import { windowState } from 'nsh/desktop'
import { account } from '../music'
import { metrics, palette as c } from '../ui/theme'
import { Icon, Label } from '../ui/controls'
import { PersonalFm } from './PersonalFm'

export function FmPage() {
  const width = signal(800)
  return (
    <View
      testID="fm-page"
      class="flex-1 min-h-0"
      onLayout={(e) => width.set(Math.max(0, e.bounds.size.width - 2 * metrics.pageInset))}
    >
      {account() ? (
        <PersonalFm detail width={width()} active={windowState()?.visible ?? true} />
      ) : (
        <View class="h-[420px] items-center justify-center">
          <View
            class="w-18 h-18 mb-5 items-center justify-center"
            style={{ borderRadius: metrics.card, backgroundColor: c().accent + '1a' }}
          >
            <Icon name="heart-filled" size={32} color={c().accent} />
          </View>
          <Label size={22} weight={600} text="登录后查看私人 FM" />
          <View class="mt-2">
            <Label text="猜你喜欢和实时推荐需要登录状态" color={c().secondary} />
          </View>
        </View>
      )}
    </View>
  )
}
