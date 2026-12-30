import { confirmSwitch, dismiss as dismissAccountSheet } from './sessions'
import { cleanup, computed, openUrl, reduceMotion, Scroll, signal, View, windowSize } from 'nsh'
import { Dialog } from 'nsh/base'
import { currentWindow } from 'nsh/desktop'
import { Spinner } from '../ui/Spinner'
import { Verification } from 'noxus-native'
import { loginMode } from '../state'
import { Button, Field, Icon, IconButton, Label } from '../ui/controls'
import { scrollTheme } from '../ui/ScrollBar'
import { dark, floatingPalette as c, metrics } from '../ui/theme'

type Prompt = {
  id: string
  state: 'new' | 'loading' | 'ready' | 'verifying' | 'received' | 'error'
  provider?: string | null
  attempt?: string
  vendor?: string | null
  message?: string | null
  kind?: number | null
  error: string
  browser: boolean
}
type Update = { version: number; prompt: Prompt | null }

// The native watcher sleeps between changes. Keep the form mounted across
// ready, verifying and recoverable errors for the same challenge.
export function verificationQueue() {
  const prompt = signal<Prompt | null>(null)
  const win = currentWindow()
  let active = true
  async function listen() {
    let version = 0
    while (active) {
      const next = (await Verification.next(version)) as Update
      if (!active || !next) return
      version = next.version
      if (next.prompt?.provider === 'expired' && loginMode()) {
        Verification.cancel(next.prompt.id)
        continue
      }
      const prior = prompt()
      prompt.set(next.prompt)
      if (prior?.browser && !next.prompt?.browser) win.focus()
      if (next.prompt?.state === 'new') {
        const id = next.prompt.id
        void Verification.refresh(id).catch(() => {
          if (active && prompt()?.id === id) Verification.cancel(id)
        })
      }
    }
  }
  void listen().catch(() => {
    if (active) prompt.set(null)
  })
  cleanup(() => {
    active = false
    Verification.stop()
  })
  return prompt
}

const titles: Record<string, string> = {
  sms: '短信安全验证',
  login: '登录确认',
  bind_phone: '需要绑定手机号',
  real_name: '需要实名认证',
  account_risk: '账号被风控',
}
const vendors: Record<string, string> = {
  GT: '极验验证码',
  KG: '酷狗滑块',
  KG2: '酷狗旋转',
  SM: '数美验证码',
  YD: '网易易盾',
  TX: '腾讯验证码',
}

function AuthExpired(p: { id: string }) {
  const dismiss = () => Verification.cancel(p.id)
  return (
    <Dialog
      animation={reduceMotion() ? 'none' : 'fade'}
      accessibilityLabel="登录已过期"
      autoFocus={false}
      backdropStyle={{ backgroundColor: dark() ? '#0000005c' : '#0000004d' }}
      class="absolute inset-0 items-center justify-center"
      style={{ pointerEvents: 'box-none', paddingBottom: windowSize().height * 0.08 }}
      onOpenChange={(e) => {
        if (!e.open) dismiss()
      }}
    >
      <View
        testID="authExpiredDialog"
        class="p-6 gap-2"
        style={{
          width: Math.min(420, windowSize().width - 32),
          backgroundColor: c().panel,
          borderRadius: metrics.dialog,
          boxShadow: c().shadow,
        }}
      >
        <View class="flex-row items-center">
          <Label fill size={18} weight={700} lineHeight={28} text="登录已过期" />
          <IconButton label="关闭" icon="x" press={dismiss} size={32} glyph={16} />
        </View>
        <Label
          lines={0}
          size={14}
          lineHeight={21}
          color={c().secondary}
          text="您的登录信息已失效，为了您的账号安全，请重新登录。"
        />
        <View class="flex-row justify-end gap-2 mt-2">
          <Button id="authExpiredLater" label="稍后再说" press={dismiss} />
          <Button
            id="authExpiredLogin"
            primary
            label="去登录"
            press={() => {
              dismiss()
              dismissAccountSheet()
              loginMode.set('normal')
            }}
          />
        </View>
      </View>
    </Dialog>
  )
}

export function VerificationDialog(p: { prompt: () => Prompt | null }) {
  const expired = computed(() => p.prompt()?.provider === 'expired')
  return <>{expired() ? <AuthExpired id={p.prompt()?.id ?? ''} /> : <Challenge prompt={p.prompt} />}</>
}

function Challenge(p: { prompt: () => Prompt | null }) {
  const entry = signal({ id: '', value: '' }),
    failure = signal({ id: '', message: '' })
  const running = signal('')
  const id = () => p.prompt()?.id ?? ''
  const provider = () => p.prompt()?.provider || ''
  const state = () => p.prompt()?.state
  const browser = () => !!p.prompt()?.browser
  const code = () => (entry().id === id() ? entry().value : '')
  const loading = () => state() === 'new' || state() === 'loading'
  const verifying = () => state() === 'verifying' || state() === 'received'
  const sms = () => provider() === 'sms'
  const vendor = () => vendors[p.prompt()?.vendor || ''] || '未知验证'
  const title = () => titles[provider()] || '安全验证'
  const description = () => {
    if (loading()) return '正在准备验证'
    if (verifying()) return '正在处理验证结果，稍后继续刚才的操作'
    switch (provider()) {
      case '':
        return '尚未取得验证码，请重新获取验证信息'
      case 'sms':
        return '请输入酷狗下发的验证码'
      case 'login':
        return p.prompt()?.message || '请登录账号以确认身份'
      case 'bind_phone':
        return p.prompt()?.message || '当前账号需绑定手机号后才能继续操作，请前往酷狗客户端完成绑定后重试'
      case 'real_name':
        return '当前账号需要完成实名认证，请前往酷狗客户端完成认证后重试'
      case 'account_risk':
        return '需要在酷狗 APP 发起申诉'
      case 'unsupported':
        return '当前需要' + vendor() + '，暂不支持自动处理'
      default:
        return browser()
          ? '请在浏览器验证窗口中完成验证，完成后会自动回到这里'
          : '将在浏览器验证窗口中完成验证，然后自动回到应用'
    }
  }
  const guidance = () => {
    switch (provider()) {
      case 'real_name':
        return '请前往酷狗客户端完成实名认证，完成后返回此处重试刚才的操作'
      case 'account_risk':
        return '当前账号被酷狗风控限制，请在酷狗客户端完成申诉流程'
      case 'bind_phone':
        return description()
      default:
        return ''
    }
  }
  const error = () =>
    (failure().id === id() && failure().message) ||
    p.prompt()?.error ||
    (provider() === 'unsupported' ? '验证类型：' + vendor() + ' / v_type=' + p.prompt()?.kind : '')
  const label = () =>
    verifying()
      ? '正在验证…'
      : sms()
        ? '提交验证'
        : provider() === 'login'
          ? '去登录确认'
          : !provider()
            ? '重新获取验证信息'
            : browser()
              ? '重新打开验证窗口'
              : error()
                ? '重新验证'
                : '打开验证窗口'
  const hue = () =>
    sms()
      ? '#07c160'
      : provider() === 'bind_phone'
        ? '#f59e0b'
        : provider() === 'real_name'
          ? '#8b5cf6'
          : provider() === 'login'
            ? c().text
            : c().accent
  const disabled = () => loading() || verifying() || running() === id() || (sms() && !code().trim())
  async function start() {
    if (disabled()) return
    const current = id()
    running.set(current)
    failure.set({ id: current, message: '' })
    try {
      switch (provider()) {
        case 'sms':
          await Verification.sms(current, code().trim())
          break
        case 'login':
          if (confirmSwitch(p.prompt()?.attempt)) break
          dismissAccountSheet()
          Verification.confirmLogin(current)
          loginMode.set('confirm')
          break
        case '':
          await Verification.refresh(current)
          break
        case 'tencent': {
          const url = await Verification.browser(current)
          if (current !== id()) return
          try {
            if (!(await openUrl(url)).opened) Verification.browserFailed(current)
          } catch {
            Verification.browserFailed(current)
          }
          break
        }
      }
    } catch (e) {
      failure.set({ id: current, message: String(e).replace(/^Error: /, '') })
    } finally {
      if (running() === current) running.set('')
    }
  }
  return (
    <Dialog
      animation={reduceMotion() ? 'none' : 'fade'}
      accessibilityLabel={title()}
      autoFocus={false}
      closeOnEscape={false}
      closeOnBackdropPress={false}
      closeOnSwipe={false}
      style={{ pointerEvents: 'box-none', paddingBottom: windowSize().height * 0.08 }}
      backdropTestID="verificationBackdrop"
      backdropStyle={{ backgroundColor: dark() ? '#0000005c' : '#0000004d' }}
      class="absolute inset-0 items-center justify-center"
    >
      <View
        testID="verificationDialog"
        class="pl-6 py-6 gap-2"
        style={{
          width: Math.min(360, windowSize().width - 32),
          // Keep the 46% center while leaving the SMS actions visible at 500pt.
          maxHeight: windowSize().height * 0.92 - 24,
          backgroundColor: c().panel,
          borderRadius: metrics.dialog,
          boxShadow: c().shadow,
        }}
      >
        <View style={{ paddingTop: 2 }}>
          <Label id="dialogHeadingTitle" size={18} weight={700} lineHeight={28} text={title()} />
        </View>
        <Scroll
          testID="verificationBody"
          class="shrink min-h-0"
          scrollbar={scrollTheme()}
          contentStyle={{ paddingRight: 24, gap: 8 }}
        >
          <Label lines={0} size={14} lineHeight={21} color={c().secondary} text={description()} />
          <View class="gap-4 mt-1">
            <View
              class="items-center justify-center self-center"
              style={{
                width: 58,
                height: 58,
                borderRadius: 29,
                backgroundColor: hue() + (provider() === 'login' ? '1a' : '1f'),
              }}
            >
              {verifying() || (browser() && state() !== 'error') ? (
                <Spinner id="verification-spinner" tint={c().accent} />
              ) : (
                <Icon
                  name={
                    sms() || provider() === 'bind_phone'
                      ? 'device-mobile'
                      : provider() === 'login' || provider() === 'real_name'
                        ? 'user'
                        : 'shield'
                  }
                  size={26}
                  color={hue()}
                />
              )}
            </View>
            {loading() && (
              <View class="items-center justify-center" style={{ height: 56 }}>
                <Spinner tint={c().accent} />
              </View>
            )}
            {sms() && (
              <Field
                id="verificationCode"
                large
                digits
                centered
                disabled={verifying()}
                placeholder="验证码"
                value={code()}
                change={(value) => entry.set({ id: id(), value })}
                submit={() => void start()}
              />
            )}
            {!loading() && ['', 'tencent', 'sms', 'login'].includes(provider()) && (
              <Button
                large
                id="verificationStartButton"
                label={label()}
                primary={!browser()}
                disabled={disabled()}
                press={() => void start()}
              />
            )}
            {!!guidance() && (
              <Label
                center
                lines={0}
                lineHeight={20.8}
                weight={600}
                color={c().secondary}
                text={guidance()}
              />
            )}
          </View>
        </Scroll>
        <View class="gap-4 mr-6 mt-2">
          <Button
            large
            id="verificationCancelButton"
            label="取消"
            disabled={verifying()}
            press={() => Verification.cancel(id())}
          />
          {!!error() && (
            <Label
              id="verificationErrorLabel"
              center
              lines={0}
              size={12}
              weight={700}
              lineHeight={18}
              text={error()}
              color="#ef4444"
            />
          )}
        </View>
      </View>
    </Dialog>
  )
}
