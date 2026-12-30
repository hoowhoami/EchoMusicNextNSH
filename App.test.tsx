import {
  shuffleCycle,
  activate,
  orderedQueues,
  editQueue,
  restoreBook,
  sourceFor,
  type SavedQueue,
} from './src/queue'
import { metrics } from './src/ui/theme'
import { pageWheel } from './src/ui/pageWheel'
import { fragments, joinFields } from './src/discovery/searchModel'
import { schedule, queueStep } from './src/queue'
import { elapsedTick, historyKey, historyStats, recordPlay } from './src/history'
import { emptyLoop, editPoint, validLoop } from './src/loop'
import { additions, dailyDate, historyDays } from './src/discovery/dailyModel'
import { normalize } from './src/model'
import { test, expect } from 'nsh/test'
import { open, snapshot, reads } from './tests/open'
import { Library } from 'noxus-native'
import { shouldDismissOutside } from './src/ui/overlay'
import { move, validOrder, editors } from './src/layout'
import { parseLyrics, lyricIndex, nextIndex } from './src/model'

test('配置去重、移除失效项目、空配置回退', () => {
  expect(validOrder('cards', ['daily', 'bad', 'daily', 'fm'])).toEqual(['daily', 'fm'])
  expect(validOrder('cards', [])).toEqual(editors.cards.defaults)
  expect(move(['fm', 'daily', 'style'], 0, 2)).toEqual(['daily', 'style', 'fm'])
  expect(move(['fm', 'daily'], 0, -1)).toEqual(['fm', 'daily'])
})
test('歌词时间及队列边界', () => {
  const lines = parseLyrics('[offset:50]\n[00:01.1][00:04.110]重唱\n[2100,300]<0,200,0>逐<200,100,0>字')
  expect(lines.map((l) => l.text)).toEqual(['重唱', '逐字', '重唱'])
  expect(lyricIndex(lines, 1)).toBe(-1)
  expect(lyricIndex(lines, 2.1)).toBe(1)
  expect(lines[1].words?.[1].time).toBe(2.25)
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
  await app.waitUntil(() => app.layout('sidebar')?.width === 80)
  geometry(80)
  await app.press('collapse')
  await app.waitUntil(() => app.layout('sidebar')?.width === 230)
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
  await app.waitUntil(() => snapshot(app)['cards']?.startsWith('["daily","fm"') === true)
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
    initial: { cards: '["new","fm","new"]' },
  })
  await app.waitFor('manage')
  expect(app.layout('card-new')!.y).toBeLessThan(app.layout('card-fm')!.y)
  await app.press('manage')
  await app.press('remove-新歌速递')
  await app.waitUntil(() => snapshot(app)['cards'] === '["fm"]')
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

test('侧栏连续变宽和变窄，反向点击从当前位置返回', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    clock: {},
    initial: { cards: '["daily"]' },
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  await app.clock!.pause()
  const width = () => app.layout('sidebar')!.width
  async function sample() {
    const data: number[] = []
    for (let i = 0; i < 11; i++) {
      await app.clock!.runFor(34)
      const w = width()
      data.push(w)
      expect(Math.abs(app.layout('workspace')!.x - w)).toBeLessThan(1)
      expect(Math.abs(app.layout('sidebar-account-card')!.height - (42 + (14 * (w - 80)) / 150))).toBeLessThan(1.1)
    }
    return data
  }
  await app.press('collapse')
  const down = await sample()
  expect(down[0]).toBe(230)
  expect(down[10]).toBe(80)
  expect(new Set(down).size).toBeGreaterThan(4)
  expect(down.every((v, i) => !i || v <= down[i - 1])).toBe(true)
  await app.press('collapse')
  const up = await sample()
  expect(up[10]).toBe(230)
  expect(new Set(up).size).toBeGreaterThan(4)
  expect(up.every((v, i) => !i || v >= up[i - 1])).toBe(true)
  await app.press('collapse')
  await app.clock!.runFor(230)
  const mid = width()
  expect(mid).toBeGreaterThan(80)
  expect(mid).toBeLessThan(230)
  await app.press('collapse')
  expect(width()).toBe(mid)
  await app.clock!.runFor(64)
  expect(width()).toBeGreaterThan(mid)
  await app.clock!.runFor(320)
  expect(width()).toBe(230)
})

test('主窗口缩至 500 点时保留搜索和播放控制，侧栏临时覆盖页面', async () => {
  expect(metrics.minimum).toEqual({ width: 500, height: 500 })
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    modules: { 'noxus-native': { 'Music.searchHot': () => [], 'Music.searchSuggestions': () => [] } },
  })
  await app.waitFor('manage')
  const box = (key: string) => app.layout(key)!
  async function resize(width: number, height: number, side: number) {
    await app.setViewport(width, height)
    await app.waitUntil(() => box('workspace').x === side && box('workspace').width === width - side)
    for (const key of ['search', 'more', 'Mini 模式', 'collapse', 'prev', 'play', 'next', '播放栏设置']) {
      const b = box(key)
      if (
        !b ||
        b.width <= 0 ||
        b.x < 0 ||
        b.y < 0 ||
        b.x + b.width > width + 1 ||
        b.y + b.height > height + 1
      )
        throw Error(key + ' out of ' + width + ' x ' + height + ' ' + JSON.stringify(b))
    }
    expect(box('search-surface').x + box('search-surface').width).toBeLessThan(box('more').x)
    expect(box('player-left').x + box('player-left').width).toBeLessThan(box('prev').x)
    expect(box('next').x + box('next').width).toBeLessThan(box('player-right').x)
  }
  await resize(1000, 650, 230)
  await resize(999, 650, 80)
  await resize(700, 500, 80)
  await resize(600, 500, 80)
  await app.press('collapse')
  await resize(600, 500, 230)
  await app.press('编辑侧栏布局')
  await app.waitFor('order-editor')
  expect(box('order-editor').width).toBe(346)
  await app.keyboard.press('escape')
  await app.waitFor('order-editor', { state: 'gone' })
  await app.press('collapse')
  await resize(500, 500, 80)
  const page = box('workspace')
  await app.press('collapse')
  await app.waitFor('sidebar-dismiss')
  expect(box('sidebar').width).toBe(230)
  expect(box('sidebar-dismiss').width).toBe(270)
  expect(box('workspace')).toEqual(page)
  await app.press('编辑侧栏布局')
  await app.waitFor('order-editor')
  expect(box('order-editor').width).toBe(476)
  await app.keyboard.press('escape')
  await app.waitFor('order-editor', { state: 'gone' })
  await app.press('sidebar-dismiss')
  expect(box('sidebar').width).toBe(80)
  await app.press('search-anchor')
  await app.waitFor('search-popup')
  await app.type('search', '窗口缩放')
  await resize(1000, 650, 230)
  await resize(500, 500, 80)
  expect(app.value('search')).toBe('窗口缩放')
  expect(app.viewStyle('search-surface')?.backgroundColor).toBe('#00000012')
  expect(box('search-popup').width).toBeLessThan(500)
  await app.keyboard.press('escape')
  await app.press('more')
  await app.waitFor('titlebar-more')
  expect(box('titlebar-more').y + box('titlebar-more').height).toBeLessThan(500)
  await app.keyboard.press('escape')
  await app.press('播放栏设置')
  await app.waitFor('playerbar-more')
  expect(box('playerbar-more').y).toBeGreaterThan(0)
  expect(box('playerbar-more').y + box('playerbar-more').height).toBeLessThan(500)
  await app.keyboard.press('escape')
  await app.press('collapse')
  await app.press('nav-history')
  await app.waitFor('sidebar-dismiss', { state: 'gone' })
  expect(box('sidebar').width).toBe(80)
  await resize(1150, 750, 230)
  await app.press('collapse')
  await resize(500, 500, 80)
  await app.press('collapse')
  await resize(1150, 750, 80)
  expect(JSON.parse(snapshot(app)['shell']).rail).toBe(true)
})

test('侧栏分组显隐、双栏编辑和常用功能启动首页', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    initial: { shortcuts: '["explore","home"]' },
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
  await app.waitUntil(() => snapshot(app)['shortcuts'] === '["home","explore"]')
  await app.drag('row-推荐歌单', { y: -43 })
  await app.waitUntil(() => snapshot(app)['shortcuts'] === '["explore","home"]')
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
  expect(app.enabled('quality')).toBe(false)
  expect(app.count('quality-popup')).toBe(0)
  await app.drag('action-tasks', { x: -38 })
  await app.waitUntil(() => snapshot(app)['toolbar'] === '["tasks","recognize"]')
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
  await app.waitUntil(() => app.texts().includes('搜索「海阔天空」'))

  await app.press('主题中心')
  await app.press('theme-edit-echo')
  await app.press('theme-mode')
  await app.press('theme-mode-dark')
  await app.press('swatch-00936b')
  await app.waitUntil(() => JSON.parse(snapshot(app)['shell'] || '{}').accent === '#00936b')
  expect(JSON.parse(snapshot(app)['shell']).scheme).toBe('dark')
  await app.press('关闭')
  await app.press('音量')
  await app.drag('调整音量', { x: -42 })
  const volume = () => JSON.parse(snapshot(app)['playback'] || '{}').volume
  await app.waitUntil(() => volume() < 60)
  expect(volume()).toBeGreaterThan(0)
  await app.keyboard.press('escape')
  await app.waitFor('调整音量', { state: 'gone' })
  await app.press('音量')
  await app.waitFor('调整音量')
  expect(app.texts()).toContain(String(volume()))
  expect(app.texts()).toContain('%')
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
  await app.waitUntil(() => app.layout('sidebar')?.width === 80)
  expect(app.count('order-editor')).toBe(0)
  await app.press('speed')
  await app.waitFor('speed-popup')
  await app.press('音量')
  await app.waitFor('speed-popup', { state: 'gone' })
  expect(app.count('调整音量')).toBe(1)
  await app.keyboard.press('escape')
  await app.waitFor('调整音量', { state: 'gone' })
  await app.press('queue')
  await app.keyboard.press('mod+f')
  await app.type('搜索队列', '测试')
  expect(app.count('queue-drawer')).toBe(1)
  const side = app.layout('sidebar')!.width
  await app.press('queue-backdrop')
  expect(app.layout('sidebar')!.width).toBe(side)
  expect(app.count('queue-drawer')).toBe(0)
})

test('AB 循环可在曲尾设置 A，区间无效时停止循环', () => {
  const a = editPoint(emptyLoop, 'a', 20000, 20000)
  expect(a.a).toBe(19999)
  const both = editPoint(a, 'b', 21000, 20000)
  expect(validLoop(both)).toBe(true)
  expect(editPoint({ ...both, enabled: true }, 'b', 19999, 20000).enabled).toBe(false)
  expect(editPoint({ ...both, enabled: true }, 'a', null, 20000)).toEqual({ a: -1, b: 20000, enabled: false })
  expect(editPoint(a, 'a', -80, 20000).a).toBe(0)
})
test('历史推荐保留服务标识、过滤无效日期，追加只统计新歌', () => {
  expect(dailyDate('20261221')).toBe('2026-12-21')
  const days = ['20260229', '20261221', '20261222', '20261222', '20261223'].map((date, i) => ({
    date,
    history_name: i === 4 ? ' ' : 'key' + i,
  }))
  expect(historyDays(days, '2026-12-21')).toEqual([
    { date: '20261222', history_name: 'key2', iso: '2026-12-22' },
  ])
  const track = (id: number) => normalize({ id: String(id), title: '测试', album_id: '1', hash: 'test' + id })
  expect(additions([track(1).id], [track(2), track(1), track(2), track(3)]).map((t) => t.id)).toEqual([2, 3])
})
test('每日推荐日期选择可回到今天，收起后销毁', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    initial: { shortcuts: '["daily","home"]' },
  })
  await app.waitFor('daily-page')
  await app.press('daily-history')
  await app.waitFor('daily-dates')
  await app.press('今天')
  expect(app.count('daily-dates')).toBe(0)
  await app.press('nav-home')
  await app.waitFor('manage')
})
test('静音恢复、音量参考点、增益补偿保存和重置', async () => {
  const app = await open('./App.tsx', { width: 1150, height: 750 })
  await app.waitFor('manage')
  const config = () => JSON.parse(snapshot(app)['playback'] || '{}')
  await app.press('音量')
  await app.press('静音')
  await app.waitUntil(() => config().volume === 0)
  await app.press('取消静音')
  await app.waitUntil(() => config().volume === 60)
  await app.drag('调整音量', { x: 122 })
  await app.waitUntil(() => config().volume > 100)
  await app.press('调回 100%')
  await app.waitUntil(() => config().volume === 100)
  await app.press('音量与软件增益说明')
  expect(app.texts()).toContain('原始增益参考 100%')
  await app.keyboard.press('escape')
  await app.press('设置')
  await app.press('settings-playback')
  await app.drag('输出增益补偿', { x: 65 })
  await app.waitUntil(() => config().outputGain > 0)
  await app.press('关闭设置')
  await app.press('音量')
  expect(app.texts()).toContain('输出增益补偿 +' + config().outputGain.toFixed(1) + ' dB')
  await app.keyboard.press('escape')
  await app.press('设置')
  await app.press('settings-playback')
  await app.press('重置增益')
  await app.waitUntil(() => config().outputGain === 0)
})

test('批量抽屉按列表顺序加入队列，关闭后清除选择', async () => {
  const files = [1, 2, 3].map((i) =>
    normalize({ id: String(i), hash: '', title: '样例 ' + i, album_id: '1' }),
  )
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    initial: { favorites: JSON.stringify(files) },
  })
  await app.waitFor('manage')
  await app.press('nav-favorites')
  await app.press('批量')
  expect(app.enabled('batchAddTo')).toBe(false)
  await app.press('batch-all')
  await app.press('batch-1')
  expect(app.texts()).toContain('2/3')
  await app.press('batchAddTo')
  await app.waitFor('addToTarget-queue/default')
  await app.press('addToTarget-queue/default')
  await app.waitUntil(() => JSON.parse(snapshot(app)['queue']).length > 0)
  expect(JSON.parse(snapshot(app)['queue']).map((t: { id: number }) => t.id)).toEqual([1, 3])
  await app.wait(220)
  expect(app.texts()).toContain('2/3')
  await app.keyboard.press('escape')
  await app.press('批量')
  expect(app.texts()).toContain('0/3')
  await app.keyboard.press('escape')
  expect(app.count('batch-drawer')).toBe(0)
})

test('历史按版本跨来源合并，保留最新快照，数字文件 ID 和其他版本互不覆盖', () => {
  const first = normalize({ id: '1', song_id: '9007199254740993', title: '首版', album_id: '', hash: 'x' })
  const again = normalize(
    { id: '2', song_id: '9007199254740993', title: '更新', album_id: '', hash: 'y' },
    true,
  )
  const other = normalize({ id: '1', song_id: '9007199254740992', title: '新版', album_id: '', hash: 'x' })
  expect(historyKey(first)).toBe(historyKey(again))
  expect(historyKey(other) === historyKey(first)).toBe(false)
  const list = [first, other, { ...first, path: '/music/file.flac' }].map((track) => ({
    track,
    plays: 1,
    listenedMs: 0,
    playedAt: 0,
  }))
  list[0].listenedMs = 3000
  const now = new Date(2026, 11, 28, 8)
  const updated = recordPlay(list, again, now.getTime())
  expect(updated.length).toBe(3)
  expect(updated[0].track.title).toBe('更新')
  expect(updated[0].plays).toBe(2)
  const stats = historyStats(updated, now)
  expect(stats.listened).toBe(3000)
  expect(stats.total).toBe(4)
  expect(stats.percent).toBe(33)
  expect(stats.days[28].count).toBe(1)
  expect(stats.hours[8]).toBe(1)
  expect(elapsedTick(1000, 1500)).toBe(500)
  expect(elapsedTick(1000, 3500)).toBe(0)
})

test('历史吸顶、筛选、排序、本机统计与按版本移除', async () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    track: normalize({
      id: '1',
      song_id: String(i + 1),
      title: '版本' + (i + 1),
      album_id: '',
      album_title: i < 2 ? '测试专辑' : '其他',
      hash: String(i),
      duration_ms: (30 - i) * 1000,
    }),
    plays: i === 1 ? 3 : 1,
    listenedMs: 60000,
    playedAt: Date.now() - i * 10000,
  }))
  const app = await open('./App.tsx', {
    width: 1100,
    height: 650,
    platform: 'macos',
    initial: { history: JSON.stringify(rows) },
  })
  await app.waitFor('manage')
  await app.press('nav-history')
  await app.waitFor('song-row-0')
  expect(app.layout('library-cover')!.width).toBe(150)
  expect(app.layout('song-row-0')!.y - app.layout('library-heading')!.y).toBe(276)
  await app.hover('song-row-0')
  await app.waitFor('row-play-0')
  expect(app.layout('library-actions')!.x - app.layout('library-cover')!.x).toBe(170)
  await app.wheel('song-row-0', { y: 240 })
  await app.waitUntil(() => app.layout('library-cover')!.width === 32)
  expect(app.layout('library-actions')!.x).toBeGreaterThan(900)
  await app.press('批量')
  await app.waitFor('batch-drawer')
  await app.keyboard.press('escape')
  await app.press('本机')
  expect(app.texts()).toContain('32 次播放')
  expect(app.texts()).toContain('30 分钟')
  expect(app.texts().some((t) => t.includes('已经重逢 3 次'))).toBe(true)
  await app.press('最近')
  await app.type('library-filter', '测试专辑')
  await app.press('sort-4')
  await app.press('remove-record-0')
  await app.press('取消')
  expect(JSON.parse(snapshot(app)['history']).length).toBe(30)
  await app.press('批量')
  expect(app.texts()).toContain('0/2')
  await app.press('batch-0')
  await app.press('batch-remove')
  await app.press('确认移除')
  await app.waitUntil(() => JSON.parse(snapshot(app)['history']).length === 29)
  const saved = JSON.parse(snapshot(app)['history'])
  expect(saved[0].track.title).toBe('版本1')
  expect(saved[1].track.title).toBe('版本3')
})

test('封面交互默认关闭，弹层阻止收起，移动恢复底栏且不挤压歌词', async () => {
  const track = normalize({ id: '1', hash: '', title: '封面测试', album_id: '' })
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1440,
    height: 900,
    initial: {
      queue: JSON.stringify([track]),
      shell: JSON.stringify({
        scheme: 'dark',
        accent: '#0071e3',
        rail: true,
        folds: [],
      }),
    },
  })
  await app.waitFor('manage')
  await app.press('打开播放页')
  await app.hover('playback-cover')
  expect(app.viewStyle('cover-reflection')?.opacity).toBe(0)
  await app.press('歌词设置')
  await app.press('lyric-skin-settings-cover')
  expect(app.count('5 秒')).toBe(0)
  await app.press('cover-interaction')
  await app.press('idle-controls')
  expect(app.texts()).toContain('5 秒')
  await app.wait(5200)
  expect(app.viewStyle('playerbar')?.opacity).toBe(1)
  await app.keyboard.press('escape')
  await app.hover('playback-cover')
  await app.waitUntil(() => app.viewStyle('cover-reflection')?.opacity === 1)
  const rect = app.layout('playback-cover')
  await app.waitUntil(() => app.viewStyle('playerbar')?.opacity === 0, { timeout: 7000 })
  expect(app.layout('playback-cover')).toEqual(rect)
  await app.hover('歌词设置')
  await app.waitUntil(() => app.viewStyle('playerbar')?.opacity === 1)
  await app.waitUntil(() => app.viewStyle('playerbar')?.opacity === 0, { timeout: 7000 })
  await app.wheel('playback-cover', { y: 40 })
  await app.waitUntil(() => app.viewStyle('playerbar')?.opacity === 1)
  await app.press('收起播放页')
  await app.waitFor('manage')
  expect(JSON.parse(snapshot(app)['cover-style'])).toEqual({
    interactive: true,
    collapse: true,
    delay: 5,
  })
})

test('均衡器弹层按十段竖排，预设、连续调整和重开保持一致', async () => {
  const app = await open('./App.tsx', { width: 1150, height: 750, platform: 'macos' })
  await app.waitFor('manage')
  await app.press('effects')
  expect(app.layout('effect-popup')!.width).toBe(540)
  expect(app.layout('effect-popup')!.height).toBe(460)
  expect(app.layout('effect-sidebar')!.width).toBe(88)
  expect(app.texts()).toContain('特色音效')
  await app.press('effect-tab-1')
  expect(app.layout('band-31 均衡增益')!.height).toBeGreaterThan(140)
  expect(app.layout('16k 均衡增益')!.x - app.layout('31 均衡增益')!.x).toBeGreaterThan(370)
  const curve = () => JSON.parse(snapshot(app)['playback'] || '{}').gains
  await app.press('equalizerPreset-2')
  await app.press('equalizerPreset-1')
  await app.waitUntil(() => curve()?.[0] === 3)
  expect(curve()).toEqual([3, 3, 2.3, 0.7, -1.4, -4, -4, -3.2, -1.2, 3])
  await app.press('equalizerPreset-0')
  await app.drag('31 均衡增益', { y: -45 })
  await app.waitUntil(() => curve()?.[0] > 0 && curve()?.[1] === 0)
  const value = curve()[0]
  expect(app.accessibility('band-31 均衡增益')?.description).toBe(value.toFixed(1) + ' dB')
  await app.keyboard.press('escape')
  await app.waitFor('effect-popup', { state: 'gone' })
  await app.press('effects')
  await app.press('effect-tab-1')
  expect(app.accessibility('band-31 均衡增益')?.description).toBe(value.toFixed(1) + ' dB')
  await app.press('equalizerPreset-0')
  await app.waitUntil(() => curve()?.[0] === 0)
  await app.keyboard.press('escape')
  await app.waitFor('effect-popup', { state: 'gone' })
})

test('详情主图按需预览，键盘缩放、拖动边界和关闭重开', async () => {
  const app = await open('./tests/DetailFixture.tsx', { width: 1100, height: 650, platform: 'macos' })
  expect(app.count('image-preview')).toBe(0)
  await app.hover('cover-preview-button')
  await app.press('cover-preview-button')
  await app.waitFor('preview-image')
  expect(app.layout('image-preview')!.width).toBe(860)
  const stage = app.layout('preview-stage')!
  const initial = app.layout('preview-image')!
  await app.keyboard.press('=')
  await app.waitUntil(() => app.texts().includes('120%'))
  expect(app.layout('preview-image')!.width).toBeGreaterThan(initial.width)
  await app.drag('preview-stage', { y: 150 })
  expect(Math.abs(app.layout('preview-image')!.y - stage.y)).toBeLessThan(1)
  await app.keyboard.press('0')
  expect(app.texts()).toContain('100%')
  await app.press('放大')
  await app.keyboard.press('escape')
  expect(app.count('image-preview')).toBe(0)
  await app.press('cover-preview-button')
  expect(app.texts()).toContain('100%')
  await app.failImages('https://example.invalid/1600/cover.png')
  expect(app.count('preview-image')).toBe(1)
  await app.failImages('https://example.invalid/480/cover.png')
  await app.waitUntil(() => app.texts().includes('图片加载失败'))
  await app.press('关闭')
  expect(app.count('preview-image')).toBe(0)
})

test('队列插队和候播保持当前对象，随机播放尊重优先级', () => {
  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map((n) =>
    normalize({ id: String(n), hash: 'A' + n, title: '曲目' + n, album_id: '0' }),
  )
  let q = schedule([a, b, c], 2, [], d, false)
  q = schedule(q.list, q.index, q.priorities, e, false)
  q = schedule(q.list, q.index, q.priorities, a, true)
  expect(q.list.map((t) => t.id)).toEqual([2, 3, 1, 4, 5])
  expect(q.priorities).toEqual([a.key, d.key, e.key])
  expect(q.list[q.index]).toBe(c)
  expect(schedule(q.list, q.index, q.priorities, { ...c, key: 'other', hash: 'a3' }, true)).toEqual(q)
  expect(queueStep(q.list, q.index, q.priorities, 2, 1, true)).toBe(2)
  expect(queueStep(q.list, q.index, q.priorities, 1, 1, true)).toBe(1)
  expect(queueStep(q.list, q.index, q.priorities, 0, -1, false)).toBe(0)
  expect(schedule([], -1, [], a, false).index).toBe(0)
})

test('右键菜单保留播放进度，跨列表进入详情、复制信息和移除', async () => {
  const tracks = [1, 2, 3, 4].map((n) =>
    normalize({
      id: String(n),
      title: '曲目' + n,
      hash: '',
      artists: [{ name: '作者' }],
      album_id: '1',
      duration_ms: 120000,
    }),
  )
  const app = await open('./App.tsx', {
    width: 1100,
    height: 650,
    platform: 'macos',
    modules: {
      'noxus-native': {
        'Music.songComments': () => ({
          total: 40,
          more: false,
          comments: Array.from({ length: 40 }, (_, id) => ({
            id: String(id), content: '测试评论' + id, author: '听众', likes: 0, replies: 0,
            avatar: '', images: [], createdAt: '今天', location: '',
          })),
        }),
      },
    },
    initial: {
      favorites: JSON.stringify(tracks),
      history: JSON.stringify(tracks.map((track) => ({ track, plays: 1, listenedMs: 0, playedAt: 0 }))),
      queue: JSON.stringify(tracks.slice(0, 3)),
      position: JSON.stringify({ index: 1, time: 42 }),
    },
  })
  await app.waitFor('manage')
  await app.press('nav-favorites')
  await app.rightClick('song-row-3')
  await app.chooseMenuItem('排队候播')
  await app.rightClick('song-row-0')
  await app.chooseMenuItem('下一首播放')
  await app.waitUntil(() => JSON.parse(snapshot(app)['position']).index === 0)
  expect(JSON.parse(snapshot(app)['position']).time).toBe(42)
  expect(JSON.parse(snapshot(app)['queue']).map((t: { id: number }) => t.id)).toEqual([2, 1, 4, 3])
  await app.press('queue')
  await app.rightClick('id:song-item-song:4')
  await app.chooseMenuItem('复制信息')
  expect(app.clipboard()).toBe('曲目4 - 作者')
  await app.rightClick('id:song-item-song:4')
  await app.chooseMenuItem('从播放队列移除')
  await app.waitUntil(() => JSON.parse(snapshot(app)['priorities']).length === 1)
  expect(JSON.parse(snapshot(app)['priorities'])).toEqual([tracks[0].key])
  await app.keyboard.press('escape')
  await app.rightClick('song-row-1')
  await app.chooseMenuItem('歌曲详情')
  await app.waitFor('song-detail')
  expect(app.texts()).toContain('查看评论')
  await app.press('复制信息')
  expect(app.clipboard()).toBe('曲目2 - 作者')
  const checkType = () => {
    const tag = app.layout('song-type')!, page = app.layout('song-detail')!
    expect(tag.x + tag.width).toBe(page.x + page.width - 24)
  }
  await app.waitFor('SONG')
  checkType()
  await app.press('查看评论')
  await app.waitFor('COMMENT')
  await app.waitFor('测试评论0')
  checkType()
  await app.setViewport(500, 600)
  await app.waitUntil(() => app.layout('song-detail')!.width < 530)
  checkType()
  const buttons = app.layout('song-actions')!
  expect(buttons.x).toBe(app.layout('song-detail')!.x + 24)
  await app.wheel('comment-list', { y: 300 })
  await app.waitUntil(() => app.layout('song-sticky')!.height === 56)
  await app.press('后退')
  await app.waitFor('SONG')
  await app.setViewport(1100, 650)
  await app.press('后退')
  await app.press('nav-history')
  await app.waitFor('song-row-0')
  await app.rightClick('song-row-0')
  await app.chooseMenuItem('从播放历史中移除')
  await app.waitFor('history-confirm')
  await app.press('取消')
  expect(JSON.parse(snapshot(app)['history']).length).toBe(4)
})

test('跨页批量保留排序，失败重试后合并重叠页并完整入队', async () => {
  const app = await open('./tests/CatalogFixture.tsx', { width: 1100, height: 780 })
  await app.press('sort-4')
  await app.press('批量')
  await app.waitFor('重试')
  expect(app.count('batch-drawer')).toBe(0)
  expect(app.texts()).toContain('曲目2')
  await app.press('重试')
  await app.waitFor('song-row-3')
  await app.press('批量')
  await app.waitFor('取消加载')
  await app.press('返回第三页')
  await app.waitFor('batch-drawer')
  expect(app.texts()).toContain('0/6')
  await app.press('batch-all')
  await app.press('batchAddTo')
  await app.waitFor('addToTarget-queue/default')
  await app.press('addToTarget-queue/default')
  await app.waitUntil(() => JSON.parse(snapshot(app)['queue']).length > 0)
  expect(JSON.parse(snapshot(app)['queue']).map((t: { id: number }) => t.id)).toEqual([6, 5, 4, 3, 2, 1])
})
test('跨页请求可取消，切换来源后忽略迟到结果', async () => {
  const app = await open('./tests/CatalogFixture.tsx', { width: 1100, height: 780 })
  await app.press('load-more')
  await app.waitFor('重试')
  await app.press('批量')
  await app.waitFor('取消加载')
  expect(app.layout('more-spinner')!.width).toBe(18)
  await app.press('取消加载')
  expect(app.count('more-spinner')).toBe(0)
  await app.press('返回第三页')
  expect(app.count('batch-drawer')).toBe(0)
  expect(app.texts()).toContain('已加载 4 / 6')
  await app.press('批量')
  await app.waitFor('取消加载')
  await app.press('切换专辑')
  await app.press('返回第三页')
  expect(app.texts()).toContain('曲目7')
  expect(app.count('batch-drawer')).toBe(0)
  expect(app.count('song-row-1')).toBe(0)
})

test('首页分组按卡片步进，预览使用分组曲目，更多指向当前分组', async () => {
  const app = await open('./tests/HomeFixture.tsx', { width: 920, height: 760, platform: 'macos' })
  await app.waitFor('group-0')
  expect(app.layout('carousel-3103')!.height).toBe(240)
  const first = app.layout('group-0')!,
    second = app.layout('group-1')!
  expect(first.width).toBe(414)
  expect(second.x - first.x - first.width).toBe(12)
  expect(app.count('next-3103')).toBe(0)
  await app.hover('group-1')
  await app.waitFor('next-3103')
  await app.press('next-3103')
  await app.waitUntil(() => Math.abs(app.layout('group-1')!.x - first.x) < 1)
  await app.hover('group-1')
  await app.waitFor('prev-3103')
  await app.rightClick('group-1-track-0')
  await app.chooseMenuItem('复制信息')
  expect(app.clipboard()).toBe('样例3 - 歌手')
  await app.press('group-more-1')
  expect(app.texts()).toContain('分组1')
  await app.hover('group-1')
  await app.press('prev-3103')
  await app.waitUntil(() => Math.abs(app.layout('group-0')!.x - first.x) < 1)
  await app.dragAndHold('slides-3103', { x: -300 })
  await app.waitUntil(() => app.layout('group-1')!.x < second.x - 200)
  expect(app.layout('group-1')!.x).toBeGreaterThan(first.x + 50)
  await app.drop()
  await app.waitUntil(() => Math.abs(app.layout('group-1')!.x - first.x) < 1)
  await app.setViewport(690, 760)
  await app.waitUntil(
    () => app.layout('group-1')?.width === 610 && Math.abs(app.layout('group-1')!.x - first.x) < 1,
  )
  await app.drag('slides-3103', { x: 290 })
  await app.waitUntil(() => Math.abs(app.layout('group-0')!.x - first.x) < 1)
})
test('首页风格多选持续打开，窄屏改为单列，VIP 和小众卡片保留独立布局', async () => {
  const app = await open('./tests/HomeFixture.tsx', { width: 920, height: 1770, platform: 'macos' })
  await app.waitFor('style-filters')
  await app.waitFor('carousel-3006')
  await app.waitFor('carousel-3004')
  expect(app.layout('carousel-3006')!.height).toBe(322)
  expect(app.layout('carousel-3004')!.height).toBe(240)
  expect(app.texts()).toContain('听众0 推荐')
  expect(app.texts()).toContain('筛选：轻音乐')
  await app.press('style-filters')
  await app.press('style-tag-b')
  await app.waitFor('偏好a-b样例0')
  expect(app.count('style-options')).toBe(1)
  await app.press('style-tag-a')
  await app.waitFor('偏好b样例0')
  await app.keyboard.press('escape')
  expect(app.count('style-options')).toBe(0)
  expect(app.texts()).toContain('筛选：爵士')
  const height = app.layout('card-style')!.height
  await app.setViewport(690, 1770)
  await app.waitUntil(() => app.layout('card-style')!.height === height + 3 * 84)
  expect(app.layout('group-0')!.width).toBe(610)
})
test('封面和圆形头像的透明角不打开预览', async () => {
  const app = await open('./tests/DetailFixture.tsx', { width: 1100, height: 650, platform: 'macos' })
  const press = (n: number) => app.press('cover-preview-button', { position: { x: n, y: n } })
  await press(1)
  expect(app.count('image-preview')).toBe(0)
  await press(15)
  await app.waitFor('image-preview')
  await app.keyboard.press('escape')
  await app.press('switch-round')
  await press(15)
  expect(app.count('image-preview')).toBe(0)
  await press(75)
  expect(app.count('image-preview')).toBe(1)
})

test('评论保留版本 ID，切换排序后重载，重试和翻页不重复', async () => {
  const app = await open('./tests/CommentFixture.tsx', { width: 780, height: 640, platform: 'macos' })
  await app.waitFor('all1')
  await app.press('load-more')
  await app.waitFor('all3')
  expect(app.texts().filter((text) => text === 'all2').length).toBe(1)
  await app.press('最热')
  await app.waitFor('liked1')
  expect(app.count('all3')).toBe(0)
  await app.press('最新')
  await app.waitFor('重试')
  await app.press('重试')
  await app.waitFor('newest1')
  expect(app.count('liked1')).toBe(0)
})
test('跨页搜索回车查找尚未加载的歌曲，批量仅含命中结果', async () => {
  const app = await open('./tests/CatalogFixture.tsx', { width: 1100, height: 780 })
  await app.type('library-filter', '曲目6')
  expect(app.texts()).toContain('没有匹配的歌曲')
  await app.submit('library-filter')
  await app.waitFor('重试')
  await app.submit('library-filter')
  await app.waitFor('取消加载')
  await app.press('返回第三页')
  await app.waitFor('曲目6')
  await app.press('批量')
  expect(app.texts()).toContain('0/1')
})

test('搜索发现热榜、历史删除与清空以及默认推荐词', async () => {
  const app = await open('./tests/SearchFixture.tsx', { width: 1100, height: 650, platform: 'macos' })
  const field = app.layout('search-surface')!
  expect(field.width).toBe(220)
  expect(field.height).toBe(30)
  expect(app.layout('search-icon')!.width).toBe(15)
  expect(app.layout('search')!.x - field.x).toBe(30)
  await app.press('search-anchor')
  await app.waitFor('热门榜单')
  await app.waitUntil(() => app.viewStyle('search-surface')?.backgroundColor === '#00000012')
  expect(app.layout('search-surface')).toEqual(field)
  expect(app.viewStyle('search')!.boxShadow?.length ?? 0).toBe(0)
  await app.press('forget-0')
  expect(app.texts()).toContain('更早搜索')
  expect(app.texts().includes('上次搜索')).toBe(false)
  await app.press('清空搜索历史')
  await app.waitUntil(() => snapshot(app)['searches'] === '[]')
  await app.press('热门一')
  await app.waitFor('搜索「热门一」')
  expect(app.count('search-popup')).toBe(0)
  await app.press('返回')
  expect(app.value('search')).toBe('')
  await app.press('search-anchor')
  await app.waitFor('推荐词')
  await app.submit('search')
  await app.waitFor('搜索「默认词」')
  await app.waitUntil(() => snapshot(app)['searches'] === '["默认词","热门一"]')
})
test('搜索联想防抖、轮选提交、分类、结果筛选和回退', async () => {
  const app = await open('./tests/SearchFixture.tsx', { width: 1100, height: 650, platform: 'macos' })
  await app.type('search', 'A')
  await app.wait(360)
  await app.type('search', 'B')
  expect(app.count('suggestion-0')).toBe(0)
  await app.waitFor('suggestion-0')
  await app.wait(100)
  expect(app.layout('search-popup')!.width).toBe(440)
  await app.keyboard.press('up')
  await app.submit('search')
  await app.waitFor('搜索「AB建议3」')

  expect(app.count('search-popup')).toBe(0)
  await app.waitFor('song-row-2')
  await app.type('result-filter', '作者2')
  expect(app.count('song-row-1')).toBe(0)
  await app.rightClick('song-row-0')
  await app.chooseMenuItem('复制信息')
  expect(app.clipboard()).toBe('原始2 - 作者2')
  await app.press('有声')
  await app.waitFor('有声结果')
  await app.press('单曲')
  await app.waitFor('song-row-2')
  await app.press('search-anchor')
  await app.waitFor('search-popup')
  await app.keyboard.press('escape')
  expect(app.count('search-popup')).toBe(0)
})

test('搜索高亮按 UTF-16 合并字段，忽略越界片段', () => {
  const result = joinFields(
    [
      { text: '🎵曲名', highlights: [{ start: 2, length: 1 }] },
      { text: '现场', highlights: [{ start: 0, length: 2 }] },
    ],
    ' / ',
  )
  expect(
    fragments(result.text, [...result.highlights, { start: 99, length: 1 }])
      .filter((f) => f.hit)
      .map((f) => f.text),
  ).toEqual(['曲', '现场'])
})

function tracksForQueue(n: number) {
  return Array.from({ length: n }, (_, i) =>
    normalize({
      id: String(i + 1),
      title: '队列歌曲' + (i + 1),
      artists: [{ name: '歌手' + (i + 1) }],
      hash: '',
      album_id: '1',
      duration_ms: 120000,
    }),
  )
}
function saved(key: string, created: number): SavedQueue {
  const items = tracksForQueue(3)
  return {
    source: { key, created, title: key === 'search/猫' ? '猫' : key },
    items,
    index: 1,
    priorities: [items[2].key],
  }
}
test('多来源队列独立保存使用和创建顺序，清理失效来源和候播', () => {
  const c = saved('favorites', 1),
    a = saved('album/1', 2),
    b = saved('history', 3),
    d = saved('default', 0)
  const result = activate(c, [a, b, d], sourceFor({ key: 'search', title: '猫' }))
  expect(result.active.key).toBe('search/猫')
  expect(result.history.map((q) => q.source.key)).toEqual(['favorites', 'history', 'default'])
  expect(activate(saved('fm', 5), [b, c, d], a.source).history.length).toBe(3)
  expect(orderedQueues(c, [a, saved('queue:manual', 4), b])[1].source.key).toBe('queue:manual')
  const restored = restoreBook({
    active: c.source,
    history: [c, { ...a, index: 6, priorities: ['gone'] }, a],
  })
  expect(restored.history.length).toBe(1)
  expect(restored.history[0].index).toBe(0)
  expect(restored.history[0].priorities).toEqual([])
  expect(editQueue(c, 1, 2).index).toBe(2)
  expect(editQueue(c, 1).priorities).toEqual([])
})
async function openQueue(n = 5) {
  const tracks = tracksForQueue(n)
  const app = await open('./App.tsx', {
    width: 1100,
    height: 710,
    platform: 'macos',
    initial: {
      queue: JSON.stringify(tracks),
      position: JSON.stringify({ index: 1, time: 42 }),
      priorities: JSON.stringify([tracks[2].key]),
      queueCatalog: JSON.stringify({
        active: saved('favorites', 1).source,
        history: [saved('search/猫', 2)],
      }),
    },
  })
  await app.waitFor('manage')
  await app.press('queue')
  await app.waitFor('queue-drag-0')
  return app
}
test('队列拖动显示落点，保持进度、当前歌曲及候播顺序', async () => {
  const app = await openQueue()
  const ids = () => JSON.parse(snapshot(app)['queue']).map((t: { id: number }) => t.id)
  expect(app.layout('queue-drag-0')!.height).toBe(56)
  await app.dragAndHold('queue-drag-0', { y: 112 })
  await app.waitFor('queue-slot-2')
  expect(app.count('queue-floating')).toBe(1)
  expect(ids()).toEqual([1, 2, 3, 4, 5])
  await app.drop()
  await app.waitUntil(() => ids()[0] === 2)
  await app.waitUntil(() => JSON.parse(snapshot(app)['position']).index === 0)
  expect(ids()).toEqual([2, 3, 1, 4, 5])
  expect(JSON.parse(snapshot(app)['position']).time).toBe(42)
  expect(JSON.parse(snapshot(app)['priorities'])).toEqual(['song:3'])
  // The edit reaches SQLite before the visible rows rebind to the new generation.
  await app.waitUntil(() => (app.layout('队列歌曲1')?.y ?? 0) > (app.layout('队列歌曲3')?.y ?? Infinity))
  await app.dragAndHold('queue-drag-0', { y: 112 })
  await app.waitFor('queue-slot-2')
  await app.drop()
  await app.waitUntil(() => JSON.parse(snapshot(app)['position']).index === 2)
  expect(ids()).toEqual([3, 1, 2, 4, 5])
  expect(app.count('queue-floating')).toBe(0)
})
test('队列预览、筛选移除和删除历史不会修改当前播放', async () => {
  const app = await openQueue()
  const book = () => JSON.parse(snapshot(app)['queueCatalog'])
  const before = snapshot(app)['queue']
  await app.keyboard.press('right')
  await app.waitFor('搜索结果')
  expect(app.texts()).toContain('猫')
  expect(app.enabled('下一队列')).toBe(false)
  await app.press('上一队列')
  await app.waitFor('当前')
  await app.press('下一队列')
  await app.waitFor('继续播放')
  await app.keyboard.press('mod+f')
  await app.type('搜索队列', '歌手3')
  await app.hover('queue-drag-0')
  expect(app.count('queue-remove-0')).toBe(0)
  await app.rightClick('id:song-item-song:3')
  await app.chooseMenuItem('从播放队列移除')
  await app.waitUntil(() => book().history[0].items.length === 2)
  expect(book().history[0].priorities).toEqual([])
  expect(app.texts()).toContain('没有匹配的歌曲')
  await app.press('定位当前歌曲')
  await app.waitFor('queue-drag-1')
  await app.press('删除历史队列')
  await app.waitUntil(() => book().history.length === 0)
  expect(snapshot(app)['queue']).toBe(before)
  expect(JSON.parse(snapshot(app)['position'])).toEqual({ index: 1, time: 42 })
  expect(app.count('下一队列')).toBe(0)
  await app.press('清空当前队列')
  await app.waitUntil(() => snapshot(app)['queue'] === '[]')
  expect(app.texts()).toContain('当前暂无队列')
})
test('长队列拖至底边自动滚动，浮层与列表分离，关闭时撤销未落位移动', async () => {
  const app = await openQueue(200)
  const list = app.layout('queue-list')!,
    row = app.layout('queue-drag-0')!
  const distance = list.y + list.height - row.y - row.height / 2 - 6
  const first = () => JSON.parse(snapshot(app)['queue']).findIndex((t: { id: number }) => t.id === 1)
  await app.dragAndHold('queue-drag-0', { y: distance })
  await app.wait(1000)
  expect(app.count('queue-floating')).toBe(1)
  expect(first()).toBe(0)
  await app.drop()
  await app.waitUntil(() => first() > Math.round(distance / 56))
  await app.press('回到顶部')
  await app.wait(480)
  await app.waitFor('queue-drag-0')
  const before = snapshot(app)['queue']
  await app.dragAndHold('queue-drag-0', { y: 112 })
  await app.waitFor('queue-slot-2')
  await app.keyboard.press('escape')
  await app.drop()
  await app.wait(260)
  expect(app.count('queue-drawer')).toBe(0)
  expect(snapshot(app)['queue']).toBe(before)
})

test('随机播放轮内不重抽，优先候播、追加入队和上一首按实际播放顺序', () => {
  const tracks = tracksForQueue(8)
  const deck = shuffleCycle()
  const step = (index: number, dir = 1, priorities: string[] = []) =>
    queueStep(tracks, index, priorities, 2, dir, false, deck)
  const order = [0, step(0, 1, [tracks[5].key])]
  expect(order[1]).toBe(5)
  tracks.push(tracksForQueue(9)[8])
  while (order.length < tracks.length) order.push(step(order[order.length - 1]))
  expect(new Set(order).size).toBe(tracks.length)
  expect(step(order[8], -1)).toBe(order[7])
  expect(step(order[7], -1)).toBe(order[6])
  expect(queueStep(tracks, 8, [], 3, 1, false)).toBe(-1)
})
test('搜索记录展开和上限、分类回退及连续换词', async () => {
  const app = await open('./tests/SearchFixture.tsx', { width: 1100, height: 650, platform: 'macos' })
  await app.press('填充历史')
  await app.press('search-anchor')
  await app.waitFor('expand-history')
  await app.press('expand-history')
  await app.waitFor('收起搜索历史')
  await app.press('recent-1')
  await app.waitFor('搜索「历史关键词编号1」')
  await app.press('专辑')
  await app.waitFor('专辑结果')
  await app.press('专辑结果')
  await app.press('返回')
  await app.waitFor('专辑结果')
  await app.type('search', '新')
  await app.submit('search')
  await app.waitFor('搜索「历史关键词编号1新」')
  await app.waitFor('song-row-1')
  const terms = () => JSON.parse(snapshot(app)['searches'] || '[]')
  await app.waitUntil(() => terms()[0] === '历史关键词编号1新')
  expect(terms().length).toBe(20)
  expect(terms()[1]).toBe('历史关键词编号1')
  expect(terms().includes('历史关键词编号19')).toBe(false)
})
test('长队列重开自动定位当前曲，添加到我最喜爱不重复', async () => {
  const queue = tracksForQueue(130)
  const writes: number[][] = []
  const app = await open('./App.tsx', {
    width: 1100,
    height: 650,
    platform: 'macos',
    modules: {
      'noxus-native': {
        'Session.restore': () => ({ id: '9', nickname: '测试', avatar_url: '' }),
        'Session.renew': () => ({ id: '9', nickname: '测试', avatar_url: '' }),
        'Session.panel': () => ({}),
        'Music.detailLibrary': () => ({
          owner: '9',
          total_revision: '1',
          items: [
            { kind: 'owned', creator_id: '9', source_code: 1, cloud_list_id: '76', title: '我最喜爱', default_kind: 2 },
          ],
        }),
        'Music.playlistAction': (_: string, { slots }: { slots: number[] }) => {
          writes.push(slots)
          return { failed: writes.length === 1 ? [91] : [] }
        },
      },
    },
    initial: {
      queue: JSON.stringify(queue),
      position: JSON.stringify({ index: 91, time: 18 }),
      favorites: JSON.stringify(queue.slice(0, 2)),
    },
  })
  await app.waitFor('manage')
  await app.press('queue')
  await app.waitFor('queue-play-91')
  const viewport = app.layout('queue-list')!,
    row = app.layout('queue-play-91')!
  expect(row.y).toBeGreaterThan(viewport.y)
  expect(row.y + row.height).toBeLessThan(viewport.y + viewport.height)
  expect(app.layout('queue-locate')!.width).toBe(28)
  await app.wheel('queue-list', { y: 56 })
  await app.waitUntil(() => Math.abs(app.layout('queue-play-91')!.y - row.y + 56) < 1)
  await app.press('queue-locate')
  await app.wait(260)
  expect(Math.abs(app.layout('queue-play-91')!.y - row.y + 56)).toBeLessThan(1)
  await app.wheel('queue-list', { y: 260 })
  await app.press('queue-locate')
  await app.waitFor('queue-play-91')
  await app.waitUntil(() => Math.abs(app.layout('queue-play-91')!.y - row.y) < 1)
  await app.press('queue-add-to')
  await app.waitFor('addToTarget-playlist/76')
  await app.press('addToTarget-playlist/76')
  await app.waitFor('添加完成，1 首添加失败')
  const liked = () => JSON.parse(snapshot(app)['favorites']) as { key: string }[]
  expect(liked().length).toBe(129)
  expect(liked().some((row) => row.key === queue[91].key)).toBe(false)
  await app.press('addToTarget-playlist/76')
  await app.waitUntil(() => liked().length === 130)
  expect(writes[1]).toEqual([91])
  await app.wait(220)
  await app.press('回到顶部')
  await app.waitFor('queue-drag-0')
  await app.keyboard.press('escape')
  await app.press('queue')
  await app.waitFor('queue-play-91')
})

test('共享吸顶和滚动条在页头滚轮、拖动、队列和切换标签后保持边距', async () => {
  const app = await open('./tests/SearchFixture.tsx', { width: 1100, height: 650, platform: 'macos' })
  await app.type('search', '长列表')
  await app.submit('search')
  await app.waitFor('song-row-0')
  const root = app.layout('song-table')!,
    header = () => app.layout('search-heading')!
  const bar = () => app.layout('search-scrollbar')!
  expect(header().height).toBe(64)
  expect(app.layout('song-row-0')!.y - root.y).toBe(164)
  expect(app.layout('search-tabs-indicator')!.width).toBe(16)
  expect(app.layout('result-filter')!.height).toBe(36)
  expect(bar().width).toBe(12)
  expect(bar().x + bar().width).toBe(root.x + root.width)
  await app.wheel('search-heading', { y: 164 })
  await app.waitUntil(() => header().height === 56)
  expect(app.layout('search-toolbar')!.y).toBe(root.y + 56)
  await app.hover('search-scrollbar')
  await app.wait(260)
  await app.drag('search-scrollbar', { y: 96 })
  await app.waitUntil(() => !app.count('song-row-0'))
  await app.waitFor('search-top')
  expect(app.layout('search-top')!.x + 36).toBe(root.x + root.width - 12)
  await app.press('search-top')
  await app.waitUntil(() => header().height === 64)
  await app.waitFor('song-row-0')
  await app.press('专辑')
  await app.waitFor('result-card-0')
  await app.waitFor('艺人 • 2026-01-01')
  const card = app.layout('result-card-0')!
  expect(Math.abs(card.width - 194.4)).toBeLessThan(0.51)
  await app.press('result-card-0', { position: { x: 1, y: 5 } })
  expect(app.count('result-card-0')).toBe(1)
  await app.press('歌单')
  await app.waitFor('创建者 • 21 首歌曲')
  await app.press('有声')
  await app.waitFor('艺人 • 21 集')
  await app.press('MV')
  await app.waitFor('02:03')
  expect(Math.abs(app.layout('result-card-0-cover')!.height - 248 / 1.78)).toBeLessThan(1)
  await app.press('歌手')
  await app.waitFor('歌手结果')
  await app.waitFor('21 歌曲 • 3 专辑')
  expect(Math.abs(app.layout('result-card-0-cover')!.width - card.width * 0.82)).toBeLessThan(1)
  await app.press('result-card-0', { position: { x: 36, y: 38 } })
  expect(app.count('result-card-0')).toBe(1)
  await app.press('result-card-0', { position: { x: 25, y: 226 } })
  await app.waitFor('首页')
})
test('队列双行头部、列表边距、悬停动作与弹层滚动条', async () => {
  const app = await openQueue(90)
  const bounds = app.layout('queue-drawer')!,
    list = app.layout('queue-list')!
  expect(app.layout('queue-header')!.height).toBe(78)
  expect(list.y - bounds.y).toBe(78)
  expect(list.width).toBe(360)
  expect(app.layout('queue-indicator')!.width).toBe(189)
  expect(app.layout('queue-actions')!.width).toBe(124)
  const bar = app.layout('queue-scrollbar')!
  expect(bar.width).toBe(12)
  expect(bar.x + bar.width).toBe(bounds.x + bounds.width)
  expect(app.count('queue-remove-0')).toBe(0)
  await app.hover('queue-drag-0')
  await app.waitFor('queue-remove-0')
  await app.hover('queue-scrollbar')
  await app.wait(250)
  await app.drag('queue-scrollbar', { y: 96 })
  await app.waitUntil(() => !app.count('queue-drag-0'))
  await app.press('下一队列')
  await app.waitFor('queue-resume')
  expect(app.layout('queue-list')!.y - bounds.y).toBe(128)
  await app.hover('queue-drag-0')
  expect(app.count('queue-remove-0')).toBe(0)
})

test('发现卡片三组轮播、推荐切换、分类歌单和专辑详情入口', async () => {
  const app = await open('./tests/ExploreFixture.tsx', { width: 920, height: 750, platform: 'macos' })
  await app.waitFor('recommended-0-card-0')
  const first = app.layout('recommended-0-card-0')!
  expect(app.layout('collection-recommended-0')!.y - app.layout('playlist-square')!.y).toBe(105)
  expect(app.layout('playlist-type')!.width).toBe(108)
  expect(app.layout('playlist-type')!.height).toBe(36)
  expect(first.width).toBe(195)
  expect(first.height).toBe(265)
  expect(first.x).toBe(40)
  expect(app.layout('recommended-0-card-1')!.x - first.x).toBe(215)
  expect(app.layout('collection-editors')!.y - app.layout('collection-recommended-0')!.y).toBe(381)
  await app.hover('recommended-0-card-0')
  await app.waitFor('next-recommended-0')
  await app.press('next-recommended-0')
  await app.waitUntil(() => Math.abs(app.layout('recommended-0-card-1')!.x - first.x) < 1)
  await app.press('playlist-type')
  await app.press('playlist-type-11292')
  await app.waitFor('分类11292歌单0')
  await app.waitUntil(() => Math.abs(app.layout('recommended-11292-card-0')!.x - first.x) < 1)
  await app.press('playlist-type')
  await app.press('playlist-type-0')
  await app.waitFor('分类0歌单1')
  await app.waitUntil(() => Math.abs(app.layout('recommended-0-card-1')!.x - first.x) < 1)
  await app.setViewport(780, 750)
  await app.waitUntil(() => app.layout('recommended-0-card-1')!.width === 220)
  await app.waitUntil(() => Math.abs(app.layout('recommended-0-card-1')!.x - first.x) < 1)
  await app.setViewport(920, 750)
  await app.press('playlist-type')
  await app.press('playlist-type-11292')
  await app.waitFor('分类11292歌单0')
  await app.press('open-categories')
  await app.waitFor('分类42歌单0')
  const top = app.layout('directory-grid')!.y
  expect(Math.abs(app.layout('directory-heading')!.y - top - 20)).toBeLessThan(1.1)
  expect(Math.abs(app.layout('playlist-category')!.y - top - 71)).toBeLessThan(1.1)
  expect(app.layout('playlist-category')!.x + app.layout('playlist-category')!.width).toBe(896)
  expect(app.layout('directory-card-0')!.y - top).toBe(128)
  await app.press('playlist-category')
  expect(app.layout('playlist-category-picker')!.width).toBe(500)
  await app.press('playlist-category-groups-1')
  await app.press('playlist-category-88')
  await app.waitFor('分类88歌单0')
  await app.press('playlist-category')
  await app.waitFor('playlist-category-89')
  await app.press('playlist-category-groups-0')
  await app.press('playlist-category-69')
  await app.waitFor('分类69歌单0')
  await app.press('directory-card-0')
  await app.waitFor('special/分类69歌单-0')
  await app.press('返回')
  await app.waitFor('directory-grid')
  await app.waitFor('分类69歌单0')
  await app.press('返回')
  await app.waitFor('playlist-square')
  await app.waitFor('分类11292歌单0')
  await app.wheel('playlist-square', { y: 635 })
  await app.wait(350)
  await app.hover('albums-all-card-0')
  await app.press('next-albums-all')
  await app.waitUntil(() => Math.abs(app.layout('albums-all-card-1')!.x - first.x) < 1)
  await app.press('album-region')
  await app.press('album-region-eur')
  await app.waitFor('欧美唱片0')
  await app.waitUntil(() => Math.abs(app.layout('albums-eur-card-0')!.x - first.x) < 1)
  await app.press('album-region')
  await app.press('album-region-all')
  await app.waitUntil(() => Math.abs(app.layout('albums-all-card-1')!.x - first.x) < 1)
  await app.press('album-region')
  await app.press('album-region-eur')
  await app.waitFor('欧美唱片0')
  const albumY = app.layout('albums-eur-card-0')!.y
  await app.press('albums-eur-card-0')
  await app.waitFor('album/欧美唱片-0')
  await app.press('返回')
  await app.waitFor('albums-eur-card-0')
  await app.waitUntil(() => Math.abs(app.layout('albums-eur-card-0')!.y - albumY) < 2)
})
test('发现卡片歌手目录圆形头像、筛选、字母切换和滚动', async () => {
  const app = await open('./tests/ExploreFixture.tsx', { width: 920, height: 650, platform: 'macos' })
  await app.press('歌手目录')
  await app.waitFor('热门歌手000-0')
  const first = app.layout('directory-card-0')!,
    image = app.layout('directory-card-0-cover')!
  expect(first.width).toBe(203)
  expect(first.height).toBe(247)
  expect(image.width).toBe(203)
  expect(image.height).toBe(203)
  expect(first.x).toBe(24)
  const directoryTop = app.layout('directory-grid')!.y
  expect(first.y - directoryTop).toBe(204)
  expect(Math.abs(app.layout('directory-heading')!.y - directoryTop - 29)).toBeLessThan(1.1)
  expect(Math.abs(app.layout('sex')!.y - directoryTop - 101)).toBeLessThan(1.1)
  expect(app.layout('artist-type')!.x - app.layout('sex')!.x - app.layout('sex')!.width).toBe(12)
  const start = app.layout('letter-全部')!
  expect(start.height).toBe(28)
  expect(start.y - directoryTop).toBe(168)
  expect(app.layout('letter-A')!.x - start.x - start.width).toBe(2)
  expect(app.layout('letter-B')!.y).toBe(start.y)
  expect(app.layout('directory-card-0-caption')!.y - image.y - image.height).toBe(12)
  await app.press('directory-card-0', { position: { x: 15, y: 15 } })
  expect(app.count('directory-grid')).toBe(1)
  await app.press('sex')
  await app.press('sex-1')
  await app.waitFor('热门歌手100-0')
  await app.press('artist-type')
  await app.press('id:artist-type-2:5')
  await app.waitFor('热门歌手125-0')
  await app.press('letter-B')
  await app.waitFor('B歌手125-0')
  await app.wheel('directory-sticky', { y: 156 })
  await app.waitUntil(() => app.layout('directory-sticky')!.height === 136)
  await app.press('directory-card-4')
  await app.waitFor('author/B歌手125-4')
  await app.press('返回')
  await app.waitFor('B歌手125-4')
  await app.waitUntil(() => app.layout('directory-sticky')!.height === 136)
  await app.press('directory-card-4')
  await app.waitFor('author/B歌手125-4')
})
test('发现卡片首页歌曲推荐理由、悬停播放层和双列间距', async () => {
  const app = await open('./tests/HomeFixture.tsx', { width: 920, height: 810, platform: 'macos' })
  await app.waitFor('听众0 推荐 · 推荐理由0')
  const card = 'recommendation-style-0'
  const first = app.layout(card)!
  expect(first.height).toBe(82)
  expect(app.layout('recommendation-style-1')!.x - first.x - first.width).toBe(12)
  expect(app.layout('recommendation-style-2')!.y - first.y).toBe(84)
  expect(app.count(card + '-play')).toBe(0)
  await app.hover(card)
  await app.waitFor(card + '-play')
  expect(app.layout(card + '-play')!.width).toBe(54)
  await app.rightClick(card)
  await app.chooseMenuItem('复制信息')
  expect(app.clipboard()).toBe('偏好样例0 - 歌手')
  await app.hover('recommendation-style-1')
  expect(app.count(card + '-play')).toBe(0)
})

test('首页私人 FM 海报、唱片边界、切换模式和歌曲范围', async () => {
  const app = await open('./tests/FmFixture.tsx', { width: 920, height: 650, platform: 'macos' })
  await app.waitFor('1-0-0-初始-0 · 歌手')
  const poster = app.layout('fm-poster')!,
    disc = app.layout('fm-disc-0')!
  expect(app.layout('fm-hero')!.height).toBe(256)
  expect(poster.width).toBe(248)
  expect(poster.height).toBe(248)
  expect(disc.width).toBe(176)
  expect(disc.x - poster.x).toBe(160)
  expect(disc.y - poster.y).toBe(36)
  expect(app.layout('fm-disc-2')!.x - disc.x).toBe(408)
  expect(app.count('fm-disc-3')).toBe(0)
  expect(app.layout('fm-mode')!.height).toBe(44)
  expect(app.layout('fm-pool')!.width).toBe(240)
  await app.press('fm-mode-1')
  await app.waitFor('小众 Radio')
  await app.waitFor('2-1-0-初始-0 · 歌手')
  await app.press('fm-pool-2')
  await app.waitFor('3-1-2-切换-0 · 歌手')
  await app.press('fm-dislike')
  await app.waitFor('4-1-2-初始-0 · 歌手')
  await app.setViewport(520, 650)
  await app.waitUntil(() => app.count('fm-disc-1') === 0)
  expect(app.layout('card-header-fm')!.height).toBe(68)
})
test('首页管理浮层贴齐右下安全边距，窗口变化和快速重开保持定位', async () => {
  const app = await open('./tests/HomeFixture.tsx', { width: 920, height: 760, platform: 'macos' })
  await app.waitFor('manage')
  await app.press('manage', { position: { x: 1, y: 1 } })
  expect(app.count('order-editor')).toBe(0)
  await app.press('manage')
  await app.waitFor('order-editor')
  const trigger = app.layout('manage')!,
    editor = app.layout('order-editor')!
  expect(editor.x + editor.width).toBe(908)
  expect(editor.y).toBe(trigger.y + trigger.height + 8)
  expect(editor.y + editor.height).toBe(748)
  await app.setViewport(870, 660)
  await app.waitUntil(() => app.layout('order-editor')!.height === editor.height - 100)
  await app.keyboard.press('escape')
  await app.press('manage')
  await app.waitFor('order-editor')
  await app.press('关闭')
  await app.waitUntil(() => app.count('order-editor-leaving') === 0)
})
test('首页窄屏说明换行，风格跨分组连续选择后完成', async () => {
  const app = await open('./tests/HomeFixture.tsx', { width: 920, height: 980, platform: 'macos' })
  await app.waitFor('style-filters')
  const h = () => app.layout('card-header-style')!.height
  expect(h()).toBe(28)
  await app.press('style-filters')
  await app.press('style-filters-groups-1')
  await app.press('style-tag-c')
  await app.waitFor('偏好a-c样例0')
  expect(app.count('style-tag-c')).toBe(1)
  await app.press('style-filters-done')
  expect(app.count('style-options')).toBe(0)
  await app.waitFor('筛选：轻音乐 / 安静')
  await app.setViewport(390, 980)
  await app.waitUntil(() => h() === 64)
})
test('首页四种加载骨架与内容等高，推荐段间距和播放蒙层尺寸跟随卡片类型', async () => {
  const app = await open('./tests/HomeLoadingFixture.tsx', { width: 920, height: 1800, platform: 'macos' })
  const names = ['daily', '3102', '3006', '3004']
  const bounds = () => names.map((id) => app.layout('card-' + id)!)
  await app.waitFor('loading-3004')
  const before = bounds()
  for (let i = 0; i < 4; i++) {
    const slot = app.layout('loading-' + names[i])!
    expect(slot.height).toBe([252, 240, 322, 240][i])
    expect(slot.x).toBe(40)
    expect(slot.y - before[i].y).toBe(60)
    if (i > 0) expect(before[i].y - before[i - 1].y - before[i - 1].height).toBe(32)
  }
  await app.press('完成加载')
  await app.waitFor('feature-3004-0-cover')
  for (let i = 0; i < 4; i++) {
    expect(bounds()[i].height).toBe(before[i].height)
    expect(bounds()[i].y).toBe(before[i].y)
  }
  for (const [key, size] of [
    ['group-0', 40],
    ['feature-3006-0', 36],
    ['feature-3004-0', 36],
  ] as const) {
    expect(app.count(key + '-play')).toBe(0)
    await app.hover(key + '-cover')
    await app.waitFor(key + '-play')
    const cover = app.layout(key + '-cover')!,
      button = app.layout(key + '-play')!
    expect(button.width).toBe(size)
    expect(Math.abs(button.x + button.width / 2 - cover.x - cover.width / 2)).toBeLessThan(1)
  }
  await app.hover('group-0-track-0')
  await app.waitFor('group-0-play')
  expect(app.count('feature-3004-0-play')).toBe(0)
})

test('首页按推荐卡片还原浏览位置，返回和单列重排后保留偏移', async () => {
  const app = await open('./tests/HomeLoadingFixture.tsx', {
    width: 920,
    height: 600,
    platform: 'macos',
    reducedMotion: true,
  })
  await app.press('完成加载')
  await app.waitFor('group-0')
  await app.scroll('home', 730)
  await app.waitFor('card-more-3006')
  const y = app.layout('card-3006')!.y
  await app.press('card-more-3006')
  await app.press('返回首页')
  await app.waitUntil(() => app.layout('card-3006')?.y === y)
  await app.setViewport(690, 600)
  await app.waitUntil(() => app.layout('card-daily')?.height === 580 && app.layout('card-3006')?.y === y)
  await app.press('home-top')
  await app.waitUntil(() => app.count('home-top') === 0)
  expect(app.layout('card-daily')!.y).toBe(108 + app.layout('完成加载')!.height)
})
test('首页深色卡片、推荐播放按钮和弹层圆角遵循主题，减少动画立即卸载', async () => {
  const app = await open('./tests/HomeFixture.tsx', {
    width: 920,
    height: 930,
    platform: 'macos',
    colorScheme: 'dark',
    reducedMotion: true,
  })
  await app.waitFor('recommendation-style-0')
  expect(app.viewStyle('card-style')?.backgroundColor).toBe('#ffffff0f')
  expect(app.viewStyle('card-style')?.cornerRadii?.[0]).toBe(10)
  expect(app.layout('card-play-style')!.width).toBe(28)
  await app.hover('recommendation-style-0')
  expect(app.viewStyle('recommendation-style-0-play')?.backgroundColor).toBe('#00000066')
  expect(app.viewStyle('recommendation-style-0-play')?.cornerRadii?.[0]).toBe(6)
  await app.press('style-filters')
  expect(app.viewStyle('style-options')?.backgroundColor).toBe('#29292bff')
  expect(app.layout('style-options')!.width).toBe(500)
  await app.press('style-filters-groups-0')
  await app.keyboard.press('right')
  await app.waitFor('style-tag-c')
  await app.keyboard.press('left')
  await app.waitFor('style-tag-a')
  await app.keyboard.press('escape')
  expect(app.count('style-options-leaving')).toBe(0)
})

test('共享歌曲列对齐封面与双行歌手，搜索窄屏收起专辑并保留排序', async () => {
  const app = await open('./tests/SearchFixture.tsx', { width: 920, height: 720, platform: 'macos' })
  await app.type('search', '长列表')
  await app.submit('search')
  await app.waitFor('song-row-0')
  const row = app.layout('song-row-0')!,
    art = app.layout('song-cover-0')!,
    title = app.layout('song-title-0')!
  expect(row.height).toBe(60)
  expect(art.width).toBe(46)
  expect(art.x - row.x).toBe(40)
  expect(title.x - art.x).toBe(58)
  expect(app.layout('song-artist-0')!.x).toBe(title.x)
  expect(app.layout('song-artist-0')!.y - title.y).toBe(22)
  expect(app.layout('sort-1')!.x).toBe(title.x)
  expect(app.layout('sort-3')!.x).toBe(app.layout('song-album-0')!.x)
  expect(app.layout('sort-4')!.x - app.layout('song-duration-0')!.x).toBe(8)
  expect(app.layout('song-album-0')!.width).toBe(142)
  expect(app.layout('song-duration-0')!.width).toBe(68)
  expect(app.count('row-comments-0')).toBe(0)
  await app.hover('song-row-0')
  expect(app.layout('row-play-0')!.x - row.x).toBe(1)
  expect(app.layout('row-mv-0')!.width).toBe(28)
  expect(app.layout('row-comments-0')!.x - app.layout('row-mv-0')!.x).toBe(34)
  await app.setViewport(740, 720)
  await app.waitUntil(() => app.count('song-album-0') === 0)
  expect(app.count('sort-3')).toBe(0)
  await app.press('sort-2')
  await app.setViewport(768, 720)
  await app.waitFor('song-album-0')
})
test('排行榜进入歌曲、合并推荐和全量目录、吸顶切榜及失败重试', async () => {
  const app = await open('./tests/DiscoveryFixture.tsx', { width: 920, height: 720, platform: 'macos' })
  await app.waitFor('榜单3歌曲1')
  const heading = app.layout('library-heading')!
  const type = app.layout('library-type')!
  expect(type.x + type.width).toBe(heading.x + heading.width)
  expect(app.layout('library-tabs-indicator')!.width).toBe(16)
  expect(app.texts()).toContain('介绍第一行 · 第二行')
  expect(app.texts()).toContain('2026-12-23 更新')
  expect(app.texts()).toContain('已加载 42 首')
  expect(app.layout('discovery-cover')!.width).toBe(150)
  expect(app.layout('song-row-0')!.y - app.layout('library-heading')!.y).toBe(276)
  await app.setViewport(390, 720)
  await app.waitUntil(() => app.layout('library-heading')!.width === 342)
  const picker = app.layout('rank-picker')!
  expect(picker.y + picker.height).toBeLessThan(app.layout('library-tabs')!.y)
  expect(app.layout('library-tabs-count-0')!.x + app.layout('library-tabs-count-0')!.width).toBeLessThan(
    app.layout('library-filter')!.x,
  )
  await app.setViewport(920, 720)
  await app.press('library-subtitle')
  await app.waitFor('rank-intro')
  await app.keyboard.press('escape')
  await app.wheel('song-row-0', { y: 280 })
  await app.waitUntil(() => app.layout('discovery-cover')?.width === 32)
  await app.press('rank-picker')
  await app.waitFor('rank-options')
  expect(app.layout('rank-options')!.width).toBe(520)
  expect(app.count('rank-option-3')).toBe(1)
  expect(app.count('rank-option-1')).toBe(0)
  await app.press('rank-group')
  await app.press('rank-group-1')
  await app.press('rank-option-1')
  await app.waitFor('未能加载年度榜单')
  await app.press('重试')
  await app.waitFor('榜单1歌曲1')
  expect(app.layout('discovery-cover')!.width).toBe(150)
  await app.press('rank-picker')
  await app.waitFor('rank-option-1')
  await app.press('rank-option-9')
  await app.waitFor('榜单9歌曲1')
  await app.hover('song-row-0')
  await app.press('row-comments-0')
  await app.waitFor('song-comments/榜单9歌曲1')
  await app.press('返回')
  await app.waitFor('榜单9歌曲1')
  await app.hover('song-row-0')
  await app.press('row-mv-0')
  await app.waitFor('mv/' + 'a'.repeat(32))
})
test('每日推荐共用歌曲表和吸顶操作，切历史后忽略迟到的追加结果', async () => {
  const app = await open('./tests/DiscoveryFixture.tsx', { width: 920, height: 700, platform: 'macos' })
  await app.press('切到每日')
  await app.waitFor('今日1')
  await app.press('daily-more')
  await app.wheel('song-row-1', { y: 320 })
  await app.waitUntil(() => app.layout('library-heading')?.height === 56)
  await app.press('daily-history')
  await app.press('daily-history-2026-12-22')
  await app.waitFor('旧目录1')
  expect(app.layout('discovery-cover')!.height).toBe(150)
  await app.press('返回追加结果')
  expect(app.count('daily-more')).toBe(0)
  await app.press('daily-history')
  await app.press('今天')
  await app.waitFor('今日1')
  expect(app.texts()).toContain('42 首歌曲')
  await app.press('sort-4')
  await app.waitFor('今日42')
  await app.type('library-filter', '今日42')
  expect(app.count('song-row-1')).toBe(0)
})
test('新歌速递地区选择、键盘导航、迟到响应与评论回退', async () => {
  const app = await open('./tests/DiscoveryFixture.tsx', { width: 920, height: 720, platform: 'macos' })
  await app.press('切到新歌')
  await app.waitFor('全部1')
  expect(app.count('song-columns')).toBe(0)
  expect(app.layout('song-row-0')!.y - app.layout('library-heading')!.y).toBe(232)
  await app.press('new-song-tabs-1')
  await app.waitFor('song-skeleton')
  await app.press('new-song-tabs-2')
  await app.waitFor('欧美1')
  await app.press('返回追加结果')
  await app.waitFor('欧美1')
  expect(app.count('华语1')).toBe(0)
  await app.press('new-song-tabs-3')
  await app.waitFor('韩国1')
  await app.keyboard.press('right')
  await app.waitFor('日本1')
  await app.wheel('song-row-0', { y: 280 })
  await app.waitUntil(() => app.layout('library-heading')?.height === 56)
  await app.hover('song-row-5')
  await app.press('row-comments-5')
  await app.waitFor('song-comments/日本6')
  await app.press('返回')
  await app.waitFor('日本6')
  await app.waitUntil(() => app.layout('library-heading')?.height === 56)
  const y = app.layout('song-row-5')!.y
  await app.press('new-song-tabs-0')
  await app.waitFor('全部1')
  expect(app.layout('library-heading')!.height).toBe(176)
  await app.press('new-song-tabs-4')
  await app.waitFor('日本6')
  await app.waitUntil(() => Math.abs(app.layout('song-row-5')!.y - y) < 2)
})
test('从歌曲评论回退到搜索保留筛选、排序和滚动位置', async () => {
  const app = await open('./tests/SearchFixture.tsx', { width: 920, height: 720, platform: 'macos' })
  await app.type('search', '长列表')
  await app.submit('search')
  await app.waitFor('song-row-0')
  await app.type('result-filter', '作者')
  await app.press('sort-2')
  await app.wheel('song-row-1', { y: 300 })
  await app.waitUntil(() => app.layout('search-heading')?.height === 56)
  const row = app.layout('song-row-6')!
  const before = app.texts().filter((s) => s.startsWith('作者'))
  await app.hover('song-row-6')
  await app.press('row-comments-6')
  await app.waitFor('首页')
  await app.press('返回')
  await app.waitFor('song-row-6')
  await app.waitUntil(() => Math.abs(app.layout('song-row-6')!.y - row.y) < 2)
  expect(app.texts().filter((s) => s.startsWith('作者'))).toEqual(before)
})
test('榜单下拉框键盘选择及逐层退出', async () => {
  const app = await open('./tests/DiscoveryFixture.tsx', { width: 900, height: 710, platform: 'macos' })
  await app.waitFor('榜单3歌曲1')
  await app.press('rank-picker')
  await app.press('rank-group')
  await app.waitFor('rank-group-options')
  await app.keyboard.press('escape')
  await app.waitUntil(() => app.count('rank-group-options') === 0)
  expect(app.count('rank-options')).toBe(1)
  await app.press('rank-group')
  await app.keyboard.press('down')
  await app.keyboard.press('enter')
  await app.waitFor('rank-option-1')
  await app.keyboard.press('escape')
  await app.waitUntil(() => app.count('rank-options') === 0)
})
test('音乐云盘按剩余容量渲染占用条，翻页仍保留计数', async () => {
  const app = await open('./tests/DiscoveryFixture.tsx', { width: 920, height: 720, platform: 'macos' })
  await app.press('切到云盘')
  await app.waitFor('云端1')
  await app.waitFor('已用 4.00 GB')
  expect(app.layout('cloud-capacity')!.width).toBe(232)
  expect(app.layout('cloud-usage')!.width).toBe(58)
  expect(app.layout('cloud-usage')!.height).toBe(4)
  expect(app.layout('song-row-0')!.y - app.layout('library-heading')!.y).toBe(276)
  await app.press('load-more')
  await app.waitUntil(() => app.count('load-more') === 0)
  await app.waitFor('已用 4.00 GB')
  await app.type('library-filter', '追加')
  await app.waitFor('追加1')
  await app.wheel('song-row-0', { y: 240 })
  await app.waitUntil(() => app.layout('library-heading')?.height === 56)
  expect(app.count('cloud-capacity')).toBe(0)
  await app.press('返回')
  await app.press('空云盘')
  await app.waitFor('暂无内容')
  expect(app.count('cloud-capacity')).toBe(0)
  expect(app.layout('library-heading')!.height).toBe(176)
})

test('详情滚轮同向积累、回报滞后时反向、触控板交接和取消', () => {
  let time = 0,
    next: (() => void) | undefined
  const result: number[] = []
  const motion = pageWheel((y) => result.push(y), {
    now: () => time,
    schedule: (fn) => {
      expect(next === undefined).toBe(true)
      next = fn
      return 1
    },
    cancel: () => {
      next = undefined
    },
  })
  function step(ms: number) {
    time += ms
    const tick = next
    next = undefined
    tick?.()
  }
  motion.observe(0, 600)
  motion.move(24, true)
  motion.move(24, true)
  step(60)
  motion.observe(8, 600)
  motion.move(-24, true)
  step(120)
  motion.move(5, false)
  motion.move(5, false)
  motion.move(72, true)
  step(60)
  motion.move(-3, false)
  step(200)
  expect(result).toEqual([42, 18, 23, 28, 91, 88])
  motion.observe(88, 600)
  motion.move(72, true)
  motion.cancel()
  step(200)
  expect(result.length).toBe(6)
  motion.observe(595, 600)
  motion.move(24, true)
  step(120)
  expect(result[6]).toBe(600)
  motion.reset()
  for (let i = 0; i < 4; i++) {
    motion.move(0.25, false)
    motion.observe(0, 600)
  }
  expect(result[10]).toBe(1)
})
const detailFixture = './tests/MediaDetailFixture.tsx'
test('详情区域连续滚动，封面标题操作栏工具栏列头与列表同向，反转无跳动', async () => {
  const app = await open(detailFixture, { width: 920, height: 740, platform: 'macos' })
  await app.waitFor('歌单曲1')
  const y = () => app.layout('song-row-0')!.y
  const header = () => app.layout('detail-heading')!
  const start = y()
  expect(start - header().y).toBe(276)
  expect(app.layout('detail-cover')!.width).toBe(150)
  expect(app.layout('detail-cover')!.y - header().y).toBe(10)
  expect(app.layout('detail-title')!.x).toBe(194)
  const type = app.layout('detail-type')!
  expect(type.x + type.width).toBe(header().x + header().width)
  const label = app.layout('detail-tabs-label-0')!
  expect(app.layout('detail-tabs-count-0')!.x - label.x - label.width).toBe(3)
  expect(app.layout('detail-actions')!.y - header().y).toBe(124)
  for (const target of [
    'detail-actions',
    'detail-meta',
    'detail-title',
    'detail-cover',
    'detail-toolbar',
    'song-columns',
    'detail-filter',
    'detail-tabs',
    'detail-heading',
    'song-columns',
    'detail-toolbar',
    'detail-cover',
  ]) {
    const before = y()
    await app.wheel(target, { y: 12 })
    await app.waitUntil(() => y() < before)
    expect(Math.abs(before - y() - 12)).toBeLessThan(1)
    expect(Math.abs(header().height - Math.max(56, 176 - (start - y())))).toBeLessThan(1)
  }
  expect(header().height).toBe(56)
  expect(app.layout('detail-cover')!.width).toBe(32)
  for (let i = 0; i < 6; i++) await app.wheel('detail-title', { y: 5 })
  await app.waitUntil(() => Math.abs(start - y() - 174) < 1)
  for (let i = 0; i < 6; i++) await app.wheel('song-columns', { y: -10 })
  await app.waitUntil(() => Math.abs(header().height - 62) < 1)
  await app.wheel('detail-toolbar', { y: -200 })
  await app.waitUntil(() => header().height === 176)
  expect(y()).toBe(start)
  await app.wheel('detail-title', { y: 40 })
  await app.waitUntil(() => header().height === 136)
  await app.wheel('song-row-1', { y: 60 })
  await app.waitUntil(() => header().height === 76)
  await app.wheel('detail-filter', { y: -20 })
  await app.waitUntil(() => header().height === 96)
  expect(start - y()).toBe(80)
})
test('详情定点滚动从封面下沿经过标签和列头进入歌曲行再反向返回', async () => {
  // With the 40-point fixture bar the middle of the remaining 340 points
  // stays put at y=170 in the page while each layer passes under it.
  const app = await open(detailFixture, { width: 920, height: 380, platform: 'macos' })
  await app.waitFor('歌单曲1')
  const middle = () => app.layout('detail-page')!.y + app.layout('detail-page')!.height / 2
  const target = middle()
  const start = app.layout('song-row-0')!.y
  expect(target - app.layout('detail-heading')!.y).toBe(170)
  let position = 0
  for (const direction of [1, -1]) {
    for (let i = 0; i < 16; i++) {
      await app.wheel('detail-page', { y: direction * 8 })
      position += direction * 8
      await app.waitUntil(() => Math.abs(start - app.layout('song-row-0')!.y - position) < 0.5)
      expect(middle()).toBe(target)
      expect(app.layout('detail-heading')!.height).toBe(Math.max(56, 176 - position))
    }
  }
})
test('详情深色减少动态效果时在吸顶临界点小幅正反滚动', async () => {
  const app = await open(detailFixture, {
    width: 870,
    height: 700,
    platform: 'macos',
    colorScheme: 'dark',
    reducedMotion: true,
  })
  await app.press('专辑页')
  await app.waitFor('专辑曲1')
  expect(app.viewStyle('detail-sticky')?.backgroundColor).toBe('#171718ff')
  const start = app.layout('song-row-0')!.y
  let offset = 0
  for (const delta of [85, 2, -2, 2, 32, 2, -2, 2, -2, -32, -2, -85]) {
    offset += delta
    await app.wheel('detail-title', { y: delta })
    await app.waitUntil(() => Math.abs(start - app.layout('song-row-0')!.y - offset) < 0.5)
    expect(app.layout('detail-heading')!.height).toBe(Math.max(56, 176 - offset))
    if (offset >= 87) expect(app.layout('detail-share')!.height).toBe(34)
  }
})
test('详情歌单元信息、无效歌曲、介绍、收藏与评论回退', async () => {
  const app = await open(detailFixture, { width: 920, height: 740, platform: 'macos' })
  await app.waitFor('远方歌单')
  await app.waitFor('海风')
  expect(app.count('2025-01-01 发布')).toBe(1)
  expect(app.count('歌单曲4')).toBe(0)
  await app.press('detail-invalid')
  await app.waitFor('detail-invalid-info')
  await app.keyboard.press('escape')
  await app.press('detail-intro')
  await app.waitFor('detail-intro-dialog')
  await app.waitUntil(() => (app.layout('detail-intro-content')?.height ?? 0) > 40)
  await app.keyboard.press('escape')
  await app.press('detail-share')
  expect(app.clipboard()).toContain('id=collection_3_45_88_0&type=playlist')
  await app.press('detail-collect')
  await app.waitFor('已收藏')
  await app.press('detail-collect')
  await app.waitFor('uncollect/100/33/')
  await app.wheel('detail-title', { y: 275 })
  await app.waitUntil(() => app.layout('detail-cover')!.width === 32)
  await app.press('detail-tabs-1')
  await app.waitFor('歌单评论1/collection_3_45_88_0')
  expect(app.count('song-columns')).toBe(0)
  expect(app.count('detail-filter')).toBe(0)
  await app.press('load-more')
  await app.waitFor('歌单评论2/collection_3_45_88_0')
  await app.press('detail-tabs-0')
  await app.waitFor('song-columns')
  await app.waitUntil(() => app.layout('detail-cover')!.width === 32)
})
test('详情歌手资料与足迹、关注屏蔽、专辑网格和热词切换', async () => {
  const app = await open(detailFixture, { width: 920, height: 760, platform: 'macos' })
  await app.press('歌手页')
  await app.waitFor('最新1')
  await app.waitFor('48 首歌曲 • 24 张专辑 • 9 MV')
  expect(app.texts()).toContain('12.5万 粉丝  🎂 1995-09-08')
  await app.press('detail-intro')
  await app.waitFor('出道经历与作品')
  expect(app.layout('detail-intro-dialog')!.width).toBe(740)
  await app.keyboard.press('escape')
  await app.press('artist-memory')
  await app.waitFor('足迹1')
  expect(app.texts()).toContain('15 分钟')
  await app.keyboard.press('escape')
  await app.press('artist-follow')
  await app.waitFor('已关注')
  await app.press('artist-block')
  await app.waitFor('取消屏蔽')
  await app.press('artist-order')
  await app.press('artist-order-hot')
  await app.waitFor('热门1')
  await app.press('detail-tabs-1')
  await app.waitFor('新专辑0')
  expect(app.count('song-columns')).toBe(0)
  expect(app.count('artist-memory')).toBe(0)
  expect(app.layout('artist-album-0')!.width).toBe(203)
  expect(app.layout('artist-album-0')!.y - app.layout('detail-heading')!.y).toBe(248)
  await app.press('artist-order')
  await app.press('artist-order-hot')
  await app.type('detail-filter', '热专辑8')
  await app.waitFor('热专辑8')
  expect(app.count('artist-album-1')).toBe(0)
  await app.press('artist-album-0')
  await app.waitFor('专辑曲1')
  await app.press('返回')
  await app.waitFor('热专辑8')
  await app.press('detail-tabs-2')
  await app.waitFor('热词雨1')
  expect(app.count('artist-order')).toBe(0)
  await app.press('artist-word-2')
  await app.press('artist-word-1')
  await app.waitFor('热词旅行1')
  await app.press('返回旧数据')
  expect(app.count('热词最后1')).toBe(0)
  await app.wheel('artist-words', { y: 380 })
  await app.waitUntil(() => (app.layout('artist-word-slot')?.height ?? 0) === 0)
  expect(app.layout('detail-sticky')!.height).toBe(156)
  await app.press('detail-tabs-0')
  await app.waitFor('热门1')
  await app.setViewport(600, 720)
  await app.waitUntil(() => app.layout('detail-cover')?.width === 102)
  expect(app.layout('detail-actions')!.x).toBe(24)
  expect(app.layout('artist-order')!.width).toBe(88)
})
test('详情专辑介绍、艺术家链接、评论重试和有声节目', async () => {
  const app = await open(detailFixture, { width: 920, height: 760, platform: 'macos' })
  await app.press('专辑页')
  await app.waitFor('专辑曲1')
  expect(app.count('民谣')).toBe(1)
  expect(app.count('华语')).toBe(1)
  expect(app.count('2025-03-02 发行')).toBe(1)
  await app.press('detail-intro')
  await app.waitFor('一张长夜的完整介绍')
  expect(app.layout('detail-intro-dialog')!.width).toBe(700)
  await app.keyboard.press('escape')
  await app.press('detail-author-1')
  await app.waitFor('山谷')
  await app.waitFor('最新1')
  await app.press('返回')
  await app.waitFor('专辑曲1')
  await app.press('detail-tabs-1')
  await app.waitFor('评论加载失败')
  await app.press('重新加载')
  await app.waitFor('专辑评论1/8')
  await app.press('有声页')
  await app.waitFor('节目曲1')
  await app.waitFor('有声长夜')
  expect(app.count('节目')).toBe(1)
  expect(app.count('48 集')).toBe(1)
  expect(app.count('2025-03-02 · 云唱片')).toBe(1)
})
test('详情自建歌单编辑、拖动、移除和删除确认使用云端文件标识', async () => {
  const app = await open(detailFixture, { width: 920, height: 760, platform: 'macos' })
  await app.press('自建页')
  await app.waitFor('自建曲1')
  await app.waitFor('playlist-edit')
  await app.waitUntil(() => !!snapshot(app)['playlist-cover/1/99'])
  expect(JSON.parse(snapshot(app)['playlist-cover/1/99']).url).toBe('https://covers.invalid/2.png')
  expect(app.count('detail-collect')).toBe(0)
  await app.press('playlist-edit')
  await app.waitFor('playlistEditTitle')
  await app.clear('playlistEditTitle')
  await app.type('playlistEditTitle', '改名后的歌单')
  await app.press('保存')
  await app.waitFor('edit/99/33/')
  await app.waitFor('改名后的歌单')
  await app.press('playlist-sort')
  await app.waitFor('playlistOrderRow-0')
  await app.drag('playlistOrderRow-0', { y: 47 })
  await app.wait(360)
  await app.press('playlistSave')
  await app.waitFor('sort/99/66/53,52,51,54,55')
  await app.rightClick('song-row-1')
  await app.chooseMenuItem('从歌单移除')
  await app.waitFor('remove/99/33/53')
  await app.press('playlist-delete')
  await app.waitFor('playlistRemoveConfirm')
  await app.press('取消')
  expect(app.count('remove/99/33/53')).toBe(1)
})

test('数据窗口按可见行回读两千首歌曲，往返和查询不保留已离屏的完整行', async () => {
  const app = await open('./tests/DatasetFixture.tsx', { width: 920, height: 648, platform: 'macos' })
  await app.waitFor('测试歌曲1')
  await app.waitFor('总行数2000')
  await app.scroll('song-table', 600)
  await app.wheel('song-table', { y: 60 * 1490 })
  await app.waitFor('测试歌曲1501')
  expect(app.count('测试歌曲1')).toBe(0)
  await app.wheel('song-table', { y: 60 * 499 })
  await app.waitFor('测试歌曲2000')
  await app.press('回到起点')
  await app.waitFor('测试歌曲1')
  await app.press('筛选双数')
  await app.waitFor('总行数1000')
  await app.press('时长降序')
  await app.waitFor('测试歌曲2000')
  expect(app.count('测试歌曲1999')).toBe(0)
  const peak = Number(
    app
      .texts()
      .find((v) => v.startsWith('缓冲峰值'))
      ?.slice(4),
  )
  expect(peak).toBeGreaterThan(10)
  expect(peak).toBeLessThan(40)
})
test('本机登录恢复账号、退出后扫码确认，凭证不出现在设置中', async () => {
  let saved = { id: '91', nickname: '恢复的账号', avatar_url: '' } as {
    id: string
    nickname: string
    avatar_url: string
  } | null
  let polls = 0
  const app = await open('./App.tsx', {
    width: 1100,
    height: 710,
    modules: {
      'noxus-native': {
        'Session.restore': () => saved,
        'Session.renew': () => saved,
        'Session.logout': () => {
          saved = null
          return null
        },
        'Session.code': () => 'data:image/png;base64,AA==',
        'Session.poll': () => (++polls === 1 ? 'scanned' : 'authorized'),
        'Session.accept': () => (saved = { id: '92', nickname: '扫码的账号', avatar_url: '' }),
        'Music.query': () => ({ page: { items: [] } }),
      },
    },
  })
  await app.waitFor('恢复的账号')
  await app.press('sidebar-account')
  await app.press('profileLogout')
  await app.waitFor('logoutConfirmation')
  expect(!!saved).toBe(true)
  await app.press('确认退出')
  await app.waitFor('未登录')
  expect(saved).toBe(null)
  await app.press('sidebar-account')
  await app.waitFor('account-qr')
  await app.waitFor('已扫码，请在酷狗概念版中确认登录')
  await app.waitFor('扫码的账号')
  expect(Object.keys(snapshot(app)).some((k) => /token|account|auth/i.test(k))).toBe(false)
})

test('首页不读历史，闲置离页后再打开会从数据库刷新', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    shelves: [{ shelf: 'history', count: 1, prefix: '历史读取' }],
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  expect(reads()).toEqual([])
  await app.press('nav-history')
  await app.waitFor('历史读取1')
  expect(reads()).toEqual([['history', 0, 1]])
  await app.press('后退')
  await app.waitFor('manage')
  const track = normalize({ id: '2', title: '历史读取2', album_id: '1', hash: 'history' })
  await Library.record(track, Date.now())
  expect(reads().length).toBe(1)
  await app.press('nav-history')
  await app.waitFor('历史读取2')
  expect(reads()[1]).toEqual(['history', 0, 2])
})
test('主题中心已挂载的按钮跟随明暗和主题色切换', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    colorScheme: 'light',
    reducedMotion: true,
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  await app.press('主题中心')
  await app.press('theme-edit-echo')
  const color = (name: string) => app.viewStyle(name)?.backgroundColor
  await app.press('theme-mode')
  await app.press('theme-mode-dark')
  expect(color('theme-accent')).toBe('#5aaaffff')
  await app.press('swatch-00936b')
  expect(color('theme-accent')).toBe('#00936bff')
  await app.press('theme-mode')
  await app.press('theme-mode-light')
  expect(color('theme-accent')).toBe('#00936bff')
  await app.press('swatch-0071e3')
  expect(color('theme-accent')).toBe('#0071e3ff')
})

test('首页连续缩放保持歌曲、封面和悬停状态', async () => {
  const app = await open('./tests/HomeFixture.tsx', { width: 920, height: 1100, platform: 'macos' })
  const card = 'recommendation-style-0'
  await app.waitFor(card)
  await app.hover(card + '-cover')
  await app.waitFor(card + '-play')
  let missing = 0,
    hoverLost = 0,
    shifts = 0
  for (const width of [918, 916, 914, 912, 910, 908, 906, 904, 902, 900, 901, 905, 909, 915, 920]) {
    await app.setViewport(width, 1100)
    if (!app.count(card) || !app.texts().includes('听众0 推荐 · 推荐理由0')) missing++
    if (!app.count(card + '-play')) hoverLost++
    if (app.layout(card + '-cover')?.width !== 54 || app.layout(card)?.height !== 82) shifts++
  }
  for (const width of [740, 733, 732, 731, 730, 729, 731, 732, 733, 740, 920]) {
    await app.setViewport(width, 1100)
    const first = app.layout(card)!,
      second = app.layout('recommendation-style-1')!
    expect(second.y - first.y).toBe(width >= 732 ? 0 : 84)
    expect(app.layout(card + '-cover')!.width).toBe(54)
    expect(app.texts()).toContain('听众0 推荐 · 推荐理由0')
  }
  expect([missing, hoverLost, shifts]).toEqual([0, 0, 0])
})
