import { test, expect, open } from 'nsh/test'
import { shouldDismissOutside } from './src/ui/overlay'
import { move, validOrder, editors } from './src/layout'
import { lyricIndex, nextIndex } from './src/model'

test('配置去重、移除失效项目、空配置回退', () => {
  expect(validOrder('cards', ['daily', 'bad', 'daily', 'fm'])).toEqual(['daily', 'fm'])
  expect(validOrder('cards', [])).toEqual(editors.cards.defaults)
  expect(move(['fm', 'daily', 'style'], 0, 2)).toEqual(['daily', 'style', 'fm'])
  expect(move(['fm', 'daily'], 0, -1)).toEqual(['fm', 'daily'])
})
test('歌词时间及队列边界', () => {
  const lines = [
    { time: 1.05, duration: 0, text: '重唱', words: [] },
    {
      time: 2.05,
      duration: 0.3,
      text: '逐字',
      words: [{ time: 2.05, duration: 0.2, text: '逐' }, { time: 2.25, duration: 0.1, text: '字' }],
    },
    { time: 4.06, duration: 0, text: '重唱', words: [] },
  ]
  expect(lyricIndex(lines, 1)).toBe(-1)
  expect(lyricIndex(lines, 2.1)).toBe(1)
  expect(nextIndex(1, 2, 0, 1, true)).toBe(0)
  expect(nextIndex(1, 2, 1, 1, true)).toBe(1)
  expect(nextIndex(1, 2, 3, 1, true)).toBe(-1)
})
test('窗口布局、侧栏折叠、导航和抽屉', async () => {
  const app = await open('./App.tsx', { width: 1150, height: 750 })
  await app.waitFor('manage')
  function geometry(side: number) {
    const sidebar = app.layout('sidebar')!,
      bar = app.layout('playerbar')!,
      center = app.layout('player-center')!
    expect(sidebar.width).toBe(side)
    expect(bar.height).toBe(88)
    expect(bar.x).toBe(side + 6)
    expect(Math.abs(center.x + center.width / 2 - bar.x - bar.width / 2)).toBeLessThan(1)
  }
  geometry(230)
  await app.press('collapse')
  geometry(80)
  await app.press('collapse')
  geometry(230)
  await app.press('group-library')
  expect(app.count('nav-history')).toBe(0)
  await app.press('group-library')
  await app.press('nav-history')
  expect(app.texts()).toContain('暂无播放历史')
  await app.press('后退')
  await app.waitFor('manage')
  await app.press('queue')
  expect(app.layout('queue-drawer')?.width).toBe(380)
  await app.press('关闭')
  expect(app.count('queue-drawer')).toBe(0)
})
test('管理推荐可拖动、增删、保存并恢复默认', async () => {
  const app = await open('./App.tsx', { width: 1150, height: 750 })
  await app.waitFor('manage')
  await app.press('manage')
  expect(app.layout('order-editor')?.width).toBe(520)
  await app.drag('row-私人 FM', { y: 55 })
  await app.waitUntil(() => app.storage()['noxus.cards']?.startsWith('["daily","fm"') === true)
  expect(app.layout('row-私人 FM')!.y).toBeGreaterThan(app.layout('row-每日推荐')!.y)
  await app.press('remove-私人 FM')
  expect(app.count('card-fm')).toBe(0)
  await app.press('add-小众宝藏佳作')
  expect(app.count('card-3004')).toBe(1)
  expect(app.count('order-editor')).toBe(1)
  await app.press('manage')
  expect(app.count('order-editor')).toBe(0)
  await app.press('manage')
  await app.press('恢复默认')
  expect(app.count('card-fm')).toBe(1)
  expect(app.count('card-3004')).toBe(0)
  for (const key of ['每日推荐', '私人专属好歌', '风格推荐', '新歌速递']) await app.press('remove-' + key)
  expect(app.enabled('remove-私人 FM')).toBe(false)
  expect(app.count('card-fm')).toBe(1)
  await app.press('恢复默认')
  await app.press('关闭')
})

test('尺寸变化与布局持久化', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    storage: { 'noxus.cards': '["new","fm","new"]' },
  })
  await app.waitFor('manage')
  expect(app.layout('card-new')!.y).toBeLessThan(app.layout('card-fm')!.y)
  await app.press('manage')
  await app.press('remove-新歌速递')
  await app.waitUntil(() => app.storage()['noxus.cards'] === '["fm"]')
  await app.press('恢复默认')
  await app.press('关闭')
  for (const [width, height] of [
    [1100, 650],
    [1420, 860],
  ]) {
    await app.setViewport(width, height)
    const bar = app.layout('playerbar')!,
      center = app.layout('player-center')!
    expect(bar.width).toBe(width - 242)
    expect(bar.y).toBe(height - 94)
    expect(Math.abs(center.x + center.width / 2 - bar.x - bar.width / 2)).toBeLessThan(1)
  }
})

test('侧栏分组显隐、双栏编辑和常用功能启动首页', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    storage: { 'noxus.shortcuts': '["explore","home"]' },
  })
  await app.waitFor('nav-home')
  await app.waitUntil(() => app.texts().filter((t) => t === '推荐歌单').length >= 2)
  await app.press('编辑侧栏布局')
  expect(app.layout('order-editor')?.width).toBe(620)
  await app.press('toggle-我的音乐')
  expect(app.count('nav-history')).toBe(0)
  await app.press('恢复默认')
  expect(app.count('nav-history')).toBe(1)
  await app.press('tab-library')
  await app.press('remove-播放历史')
  expect(app.count('nav-history')).toBe(0)
  await app.press('add-播放历史')
  await app.press('tab-defaults')
  expect(app.texts()).toContain('登录后可调整默认歌单的显示。')
  await app.press('关闭')
  await app.press('edit-shortcuts')
  expect(app.layout('order-editor')?.width).toBe(640)
  expect(app.layout('row-排行榜')!.x).toBeGreaterThan(app.layout('row-歌曲推荐')!.x)
  await app.press('恢复默认')
  await app.waitUntil(() => app.storage()['noxus.shortcuts'] === '["home","explore"]')
  await app.drag('row-推荐歌单', { y: -43 })
  await app.waitUntil(() => app.storage()['noxus.shortcuts'] === '["explore","home"]')
  expect(app.count('order-editor')).toBe(1)
  await app.press('row-排行榜')
  expect(app.count('order-editor')).toBe(0)
})

test('按钮间距、音质设置和标题栏拖动', async () => {
  const app = await open('./App.tsx', { width: 1150, height: 750, platform: 'macos' })
  await app.waitFor('manage')
  function gap(a: string, b: string) {
    const left = app.layout(a)!,
      right = app.layout(b)!
    return right.x - left.x - left.width
  }
  const home = app.layout('nav-home')!,
    explore = app.layout('nav-explore')!
  expect(explore.y - home.y - home.height).toBe(2)
  expect(gap('后退', '前进')).toBe(4)
  expect(gap('action-recognize', 'action-tasks')).toBe(4)
  expect(gap('上一首', 'play')).toBe(6)
  expect(gap('queue', '播放栏设置')).toBe(4)
  await app.hover('queue')
  expect(gap('queue', '播放栏设置')).toBe(4)
  await app.press('quality')
  await app.press('无损')
  await app.waitUntil(() => JSON.parse(app.storage()['noxus.playback'] || '{}').quality === 'flac')
  await app.press('关闭')
  await app.drag('action-tasks', { x: -38 })
  await app.waitUntil(() => app.storage()['noxus.toolbar'] === '["tasks","recognize"]')
  expect(gap('action-tasks', 'action-recognize')).toBe(4)
  await app.press('任务中心')
  expect(app.texts()).toContain('暂无进行中的任务')
})

test('搜索框输入与清空、深色主题和音量拖动', async () => {
  const app = await open('./App.tsx', { width: 1150, height: 750, platform: 'macos' })
  await app.waitFor('manage')
  await app.type('search', '晴天')
  expect(app.value('search')).toBe('晴天')
  await app.press('清空')
  expect(app.value('search')).toBe('')
  await app.type('search', '海阔天空')
  await app.submit('search')
  await app.waitUntil(() => app.texts().includes('搜索 “海阔天空”'))

  await app.press('主题中心')
  await app.press('深色')
  await app.press('#00936b')
  await app.waitUntil(() => JSON.parse(app.storage()['noxus.shell'] || '{}').accent === '#00936b')
  expect(JSON.parse(app.storage()['noxus.shell']).scheme).toBe('dark')
  await app.press('音量')
  await app.drag('调整音量', { x: -42 })
  const volume = () => JSON.parse(app.storage()['noxus.playback'] || '{}').volume
  await app.waitUntil(() => volume() < 60)
  expect(volume()).toBeGreaterThan(0)
  await app.press('关闭')
  await app.press('音量')
  expect(app.texts()).toContain('音量  ' + volume() + '%')
})

test('仅忽略 macOS 后台弹层收到的跨窗口点击', () => {
  const external = { x: -1e6, y: -1e6 }
  expect(shouldDismissOutside(external, false, 'macos')).toBe(false)
  expect(shouldDismissOutside(external, true, 'macos')).toBe(true)
  expect(shouldDismissOutside({ x: 0, y: 0 }, false, 'macos')).toBe(true)
  expect(shouldDismissOutside({ x: 52, y: 412 }, false, 'macos')).toBe(true)
  expect(shouldDismissOutside(external, false, 'windows')).toBe(true)
})

test('弹层内操作保留面板，窗口内点其他控件及 Esc 关闭', async () => {
  const app = await open('./App.tsx', { width: 1150, height: 750, platform: 'macos' })
  await app.waitFor('manage')
  await app.press('manage')
  await app.press('恢复默认')
  expect(app.count('order-editor')).toBe(1)
  await app.keyboard.press('escape')
  expect(app.count('order-editor')).toBe(0)
  await app.press('manage')
  await app.press('collapse')
  expect(app.count('order-editor')).toBe(0)
  await app.press('quality')
  await app.press('音量')
  expect(app.count('无损')).toBe(0)
  expect(app.count('调整音量')).toBe(1)
  await app.keyboard.press('escape')
  expect(app.count('调整音量')).toBe(0)
  await app.press('queue')
  await app.type('搜索队列', '测试')
  expect(app.count('queue-drawer')).toBe(1)
  await app.press('collapse')
  expect(app.count('queue-drawer')).toBe(0)
})
