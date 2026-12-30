import { test, expect } from 'nsh/test'
import { open, snapshot } from './tests/open'
import { bindingLabel, defaults, registerGlobal } from './src/shell/shortcuts'
const start = async (initial: Record<string, string> = {}, width = 1150) => {
  const app = await open('./App.tsx', {
    width,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]', ...initial },
  })
  await app.waitFor('purchased-guest')
  return app
}
test('全局注册的冲突和撤销，失效回调不再生效', async () => {
  expect(defaults.local.length).toBe(15)
  expect(bindingLabel(defaults.global[3], true)).toBe('⌘⇧⌥←')
  expect(bindingLabel(defaults.global[3], false)).toBe('Ctrl+Shift+Alt+Left')
  expect(bindingLabel(defaults.global[11], false)).toBe('Ctrl+Alt+S')
  const calls: number[] = [],
    errors: number[] = [],
    removed: string[] = [],
    callbacks: (() => void)[] = []
  const stop = registerGlobal(
    {
      register: async (key, cb) => {
        callbacks.push(cb)
        return key !== 'mod+a'
      },
      unregister: (k) => removed.push(k),
    },
    ['mod+a', '', 'mod+s'],
    (i) => calls.push(i),
    (i) => errors.push(i),
  )
  await Promise.resolve()
  callbacks[1]()
  stop()
  callbacks[1]()
  expect(calls).toEqual([2])
  expect(errors).toEqual([0])
  expect(removed).toEqual(['mod+a', 'mod+s'])
})
test('双列快捷键录制、冲突、重置、清除与全局开关', async () => {
  const app = await start()
  await app.press('设置')
  await app.press('settings-shortcuts')
  await app.waitFor('shortcut-local-0')
  const left = app.layout('shortcut-local-0')!,
    right = app.layout('shortcut-global-0')!
  expect([left.width, left.height, right.x - left.x]).toEqual([140, 36, 156])
  const prefs = () => JSON.parse(snapshot(app)['key-bindings'] ?? '{}')
  await app.press('shortcut-local-0')
  await app.waitFor('按键盘输入快捷键')
  await app.keyboard.press('a')
  await app.waitFor('普通按键快捷键至少需要包含一个修饰键')
  await app.keyboard.press('mod+right')
  await app.waitFor('该快捷键已分配给“下一首”')
  await app.keyboard.press('mod+j')
  await app.waitUntil(() => prefs().local?.[0] === 'mod+j')
  await app.press('reset-key-0')
  await app.waitUntil(() => prefs().local[0] === 'mod+space')
  await app.press('shortcut-local-0')
  await app.keyboard.press('escape')
  await app.waitUntil(() => prefs().local[0] === '')
  await app.press('shortcut-enabled')
  await app.waitUntil(() => prefs().enabled)
  await app.press('shortcut-global-2-clear')
  await app.waitUntil(() => prefs().global[2] === '')
  await app.press('恢复默认')
  await app.waitUntil(() => prefs().local[0] === 'mod+space' && prefs().global[2] === 'mod+shift+right')
})
test('主窗口快捷键切换桌面歌词、Mini 和播放页，恢复自定义绑定', async () => {
  const local = [...defaults.local]
  local[14] = 'mod+j'
  const app = await start({ 'key-bindings': JSON.stringify({ ...defaults, local }) })
  await app.keyboard.press('mod+d')
  expect(app.window('strip').state()).toBe(null)
  await app.keyboard.press('mod+j')
  await app.waitUntil(() => !!app.window('strip').state())
  await app.keyboard.press('mod+j')
  await app.waitUntil(() => !app.window('strip').state())
  await app.keyboard.press('mod+k')
  await app.waitFor('playback-page')
  await app.keyboard.press('mod+k')
  await app.waitUntil(() => !app.count('playback-page'))
  await app.keyboard.press('mod+i')
  await app.waitUntil(() => !!app.window('mini').state())
  await app.keyboard.press('mod+i')
  await app.waitUntil(() => !app.window('mini').state())
})

import { menuContent } from './src/shell/menuLyrics'
import { validateMenu, validateWall, effectiveFps, rates } from './src/shell/surfaceSettings'
import { dustParticle } from './src/shell/Wallpaper'
test('菜单栏的双语、注音、逐字、间奏与暂停行为', () => {
  const style = validateMenu({ enabled: true })
  const rows = [
    {
      text: '星河',
      time: 1,
      duration: 2,
      translation: 'Sky',
      romanization: 'xing he',
      words: [
        { text: '星', time: 1, duration: 1 },
        { text: '河', time: 2, duration: 1 },
      ],
    },
  ]
  const frame = (displayMode: number, ruby = false) =>
    menuContent({ ...style, displayMode }, rows, 1.5, '测试', true, ruby)!
  expect([frame(0).primary, frame(1).primary, frame(2).primary, frame(3).secondary]).toEqual([
    '星河',
    'xing he / Sky',
    '星河 · xing he / Sky',
    'xing he / Sky',
  ])
  expect(frame(1).words.length).toBe(0)
  expect(frame(2, true).ruby).toEqual([
    { text: '星', ruby: 'xing' },
    { text: '河', ruby: 'he' },
  ])
  expect(frame(3, true).secondary).toBe('')
  expect(menuContent({ ...style, idleBehavior: 0 }, rows, 3, '测试', true, false)?.primary).toBe('测试')
  expect(menuContent({ ...style, idleBehavior: 2 }, rows, 3, '测试', true, false)).toBe(null)
  expect(menuContent({ ...style, pauseBehavior: 2 }, rows, 2, '测试', false, false)).toBe(null)
  const prior = menuContent({ ...style, pauseBehavior: 1, opacity: 80 }, rows, 3, '测试', false, false)!
  expect(prior.primary).toBe('星河')
  expect(Math.round(prior.alpha * 100)).toBe(36)
})
test('壁纸帧率按屏幕上限回退，浮尘按时间推进，设置值限制在原版范围', () => {
  expect(rates(59.94)).toEqual([15, 24, 30, 60, 0])
  expect([effectiveFps(90, 59.94), effectiveFps(60, 50), effectiveFps(0, 120), effectiveFps(60, 12)]).toEqual(
    [60, 30, 0, 12],
  )
  const p = validateMenu({ maxWidth: 900, fontWeight: 952, fontSize: 7, opacity: 0 })
  expect([p.maxWidth, p.fontWeight, p.fontSize, p.opacity]).toEqual([800, 700, 10, 20])
  const wall = validateWall({ dim: 99, dust: 201, displays: { left: { enabled: false, fps: 135 } } })
  expect([wall.dim, wall.dust, wall.displays.left.fps, wall.displays.left.enabled]).toEqual([
    90,
    100,
    120,
    false,
  ])
  expect(dustParticle(3, 1200, 750, 0).top - dustParticle(3, 1200, 750, 1).top).toBe(8)
})
test('菜单栏设置选择双行、自定义原文色、字号和滚动，切换后保留', async () => {
  const app = await start()
  await app.press('设置')
  await app.press('settings-lyric')
  const style = () => JSON.parse(snapshot(app)['menu-lyrics'] ?? '{}')
  await app.press('menu-enabled')
  await app.press('menu-displayMode')
  await app.press('menu-displayMode-3')
  await app.press('menu-size-plus')
  await app.press('menu-width-minus')
  await app.press('menu-colorMode')
  await app.press('menu-colorMode-2')
  await app.press('#ffffff')
  await app.press('ink-preset-4')
  await app.press('确定')
  await app.press('menu-scrolling')
  await app.waitUntil(() => style().scrolling)
  const m = style()
  expect([m.enabled, m.fontSize, m.maxWidth, m.displayMode, m.primaryColor]).toEqual([
    true,
    14,
    260,
    3,
    '#ef476f',
  ])
  await app.press('settings-interface')
  await app.press('settings-lyric')
  await app.press('menu-enabled')
  await app.waitUntil(() => !style().enabled)
})
test('独立壁纸窗口在设置中切换布局、显示器和暂停隐藏，关闭后退出', async () => {
  const app = await start()
  await app.press('设置')
  await app.press('settings-lyric')
  const style = () => JSON.parse(snapshot(app)['wall-lyrics'] ?? '{}')
  await app.press('enableWallpaper')
  await app.waitFor('wall-screen-0')
  await app.press('wall-fps-0')
  await app.press('wall-fps-0-24')
  await app.waitUntil(() => Object.keys(style().displays).length === 1)
  const id = Object.keys(style().displays)[0],
    wall = () => app.window('wallpaper-' + id).state()
  await app.waitUntil(() => !!wall())
  expect(style().displays[id].fps).toBe(24)
  expect(wall()!.focused).toBe(false)
  await app.press('wall-follow')
  await app.press('wall-follow-0')
  await app.press('wall-dim-plus')
  await app.press('wall-dust-plus')
  await app.press('wall-palette')
  await app.press('wall-palette-2')
  await app.waitUntil(() => style().palette === 2)
  expect([style().dim, style().dust, style().follow]).toEqual([5, 5, 0])
  await app.press('wall-screen-0')
  await app.waitUntil(() => !wall())
  await app.press('wall-screen-0')
  await app.waitUntil(() => !!wall())
  await app.press('wall-hidePaused')
  await app.press('wall-hidePaused-1')
  await app.waitUntil(() => !wall())
  await app.press('enableWallpaper')
  await app.waitUntil(() => !style().enabled)
})
test('壁纸歌词区域和六种播放皮肤均不挂载可交互的播放器', async () => {
  const app = await open('./tests/WallpaperFixture.tsx', {
    platform: 'macos',
    width: 1200,
    height: 800,
    reducedMotion: true,
  })
  await app.waitFor('wallpaper-lyrics')
  const frame = app.layout('wallpaper-lyrics')!
  expect([frame.x, frame.y, frame.width, frame.height]).toEqual([228, 40, 744, 720])
  expect(app.count('wall-particle-0')).toBe(0)
  for (const key of ['cover', 'lyric', 'fullCover', 'portrait', 'photoWall', 'ktv']) {
    await app.press('switch-' + key)
    await app.waitFor('wallpaper-playback')
    await app.waitFor('wallpaper-viewport')
    expect(app.count('playback-page')).toBe(0)
  }
})
test('应用内按键避开文本输入，窄窗双列与表头仍对齐', async () => {
  const app = await start()
  await app.press('设置')
  await app.press('settings-search-open')
  await app.type('settings-search', '全局快捷键')
  await app.keyboard.press('mod+d')
  expect(app.window('strip').state()).toBe(null)
  await app.keyboard.press('escape')
  await app.press('settings-shortcuts')
  await app.setViewport(500, 520)
  await app.waitFor('shortcut-local-1')
  for (const row of [0, 1, 2]) {
    const a = app.layout('shortcut-local-' + row)!,
      b = app.layout('shortcut-global-' + row)!
    expect(a.x + a.width + 16).toBe(b.x)
    expect(a.y).toBe(b.y)
    expect(b.x + b.width).toBeLessThan(500)
  }
})
test('Windows 离屏窗口全屏按钮和任务栏进度设置独立，菜单栏歌词仅出现在 Mac', async () => {
  const app = await open('./App.tsx', {
    platform: 'windows',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
  })
  await app.waitFor('purchased-guest')
  await app.press('window-fullscreen')
  await app.waitUntil(() => app.window('main').state()?.mode === 'fullScreen')
  await app.press('window-fullscreen')
  await app.waitUntil(() => app.window('main').state()?.mode === 'normal')
  await app.press('设置')
  await app.press('settingsFullscreenButton')
  await app.press('settings-window')
  await app.press('task-progress')
  await app.waitUntil(() => JSON.parse(snapshot(app)['window-behavior'] ?? '{}').taskProgress)
  await app.press('settings-lyric')
  expect(app.count('menu-enabled')).toBe(0)
  await app.press('关闭设置')
  expect(app.count('window-fullscreen')).toBe(0)
})
test('Windows 深色大字下录制组合键，关闭再打开设置不残留录制状态', async () => {
  const app = await open('./App.tsx', {
    platform: 'windows',
    width: 1150,
    height: 750,
    fontScale: 1.25,
    colorScheme: 'dark',
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-shortcuts')
  await app.waitFor('shortcut-local-0')
  const column = app.layout('shortcut-local-0')!
  const other = app.layout('shortcut-global-0')!
  expect([column.y, column.x + column.width + 16]).toEqual([other.y, other.x])
  await app.press('shortcut-local-0')
  await app.keyboard.press('mod+shift+j')
  await app.waitUntil(() => JSON.parse(snapshot(app)['key-bindings'] ?? '{}').local?.[0] === 'mod+shift+j')
  await app.press('shortcut-local-1')
  await app.waitFor('按键盘输入快捷键')
  await app.press('关闭设置')
  await app.press('设置')
  await app.press('settings-shortcuts')
  await app.waitFor('Ctrl+Shift+J')
  expect(app.count('按键盘输入快捷键')).toBe(0)
})
