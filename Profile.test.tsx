import { test, expect, type App } from 'nsh/test'
import { open } from './tests/open'
import { age, annual } from './src/profile/model'
const user = { id: '12001', nickname: '离屏测试', avatar_url: '' }
type Handler = (op: string, input: any) => any
async function launch(handle: Handler = () => undefined, width = 1150, birthday = '') {
  const app = await open('./App.tsx', {
    width,
    height: 780,
    platform: 'macos',
    clock: {},
    colorScheme: width < 900 ? 'dark' : 'light',
    modules: {
      'noxus-native': {
        'Music.query': () => ({ page: { items: [] } }),
        'Music.detailPage': (section: string, id: string) =>
          handle('playlist', { section, id }) ?? { items: [] },
        'Music.detailLibrary': () => ({
          owner: user.id,
          items: [
            { kind: 'owned', title: '我的歌单', cloud_list_id: '15' },
            { kind: 'collected', title: '收藏示例', cloud_list_id: '17' },
          ],
        }),
        'Music.searchHot': () => [],
        'Session.restore': () => user,
        'Session.renew': () => user,
        'Session.saved': () => [user],
        'Session.panel': (_: string, part: string) =>
          part === 'detail'
            ? {
                friends: 51,
                birthday,
                follows: 7,
                fans: 9,
                visitors: 6,
                level: 4,
                gender: 1,
                biography: '听歌',
                ip: '广东',
                province: '广东',
                city: '广州',
              }
            : part === 'grade'
              ? { grade: 5, points: 4200, base: 3000, next: 6000, nextGrade: 6, seconds: 93060 }
              : {
                  vipGrade: 2,
                  vipScore: 3080,
                  memberships: [
                    {
                      kind: 'concept',
                      begin: '2026-01-02 13:05:22',
                      expires: '2030-03-02 13:05:22',
                      year: 1,
                    },
                  ],
                },
        'Session.profile': (_: string, op: string, input: any) =>
          op === 'identity'
            ? { student_status: 1, student_school: '测试学校', tags: ['测试标签'] }
            : op === 'products'
              ? [{ user_id: user.id, products: [{ business: 'concept', product: 'svip', paid: true }] }]
              : handle(op, input),
      },
    },
  })
  await app.waitFor('sidebar-account')
  await app.press('sidebar-account')
  await app.waitFor('profileLogout')
  await app.clock!.runFor(280)
  return app
}
async function click(app: App, id: string) {
  await app.press(id)
  await app.clock!.runFor(255)
}
test('乐龄按自然月处理月底，年费区分主站和概念版', () => {
  expect(age(new Date(2024, 0, 31).getTime() / 1000, new Date(2024, 1, 29))).toBe('1 个月')
  expect(annual({ kind: 'deluxe' }, 21)).toBe('')
  expect(annual({ kind: 'concept', year: 0 }, 21)).toBe('非年费')
})
test('个人中心概览、会员浮层、窗口变窄、切换和退出确认', async () => {
  const app = await launch()
  await app.waitFor('距 Lv.6 还差 1,800 听歌值')
  await app.waitFor('测试学校')
  await app.waitFor('付费会员')
  expect(app.layout('profileIdentityArea')!.y).toBe(app.layout('profileListeningGrowth')!.y)
  expect(app.layout('profileEdit')!.width).toBe(36)
  await app.hover('profileMembershipInfo-concept')
  await app.clock!.runFor(200)
  await app.waitFor('profileMembershipDates')
  await app.hover('profileEdit')
  await app.clock!.runFor(100)
  expect(app.count('profileMembershipDates')).toBe(1)
  await app.clock!.runFor(250)
  expect(app.count('profileMembershipDates')).toBe(0)
  await click(app, 'profileMembership-concept')
  await app.waitFor('2026-01-02 13:05')
  await app.keyboard.press('escape')
  await app.clock!.runFor(200)
  await click(app, 'profileMembershipGrowthTag')
  await app.waitFor('付费会员 · 年费')
  await click(app, '知道了')
  await app.setViewport(600, 630)
  await app.clock!.runFor(450)
  expect(app.layout('profileListeningGrowth')!.y).toBeGreaterThan(app.layout('profileIdentityArea')!.y)
  await click(app, 'profileLogout')
  await app.waitFor('logoutConfirmation')
  await click(app, 'logoutConfirmationCancel')
  await click(app, 'profileSwitchAccount')
  await app.waitFor('savedAccountList')
})
test('资料保存只提交变化字段，失败保留草稿', async () => {
  const writes: any[] = []
  const app = await launch((op, v) => {
    if (op === 'update') {
      writes.push(v)
      return { updated: writes.length > 1 }
    }
  })
  await click(app, 'profileEdit')
  await click(app, 'profileSave')
  await app.waitFor('资料没有变化')
  await click(app, 'profileEditGender')
  await click(app, 'profileEditGender-0')
  await click(app, 'profileSave')
  await app.waitFor('保存失败，请重试')
  await click(app, 'profileSave')
  await app.waitUntil(() => !app.count('profileEditorDialog'))
  expect(writes).toEqual([{ gender: 0 }, { gender: 0 }])
  await app.waitFor('女')
})
test('登录设备禁止移除本机，确认后才写入并刷新', async () => {
  let removed = false
  const app = await launch((op, v) => {
    if (op === 'devices')
      return [
        { current: true, id: 'a', model: '本机设备' },
        ...(removed ? [] : [{ id: 'b', model: '第二台', removable: true }]),
      ]
    if (op === 'kick') {
      removed = v.id === 'b'
      return { removed }
    }
  })
  await click(app, 'profileDevices')
  await app.waitFor('当前账号已登录 2 台设备')
  expect(app.count('profileDeviceRemove-0')).toBe(0)
  await click(app, 'profileDeviceRemove-1')
  expect(removed).toBe(false)
  await click(app, 'profileDeviceConfirmRemove')
  await app.waitFor('当前账号已登录 1 台设备')
  expect(removed).toBe(true)
})
test('听歌等级切榜与翻页', async () => {
  const app = await launch((op, v) => ({
    grade: 7,
    entries: [{ nickname: '榜单' + v.rank_type + '页' + v.page, points: 230, rank: 1 }],
    total: 35,
  }))
  await click(app, 'profileGrowthDetails')
  await app.waitFor('榜单2页1')
  await click(app, 'profileListeningRankTabs-1')
  await app.waitFor('榜单3页1')
  await click(app, '下一页')
  await app.waitFor('榜单3页2')
  await click(app, 'profileListeningRankTabs-0')
  await app.waitFor('榜单2页1')
  await click(app, 'profileListeningRankTabs-1')
  await app.waitFor('榜单3页2')
  await click(app, '继续听歌')
  await click(app, 'profileGrowthDetails')
  await app.waitFor('榜单3页2')
  await click(app, 'profileGradeDialogClose')
})
test('互动列表、关注和私信发送', async () => {
  const app = await launch((op, v) => {
    if (op === 'fans')
      return {
        users: [{ user_id: '101', key: 'member', nickname: '访客一', following: false, avatar_url: '' }],
      }
    if (op === 'follow') return { following: true, mutual: true }
    if (op === 'messages') return { records: [{ id: 'm1', sender_id: 101, text: '你好' }], tag: 'demo' }
    if (op === 'send' && v.tag === 'demo' && v.id === '101') return { msgid: 'm2', tag: 'demo' }
    return { users: [] }
  })
  await click(app, 'profileStat-visitors')
  await app.waitFor('暂无访客记录')
  await click(app, 'profileSocialTabs-2')
  await app.waitFor('访客一')
  await click(app, 'socialFollowButton-member')
  await app.waitFor('取消关注')
  await click(app, 'socialMessageButton-member')
  await app.waitFor('你好')
  await app.type('profileChatDraft', '欢迎')
  await click(app, 'profileChatSend')
  await app.waitFor('欢迎')
  await click(app, 'profileChatBack')
  await app.waitFor('访客一')
})
test('偏好保存、放弃确认与黑名单撤销', async () => {
  const writes: any[] = []
  const app = await launch((op, v) => {
    if (op === 'preferences')
      return {
        recommendation_mode: '0',
        recommendation: { weights: { L1: 65 } },
        languages: { weights: { 77: 100 } },
        styles: { weights: {} },
      }
    if (op === 'blacklist') return { items: [{ key: '12', name: '测试歌曲' }] }
    writes.push(v)
    return { updated: true }
  })
  await click(app, 'profilePreferences')
  await app.waitFor('preferenceStrengthL1')
  await click(app, 'preferencesBlacklist')
  await app.waitFor('测试歌曲')
  await click(app, 'undo-12')
  expect(writes.length).toBe(0)
  await click(app, 'contentBlacklistConfirmUndo')
  await click(app, 'contentBlacklistDialogClose')
  await click(app, 'preferenceMode-2')
  await click(app, 'listeningPreferencesDialogClose')
  await app.waitFor('放弃未保存的偏好？')
  await click(app, '继续编辑')
  await click(app, 'preferencesSave')
  expect(writes[0].remove).toBe(true)
  expect(writes[1]).toEqual({ recommendation_mode: '2' })
})
test('折叠侧栏同时保留自建和收藏歌单，可以点击进入', async () => {
  const plays: string[] = []
  const app = await launch((op, v) => {
    if (op === 'playlist') plays.push(v.section + '-' + v.id)
  })
  await app.hover('sidebar-list-owned-0')
  await click(app, 'sidebar-play-owned-0')
  expect(plays).toEqual(['cloud-15'])
  expect(app.count('profilePage')).toBe(1)
  await click(app, '折叠侧栏')
  await app.clock!.runFor(400)
  await app.waitFor('sidebar-list-collected-0')
  expect(app.layout('sidebar-list-owned-0')!.width).toBe(42)
  expect(app.layout('sidebar-collected-0')!.width).toBe(32)
  await app.hover('sidebar-list-collected-0')
  expect(app.count('sidebar-play-collected-0')).toBe(0)
  await click(app, 'sidebar-list-collected-0')
  await app.waitUntil(() => !app.count('profilePage'))
  await app.waitFor('收藏示例')
})

test('千人好友滚动回收、关闭销毁和暗色窄窗重新打开', async () => {
  const app = await launch(
    (op) => ({
      users:
        op === 'friends'
          ? Array.from({ length: 1000 }, (_, i) => ({
              nickname: '好友第' + (i + 1) + '位',
              user_id: String(i + 1),
              key: String(i),
              following: true,
            }))
          : [],
    }),
    750,
  )
  await click(app, 'profileStat-friends')
  await app.waitFor('好友第1位')
  expect(app.count('profileSocialRow-999')).toBe(0)
  await app.scroll('profileSocialList', 80000)
  await app.waitFor('好友第1000位')
  expect(app.count('profileSocialRow-0')).toBe(0)
  await click(app, 'profileSocialClose')
  expect(app.count('profileSocialList')).toBe(0)
  await click(app, 'profileStat-fans')
  await app.waitFor('暂无粉丝记录')
})
test('偏好拖动写入强度，保留未知标签与未编辑字段', async () => {
  let saved: any
  const app = await launch((op, v) => {
    if (op === 'preferences')
      return {
        recommendation_mode: '0',
        recommendation: { weights: { L1: 50, X7: 71 } },
        languages: { weights: {} },
        styles: { weights: {} },
      }
    if (op === 'savePreferences') saved = v
    return { updated: true }
  })
  await click(app, 'profilePreferences')
  await app.waitFor('preferenceStrengthL1')
  await app.drag('国语', { x: 62 })
  await app.clock!.runFor(200)
  await click(app, 'preferencesSave')
  expect(JSON.parse(saved.recommendation).X7).toBe(71)
  expect(JSON.parse(saved.recommendation).L1).toBeGreaterThan(50)
})

const basePreferences = {
  recommendation_mode: '0',
  recommendation: { weights: {} },
  languages: { weights: {} },
  styles: { weights: {} },
}

test('短窗编辑错误可见，保存期间遮罩、关闭与 Escape 不丢失提交', async () => {
  let finish!: (v: object) => void
  const app = await launch((op) =>
    op === 'update' ? new Promise((resolve) => (finish = resolve)) : undefined,
  )
  await app.setViewport(500, 500)
  await app.clock!.runFor(350)
  await click(app, 'profileEdit')
  await click(app, 'profileSave')
  const error = app.layout('资料没有变化')!,
    dialog = app.layout('profileEditorDialog')!
  expect(error.y).toBeGreaterThan(dialog.y)
  expect(error.y + error.height).toBeLessThan(app.layout('profileSave')!.y)
  expect(app.layout('profileEditGender')!.width).toBe(app.layout('profileEditBirthday')!.width)
  const form = app.layout('profileEditorScroll')!,
    birthday = app.layout('profileEditBirthday')!
  expect(birthday.y + birthday.height).toBeLessThan(form.y + form.height)
  await click(app, 'profileEditGender')
  await click(app, 'profileEditGender-0')
  await click(app, 'profileSave')
  await app.waitFor('正在保存…')
  expect(app.count('profileEditorDialogClose')).toBe(0)
  await app.keyboard.press('escape')
  await app.press('profileEditorDialogBackdrop', { position: { x: 5, y: 5 } })
  await app.clock!.runFor(250)
  expect(app.count('profileEditorDialog')).toBe(1)
  finish({ updated: true })
  await app.waitUntil(() => !app.count('profileEditorDialog'))
})
test('生日从弹层选取后支持清除，月份切换与 Escape 只作用于日历', async () => {
  let updated: object | undefined
  const app = await launch(
    (op, input) => {
      if (op === 'update') {
        updated = input
        return { updated: true }
      }
    },
    1150,
    '2000-09-28',
  )
  await click(app, 'profileEdit')
  await click(app, 'dateCalendar')
  await app.waitFor('datePickerCalendar')
  await click(app, '上个月')
  await app.waitFor('date-2000-08-14')
  await click(app, '下个月')
  await app.waitFor('date-2000-09-14')
  await app.keyboard.press('escape')
  await app.clock!.runFor(250)
  expect(app.count('datePickerCalendar')).toBe(0)
  await click(app, 'dateCalendar')
  await click(app, 'date-2000-09-01')
  await click(app, 'dateClear')
  await app.waitFor('请选择生日')
  await click(app, 'profileSave')
  await app.waitUntil(() => !app.count('profileEditorDialog'))
  expect(updated).toEqual({ birthday: '' })
})
test('分段输入生日，拒绝无效闰日并保留修改', async () => {
  let updated: object | undefined
  const app = await launch(
    (op, input) => {
      if (op === 'update') {
        updated = input
        return { updated: true }
      }
    },
    1150,
    '2000-02-29',
  )
  await click(app, 'profileEdit')
  await app.type('dateYear', '2001')
  await click(app, 'profileSave')
  await app.waitFor('请选择有效生日')
  await app.type('dateYear', '2004')
  await click(app, 'profileSave')
  await app.waitUntil(() => !app.count('profileEditorDialog'))
  expect(updated).toEqual({ birthday: '2004-02-29' })
})
test('偏好提交锁定关闭，成功后保留窗口且关闭不再询问', async () => {
  let finish!: (v: object) => void
  const app = await launch((op) =>
    op === 'preferences' ? basePreferences : new Promise((resolve) => (finish = resolve)),
  )
  await click(app, 'profilePreferences')
  await click(app, 'preferenceMode-2')
  await click(app, 'preferencesSave')
  await app.waitFor('正在保存…')
  expect(app.count('listeningPreferencesDialogClose')).toBe(0)
  await app.keyboard.press('escape')
  await app.clock!.runFor(200)
  expect(app.count('listeningDiscardConfirm')).toBe(0)
  finish({ updated: true })
  await app.waitFor('听歌偏好已保存')
  await app.waitFor('listeningPreferencesDialogClose')
  await click(app, 'listeningPreferencesDialogClose')
  expect(app.count('listeningPreferencesDialog')).toBe(0)
  expect(app.count('listeningDiscardConfirm')).toBe(0)
})
test('黑名单按分类缓存数量，刷新失败重试原页，无名条目可撤销', async () => {
  const calls: string[] = []
  let removed = false
  const app = await launch((op, v) => {
    if (op === 'preferences') return basePreferences
    if (op === 'changeBlacklist') {
      removed = true
      return { updated: true }
    }
    if (op === 'blacklist') {
      calls.push(v.label + v.page)
      if (calls.length === 2) throw Error('模拟刷新失败')
      return v.label === 'singer'
        ? { items: [], total: 0 }
        : { items: [{ key: 'only', created_at: String(new Date(2023, 10, 15).getTime() / 1000) }], total: 1 }
    }
  })
  await click(app, 'profilePreferences')
  await click(app, 'preferencesBlacklist')
  await app.waitFor('标记于 2023-11-15')
  await click(app, 'contentBlacklistRefresh')
  await click(app, '重试')
  await click(app, 'contentBlacklistCategories-1')
  await app.waitFor('还没有屏蔽任何歌手')
  await click(app, 'contentBlacklistCategories-0')
  expect(calls).toEqual(['song1', 'song1', 'song1', 'singer1'])
  await click(app, 'undo-only')
  await click(app, 'contentBlacklistConfirmUndo')
  await app.waitFor('还没有标记不感兴趣的歌曲')
  expect(removed).toBe(true)
})
test('榜单第二页失败后原页重试', async () => {
  const pages: number[] = []
  const app = await launch((op, v) => {
    if (op !== 'rank') return
    pages.push(v.page)
    if (pages.length === 2) throw Error('模拟翻页失败')
    return { entries: [{ nickname: '榜单页' + v.page, rank: 1, points: 12 }], total: 40 }
  })
  await click(app, 'profileGrowthDetails')
  await app.waitFor('榜单页1')
  await click(app, '下一页')
  await click(app, '重试')
  await app.waitFor('榜单页2')
  expect(pages).toEqual([1, 2, 2])
})
test('互动抽屉避开播放栏，返回已读标签不重取，私信回读保留无编号记录', async () => {
  let reads = 0,
    lists = 0
  const app = await launch((op, v) => {
    if (op === 'fans') {
      lists++
      return {
        users: [
          { user_id: '401', key: 'x', nickname: '测试粉丝', avatar_url: '', following: true, mutual: true },
        ],
      }
    }
    if (op === 'messages') {
      reads++
      return {
        records:
          reads === 1
            ? [
                { id: '', sender_id: 401, text: '历史甲' },
                { id: '', sender_id: 401, text: '历史乙' },
              ]
            : [
                { id: 'sent', sender_id: user.id, text: '新消息', sent_at_seconds: 124 },
                { id: 'second', sender_id: 401, text: '已收到', sent_at_seconds: 125 },
              ],
      }
    }
    if (op === 'send') return { msgid: 'sent', addtime: 124 }
    return { users: [] }
  })
  await click(app, 'profileStat-fans')
  await app.waitFor('互相关注')
  const drawer = app.layout('profileSocialDrawer')!
  expect(drawer.y + drawer.height).toBe(780 - 108)
  await click(app, 'profileSocialTabs-0')
  await click(app, 'profileSocialTabs-2')
  expect(lists).toBe(1)
  await click(app, 'socialMessageButton-x')
  await app.waitFor('历史甲')
  await app.waitFor('历史乙')
  await app.type('profileChatDraft', '新消息')
  await click(app, 'profileChatSend')
  await app.clock!.runFor(800)
  await app.waitFor('已收到')
  expect(reads).toBe(2)
  expect(app.count('新消息')).toBe(1)
})
