import { project } from './src/shell/playerLayout'
import { playbackStage } from './src/shell/playbackStage'
import { parseLyrics } from './src/model'

import { test, expect } from 'nsh/test'
import { open, snapshot } from './tests/open'
import { openFixture } from './audioFixture'

test('本地播放、内嵌歌词、OpenCC 及 AB 循环回跳', async () => {
  const app = await openFixture()
  await app.press('quality')
  expect(app.texts()).toContain('本地音乐')
  expect(app.viewStyle('quality-flac')?.opacity).toBe(0.5)
  await app.keyboard.press('escape')
  await app.press('play')
  await app.waitUntil(() => app.count('暂停') > 0)
  await app.waitUntil(() => app.texts().includes('00:01') || app.texts().includes('00:02'))
  await app.press('打开播放页')
  await app.waitUntil(() => app.texts().includes('內嵌歌詞'))
  expect(app.layout('playback-cover')!.width).toBeGreaterThan(340)
  expect(app.count('打开播放页')).toBe(0)
  expect(app.texts().includes('00:20')).toBe(false)
  const elapsed = () => app.layout('player-progress-fill')!.width
  const start = elapsed()
  expect(start).toBeGreaterThan(0)
  await app.waitUntil(() => elapsed() > start + 3)
  await app.press('复制歌词')
  expect(app.texts()).toContain('复制已选（1）')
  expect(app.layout('copy-lyrics')!.width).toBe(560)
  await app.keyboard.press('escape')
  await app.press('收起播放页')
  await app.waitFor('manage')
  await app.press('播放栏设置')
  await app.press('AB 循环')
  await app.waitFor('ab-loop')
  expect(app.layout('abLoopSwitch')!.width).toBe(36)
  expect(app.layout('ab-progress')!.width).toBe(332)
  expect(app.layout('abMarkA')!.height).toBe(36)
  expect(app.layout('ab-tag-A')!.height).toBe(22)
  expect(app.spanStyle('id:ab-loop >> text:AB 循环').fontSize).toBe(15)
  await app.press('abMarkA')
  expect(app.enabled('abLoopSwitch')).toBe(false)
  await app.wait(1100)
  await app.press('abMarkB')
  await app.press('abEarlierA')
  expect(app.enabled('abLoopSwitch')).toBe(true)
  await app.press('abLoopSwitch')
  // Read just the live preview (the A and B rows follow it). Watch a second
  // pass, so the initial seek on enable cannot count as a repeat.
  const preview = () =>
    Number(
      app
        .texts()
        .find((t) => /^00:\d{2}\.\d$/.test(t))
        ?.slice(3),
    )
  let peak = 0
  for (let pass = 0; pass < 2; pass++) {
    peak = 0
    await app.waitUntil(() => {
      const t = preview()
      if (!Number.isFinite(t)) return false
      if (peak - t > 0.45) return true
      peak = Math.max(peak, t)
      return false
    })
  }
  await app.press('abClearB')
  expect(app.enabled('abLoopSwitch')).toBe(false)
  await app.waitUntil(() => preview() > peak + 0.6)
  await app.keyboard.press('escape')
  await app.press('play')
  await app.waitUntil(() => app.count('播放') > 0)
  expect(JSON.parse(snapshot(app)['playback']).quality).toBe('standard')
  const record = () => JSON.parse(snapshot(app)['history'])[0]
  await app.waitUntil(() => record().listenedMs > 0)
  expect(record().plays).toBe(1)
  const before = record().listenedMs
  await app.wait(350)
  expect(record().listenedMs).toBe(before)
  await app.press('play')
  await app.waitUntil(() => app.count('暂停') > 0)
  await app.wait(550)
  await app.press('play')
  await app.waitUntil(() => record().listenedMs > before)
  expect(record().plays).toBe(1)
  await app.rightClick('打开播放页')
  await app.chooseMenuItem('立即播放')
  await app.waitUntil(() => app.count('暂停') > 0)
  await app.rightClick('打开播放页')
  await app.chooseMenuItem('立即播放')
  await app.wait(300)
  expect(record().plays).toBe(1)
  await app.press('play')
  await app.waitUntil(() => app.count('播放') > 0)
  await app.press('nav-history')
  await app.press('remove-record-0')
  await app.press('确认移除')
  await app.waitUntil(() => !record())
  await app.press('play')
  await app.waitUntil(() => app.count('暂停') > 0)
  await app.wait(400)
  await app.press('play')
  await app.waitUntil(() => app.count('播放') > 0)
  expect(record()).toBe(undefined)
})

test('本地音频播放中拖动和预览不重播，继续播放恢复对应曲目', async () => {
  const app = await openFixture(true)
  const book = () => JSON.parse(snapshot(app)['queueCatalog'] || '{}')
  const position = () => JSON.parse(snapshot(app)['position'] || '{}')
  await app.press('nav-favorites')
  await app.press('播放全部')
  await app.waitFor('暂停')
  await app.waitUntil(() => book().active?.key === 'favorites')
  await app.press('queue')
  await app.dragAndHold('queue-drag-0', { y: 112 })
  await app.waitFor('queue-slot-2')
  await app.drop()
  await app.waitUntil(() => position().index === 2)
  // The SQLite fixture can report the new index before the drawer has
  // rebound its rows. Confirm the playing item actually landed in row 3.
  await app.waitFor('queue-play-2')
  await app.waitFor('queue-drag-2 >> 静音样例0')
  await app.waitUntil(() => app.enabled('下一队列'))
  expect(app.count('暂停此曲')).toBe(1)
  await app.press('下一队列')
  await app.waitFor('继续播放')
  expect(book().active.key).toBe('favorites')
  expect(app.count('暂停')).toBe(1)
  await app.press('继续播放')
  await app.waitUntil(() => book().active.key === 'default')
  await app.waitFor('暂停此曲')
  expect(book().history[0].index).toBe(2)
  expect(book().history[0].items[2].key).toBe('local-0')
  await app.press('下一队列')
  await app.press('继续播放')
  await app.waitUntil(() => book().active.key === 'favorites' && position().index === 2)
  await app.waitFor('暂停此曲')
  await app.press('暂停此曲')
  await app.waitFor('播放此曲')
  expect(app.count('queue-drawer')).toBe(1)
  expect(app.count('播放')).toBe(1)
})
test('搜索播放按关键词归档，单曲模式逐首合并，右键立即播放采用搜索来源', async () => {
  const app = await open('./tests/SearchFixture.tsx', { platform: 'macos', width: 1100, height: 710 })
  const queue = () => JSON.parse(snapshot(app)['queue'] || '[]')
  const book = () => JSON.parse(snapshot(app)['queueCatalog'] || '{}')
  await app.type('search', '原始')
  await app.submit('search')
  await app.waitFor('song-row-1')
  await app.press('search-play')
  await app.waitFor('暂停')
  await app.waitUntil(() => queue().length === 3)
  expect(book().active.key).toBe('search/原始')
  await app.type('search', '2')
  await app.submit('search')
  await app.waitFor('搜索「原始2」')
  await app.waitFor('song-row-1')
  await app.press('仅当前歌曲')
  await app.hover('song-row-1')
  await app.press('row-play-1')
  await app.waitUntil(() => queue().length === 1)
  expect(queue()[0].key).toBe('song:2')
  expect(book().active.key).toBe('search/原始2')
  expect(book().history[0].source.key).toBe('search/原始')
  await app.rightClick('song-row-2')
  await app.chooseMenuItem('立即播放')
  await app.waitUntil(() => queue().length === 2)
  expect(queue()[1].key).toBe('song:3')
  await app.press('queue')
  await app.waitFor('搜索结果')
  await app.press('下一队列')
  await app.waitFor('继续播放')
  await app.press('继续播放')
  await app.waitUntil(() => book().active.key === 'search/原始')
  await app.waitFor('暂停此曲')
  await app.press('暂停此曲')
})
test('播放进度滑块悬停预览，拖动时只预览，松手后时钟和会话同步', async () => {
  const app = await openFixture()
  await app.press('play')
  await app.waitFor('暂停')
  await app.wait(500)
  await app.press('play')
  await app.waitFor('播放')
  const time = () => JSON.parse(snapshot(app)['position'] || '{}').time
  await app.waitUntil(() => time() > 0)
  const before = time()
  const bounds = app.layout('player-progress')!
  expect(bounds.height).toBe(16)
  await app.hover('player-progress')
  await app.waitFor('seek-tip')
  expect(app.texts().some((text) => text.includes(' / 00:20'))).toBe(true)
  expect(app.layout('player-progress-track')!.height).toBe(4)
  expect(app.layout('player-progress-thumb')!.width).toBe(12)
  expect(app.viewStyle('player-progress-thumb')!.opacity).toBe(1)
  await app.dragAndHold('player-progress', { x: bounds.width * 0.19 })
  expect(time()).toBe(before)
  expect(app.texts().some((text) => text.startsWith('00:13 /') || text.startsWith('00:14 /'))).toBe(true)
  await app.drop()
  await app.waitUntil(() => time() > 12 && time() < 16)
  const handle = app.layout('player-progress-thumb')!,
    start = handle.x - bounds.x + 9
  const original = time()
  await app.touch([
    {
      id: 1,
      actions: [
        { type: 'down', target: 'player-progress', position: { x: start, y: 8 } },
        { type: 'move', position: { x: start + (bounds.width - 12) * 0.1, y: 8 } },
        { type: 'up' },
      ],
    },
  ])
  await app.waitUntil(() => time() > original + 1.8)
  expect(Math.abs(time() - original - 2)).toBeLessThan(0.12)
  await app.hover('quality')
  await app.waitFor('seek-tip', { state: 'gone' })
  await app.press('play')
  await app.waitFor('暂停')
  await app.wait(480)
  await app.press('play')
  await app.waitFor('播放')
  expect(time()).toBeGreaterThan(12)
  await app.press('打开播放页')
  await app.waitFor('edge-progress')
  expect(app.layout('edge-progress')!.width).toBe(app.layout('playerbar')!.width)
})

const sample = {
  key: 'bar-1',
  title: '布局样例',
  artist: '测试歌手',
  album: '',
  cover: 'https://example.invalid/{size}/one.jpg',
  duration: 150,
  hash: '',
  albumId: 0,
  id: 0,
}
test('播放加载时播放栏、歌曲行、队列各自居中，完成后恢复图标', async () => {
  let finish!: () => void
  const loading = new Promise<void>((resolve) => (finish = resolve))
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial: { queue: JSON.stringify([sample]), favorites: JSON.stringify([sample]) },
    modules: {
      'noxus-native': {
        'Music.query': () => ({ page: { items: [] } }),
        'Player.load': () => loading,
        'Player.state': () => ({ position: 0, duration: 150, playing: true, seekable: true }),
      },
    },
  })
  await app.waitFor('manage')
  await app.press('nav-favorites')
  await app.waitFor('row-play-0')
  const rect = (id: string) => app.layout(id)!
  const row = rect('row-play-0')
  function centered(id: string, size: number, button: typeof row) {
    const spinner = rect(id)
    expect(spinner.width).toBe(size)
    expect(spinner.height).toBe(size)
    expect(spinner.x + size / 2).toBe(button.x + button.width / 2)
    expect(spinner.y + size / 2).toBe(button.y + button.height / 2)
  }
  expect(rect('play-glyph').width).toBe(20)
  expect(rect('prev-icon').width).toBe(20)
  await app.press('play')
  await app.waitFor('play-spinner')
  centered('play-spinner', 16, rect('play'))
  centered('row-play-0-spinner', 14, row)
  expect(app.viewStyle('play-glyph')?.opacity).toBe(0)
  expect(app.viewStyle('pause-glyph')?.opacity).toBe(0)
  await app.press('queue')
  await app.waitFor('queue-play-0-spinner')
  centered('queue-play-0-spinner', 14, rect('queue-play-0'))
  finish()
  await app.waitFor('暂停此曲')
  expect(app.count('play-spinner')).toBe(0)
  expect(app.count('row-play-0-spinner')).toBe(0)
  expect(app.count('queue-play-0-spinner')).toBe(0)
  expect(app.viewStyle('pause-glyph')?.opacity).toBe(1)
})

test('播放栏按实际宽度预留播放键并收纳，编辑顺序和跨区位置可恢复', async () => {
  const compact = project(382, false, () => true)
  expect(compact.center).toEqual(['prev', 'play', 'next'])
  expect(compact.right).toEqual(['skin'])
  expect(compact.more.includes('timer')).toBe(true)
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    initial: { queue: JSON.stringify([sample]) },
  })
  await app.waitFor('manage')
  await app.press('quality')
  await app.press('无损')
  await app.waitUntil(() => JSON.parse(snapshot(app).playback).quality === 'flac')
  expect(app.layout('quality-popup')!.width).toBe(208)
  expect(app.layout('quality-popup')!.height).toBe(281)
  expect(app.layout('quality-flac')!.height).toBe(52)
  await app.keyboard.press('escape')
  await app.press('播放栏设置')
  await app.press('编辑播放栏布局')
  await app.drag('layout-speed', { x: -42 })
  const order = () => JSON.parse(snapshot(app)['player-layout'] || '{}')
  await app.waitUntil(() => order().center?.[5] === 'speed')
  expect(app.layout('player-layout')!.width).toBe(860)
  await app.press('隐藏播放队列徽标')
  await app.waitFor('player-badge-queue', { state: 'gone' })
  await app.press('显示播放队列徽标')
  await app.waitFor('player-badge-queue')
  const from = app.layout('layout-speed')!,
    to = app.layout('chips-more')!
  await app.dragAndHold('layout-speed', { x: to.x + 15 - from.x, y: to.y + 30 - from.y })
  await app.waitFor('player-layout-drag')
  await app.drop()
  await app.waitFor('player-layout-drag', { state: 'gone' })
  await app.waitUntil(() => order().more?.includes('speed'))
  expect(app.count('speed')).toBe(0)
  await app.press('返回更多功能')
  await app.press('倍速')
  await app.waitFor('播放倍速')
  await app.keyboard.press('escape')
  await app.press('播放栏设置')
  await app.press('编辑播放栏布局')
  await app.press('恢复默认')
  await app.keyboard.press('escape')
  await app.waitFor('speed')
  await app.press('mode')
  await app.press('单曲循环')
  await app.waitUntil(() => JSON.parse(snapshot(app)['playback'] || '{}').mode === 1)
  await app.wheel('volume', { y: -40 })
  await app.waitUntil(() => JSON.parse(snapshot(app)['playback'] || '{}').volume === 62)
})
test('全屏播放展开、收起和切换皮肤保持路由，封面与歌词按 Next 的布局落位', async () => {
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    clock: {},
    initial: { queue: JSON.stringify([sample]) },
  })
  await app.waitFor('manage')
  await app.press('nav-history')
  await app.press('后退')
  await app.waitFor('manage')
  await app.press('打开播放页')
  await app.waitFor('playback-page')
  await app.clock!.runFor(500)
  const layout = (id: string) => app.layout(id)!
  const near = (v: number, target: number) => expect(Math.abs(v - target)).toBeLessThan(1.1)
  near(layout('playerbar').y, 662)
  near(layout('playerbar').x, 0)
  near(layout('playerbar').width, 1150)
  near(layout('playback-cover').width, 358.275)
  near(layout('playback-cover').x, 79.6125)
  near(layout('playback-cover').y, 101.3625)
  near(layout('playback-metadata').y, 483.6375)
  near(layout('playback-viewport').x, 517.5)
  near(layout('playback-viewport').height, 510)
  near(layout('lyric-tools').x, 1098)
  near(layout('lyric-tools').y, 104)
  near(layout('player-center').width, 290)
  expect(layout('收起播放页').x).toBeLessThan(135)
  await app.press('换肤')
  await app.press('lyric-skin-lyric')
  expect(app.count('playback-cover')).toBe(0)
  near(layout('playback-viewport').width, 836)
  await app.press('lyric-skin-fullCover')
  await app.waitFor('playback-wall-image')
  await app.press('lyric-skin-cover')
  await app.keyboard.press('escape')
  expect(app.count('playback-page')).toBe(1)
  await app.setViewport(1420, 860)
  near(layout('playback-cover').width, 430)
  near(layout('edge-progress').width, 1420)
  await app.keyboard.press('escape')
  await app.clock!.runFor(400)
  await app.waitFor('playback-page', { state: 'gone' })
  expect(app.enabled('前进')).toBe(true)
  expect(app.count('打开播放页')).toBe(1)
  const narrow = playbackStage(640, 650, false, 'cover', true)
  expect(narrow.metadata).toBe(false)
  expect(narrow.top + narrow.size).toBeLessThan(narrow.lyricTop)
})

test('标题栏更多应用支持固定、拖动与恢复，播放器浮层对照边距与行高', async () => {
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    clock: {},
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  const layout = (id: string) => app.layout(id)!
  const near = (value: number, expected: number) => expect(Math.abs(value - expected)).toBeLessThan(1.1)
  async function check(anchor: string, name: string, width: number, height: number, below = false) {
    await app.press(anchor)
    await app.waitFor(name)
    await app.clock!.runFor(210)
    const box = layout(name),
      trigger = layout(anchor)
    console.info('popup geometry', name, JSON.stringify(box), JSON.stringify(trigger))
    near(box.width, width)
    near(box.height, height)
    near(
      box.x,
      below
        ? trigger.x + trigger.width - width
        : Math.min(1138 - width, trigger.x + (trigger.width - width) / 2),
    )
    near(below ? box.y - trigger.y - trigger.height : trigger.y - box.y - box.height, 8)
    expect(app.count(name + ' >> 关闭')).toBe(0)
  }
  near(layout('more').x, 1058)
  near(layout('player-badge-queue').height, 18)
  near(layout('player-badge-queue').y, layout('queue').y - 5)
  expect(app.count('player-badge-strip >> OFF')).toBe(1)
  await app.press('strip')
  await app.waitFor('player-badge-strip >> ON')
  expect(!!app.window('strip').state()).toBe(true)
  const desktopBadge = layout('player-badge-strip')
  near(desktopBadge.x, layout('strip').x + layout('strip').width - desktopBadge.width * 0.65)
  await app.press('strip')
  await app.waitFor('player-badge-strip >> OFF')
  await app.press('strip')
  await app.window('strip').pressClose()
  await app.waitFor('player-badge-strip >> OFF')
  await check('more', 'titlebar-more', 280, 304, true)
  expect(app.texts()).toContain('更多应用')
  near(layout('title-row-recognize').height, 38)
  near(layout('title-row-tasks').y - layout('title-row-recognize').y, 41)
  await app.press('固定新歌速递')
  await app.waitFor('action-new-song')
  await app.drag('title-app-new-song', { y: -41 })
  await app.waitUntil(() => snapshot(app).toolbar === '["recognize","new-song","tasks"]')
  await app.press('取消固定新歌速递')
  await app.waitFor('action-new-song', { state: 'gone' })
  await app.press('restore-titlebar')
  await app.waitUntil(() => snapshot(app).toolbar === '["recognize","tasks"]')
  await app.keyboard.press('escape')
  await check('播放栏设置', 'playerbar-more', 280, 181)
  expect(app.texts()).toContain('更多功能')
  expect(app.texts()).toContain('伴唱')
  expect(app.count('more-wallpaper')).toBe(0)
  expect(app.texts()).toContain('投放')
  expect(app.count('playerbar-more >> 本地音乐')).toBe(0)
  near(layout('more-ab-loop').height, 38)
  expect(app.count('more-ab-loop >> OFF')).toBe(1)
  await app.press('more-accompaniment')
  await app.waitFor('accompaniment-popup')
  near(layout('accompaniment-popup').width, 320)
  near(layout('accompaniment-popup').height, 179)
  expect(app.texts()).toContain('请先选择歌曲')
  await check('volume', 'volume-popup', 320, 179)
  near(layout('volume-panel').width, 280)
  near(layout('volume-track').width, 268)
  near(layout('volume-reference').x + 19, layout('volume-track').x + (268 * 2) / 3)
  await app.drag('调整音量', { x: 135 })
  await app.waitFor('boost-mark')
  near(layout('boost-mark').width, 5)
  expect(app.viewStyle('boost-mark')!.backgroundColor).toBe('#f59e0bff')
  const level = () => JSON.parse(snapshot(app).playback).volume
  await app.waitUntil(() => level() > 100)
  near(layout('volume-gain-fill').width, ((level() - 100) * 268) / 150)
  await app.press('静音')
  await app.waitUntil(() => level() === 0)
  await app.press('取消静音')
  await app.waitUntil(() => level() > 100)
  await app.press('volume-reference')
  await app.waitUntil(() => JSON.parse(snapshot(app).playback).volume === 100)
  await app.press('音量与软件增益说明')
  expect(layout('volume-popup').height).toBeGreaterThan(220)
  await check('speed', 'speed-popup', 360, 124)
  await app.hover('speed-reset')
  expect(app.texts()).toContain('重置')
  await app.press('1.25x')
  await app.waitUntil(() => JSON.parse(snapshot(app).playback).speed === 1.25)
  await app.press('speed-reset')
  await app.waitUntil(() => JSON.parse(snapshot(app).playback).speed === 1)
  await check('mode', 'mode-popup', 184, 162)
  near(layout('mode-2').y - layout('mode-0').y, 38)
  await app.press('随机播放')
  await app.waitFor('mode-popup', { state: 'gone' })
  expect(JSON.parse(snapshot(app).playback).mode).toBe(2)
})

test('歌词来源、翻译音译、偏移和原时间双击跳转', async () => {
  const encoded = btoa(
    JSON.stringify({
      content: [
        { type: 1, language: 0, lyricContent: [['test translation']] },
        { type: 0, lyricContent: [['test phonetic']] },
      ],
    }),
  )
  const raw = '[language:' + encoded + ']\n[0,3000]<0,3000,0>测试行\n[5000,1000]<0,1000,0>跳转目标'
  expect(parseLyrics(raw)[0].translation).toBe('test translation')
  const seeks: number[] = []
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    initial: { queue: JSON.stringify([sample]), 'lyric-offset/bar-1': '300' },
    modules: {
      'noxus-native': {
        'Music.query': (op: string) =>
          op === 'lyric_candidates'
            ? [{ title: sample.title, artist: sample.artist, source_id: 's', access_key: 'test-only' }]
            : op === 'lyric_document'
              ? raw
              : op === 'lyrics'
                ? '[00:00]初始行'
                : { page: { items: [] } },
        'Player.load': () => {},
        'Player.pause': () => {},
        'Player.play': () => {},
        'Player.seek': (_: number, n: number) => {
          seeks.push(n)
        },
        'Player.state': () => ({ position: 0, duration: 150, playing: true, seekable: true }),
      },
    },
  })
  await app.waitFor('manage')
  await app.press('play')
  await app.waitFor('暂停')
  await app.waitUntil(() => app.viewStyle('pause-glyph')?.opacity === 1)
  await app.press('play')
  await app.waitFor('播放')
  await app.waitUntil(() => app.viewStyle('play-glyph')?.opacity === 1)
  expect(app.viewStyle('pause-glyph')?.opacity).toBe(0)
  await app.press('打开播放页')
  await app.waitFor('初始行')
  await app.press('选择歌词')
  await app.press('搜索歌词')
  await app.press('lyric-source-0')
  await app.waitFor('测试行')
  expect(app.layout('lyric-source')!.width).toBe(800)
  await app.keyboard.press('escape')
  await app.waitFor('lyric-source-leaving', { state: 'gone' })
  expect(app.count('测试行')).toBe(0)
  await app.waitFor('初始行')
  await app.press('选择歌词')
  await app.press('搜索歌词')
  await app.press('lyric-source-0')
  await app.waitFor('测试行')
  await app.press('应用')
  await app.waitFor('lyric-source-leaving', { state: 'gone' })
  await app.press('翻译')
  await app.press('音译')
  await app.waitUntil(() =>
    app.texts().some((t) => t.includes('test translation') && t.includes('test phonetic')),
  )
  await app.press('复制歌词')
  await app.waitFor('copy-row-1')
  await app.press('copy-select-all')
  await app.waitFor('复制已选（2）')
  await app.press('copy-romanization')
  await app.press('复制已选（2）')
  await app.waitUntil(() => app.clipboardItem()?.text === '测试行\ntest translation\n跳转目标')
  await app.waitFor('copy-lyrics', { state: 'gone' })
  await app.press('歌词前进 0.1 秒')
  await app.waitUntil(() => snapshot(app)['lyric-offset/bar-1'] === '400')
  await app.press('lyric-row-1')
  expect(seeks).toEqual([])
  await app.press('lyric-row-1')
  await app.waitUntil(() => seeks.length > 0)
  expect(seeks).toEqual([5])
  await app.waitFor('暂停')
  await app.press('重置单曲偏移')
  await app.waitUntil(() => snapshot(app)['lyric-offset/bar-1'] === '0')
  await app.setLifecycle('background')
  expect(app.count('lyric-list')).toBe(0)
  await app.setLifecycle('active')
  await app.waitFor('lyric-list')
})
test('定时弹窗的预设、自定义、取消和到时状态', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    clock: {},
    platform: 'macos',
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  await app.press('timer')
  expect(app.layout('timer-popup')!.width).toBe(596)
  expect(app.layout('timer-popup')!.height).toBe(459)
  await app.press('10 分钟')
  await app.press('开启定时')
  await app.waitFor('10:00')
  await app.clock!.runFor(1200)
  await app.waitFor('09:59')
  await app.press('自定义时长')
  await app.waitFor('定时分钟')
  await app.press('取消定时')
  expect(app.count('重新计时')).toBe(0)
  await app.press('开启定时')
  await app.clock!.fastForward(601000)
  await app.waitFor('开启定时')
})

test('深色浮层共用双层阴影，切换和取消不会错误关闭后一个菜单', async () => {
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1100,
    height: 650,
    clock: {},
    initial: {
      shell: JSON.stringify({ scheme: 'dark', accent: '#0071e3', rail: true, folds: [] }),
      queue: JSON.stringify([{ ...sample, hash: 'A'.repeat(32), id: 71, albumId: 5 }]),
    },
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  await app.press('播放栏设置')
  await app.clock!.runFor(190)
  const style = app.viewStyle('playerbar-more')!
  expect(style.cornerRadii).toEqual([10, 10, 10, 10])
  expect(style.boxShadow?.length).toBe(2)
  expect(style.backgroundColor).toBe('#29292bff')
  await app.press('more-share')
  await app.waitUntil(() => !!app.clipboardItem()?.text)
  expect(app.clipboardItem()!.text).toContain(
    'target=echomusicnext%3A%2F%2Fsong%2F' + 'a'.repeat(32) + '%3FalbumAudioId%3D71%26albumId%3D5',
  )
  await app.press('volume')
  await app.press('speed')
  await app.press('volume')
  await app.clock!.runFor(240)
  expect(app.count('speed-popup')).toBe(0)
  expect(app.count('volume-popup')).toBe(1)
  await app.keyboard.press('escape')
  await app.clock!.runFor(160)
  expect(app.count('volume-popup')).toBe(0)
})

test('弹窗内部控件排版、字重、图标与选中态', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    clock: {},
    initial: { queue: JSON.stringify([sample]) },
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  const rect = (id: string) => app.layout(id)!
  let panel = ''
  async function show(button: string, id: string) {
    await app.press(button)
    await app.waitFor(id)
    await app.clock!.runFor(190)
    panel = id
  }
  function at(id: string, x: number, y: number, width: number, height: number) {
    const b = rect(id),
      base = rect(panel)
    const actual = [b.x - base.x, b.y - base.y, b.width, b.height],
      expected = [x, y, width, height]
    if (actual.some((v, i) => Math.abs(v - expected[i]) > 1))
      throw Error(id + ' ' + JSON.stringify(actual) + ' expected ' + JSON.stringify(expected))
  }
  function font(text: string, size: number, weight: number, owner = panel) {
    const style = app.spanStyle('id:' + owner + ' >> text:' + text)
    expect([style.fontSize, style.fontWeight]).toEqual([size, weight])
    return style
  }
  await show('more', 'titlebar-more')
  font('更多应用', 13, 600)
  font('恢复默认', 12, 400)
  font('任务中心', 13, 500)
  at('restore-titlebar', 204, 8, 64, 28)
  at('title-icon-tasks', 18, 103, 20, 20)
  at('title-label-tasks', 48, 105, 178, 16)
  at('title-pin-tasks', 240, 97, 32, 32)
  at('title-pin-tasks-icon', 247, 104, 18, 18)
  await app.hover('title-app-tasks')
  expect(font('任务中心', 13, 500).color).toBe('#0071e3ff')
  await app.dragAndHold('title-app-tasks', { y: 41 })
  await app.waitFor('title-reorder-card')
  at('title-reorder-slot', 11, 55, 258, 34)
  await app.drop()
  await app.waitFor('title-reorder-card', { state: 'gone' })
  await app.press('restore-titlebar')
  await show('播放栏设置', 'playerbar-more')
  font('更多功能', 13, 600)
  at('edit-player-layout', 240, 8, 28, 28)
  at('edit-player-layout-icon', 246, 14, 16, 16)
  const ab = rect('more-ab-loop')
  at('more-ab-loop-slot', 18, ab.y - rect(panel).y + 9.5, 22, 19)
  font('AB 循环', 13, 500)
  font('OFF', 10, 400, 'more-ab-loop')
  await show('编辑播放栏布局', 'player-layout')
  expect(app.count('playerbar-more')).toBe(0)
  at('player-layout-back', 16, 8, 28, 28)
  at('player-layout-board', 8, 73, 844, 306)
  at('zone-left', 30, 141, 228, 98)
  at('zone-center', 270, 141, 320, 98)
  at('zone-more', 28, 281, 804, 80)
  at('layout-speed', 518, 197, 34, 34)
  at('layout-icon-speed', 526, 205, 18, 18)
  font('更多', 11, 800)
  await app.keyboard.press('escape')
  await show('volume', 'volume-popup')
  at('volume-mute', 52, 23, 28, 28)
  at('volume-mute-icon', 58, 29, 16, 16)
  at('volume-info-icon', 279, 133, 14, 14)
  at('volume-track', 26, 78, 268, 4)
  at('volume-reference', 186, 92, 38, 22)
  at('volume-status', 20, 121, 280, 38)
  font('音量', 13, 600, 'volume-heading')
  expect(font('60', 26, 400, 'volume-value').lineHeight).toBe(34)
  font('%', 11, 400, 'volume-value')
  await show('speed', 'speed-popup')
  at('speed-reset', 300, 14, 44, 22)
  at('speed-slider-row', 16, 48, 328, 24)
  const rates = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]
  const left = [16, 63, 117, 161, 213, 257, 303]
  rates.forEach((n, i) => at('speed-preset-' + n, left[i], 84, [41, 48, 38, 46, 38, 40, 41][i], 28))
  font('倍速播放', 11, 700)
  font('0.75x', 11, 600, 'speed-preset-0.75')
  await app.press('0.75x')
  await app.clock!.runFor(150)
  expect(app.accessibility('speed-preset-0.75')?.selected).toBe(true)
  expect(font('0.75x', 11, 600, 'speed-preset-0.75').color).toBe('#0071e3ff')
  await show('mode', 'mode-popup')
  at('mode-0', 6, 44, 172, 36)
  at('mode-icon-0', 16, 52, 20, 20)
  at('mode-label-0', 46, 53, 98, 18)
  at('mode-check', 154, 55, 14, 14)
  font('列表循环', 12, 400)
  await show('quality', 'quality-popup')
  at('quality-standard', 6, 61, 196, 52)
  font('音质选择', 12, 700)
  font('标准', 13, 600, 'quality-standard')
  font('SD', 10, 600)
  const tag = rect('quality-tag-standard')
  expect(tag.height).toBe(18)
  expect(tag.x + tag.width - rect(panel).x).toBe(170)
  await show('timer', 'timer-popup')
  at('timer-summary', 20, 80, 227, 108)
  at('timer-duration-10', 20, 204, 51, 60)
  at('timer-duration-60', 196, 204, 51, 60)
  at('timer-action-pause', 292, 104, 284, 58)
  at('timer-icon-pause', 304, 124, 18, 18)
  at('timer-action-check', 548, 125, 16, 16)
  at('timer-finish', 422, 329, 44, 24)
  at('timer-finish-knob', 426, 333, 16, 16)
  at('timer-custom', 20, 276, 227, 38)
  at('timer-start', 504, 403, 72, 36)
  font('定时关闭', 15, 700)
  font('暂停播放', 12, 600)
  font('10', 17, 700, 'timer-duration-10')
  await show('effects', 'effect-popup')
  at('effect-tab-0', 6, 12, 76, 32)
  at('effect-tab-4', 6, 156, 76, 32)
  at('songEffect-0', 104, 259, 135, 46)
  at('accompaniment-mix', 152, 75, 36, 20)
  font('钢琴', 12, 600)
  await show('effect-tab-1', 'effect-popup')
  font('自定义调节', 14, 700)
  font('31', 10, 700)
  at('equalizerPreset-0', 104, 290, 135, 46)
  at('equalizerPreset-7', 247, 398, 134, 46)
  at('band-31 均衡增益', 104, 56, 28, 189)
})

test('定时数字输入、取消草稿、步进边界和减少动态效果', async () => {
  const app = await open('./App.tsx', {
    width: 1100,
    height: 650,
    platform: 'macos',
    clock: {},
    reducedMotion: true,
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  await app.press('timer')
  await app.press('退出应用')
  await app.keyboard.press('escape')
  expect(app.count('timer-popup')).toBe(0)
  await app.press('timer')
  expect(app.accessibility('timer-action-pause')?.selected).toBe(true)
  await app.press('自定义时长')
  expect(app.layout('定时分钟')!.width).toBe(110)
  expect(app.value('timer-input')).toBe('30')
  await app.press('增加一分钟')
  expect(app.value('timer-input')).toBe('31')
  await app.press('减少一分钟')
  await app.clear('timer-input')
  await app.type('timer-input', '567')
  await app.submit('timer-input')
  expect(app.value('timer-input')).toBe('180')
  await app.clear('timer-input')
  await app.type('timer-input', '23')
  await app.keyboard.press('up')
  expect(app.value('timer-input')).toBe('24')
  await app.keyboard.press('down')
  expect(app.value('timer-input')).toBe('23')
  await app.clear('timer-input')
  await app.type('timer-input', '42')
  await app.keyboard.press('escape')
  expect(app.value('timer-input')).toBe('23')
  await app.clear('timer-input')
  await app.type('timer-input', '2')
  await app.submit('timer-input')
  await app.press('timer-finish')
  expect(app.accessibility('timer-finish')?.checked).toBe('true')
  await app.press('timer-start')
  await app.waitFor('02:00')
  expect(app.spanStyle('text:02:00').fontSize).toBe(36)
  await app.press('增加一分钟')
  await app.waitFor('03:00')
  await app.press('取消定时')
  await app.press('20 分钟')
  expect(app.count('timer-input')).toBe(0)
  await app.keyboard.press('escape')
  expect(app.count('timer-popup')).toBe(0)
})
