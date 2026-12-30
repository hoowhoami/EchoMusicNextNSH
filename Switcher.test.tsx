import { watcher } from './tests/accountWatcher'
import { expect, test, type App } from 'nsh/test'
import { open } from './tests/open'

const a = { id: '101', nickname: '当前用户', avatar_url: '' }
const b = { id: '202', nickname: '另一个账号', avatar_url: '' }
async function launch(
  overrides: Record<string, (...args: any[]) => unknown> = {},
  guest = false,
  height = 750,
  reduced = false,
) {
  const app = await open('./App.tsx', {
    platform: 'macos',
    clock: {},
    height,
    width: 1100,
    reducedMotion: reduced,
    colorScheme: reduced ? 'dark' : 'light',
    modules: {
      'noxus-native': {
        'Music.query': () => ({ page: { items: [] } }),
        'Music.searchHot': () => [],
        'Session.restore': () => (guest ? null : a),
        'Session.renew': () => a,
        'Session.saved': () => (guest ? [b] : [a, b]),
        'Session.code': () => 'data:image/png;base64,AA==',
        'Session.poll': () => 'waiting',
        'Session.panel': (_: string, part: string) =>
          part === 'detail'
            ? { friends: 25, fans: 8934, follows: 140, biography: '喜欢听歌', level: 10 }
            : part === 'vip'
              ? { memberships: [{ kind: 'super', expires: '2027-10-12 00:00:00' }] }
              : { grade: 12, seconds: 93060 },
        ...overrides,
      },
    },
  })
  await app.waitFor('sidebarAccountTrigger')
  await app.press('sidebarAccountTrigger')
  await app.waitFor(guest ? 'accountLoginAction' : 'accountSwitchAction')
  await app.clock!.runFor(210)
  return app
}
async function list(app: App, guest = false) {
  await app.press(guest ? 'accountSignedOutSwitchAction' : 'accountSwitchAction')
  await app.waitFor('savedAccountAction-202')
  await app.clock!.runFor(200)
}
test('下拉定位、统计和会员，按外部或取消不会退出，确认后可找回其他账号', async () => {
  let exits = 0
  const app = await launch({
    'Session.logout': () => {
      exits++
      return null
    },
    'Session.saved': () => (exits ? [b] : [a, b]),
  })
  const panel = app.layout('sidebarAccountPopover')!,
    trigger = app.layout('sidebarAccountTrigger')!
  expect(panel.width).toBe(320)
  expect(panel.y - trigger.y - trigger.height).toBe(14)
  expect(panel.x).toBe(12)
  expect(app.count('loginCard')).toBe(0)
  await app.waitFor('1 天 1 小时 51 分钟')
  await app.waitFor('2027-10-12 到期')
  expect(app.layout('accountStatistics')!.width).toBe(284)
  expect(app.layout('accountProfileAction')!.height).toBe(34)
  for (const action of [
    'logoutConfirmationCancel',
    'logoutConfirmationClose',
    'logoutConfirmationBackdrop',
    'logoutConfirmationSubmit',
  ]) {
    await app.press('accountLogoutAction')
    await app.waitFor('logoutConfirmation')
    await app.clock!.runFor(200)
    expect(app.layout('logoutConfirmation')!.width).toBe(420)
    expect(exits).toBe(0)
    if (action.endsWith('Backdrop')) await app.press(action, { position: { x: 40, y: 320 } })
    else await app.press(action)
    await app.clock!.runFor(250)
    await app.waitUntil(() => app.count('logoutConfirmation') === 0)
    await app.press('sidebarAccountTrigger')
    await app.clock!.runFor(220)
  }
  expect(exits).toBe(1)
  await app.waitFor('未登录')
  await list(app, true)
  expect(app.count('savedAccountRow-101')).toBe(0)
})

test('切换先验证，临时失败保留当前账号，重试成功才提交', async () => {
  let requests = 0,
    accepted = ''
  const app = await launch({
    'Session.validate': () => {
      if (!requests++) throw Error('账号验证超时，请重试')
      return { expired: false }
    },
    'Session.accept': (_: string, uid: string) => {
      accepted = uid
      return b
    },
  })
  await list(app)
  expect(app.layout('accountSwitcherDialog')!.width).toBe(440)
  expect(app.count('savedAccountAction-101')).toBe(0)
  expect(app.layout('savedAccountRow-101')!.height).toBe(68)
  expect(app.layout('savedAccountRow-202')!.width).toBe(392)
  await app.waitFor('听歌 1,551 分钟')
  await app.press('savedAccountAction-202')
  await app.waitFor('savedAccountSwitchError-202')
  expect(accepted).toBe('')
  await app.press('savedAccountAction-202')
  await app.waitUntil(() => !app.count('accountSwitcherDialog'))
  await app.clock!.runFor(240)
  expect(accepted).toBe(b.id)
  await app.waitFor(b.nickname)
  expect(app.count(a.nickname)).toBe(0)
})
test('关闭后迟到的验证不能覆盖旧会话，再次打开重置管理状态', async () => {
  let resolve!: (result: object) => void,
    accepted = 0
  const app = await launch({
    'Session.validate': () => new Promise((done) => (resolve = done)),
    'Session.accept': () => {
      accepted++
      return b
    },
  })
  await list(app)
  await app.press('savedAccountAction-202')
  await app.waitFor('正在验证…')
  await app.keyboard.press('escape')
  await app.clock!.runFor(200)
  await app.waitUntil(() => !app.count('accountSwitcherDialog'))
  resolve({ expired: false })
  await app.clock!.runFor(200)
  expect(accepted).toBe(0)
  await app.waitFor(a.nickname)
  await app.press('sidebarAccountTrigger')
  await list(app)
  expect(app.count('正在验证…')).toBe(0)
})
test('管理时二次确认移除，取消保留记录，添加账号进入登录后返回原会话', async () => {
  let removed = ''
  const app = await launch({
    'Session.forget': (id: string) => {
      removed = id
    },
  })
  await list(app)
  await app.press('accountManageButton')
  await app.press('savedAccountAction-202')
  await app.waitFor('accountRemovalConfirmation')
  await app.keyboard.press('escape')
  await app.clock!.runFor(220)
  expect(removed).toBe('')
  await app.press('savedAccountAction-202')
  await app.press('accountRemovalConfirmationSubmit')
  await app.clock!.runFor(220)
  expect(removed).toBe(b.id)
  expect(app.count('savedAccountRow-202')).toBe(0)
  await app.waitFor('完成管理')
  await app.press('accountAddButton')
  await app.waitFor('loginCard')
  await app.clock!.runFor(250)
  await app.keyboard.press('escape')
  await app.waitUntil(() => !app.count('loginCard'))
  await app.waitFor(a.nickname)
})
test('失效保存账号必须重新登录目标账号，深色小窗口和减少动画保持可操作', async () => {
  let expected = '',
    polls = 0
  const app = await launch(
    {
      'Session.validate': () => ({ expired: true }),
      'Session.poll': () => (++polls === 1 ? 'waiting' : 'authorized'),
      'Session.accept': (_: string, uid: string) => {
        expected = uid
        return b
      },
      'Session.saved': () => [b, ...Array.from({ length: 1000 }, (_, i) => ({ ...a, id: '90' + i }))],
    },
    true,
    500,
    true,
  )
  await list(app, true)
  expect(app.layout('accountSwitcherDialog')!.height).toBeLessThan(261)
  expect(app.layout('savedAccountList')!.height).toBeLessThan(125)
  expect(app.count('savedAccountRow-90999')).toBe(0)
  await app.scroll('savedAccountList', 7800)
  await app.clock!.runFor(240)
  await app.waitFor('savedAccountRow-9099')
  expect(app.count('savedAccountAction-202')).toBe(0)
  await app.scroll('savedAccountList', -8000)
  await app.clock!.runFor(240)
  await app.waitFor('savedAccountAction-202')
  await app.press('savedAccountAction-202')
  await app.waitFor('重新登录')
  await app.press('savedAccountAction-202')
  await app.waitFor('accountSwitchPrompt')
  await app.waitUntil(() => expected !== '')
  expect(expected).toBe('202')
  await app.waitFor(b.nickname)
})
test('从未保存账号时只提供登录按钮', async () => {
  const app = await launch({ 'Session.saved': () => [] }, true)
  expect(app.count('accountSignedOutSwitchAction')).toBe(0)
  await app.press('accountLoginAction')
  await app.waitFor('loginCard')
})

test('候选账号触发登录确认时保留原会话，只接受目标账号', async () => {
  const { modules, send } = watcher()
  let release!: () => void
  let expected = '',
    op = '',
    attempts = 0
  const app = await launch({
    ...modules,
    'Session.validate': (id: string) => {
      op = id
      return new Promise<void>((resolve) => {
        release = resolve
        send('login', { attempt: id, kind: 38 })
      })
    },
    'Session.cancel': (id: string) => {
      if (id === op) {
        send('')
        release()
      }
    },
    'Session.poll': () => (++attempts === 1 ? 'waiting' : 'authorized'),
    'Session.accept': (_: string, uid: string) => {
      expected = uid
      throw Error('登录的账号与目标账号不一致，请登录目标账号')
    },
  })
  await list(app)
  await app.press('savedAccountAction-202')
  await app.waitFor('verificationStartButton')
  await app.press('verificationStartButton')
  await app.waitFor('accountSwitchPrompt')
  await app.waitFor('loginAccountError')
  expect(expected).toBe('202')
  await app.press('loginBackButton')
  await app.waitFor(a.nickname)
})

test('折叠后头像和导航保持正方形，悬停不改行距，展开后恢复下拉', async () => {
  const app = await launch({}, true)
  await app.press('sidebarAccountTrigger')
  await app.clock!.runFor(240)
  expect(app.count('sidebarAccountPopover')).toBe(0)
  await app.press('collapse')
  await app.clock!.runFor(400)
  const square = async (id: string, side: number) => {
    await app.hover(id)
    await app.clock!.runFor(160)
    const box = app.layout(id)!
    expect(box.width).toBe(side)
    expect(box.height).toBe(side)
    expect(box.x + side / 2).toBe(40)
    return box
  }
  await square('sidebar-account', 42)
  const home = await square('nav-home', 38)
  const explore = await square('nav-explore', 38)
  expect(explore.y - home.y).toBe(46)
  await square('nav-favorites', 38)
  await square('nav-history', 38)
  await app.press('collapse')
  await app.clock!.runFor(400)
  expect(app.layout('nav-home')!.height).toBe(39)
  await app.press('sidebarAccountTrigger')
  await app.waitFor('sidebarAccountPopover')
  await app.setViewport(750, 600)
  await app.clock!.runFor(400)
  expect(app.count('sidebarAccountPopover')).toBe(0)
  await square('nav-history', 38)
})
test('从个人主页切换成功后回到首个页面，后退不能进入上一个账号', async () => {
  const app = await launch({ 'Session.validate': () => ({ expired: false }), 'Session.accept': () => b })
  await app.press('accountProfileAction')
  await app.clock!.runFor(240)
  await app.waitFor('profileLogout')
  expect(app.enabled('后退')).toBe(true)
  await app.press('sidebarAccountTrigger')
  await list(app)
  await app.press('savedAccountAction-202')
  await app.waitFor('manage')
  expect(app.enabled('后退')).toBe(false)
})
