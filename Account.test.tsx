import { watcher } from './tests/accountWatcher'
import { expect, test } from 'nsh/test'
import { open, snapshot } from './tests/open'

const image = 'data:image/png;base64,AA=='
const profile = { id: '123', nickname: '测试账号', avatar_url: '' }
function launch(overrides: Record<string, (...args: any[]) => unknown> = {}, dark = false) {
  return open('./App.tsx', {
    width: 1100,
    height: 750,
    platform: 'macos',
    clock: {},
    colorScheme: dark ? 'dark' : 'light',
    reducedMotion: dark,
    modules: {
      'noxus-native': {
        'Music.query': () => ({ page: { items: [] } }),
        'Music.searchHot': () => [],
        'Session.code': () => image,
        'Session.poll': () => 'waiting',
        'Session.accept': () => profile,
        'Session.renew': () => profile,
        ...overrides,
      },
    },
  })
}
async function login(overrides: Record<string, (...args: any[]) => unknown> = {}) {
  const app = await launch(overrides)
  await app.waitFor('sidebar-account')
  await app.press('sidebar-account')
  await app.waitFor('loginCard')
  return app
}

test('侧栏账号名称与提示分两行显示，折叠再展开后保留行距', async () => {
  const app = await launch()
  await app.waitFor('sidebar-account')
  function checkRows() {
    const avatar = app.layout('sidebar-avatar')!
    const name = app.layout('sidebar-account-name')!
    const meta = app.layout('sidebar-account-meta')!
    expect(name.x - avatar.x - avatar.width).toBe(10)
    expect(name.x).toBe(meta.x)
    expect(name.height).toBe(20)
    expect(meta.height).toBe(16)
    expect(meta.y - name.y - name.height).toBe(3)
    expect(meta.width).toBeGreaterThan(66)
  }
  checkRows()
  await app.press('collapse')
  await app.clock!.runFor(400)
  expect(app.layout('sidebar-avatar')!.width).toBe(32)
  await app.press('collapse')
  await app.clock!.runFor(400)
  checkRows()
})

test('登录覆盖全窗口，布局与扫码切换、刷新、返回', async () => {
  const providers: number[] = []
  let release!: (v: string) => void
  const app = await login({
    'Session.code': (_id: string, n: number) => {
      providers.push(n)
      return n === 0
        ? new Promise<string>((done) => {
            release = done
          })
        : image
    },
    'Session.poll': () => (providers.length === 2 ? 'expired' : 'waiting'),
  })
  await app.waitFor('正在生成二维码')
  const card = app.layout('loginCard')!
  expect(card.width).toBe(420)
  expect(card.height).toBe(510)
  expect(card.x).toBe(340)
  expect(app.layout('loginContent')!.width).toBe(338)
  expect(app.layout('loginQrSurface')!.height).toBe(204)
  expect(app.layout('loginBackButton')!.x).toBe(24)
  expect(app.layout('loginBackButton')!.y).toBe(48)
  let edge = card.x + 25
  for (const n of [0, 4, 3, 1, 2]) {
    const button = app.layout('loginMethod-' + n)!
    expect(button.height).toBe(56)
    expect(Math.round(button.x - edge)).toBe(8)
    edge = button.x + button.width
  }
  await app.press('loginMethod-4')
  await app.waitFor('二维码已过期')
  await app.press('loginQrRefresh')
  await app.waitFor('等待微信扫码')
  await app.press('loginMethod-3')
  await app.waitFor('等待 QQ 扫码')
  release(image)
  await app.clock!.runFor(120)
  expect(providers).toEqual([0, 4, 4, 3])
  expect(app.count('等待 QQ 扫码')).toBe(1)
  await app.setViewport(390, 530)
  expect(app.layout('loginViewport')!.y).toBe(92)
  expect(app.layout('loginCard')!.width).toBe(358)
  await app.keyboard.press('escape')
  await app.waitUntil(() => app.count('loginCard') === 0)
  await app.waitFor('manage')
})

for (const [method, label] of [
  [3, 'QQ'],
  [4, '微信'],
] as const) {
  test(label + ' 扫码先交换授权再保存登录状态', async () => {
    const order: string[] = []
    const app = await login({
      'Session.code': (_id: string, n: number) => {
        order.push(String(n))
        return image
      },
      'Session.poll': () => (order.length === 1 ? 'waiting' : 'authorizing'),
      'Session.exchange': () => {
        order.push('exchange')
      },
      'Session.accept': () => {
        order.push('accept')
        return profile
      },
    })
    await app.press('loginMethod-' + method)
    await app.waitFor(profile.nickname)
    expect(order).toEqual(['0', String(method), 'exchange', 'accept'])
    expect(app.count('loginCard')).toBe(0)
  })
}

test('验证码登录校验输入，倒计时和多账号选择', async () => {
  let sends = 0
  const choices: string[] = []
  const app = await login({
    'Session.sendSms': () => {
      sends++
    },
    'Session.sms': (_id: string, _mobile: string, _code: string, selected: string) => {
      choices.push(selected)
      return selected
        ? []
        : [
            { id: '123', nickname: '第一账号', username: '新昵称' },
            { id: '234', nickname: '第二账号' },
          ]
    },
  })
  await app.press('loginMethod-1')
  await app.press('loginSmsSubmit')
  await app.waitFor('请输入手机号')
  await app.type('loginMobile', '1')
  await app.press('loginSendSms')
  await app.waitFor('请输入正确的手机号')
  expect(sends).toBe(0)
  await app.type('loginMobile', '0000000000')
  await app.press('loginSendSms')
  await app.waitFor('60s')
  expect(app.enabled('loginSendSms')).toBe(false)
  await app.clock!.runFor(1000)
  await app.waitFor('59s')
  await app.press('loginSmsSubmit')
  await app.waitFor('请输入验证码')
  await app.type('loginSmsCode', '012345')
  await app.submit('loginSmsCode')
  await app.waitFor('选择账号')
  await app.press('smsCandidatesBack')
  expect(app.value('loginSmsCode')).toBe('012345')
  await app.press('loginSmsSubmit')
  await app.waitFor('新昵称')
  await app.press('smsCandidate-123')
  await app.waitFor(profile.nickname)
  expect(sends).toBe(1)
  expect(choices).toEqual(['', '', '123'])
  expect(JSON.stringify(snapshot(app)).includes('012345')).toBe(false)
})

test('密码登录输入校验，失败可重试，密码不进入设置', async () => {
  let submissions = 0
  const app = await login({
    'Session.password': (_id: string, name: string, password: string) => {
      submissions++
      if (name !== 'demo' || password !== 'test-only-password') throw Error('表单内容不正确')
      if (submissions === 1) throw Error('请重新登录')
    },
  })
  await app.press('loginMethod-2')
  await app.press('loginSubmit')
  await app.waitFor('请输入用户名')
  await app.type('loginUsername', 'demo')
  await app.press('loginSubmit')
  await app.waitFor('请输入密码')
  await app.type('loginPassword', 'test-only-password')
  await app.submit('loginPassword')
  await app.waitFor('请重新登录')
  await app.press('loginSubmit')
  await app.waitFor(profile.nickname)
  expect(submissions).toBe(2)
  expect(JSON.stringify(snapshot(app)).includes('test-only-password')).toBe(false)
})

// Model the native versioned watch, including changes arriving before next().
test('短信安全验证覆盖登录，屏蔽 Escape 和遮罩，保留原表单，失败可重试', async () => {
  const { send, modules } = watcher()
  const codes: string[] = []
  const app = await login({
    ...modules,
    'Verification.refresh': () => send('sms'),
    'Verification.sms': (_id: string, code: string) => {
      codes.push(code)
      send('sms', { state: 'error', error: '验证未通过' })
    },
  })
  await app.press('loginMethod-2')
  await app.type('loginUsername', 'demo')
  send('sms', { state: 'new' })
  await app.waitFor('短信安全验证')
  await app.waitFor('verificationCode')
  // The SMS field can mount while refresh is still showing the loading ring.
  await app.waitFor('verificationStartButton')
  const panel = app.layout('verificationDialog')!
  expect(panel.width).toBe(360)
  expect(Math.abs(panel.y + panel.height / 2 - 345)).toBeLessThan(2)
  expect(app.layout('verificationStartButton')!.height).toBe(56)
  expect(app.enabled('verificationStartButton')).toBe(false)
  await app.keyboard.press('escape')
  await app.press('verificationBackdrop', { position: { x: 12, y: 12 } })
  expect(app.count('verificationDialog')).toBe(1)
  await app.type('verificationCode', '123456')
  expect(app.value('verificationCode')).toBe('123456')
  await app.press('verificationStartButton')
  await app.waitFor('验证未通过')
  expect(app.value('verificationCode')).toBe('123456')
  expect(codes).toEqual(['123456'])
  await app.setViewport(500, 500)
  const body = app.layout('verificationBody')!
  const submit = app.layout('verificationStartButton')!
  expect(submit.y + submit.height).toBeLessThan(body.y + body.height + 1)
  expect(app.layout('verificationCode')!.y).toBeGreaterThan(body.y)
  send('sms', { state: 'verifying' })
  await app.waitFor('正在验证…')
  expect(app.layout('verification-spinner')!.width).toBe(28)
  expect(app.enabled('verificationCancelButton')).toBe(false)
  send('sms', { id: 'second' })
  await app.waitFor('提交验证')
  expect(app.value('verificationCode')).toBe('')
  await app.press('verificationCancelButton')
  await app.waitUntil(() => !app.count('verificationDialog'))
  expect(app.value('loginUsername')).toBe('demo')
  await app.press('loginBackButton')
})

test('通用验证在业务页面显示，区分客户端操作和未支持的验证', async () => {
  const { modules, send } = watcher()
  const app = await launch(modules)
  await app.waitFor('manage')
  for (const [provider, title] of [
    ['bind_phone', '需要绑定手机号'],
    ['account_risk', '账号被风控'],
    ['real_name', '需要实名认证'],
    ['unsupported', '验证类型：极验验证码 / v_type=77'],
  ]) {
    send(provider, { vendor: 'GT', kind: 77 })
    await app.waitFor(title)
    expect(app.count('verificationStartButton')).toBe(0)
  }
  await app.press('verificationCancelButton')
  await app.waitUntil(() => !app.count('verificationDialog'))
  await app.waitFor('manage')
})

test('登录确认取消时释放原请求', async () => {
  const { modules, send } = watcher()
  let cancelled = false
  const app = await launch({
    ...modules,
    'Verification.confirmLogin': () => send(''),
    'Verification.cancelLogin': () => {
      cancelled = true
    },
  })
  await app.waitFor('manage')
  send('login', { message: '请先确认账号' })
  await app.waitFor('请先确认账号')
  await app.press('verificationStartButton')
  await app.waitFor('accountReloginPrompt')
  await app.press('loginBackButton')
  expect(cancelled).toBe(true)
  expect(app.count('loginCard')).toBe(0)
})

test('腾讯验证仅在用户选择时打开浏览器，可重新打开', async () => {
  const { modules, send } = watcher()
  const url = 'http://127.0.0.1:1234/verification#test'
  const app = await launch({
    ...modules,
    'Verification.browser': () => {
      send('tencent', { browser: true })
      return url
    },
  })
  await app.waitFor('manage')
  send('tencent')
  await app.waitFor('打开验证窗口')
  expect(app.openedUrls()).toEqual([])
  await app.press('verificationStartButton')
  await app.waitFor('重新打开验证窗口')
  expect(app.openedUrls()).toEqual([url])
  await app.press('verificationStartButton')
  await app.waitUntil(() => app.openedUrls().length === 2)
  send('')
  await app.waitUntil(() => !app.count('verificationDialog'))
})

test('过期提示可以稍后处理，也能返回登录界面', async () => {
  const { modules, send } = watcher()
  const app = await launch({ ...modules, 'Session.restore': () => profile })
  await app.waitFor(profile.nickname)
  send('expired')
  await app.waitFor('authExpiredDialog')
  await app.press('authExpiredLater')
  await app.waitUntil(() => !app.count('authExpiredDialog'))
  await app.waitFor(profile.nickname)
  send('expired', { id: 'another' })
  await app.waitFor('authExpiredLogin')
  await app.press('authExpiredLogin')
  await app.waitFor('等待酷狗扫码')
  await app.press('loginBackButton')
  await app.waitFor(profile.nickname)
})

test('账号登录遇到验证时挂起，成功后只保存一次', async () => {
  const { modules, send } = watcher()
  let resume!: () => void
  let commits = 0
  const app = await login({
    ...modules,
    'Session.password': () =>
      new Promise<void>((resolve) => {
        resume = resolve
        send('sms')
      }),
    'Verification.sms': () => {
      send('')
      resume()
    },
    'Session.accept': () => {
      commits++
      return profile
    },
  })
  await app.press('loginMethod-2')
  await app.type('loginUsername', 'demo')
  await app.type('loginPassword', 'test-password')
  await app.press('loginSubmit')
  await app.waitFor('verificationCode')
  expect(commits).toBe(0)
  await app.type('verificationCode', '000001')
  await app.submit('verificationCode')
  await app.waitFor(profile.nickname)
  expect(commits).toBe(1)
  expect(app.count('loginCard')).toBe(0)
  expect(app.count('verificationDialog')).toBe(0)
})

test('深色扫码等待时完整显示二维码，遮盖状态收起白边', async () => {
  let scans = 0
  const app = await launch({ 'Session.poll': () => (++scans === 1 ? 'waiting' : 'scanned') }, true)
  await app.waitFor('sidebar-account')
  await app.press('sidebar-account')
  await app.waitFor('等待酷狗扫码')
  expect(app.layout('loginQrImageViewport')!.width).toBe(204)
  await app.press('loginQrRefresh')
  await app.waitFor('已扫码，请在酷狗概念版中确认登录')
  expect(app.layout('loginQrImageViewport')!.width).toBe(162)
  expect(app.layout('account-qr')!.width).toBe(204)
  await app.press('loginBackButton')
})

test('验证信息失败可重取，浏览器打开失败撤销旧回调', async () => {
  const { modules, send } = watcher()
  const url = 'http://127.0.0.1:1234/verification#unavailable'
  let revoked = ''
  const app = await launch({
    ...modules,
    'Verification.refresh': () => send('tencent'),
    'Verification.browser': () => {
      send('tencent', { browser: true })
      return url
    },
    'Verification.browserFailed': (id: string) => {
      revoked = id
      send('tencent', { state: 'error', error: '无法打开默认浏览器，请检查系统设置后重试' })
    },
  })
  await app.waitFor('manage')
  await app.failOpenUrls(url)
  send('pending', { provider: null, state: 'error', error: '无法获取安全验证信息' })
  await app.waitFor('重新获取验证信息')
  await app.press('verificationStartButton')
  await app.waitFor('打开验证窗口')
  expect(app.openedUrls()).toEqual([])
  await app.press('verificationStartButton')
  await app.waitFor('重新验证')
  expect(revoked).toBe('event')
  await app.press('verificationCancelButton')
  await app.waitUntil(() => !app.count('verificationDialog'))
})
