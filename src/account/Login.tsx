import { target } from './sessions'
import {
  cleanup,
  computed,
  createAnimatedValue,
  effect,
  Image,
  reduceMotion,
  Scroll,
  signal,
  View,
  windowSize,
} from 'nsh'
import { Dialog } from 'nsh/base'
import { Spinner } from '../ui/Spinner'
import { Session, Verification } from 'noxus-native'
import { account, type Profile } from '../music'
import { loginMode, resetAccountRoute } from '../state'
import { Button, Cover, Field, Icon, IconButton, Label } from '../ui/controls'
import { scrollTheme } from '../ui/ScrollBar'
import { palette as c, dark, floatingPalette, metrics as m } from '../ui/theme'

const methods = [
  [0, '酷狗', 'qrcode'],
  [4, '微信', 'brand-wechat'],
  [3, 'QQ', 'brand-qq'],
  [1, '验证码', 'device-mobile'],
  [2, '账号', 'user'],
] as const
type Method = (typeof methods)[number][0]
type Candidate = { id: string; nickname: string; username?: string; avatar?: string }
type Phase = 'creating' | 'waiting' | 'scanned' | 'expired' | 'authorizing' | 'failed'
function message(e: unknown) {
  return String(e).replace(/^Error: /, '') || '登录失败，请重试'
}

function entrance(from: number, duration: number) {
  const y = createAnimatedValue(from),
    opacity = createAnimatedValue(0)
  effect(() => {
    if (reduceMotion()) {
      y.set(0)
      opacity.set(1)
      return
    }
    const easing: [number, number, number, number] = [0.2, 0.8, 0.2, 1]
    void y.timing(0, { duration, easing })
    void opacity.timing(1, { duration, easing })
  })
  return { opacity, transform: [{ translateY: y }] }
}
function Banner() {
  const motion = entrance(-12, 700)
  const ink = () => (dark() ? '#fcd34d' : '#b45309')
  const pulse = createAnimatedValue(0)
  effect(() => {
    if (reduceMotion()) return
    void pulse.keyframes([0, 1], { duration: 2600, iterations: 'infinite', easing: 'easeInOut' })
    return () => pulse.stop()
  })
  return (
    <View
      testID="loginBanner"
      class="flex-row items-start"
      style={{
        ...motion,
        gap: 10,
        borderRadius: m.card,
        borderWidth: 1,
        borderColor: '#f59e0b40',
        backgroundColor: '#f59e0b1a',
        padding: 11,
      }}
    >
      <View>
        {!reduceMotion() && (
          <View
            class="absolute inset-0"
            style={{
              backgroundColor: '#f59e0b33',
              borderRadius: 10,
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] }) }],
            }}
          />
        )}
        <Icon name="info-circle" size={20} color={ink()} />
      </View>
      <Label
        fill
        lines={0}
        weight={700}
        color={ink()}
        lineHeight={19.5}
        text="首次使用 Noxus？请先在手机端下载《酷狗概念版》，完成账号注册并成功登录后，再返回这里登录。"
      />
    </View>
  )
}
function Heading(p: { title: string; subtitle: string; qr?: boolean }) {
  return (
    <View style={{ gap: p.qr ? 10 : 4 }}>
      <Label
        center
        size={26}
        lineHeight={32.5}
        weight={900}
        spacing={p.title === '扫码登录' ? -0.65 : 0}
        text={p.title}
      />
      <Label center lineHeight={19.5} weight={700} spacing={1.5} color={c().secondary} text={p.subtitle} />
    </View>
  )
}

function QrPanel(p: { method: Method; phase: Phase; image: string; failed: string; reload: () => void }) {
  const busy = () => p.phase === 'creating' || p.phase === 'authorizing'
  const hue = () => (p.method === 3 ? '#12b7f5' : p.method === 4 ? '#07c160' : c().accent)
  const ink = () => (p.phase === 'failed' ? '#ef4444' : p.phase === 'expired' ? c().secondary : hue())
  const foreground = () =>
    dark() || p.phase === 'failed' || p.phase === 'expired'
      ? ink()
      : p.method === 3
        ? '#0d83af'
        : p.method === 4
          ? '#058a45'
          : ink()
  // Under the status veil, a white quiet zone looks like a frame on dark surfaces.
  // Always show the entire image when it can actually be scanned.
  const viewport = () => (dark() && p.phase !== 'waiting' ? 162 : 204)
  const status = () => {
    switch (p.phase) {
      case 'creating':
        return '正在生成二维码'
      case 'authorizing':
        return '正在登录'
      case 'expired':
        return '二维码已过期'
      case 'failed':
        return p.failed || '二维码加载失败'
      case 'scanned':
        return p.method === 3
          ? '已扫码，请在 QQ 中确认登录'
          : p.method === 4
            ? '已扫码，请在微信中确认登录'
            : '已扫码，请在酷狗概念版中确认登录'
      default:
        return p.method === 3 ? '等待 QQ 扫码' : p.method === 4 ? '等待微信扫码' : '等待酷狗扫码'
    }
  }
  return (
    <View>
      <Heading
        qr
        title={p.method === 3 ? 'QQ 登录' : p.method === 4 ? '微信登录' : '扫码登录'}
        subtitle={
          p.method === 3
            ? '请使用 QQ 扫描二维码'
            : p.method === 4
              ? '请使用微信扫描二维码'
              : '使用酷狗概念版扫码'
        }
      />
      <View
        testID="loginQrSurface"
        class="self-center items-center justify-center"
        style={{ marginTop: 10, width: 204, height: 204 }}
      >
        <View
          testID="loginQrImageViewport"
          class="items-center justify-center overflow-hidden"
          style={{ width: viewport(), height: viewport() }}
        >
          {!!p.image && (
            <Image
              testID="account-qr"
              fadeDuration={0}
              src={p.image}
              style={{ width: 204, height: 204, flexShrink: 0 }}
            />
          )}
        </View>
        {p.phase !== 'waiting' && (
          <View
            class="absolute inset-0 items-center justify-center"
            style={{ backgroundColor: c().panel + (p.phase === 'creating' ? '' : 'f0') }}
          >
            <View
              class="items-center justify-center"
              style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: ink() + '1a' }}
            >
              {busy() ? (
                <Spinner diameter={26} tint={foreground()} />
              ) : (
                <Icon
                  name={p.phase === 'failed' ? 'info-circle' : p.phase === 'expired' ? 'clock' : 'check'}
                  color={foreground()}
                  size={26}
                />
              )}
            </View>
          </View>
        )}
      </View>
      <View
        testID="loginQrStatusRow"
        class="justify-center"
        style={{ marginTop: 24, minHeight: 16.5, paddingHorizontal: 32 }}
      >
        <Label
          id="loginQrStatus"
          text={status()}
          size={11}
          weight={900}
          lineHeight={16.5}
          center
          lines={0}
          spacing={p.phase === 'failed' || p.phase === 'scanned' ? 0 : 3}
          color={c().secondary}
        />
        {!busy() && (
          <View class="absolute right-0" style={{ top: '50%', marginTop: -14 }}>
            <IconButton
              id="loginQrRefresh"
              icon="refresh"
              label="重新生成二维码"
              size={28}
              glyph={14}
              press={p.reload}
            />
          </View>
        )}
      </View>
    </View>
  )
}

function Methods(p: { method: Method; choose: (method: Method) => void }) {
  return (
    <View testID="loginMethodsFooter" style={{ height: 105.5 }}>
      <View style={{ height: 1, backgroundColor: floatingPalette().subtleBorder, marginBottom: 20 }} />
      <Label
        id="loginMethodsTitle"
        text="选择登录方式"
        size={11}
        lineHeight={16.5}
        weight={900}
        spacing={3}
        color={c().secondary}
        center
      />
      <View class="flex-row gap-2 mt-3" style={{ height: 56 }}>
        {methods.map(([value, label, glyph]) => {
          const selected = () => p.method === value
          const color = () => (selected() ? c().accent : c().secondary)
          return (
            <View
              testID={'loginMethod-' + value}
              role="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: selected() }}
              focusable
              class="flex-1 items-center justify-center gap-1 cursor-pointer"
              style={{
                borderRadius: m.control,
                borderWidth: 1,
                borderColor: selected() ? c().accent + '47' : 'transparent',
                backgroundColor: selected() ? c().accent + '1c' : 'transparent',
                transitionProperty: 'background-color',
                transitionDuration: reduceMotion() ? 0 : 120,
              }}
              hoverStyle={{ backgroundColor: c().accent + (selected() ? '1c' : '12') }}
              activeStyle={{ scale: reduceMotion() ? 1 : 0.98 }}
              onPress={() => {
                if (!selected()) p.choose(value)
              }}
            >
              <Icon id={'loginMethodIcon-' + value} name={glyph} color={color()} size={20} />
              <Label
                id={'loginMethodCaption-' + value}
                lineHeight={10}
                text={label}
                size={10}
                weight={900}
                color={color()}
              />
            </View>
          )
        })}
      </View>
    </View>
  )
}

export function Login(p: { confirm?: boolean }) {
  const method = signal<Method>(0),
    phase = signal<Phase>('creating')
  const image = signal(''),
    error = signal(''),
    qrError = signal('')
  const mobile = signal(''),
    code = signal(''),
    username = signal(''),
    password = signal('')
  const candidates = signal<Candidate[]>([]),
    pending = signal('')
  const countdown = signal(0),
    busy = signal(false),
    sending = signal(false)
  const sms = computed(() => method() === 1)
  const qr = computed(() => !sms() && method() !== 2)
  const disabled = () => busy() || sending()
  const card = entrance(30, 600)
  let id = Session.begin(),
    timer: number | undefined,
    interval: number | undefined,
    committing = false
  function cancel() {
    clearTimeout(timer)
    if (id) Session.cancel(id)
    id = ''
  }
  cleanup(() => {
    cancel()
    clearInterval(interval)
  })
  function close() {
    if (committing) return
    cancel()
    if (p.confirm) Verification.cancelLogin()
    target.set(null)
    loginMode.set('')
  }
  async function accept(attempt: string) {
    if (id !== attempt) return
    committing = true
    busy.set(true)
    try {
      const result = (await Session.accept(attempt, target()?.id ?? '')) as Profile
      if (id !== attempt) return
      id = ''
      account.set(result)
      target.set(null)
      loginMode.set('')
      resetAccountRoute()
    } finally {
      committing = false
      if (id === attempt) busy.set(false)
    }
  }
  async function poll(attempt: string) {
    try {
      const result = await Session.poll(attempt)
      if (attempt !== id) return
      if (result === 'expired') {
        phase.set('expired')
        return
      }
      if (result === 'waiting' || result === 'scanned') {
        phase.set(result)
        timer = setTimeout(() => void poll(attempt), 3000)
        return
      }
      phase.set('authorizing')
      if (result === 'authorizing') await Session.exchange(attempt)
      else if (result !== 'authorized') throw Error('二维码授权失败')
      await accept(attempt)
    } catch (e) {
      if (attempt !== id) return
      if (phase() === 'authorizing') error.set(message(e))
      qrError.set(message(e))
      phase.set('failed')
    }
  }
  async function generate(attempt: string, provider: Method) {
    try {
      const src = await Session.code(attempt, provider)
      if (id !== attempt) return
      image.set(src)
      phase.set('waiting')
      void poll(attempt)
    } catch (e) {
      if (id !== attempt) return
      qrError.set(message(e))
      phase.set('failed')
    }
  }
  function choose(next: Method) {
    if (committing) return
    cancel()
    id = Session.begin()
    method.set(next)
    phase.set('creating')
    image.set('')
    error.set('')
    qrError.set('')
    candidates.set([])
    pending.set('')
    busy.set(false)
    sending.set(false)
    if (qr()) void generate(id, next)
  }
  void generate(id, 0)

  function validMobile(sendOnly = false) {
    if (/^1[0-9]{10}$/.test(mobile().trim())) return true
    error.set(sendOnly || mobile().trim() ? '请输入正确的手机号' : '请输入手机号')
    return false
  }
  async function send() {
    if (disabled() || countdown() || !validMobile(true)) return
    const attempt = id
    sending.set(true)
    error.set('')
    try {
      await Session.sendSms(attempt, mobile().trim())
      if (id !== attempt) return
      countdown.set(60)
      interval = setInterval(() => {
        countdown.update((n) => n - 1)
        if (!countdown()) clearInterval(interval)
      }, 1000)
    } catch (e) {
      if (id === attempt) error.set(message(e))
    } finally {
      if (id === attempt) sending.set(false)
    }
  }
  async function submit(selected = '') {
    if (disabled()) return
    if (sms()) {
      if (!validMobile()) return
      if (!code().trim()) {
        error.set('请输入验证码')
        return
      }
    } else {
      if (!username().trim()) {
        error.set('请输入用户名')
        return
      }
      if (!password().trim()) {
        error.set('请输入密码')
        return
      }
    }
    const attempt = id
    error.set('')
    busy.set(true)
    pending.set(selected)
    try {
      if (sms()) {
        const rows = (await Session.sms(attempt, mobile().trim(), code().trim(), selected)) as Candidate[]
        if (id !== attempt) return
        if (rows.length) {
          candidates.set(rows)
          return
        }
      } else await Session.password(attempt, username().trim(), password().trim())
      await accept(attempt)
    } catch (e) {
      if (id === attempt) error.set(message(e))
    } finally {
      if (id === attempt) {
        busy.set(false)
        pending.set('')
      }
    }
  }
  const top = () => (windowSize().width < 560 ? 92 : 0)
  const width = () => Math.min(420, windowSize().width - 32)
  return (
    <Dialog
      animation="none"
      closeOnEscape={false}
      closeOnSwipe={false}
      closeOnBackdropPress={false}
      onCancel={close}
      autoFocus={false}
      accessibilityLabel="登录"
      class="absolute inset-0"
      style={{ backgroundColor: c().base }}
    >
      <Scroll
        testID="loginViewport"
        class="flex-1"
        style={{ marginTop: top() }}
        scrollbar={scrollTheme()}
        contentStyle={{
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: windowSize().height - top(),
          paddingVertical: 16,
        }}
      >
        <View class="gap-4" style={{ width: width() }}>
          <Banner />
          {!!target() && (
            <Label
              id="accountSwitchPrompt"
              center
              lines={0}
              weight={600}
              text={'重新登录 ' + (target()?.nickname || target()?.id) + ' 后切换'}
            />
          )}
          {p.confirm && (
            <Label id="accountReloginPrompt" center lines={0} weight={600} text="请登录账号以确认身份" />
          )}
          {qr() && !!error() && (
            <Label
              id="loginAccountError"
              center
              lines={0}
              weight={600}
              size={12}
              color="#ef4444"
              text={error()}
            />
          )}
          <View
            testID="loginCard"
            style={{
              ...card,
              height: 510,
              paddingTop: 32,
              paddingHorizontal: width() < 370 ? 12 : 32,
              paddingBottom: 28,
              borderWidth: 1,
              borderColor: floatingPalette().outline,
              backgroundColor: c().panel,
              borderRadius: m.dialog,
              boxShadow: floatingPalette().shadow,
            }}
          >
            <View testID="loginContent" class="flex-1 justify-center mx-2">
              {qr() ? (
                <QrPanel
                  method={method()}
                  phase={phase()}
                  image={image()}
                  failed={qrError()}
                  reload={() => choose(method())}
                />
              ) : (
                <View>
                  <View class="mb-4">
                    <Heading
                      title={sms() ? '验证码登录' : '账号登录'}
                      subtitle={sms() ? '无需密码，快捷安全' : '可能需要安全验证'}
                    />
                  </View>
                  {candidates().length ? (
                    <View>
                      <View class="flex-row items-center mb-3" style={{ height: 32 }}>
                        <Label text="选择账号" weight={900} fill />
                        <Button
                          id="smsCandidatesBack"
                          label="返回"
                          small
                          disabled={busy()}
                          press={() => {
                            candidates.set([])
                            error.set('')
                          }}
                        />
                      </View>
                      <Scroll
                        testID="smsCandidateList"
                        scrollbar={scrollTheme()}
                        style={{ height: Math.min(192, candidates().length * 72 - 8) }}
                        contentStyle={{ gap: 8 }}
                      >
                        {candidates().map((row) => (
                          <View
                            role="button"
                            accessibilityLabel={row.nickname || row.id}
                            testID={'smsCandidate-' + row.id}
                            class="flex-row items-center gap-3 px-3 cursor-pointer"
                            style={{
                              height: 64,
                              borderRadius: m.card,
                              backgroundColor: c().muted,
                              borderWidth: 1,
                              borderColor: floatingPalette().subtleBorder,
                            }}
                            hoverStyle={{ backgroundColor: c().hover, borderColor: c().accent + '66' }}
                            onPress={() => void submit(row.id)}
                          >
                            <Cover url={row.avatar} round size={44} />
                            <View class="flex-1 min-w-0 gap-0.5">
                              <Label text={row.nickname || row.id} weight={900} />
                              <Label
                                text={row.username || row.id}
                                size={11}
                                weight={700}
                                color={c().secondary}
                              />
                            </View>
                            {pending() === row.id && (
                              <Label text="登录中" size={11} weight={900} color={c().accent} />
                            )}
                          </View>
                        ))}
                      </Scroll>
                    </View>
                  ) : (
                    <View class="gap-4">
                      {sms() ? (
                        <View class="gap-4">
                          <Field
                            large
                            digits
                            disabled={disabled()}
                            id="loginMobile"
                            placeholder="手机号码"
                            value={mobile()}
                            change={mobile.set}
                            submit={() => void send()}
                          />
                          <View class="flex-row gap-3">
                            <View class="flex-1">
                              <Field
                                large
                                digits
                                disabled={disabled()}
                                id="loginSmsCode"
                                placeholder="验证码"
                                value={code()}
                                change={code.set}
                                submit={() => void submit()}
                              />
                            </View>
                            <Button
                              large
                              id="loginSendSms"
                              disabled={disabled() || countdown() > 0}
                              label={countdown() ? countdown() + 's' : '获取验证码'}
                              press={() => void send()}
                            />
                          </View>
                        </View>
                      ) : (
                        <View class="gap-4">
                          <Field
                            large
                            disabled={disabled()}
                            id="loginUsername"
                            placeholder="用户名"
                            value={username()}
                            change={username.set}
                            submit={() => void submit()}
                          />
                          <Field
                            large
                            masked
                            disabled={disabled()}
                            id="loginPassword"
                            placeholder="密码"
                            value={password()}
                            change={password.set}
                            submit={() => void submit()}
                          />
                        </View>
                      )}
                    </View>
                  )}
                  <View class="justify-center my-1" style={{ height: 20 }}>
                    <Label id="loginError" size={11} weight={700} color="#ef4444" text={error()} />
                  </View>
                  {!candidates().length && (
                    <Button
                      id={sms() ? 'loginSmsSubmit' : 'loginSubmit'}
                      large
                      primary
                      disabled={disabled()}
                      label={busy() ? '登录中…' : '立即登录'}
                      press={() => void submit()}
                    />
                  )}
                </View>
              )}
            </View>
            <Methods method={method()} choose={choose} />
          </View>
        </View>
      </Scroll>
      <View class="absolute" style={{ left: 24, top: 48 }}>
        <IconButton
          id="loginBackButton"
          icon="chevron-left"
          label="返回"
          size={40}
          glyph={20}
          press={close}
        />
      </View>
    </Dialog>
  )
}
