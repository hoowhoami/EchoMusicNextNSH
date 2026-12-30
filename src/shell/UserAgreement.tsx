import { Dialog } from 'nsh/base'
import { reduceMotion, Scroll, signal, View, windowSize } from 'nsh'
import { Application } from 'nsh/desktop'
import { AppData } from 'noxus-native'
import { agreementAccepted } from '../state'
import { Button, Label } from '../ui/controls'
import { scrollTheme } from '../ui/ScrollBar'
import { dark, floatingPalette as c, metrics } from '../ui/theme'

const sections = [
  ['项目性质', '本程序是酷狗音乐第三方客户端，非官方产品。如需完整功能体验，请使用官方客户端。'],
  [
    '使用范围',
    '本项目面向个人学习和技术研究。软件的使用、修改与再分发遵循 GPL-3.0-only 协议，请勿用于违法行为。',
  ],
  [
    '版权内容',
    '本项目通过公开接口获取音乐数据，所有音乐内容版权归原平台及版权方所有。使用过程中产生的缓存数据应在 24 小时内清除。',
  ],
  [
    '免责条款',
    '开发者不对因使用本项目导致的任何直接或间接损失承担责任，包括但不限于数据丢失、设备故障、法律纠纷等。',
  ],
  ['法律责任', '您应遵守所在地区的法律法规使用本项目。因违法使用导致的一切法律后果由使用者自行承担。'],
  ['版权尊重', '请尊重音乐创作者和平台的劳动成果，支持正版音乐。本项目不接受任何商业合作、广告或捐赠。'],
  ['争议处理', '如版权方对本项目有异议，请通过 GitHub Issues 联系开发者，我们将及时处理。'],
]

export function UserAgreement() {
  const busy = signal(false)
  const failed = signal(false)
  async function accept() {
    if (busy()) return
    busy.set(true)
    try {
      await AppData.write('userAgreementAccepted', 'true')
      agreementAccepted.set(true)
    } catch {
      busy.set(false)
      failed.set(true)
    }
  }
  return (
    <Dialog
      accessibilityLabel="用户条款"
      animation={reduceMotion() ? 'none' : 'fade'}
      closeOnEscape={false}
      closeOnBackdropPress={false}
      closeOnSwipe={false}
      autoFocus={false}
      backdropStyle={{ backgroundColor: dark() ? '#0000005c' : '#0000004d' }}
      backdropTestID="agreement-backdrop"
      class="absolute inset-0 items-center justify-center"
      style={{ paddingBottom: windowSize().height * 0.08 }}
    >
      <View
        testID="user-agreement"
        class="pl-6 py-6 gap-2"
        style={{
          width: Math.min(600, windowSize().width - 32),
          maxHeight: Math.min(560, Math.max(120, windowSize().height - 140)),
          backgroundColor: c().panel,
          borderRadius: metrics.dialog,
          boxShadow: c().shadow,
        }}
      >
        <Label text="用户条款" weight={700} size={18} lineHeight={28} />
        <Scroll
          testID="agreement-body"
          class="shrink min-h-0"
          scrollbar={scrollTheme()}
          contentStyle={{ paddingRight: 24, gap: 12 }}
        >
          {sections.map(([title, text]) => (
            <View class="flex-row gap-2 items-start">
              <Label text={title} weight={600} lineHeight={24} />
              <Label text={text} fill lines={0} lineHeight={24} color={c().secondary} />
            </View>
          ))}
          <View class="mt-2">
            <Label
              lines={0}
              text="点击“同意并继续”即表示您已阅读并接受以上全部条款。"
              weight={600}
              lineHeight={24}
            />
          </View>
        </Scroll>
        {failed() && <Label text="无法保存用户条款，请重试" color="#ef4444" />}
        <View class="flex-row justify-end mt-2 mr-6 gap-2">
          <Button
            id="agreement-reject"
            label="不同意并退出"
            minWidth={108}
            fontSize={13}
            danger
            disabled={busy()}
            press={() => Application.quit()}
          />
          <Button
            id="agreement-accept"
            label="同意并继续"
            minWidth={108}
            fontSize={13}
            primary
            disabled={busy()}
            press={accept}
          />
        </View>
      </View>
    </Dialog>
  )
}
