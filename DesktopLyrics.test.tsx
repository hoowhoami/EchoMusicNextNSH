import { test, expect } from 'nsh/test'
import { open, snapshot } from './tests/open'
import { desktopBar } from './src/shell/DesktopLyrics'
import { desktopSize, desktopIndex, desktopFrame } from './src/shell/DesktopViewport'
import { verticalCells } from './src/shell/VerticalLyrics'
import { clockSample } from './src/shell/lyricMotion'
test('桌面歌词布局、阴影、锁定状态与独立窗口', async () => {
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: {
      shortcuts: '["purchased","home"]',
      'floating-lyrics': JSON.stringify({ locked: true, showUnlock: false }),
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-lyric')
  const prefs = () => JSON.parse(snapshot(app)['floating-lyrics'])
  await app.press('desktop-lyrics-switch')
  await app.waitUntil(() => !!app.window('strip').state())
  const size = app.window('strip').state()!.contentBounds.size
  expect([size.width, size.height]).toEqual([720, 200])
  await app.press('解锁')
  await app.press('desktop-showUnlock')
  await app.press('desktop-layout')
  await app.press('desktop-layout-1')
  await app.press('desktop-shadow')
  await app.press('desktop-shadow-3')
  await app.waitUntil(() => prefs().shadow === 3)
  expect([prefs().vertical, prefs().locked, prefs().showUnlock, prefs().desktopEnabled]).toEqual([
    true,
    false,
    true,
    true,
  ])
  await app.press('desktop-lyrics-switch')
  await app.waitUntil(() => !app.window('strip').state())
})
test('桌面歌词换列、工具栏锁定关闭和逐行预览', async () => {
  const app = await open('./tests/DesktopLyricFixture.tsx', {
    platform: 'macos',
    width: 720,
    height: 240,
    reducedMotion: true,
  })
  await app.waitFor('desktop-preview')
  expect(app.layout('desktop-viewport')!.width).toBe(672)
  await app.hover('desktop-panel')
  await app.press('strip-lock')
  expect(app.count('strip-toolbar')).toBe(0)
  await app.press('unlock')
  await app.press('toggle')
  await app.setViewport(260, 540)
  await app.waitFor('vertical-main')
  expect(app.layout('desktop-viewport')!.width).toBe(182)
  expect(app.layout('vertical-main')!.width).toBe(85)
  await app.hover('desktop-panel')
  expect(app.layout('strip-lock')!.y).toBe(428)
  await app.press('strip-translation')
  await app.waitFor('vertical-sub-0')
  expect(app.layout('vertical-secondary')!.width).toBe(85)
})
test('桌面歌词按轴缩放，长句从右向左排，停顿提前展示下一行', () => {
  const bar = desktopBar(720, 200, false)
  expect([bar.size, bar.all, bar.unlock.left, bar.unlock.top]).toEqual([32, true, 638, 14])
  expect(desktopBar(260, 500, true).unlock).toEqual({ left: 219, top: 428, size: 30 })
  expect(desktopBar(80, 80, false).lock).toBe(false)
  expect([
    desktopSize(true, 120, 1),
    desktopSize(true, 520, 3),
    desktopSize(false, 200, 1),
    desktopSize(false, 200, 3),
  ]).toEqual([20, 64, 41, 29])
  const rows = [
    {
      text: '甲乙AB',
      time: 2,
      duration: 2,
      words: [
        { text: '甲乙', time: 2, duration: 1 },
        { text: 'AB', time: 3, duration: 1 },
      ],
    },
    { text: '后', time: 6 },
  ]
  const data = verticalCells(rows[0], 20, 50, (t) => t.length * 12)
  expect(data.cells.map((c) => [c.item.text, c.right, c.y, c.onset, c.sideways])).toEqual([
    ['甲', 0, 0, 2, false],
    ['乙', 0, 26, 2.5, false],
    ['AB', 27, 0, 3, true],
  ])
  expect([desktopIndex(rows, 0), desktopIndex(rows, 3), desktopIndex(rows, 4)]).toEqual([0, 0, 1])
})
test('新句逐字高亮不重复淡入，时钟校正保持正向，停报一秒冻结', () => {
  expect(desktopFrame(0, 1300, true).current).toEqual({ scale: 0.97, highlight: 1, blur: 0 })
  expect(desktopFrame(0, 1300, false).current).toEqual({ scale: 0.97, highlight: 0, blur: 1.6 })
  expect(desktopFrame(1300, 1300, true).arrival.x).toBe(0)
  expect(clockSample(2, 0.35, 200, 1)).toBeGreaterThan(2.35)
  expect(clockSample(2, 0, 1800, 1.5)).toBe(3.5)
})
test('换句保留旧行，逐帧淡出，暂停时收束', async () => {
  const app = await open('./tests/DesktopLyricFixture.tsx', {
    platform: 'macos',
    width: 720,
    height: 240,
    clock: {},
    reducedMotion: false,
  })
  await app.waitFor('desktop-preview')
  await app.clock!.pause()
  await app.press('advance')
  await app.clock!.runFor(32)
  const first = app.viewStyle('desktop-departing')?.opacity ?? 0
  expect(first).toBeGreaterThan(0.65)
  await app.clock!.runFor(120)
  const last = app.viewStyle('desktop-departing')?.opacity ?? 0
  expect(last).toBeGreaterThan(0)
  expect(last).toBeLessThan(first)
  await app.press('pause')
  expect(app.count('desktop-departing')).toBe(0)
})
test('关闭主窗口保留锁定的桌面歌词，重开后可在设置中解锁，退出模式禁用后台隐藏', async () => {
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: {
      shortcuts: '["purchased","home"]',
      'floating-lyrics': JSON.stringify({ desktopEnabled: true, locked: true }),
    },
  })
  await app.waitFor('purchased-guest')
  await app.window('main').pressClose()
  await app.waitUntil(() => !app.window('main').state()?.visible)
  expect(app.window('strip').state()?.visible).toBe(true)
  await app.reopen()
  await app.waitUntil(() => !!app.window('main').state()?.visible)
  await app.press('设置')
  await app.press('settings-lyric')
  await app.press('解锁')
  await app.press('settings-window')
  await app.press('hide-menu')
  await app.press('close-behavior')
  await app.press('close-behavior-1')
  await app.press('start-minimized')
  await app.waitUntil(() => !!JSON.parse(snapshot(app)['window-behavior'] || '{}').startMinimized)
  const data = JSON.parse(snapshot(app)['window-behavior'])
  expect([data.hideMenu, data.closeToTray, JSON.parse(snapshot(app)['floating-lyrics']).locked]).toEqual([
    true,
    false,
    false,
  ])
})
test('启动时最小化到托盘仅发生一次，恢复窗口后继续显示', async () => {
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: {
      shortcuts: '["purchased","home"]',
      'window-behavior': JSON.stringify({ startMinimized: true }),
    },
  })
  await app.waitUntil(() => app.window('main').state()?.visible === false)
  await app.reopen()
  await app.waitFor('purchased-guest')
  expect(app.window('main').state()?.visible).toBe(true)
})
test('锁定后只留下解锁热区，工具栏按钮和解锁位置一致', async () => {
  const app = await open('./tests/DesktopLyricFixture.tsx', {
    width: 720,
    height: 240,
    platform: 'macos',
    reducedMotion: true,
    modules: { 'noxus-native': { 'Player.hoveringLyrics': true } },
  })
  await app.waitFor('desktop-preview')
  await app.hover('desktop-panel')
  const rect = app.layout('strip-lock')!
  await app.press('strip-lock')
  await app.waitFor('strip-unlock')
  const unlock = app.layout('strip-unlock')!
  expect([unlock.x, unlock.y, unlock.width]).toEqual([rect.x, rect.y, rect.width])
  expect(app.count('strip-toolbar')).toBe(0)
  await app.press('strip-unlock')
  await app.hover('desktop-panel')
  expect(app.count('strip-lock')).toBe(1)
})
