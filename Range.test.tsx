import { coverUrl, coverPixels } from './src/ui/coverSource'
import { expect, test } from 'nsh/test'
import { Library, type LibraryView } from 'noxus-native'
import { open, reads, snapshot } from './tests/open'

for (const shelf of ['favorites', 'queue/default', 'history', 'files']) {
  const queue = shelf === 'queue/default'
  test(
    '持续滚动 ' + shelf,
    async () => {
      const list = queue ? 'queue-list' : 'song-table'
      const row = queue ? 'queue-drag-' : 'song-row-'
      const height = queue ? 56 : 60
      const app = await open('./App.tsx', {
        width: 1150,
        height: 750,
        clock: {},
        platform: 'macos',
        shelves: [{ shelf, count: shelf === 'history' ? 1200 : 5000, padding: 256, prefix: '长列表' }],
        modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
      })
      await app.waitFor('manage')
      expect(reads().length).toBe(0)
      if (shelf === 'files') {
        await app.press('设置')
        await app.press('settings-player')
        await app.press('查看本地音乐')
      } else await app.press(queue ? 'queue' : 'nav-' + shelf)
      await app.waitFor(row + 0)
      if (shelf === 'favorites') expect(app.count('取消喜欢')).toBeGreaterThan(0)
      const bounds = app.layout(list)!
      const inset = app.layout(row + 0)!.y - bounds.y
      const end = Math.floor((bounds.height - inset) / height) - 1
      const times: number[] = [],
        missing: number[] = []
      let pos = 0
      for (const step of [1, 3, 5, -3, -4]) {
        for (let i = 0; i < 10; i++) {
          const start = Date.now()
          await app.wheel(list, { y: height * step })
          times.push(Date.now() - start)
          pos += step
          expect(app.texts()).toContain('长列表' + (pos + end + 1))
          for (let j = queue ? 0 : Math.max(-2, -pos); j <= end; j++) {
            const b = app.layout(row + (pos + j))
            if (!b) missing.push(pos + j)
            else expect(Math.abs(b.y - bounds.y - inset - height * j)).toBeLessThan(1)
          }
        }
      }
      times.sort((a, b) => a - b)
      const ranges = reads().filter((r) => r[0] === shelf)
      console.log(
        shelf,
        JSON.stringify({
          inset,
          end,
          missing: missing.length,
          p50: times[25],
          p95: times[47],
          count: ranges.length,
          total: ranges.reduce((n, r) => n + r[2], 0),
          maxRead: Math.max(...ranges.map((r) => r[2])),
        }),
      )
      expect(missing).toEqual([])
      expect(ranges.reduce((n, r) => n + r[2], 0)).toBeLessThan(230)
      await app.wheel(list, { y: height * 800 })
      await app.waitFor(row + 820)
      expect(app.texts()).toContain('长列表821')
      expect(app.count(row + 20)).toBe(0)
      expect(
        reads()
          .slice(ranges.length)
          .every(([, start, n]) => start > 760 && start < 850 && n <= 48),
      ).toBe(true)
      await app.wheel(list, { y: height * -800 })
      await app.waitFor(row + 20)
      expect(app.texts()).toContain('长列表21')
      expect(ranges.every(([, start, size]) => size <= 48 && start < 150)).toBe(true)
    },
    60000,
  )
}

test('读取跨过两次滚轮输入时仍显示重叠的行', async () => {
  let frame = 0
  const pending: { due: number; release: () => void }[] = []
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    clock: {},
    platform: 'macos',
    shelves: [{ shelf: 'favorites', count: 1200, prefix: '延迟' }],
    modules: {
      'noxus-native': {
        'Music.query': () => ({ page: { items: [] } }),
        'Library.rows': async (view: LibraryView, start: number, size: number) => {
          const rows = await Library.rows(view, start, size)
          if (frame > 0) await new Promise<void>((release) => pending.push({ due: frame + 2, release }))
          return rows
        },
      },
    },
  })
  await app.waitFor('manage')
  await app.press('nav-favorites')
  await app.waitFor('song-row-0')
  const missing: number[] = []
  let held = 0
  let pos = 0
  for (frame = 1; frame <= 18; frame++) {
    while (pending.length && pending[0].due <= frame) {
      pending.shift()!.release()
      held++
    }
    const step = frame <= 10 ? 3 : 6
    pos += step
    await app.wheel('song-table', { y: step * 60 })
    for (let j = -2; j <= 4; j++) if (!app.layout('song-row-' + (pos + j))) missing.push(pos + j)
  }
  frame = 0
  for (const job of pending) job.release()
  await app.waitFor('延迟83')
  console.log(
    'delayed',
    JSON.stringify({ held, missing: missing.length, reads: reads().map((r) => r.slice(1)) }),
  )
  expect(held).toBeGreaterThan(1)
  expect(missing).toEqual([])
}, 60000)

test('本机筛选降序后深跳和批量抽屉共享顺序，全选排除一首只回读窗口', async () => {
  const app = await open('./App.tsx', {
    width: 1100,
    height: 650,
    clock: {},
    platform: 'macos',
    shelves: [{ shelf: 'favorites', count: 5000, prefix: '筛选' }],
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  await app.press('nav-favorites')
  await app.waitFor('song-row-0')
  await app.type('library-filter', '双数')
  await app.waitFor('筛选2')
  await app.press('sort-4')
  await app.waitFor('song-row-0')
  await app.press('sort-4')
  await app.waitFor('筛选5000')
  await app.wheel('song-table', { y: 60 * 1800 })
  await app.waitFor('筛选1400')
  await app.press('批量')
  await app.waitFor('batch-0')
  await app.press('batch-all')
  await app.press('batch-0')
  expect(app.texts()).toContain('2499/2500')
  for (let i = 1; i <= 12; i++) {
    await app.wheel('batch-list', { y: 64 * 4 })
    expect(app.count('batch-' + (i * 4 + 3))).toBe(1)
  }
  await app.wheel('batch-list', { y: 64 * 1900 })
  await app.waitFor('batch-1948')
  expect(app.texts()).toContain('筛选1104')
  await app.press('batchAddTo')
  await app.waitFor('addToTarget-queue/default')
  await app.press('addToTarget-queue/default')
  await app.waitFor('添加成功')
  await app.wait(200)
  await app.keyboard.press('escape')
  await app.press('queue')
  await app.waitFor('queue-drag-0')
  expect(app.texts()).toContain('筛选4998')
  expect(reads().every(([, start, size]) => size <= 48 && (start < 100 || start > 1750))).toBe(true)
})

test('共享歌曲表的会话库连续正反滚动复用可见行', async () => {
  const app = await open('./tests/DatasetFixture.tsx', {
    width: 920,
    height: 648,
    clock: {},
    platform: 'macos',
  })
  await app.waitFor('测试歌曲1')
  let offset = 0
  for (const step of [1, 4, -3]) {
    for (let i = 0; i < 12; i++) {
      await app.wheel('song-table', { y: step * 60 })
      offset += step
      expect(app.texts()).toContain('测试歌曲' + (offset + 1))
      expect(app.texts()).toContain('测试歌曲' + (offset + 10))
    }
  }
  const peak = Number(
    app
      .texts()
      .find((t) => t.startsWith('缓冲峰值'))
      ?.slice(4),
  )
  expect(peak).toBeLessThan(40)
})

test('大幅跳转不等待旧区域，迟到的结果不会覆盖当前位置', async () => {
  let unlock: (() => void) | undefined
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    clock: {},
    platform: 'macos',
    shelves: [{ shelf: 'favorites', count: 5000, prefix: '跳转' }],
    modules: {
      'noxus-native': {
        'Music.query': () => ({ page: { items: [] } }),
        'Library.rows': async (view: LibraryView, start: number, size: number) => {
          const rows = await Library.rows(view, start, size)
          if (start > 100 && start < 500)
            await new Promise<void>((r) => {
              unlock = r
            })
          return rows
        },
      },
    },
  })
  await app.waitFor('manage')
  await app.press('nav-favorites')
  await app.waitFor('跳转1')
  await app.wheel('song-table', { y: 60 * 200 })
  expect(!!unlock).toBe(true)
  try {
    expect(app.layout('song-skeleton-row-200')?.height).toBe(60)
    await app.wheel('song-table', { y: 60 * 2200 })
    await app.waitFor('跳转2401')
  } finally {
    unlock?.()
  }
  await app.wheel('song-table', { y: 60 })
  expect(app.texts()).toContain('跳转2402')
  expect(app.count('跳转201')).toBe(0)
  expect(reads().length).toBeLessThan(6)
})

test('从其他页面返回深处时直接恢复歌曲窗口与吸顶位置', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    clock: {},
    platform: 'macos',
    shelves: [{ shelf: 'favorites', count: 5000, prefix: '返回' }],
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  await app.press('nav-favorites')
  await app.waitFor('song-row-0')
  await app.wheel('song-table', { y: 60 * 4000 + 13 })
  await app.waitFor('返回4001')
  const before = app.layout('song-row-4000')!.y
  await app.press('nav-history')
  await app.waitFor('暂无播放历史')
  const pos = reads().length
  await app.press('后退')
  await app.waitFor('返回4001')
  expect(Math.abs(app.layout('song-row-4000')!.y - before)).toBeLessThan(1)
  const ranges = reads().slice(pos)
  expect(ranges.length).toBeGreaterThan(0)
  expect(ranges.map(([, start]) => start).filter((start) => start < 3950 || start > 4050)).toEqual([])
})

test('打开长队列直接定位恢复曲目，筛选和清除后仍能定位', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    clock: {},
    platform: 'macos',
    shelves: [{ shelf: 'queue/default', count: 5000, index: 4000, prefix: '定位' }],
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  expect(reads().length).toBe(0)
  await app.press('queue')
  await app.waitFor('queue-drag-4000')
  const list = app.layout('queue-list')!
  const y = app.layout('queue-drag-4000')!.y
  expect(y).toBeGreaterThan(list.y)
  expect(y + 56).toBeLessThan(list.y + list.height)
  expect(
    reads()
      .map(([, start]) => start)
      .filter((start) => start < 3950 || start > 4050),
  ).toEqual([])
  await app.keyboard.press('mod+f')
  await app.type('搜索队列', '定位4002')
  await app.waitFor('queue-drag-0')
  expect(app.texts()).toContain('定位4002')
  await app.press('定位当前歌曲')
  await app.waitFor('queue-drag-4000')
})

test('连续一百帧不等待读取，逐帧检查会话库全部可见行', async () => {
  const app = await open('./tests/DatasetFixture.tsx', {
    width: 1100,
    height: 648,
    clock: {},
    platform: 'macos',
  })
  await app.waitFor('测试歌曲1')
  app.clock!.pause()
  await app.press('连续滚动')
  const positions: number[] = [],
    missing: number[] = []
  for (let frame = 0; frame < 105; frame++) {
    await app.clock!.runFor(16)
    const pos = Number(
      app
        .texts()
        .find((s) => s.startsWith('首行'))
        ?.slice(2),
    )
    if (pos === positions[positions.length - 1]) continue
    positions.push(pos)
    const titles = new Set(app.texts())
    for (let i = pos; i < pos + 10; i++) {
      if (
        !app.layout('song-row-' + i) ||
        !app.layout('song-cover-' + i + '-image') ||
        !titles.has('测试歌曲' + (i + 1))
      )
        missing.push(i)
    }
  }
  console.log(
    'stream',
    JSON.stringify({
      samples: positions.length,
      last: positions[positions.length - 1],
      max: Math.max(...positions),
      missing,
    }),
  )
  expect(positions.length).toBe(100)
  expect(Math.max(...positions)).toBe(240)
  expect(positions[positions.length - 1]).toBe(120)
  expect(missing).toEqual([])
})

function metric(texts: string[], prefix: string) {
  return Number(texts.find((s) => s.startsWith(prefix))?.slice(prefix.length))
}
test('卡片网格逐帧正反滚动与深跳只读取窗口', async () => {
  const app = await open('./tests/CardRangeFixture.tsx', {
    width: 920,
    height: 650,
    platform: 'macos',
    clock: {},
  })
  await app.waitFor('tile-0')
  const top = app.layout('tile-0')!.y
  const missing: number[] = []
  const positions: number[] = []
  app.clock!.pause()
  await app.press('连续滚动')
  for (let i = 0; i < 105; i++) {
    await app.clock!.runFor(16)
    const texts = app.texts()
    const row = metric(texts, '行')
    if (row === positions[positions.length - 1]) continue
    positions.push(row)
    for (let k = 0; k < 8; k++) {
      const index = row * 4 + k
      const box = app.layout('tile-' + index)
      if (
        !box ||
        !app.layout('tile-' + index + '-cover-image') ||
        !texts.includes('专辑' + index) ||
        Math.abs(box.y - top - Math.floor(k / 4) * 293) > 1
      )
        missing.push(index)
    }
  }
  console.log(
    'grid',
    JSON.stringify({
      positions: positions.length,
      missing: missing.slice(0, 18),
      metrics: app.texts().slice(0, 8),
    }),
  )
  expect(positions.length).toBe(100)
  expect(positions[99]).toBe(20)
  expect(Math.max(...positions)).toBe(60)
  expect(missing).toEqual([])
  expect(metric(app.texts(), '峰值')).toBeGreaterThan(0)
  expect(metric(app.texts(), '读取')).toBeLessThan(100)
  expect(metric(app.texts(), '峰值')).toBeLessThan(37)
  expect(metric(app.texts(), '批次')).toBeLessThan(37)
  await app.press('跳转')
  await app.waitFor('tile-1728')
  expect(app.texts()).toContain('专辑1728')
  expect(app.count('tile-80')).toBe(0)
})
test('卡片横向轮播持续正反滚轮复用相邻项', async () => {
  const app = await open('./tests/CardRangeFixture.tsx', {
    width: 920,
    height: 650,
    platform: 'macos',
    clock: {},
  })
  await app.waitFor('tile-0')
  await app.press('轮播')
  await app.waitFor('slide-0')
  const x = app.layout('slide-0')!.x
  let start = 0
  const missing: number[] = []
  for (const step of [1, -1]) {
    for (let i = 0; i < 40; i++) {
      await app.wheel('slides-fixture', { x: 220 * step, y: 0 })
      start += step
      const texts = app.texts()
      for (let k = 0; k < 4; k++) {
        const index = start + k
        const box = app.layout('slide-' + index)
        if (
          !box ||
          !app.layout('slide-' + index + '-cover-image') ||
          !texts.includes('专辑' + index) ||
          Math.abs(box.x - x - k * 220) > 1
        )
          missing.push(index)
      }
    }
  }
  console.log('slides', JSON.stringify({ missing: missing.slice(0, 18), metrics: app.texts().slice(0, 8) }))
  expect(missing).toEqual([])
  expect(metric(app.texts(), '峰值')).toBeGreaterThan(0)
  expect(metric(app.texts(), '读取')).toBeLessThan(80)
  expect(metric(app.texts(), '峰值')).toBeLessThan(12)
  expect(metric(app.texts(), '批次')).toBeLessThan(12)
})

test('卡片分组只显示三首，点击可将整组加入播放队列', async () => {
  const app = await open('./tests/HomeLoadingFixture.tsx', {
    width: 920,
    height: 820,
    platform: 'macos',
    reducedMotion: true,
    modules: {
      'noxus-native': {
        'Music.query': () => '',
        'Player.load': () => {
          throw Error('离屏跳过音频设备')
        },
      },
    },
  })
  await app.press('完成加载')
  await app.waitFor('group-0-track-2')
  expect(app.count('group-0-track-3')).toBe(0)
  await app.press('group-0-track-1')
  await app.waitUntil(() => JSON.parse(snapshot(app).queue).length === 6)
  expect(JSON.parse(snapshot(app).queue).map((t: { title: string }) => t.title)).toEqual(
    Array.from({ length: 6 }, (_, i) => '加载完成' + i),
  )
  expect(JSON.parse(snapshot(app).position).index).toBe(1)
})
test('卡片轮播离开纵向视口后释放内容，回滚恢复滑动位置', async () => {
  const app = await open('./tests/ExploreFixture.tsx', {
    width: 920,
    height: 550,
    platform: 'macos',
    reducedMotion: true,
  })
  await app.waitFor('recommended-0-card-0')
  const x = app.layout('recommended-0-card-0')!.x
  expect(app.count('slides-albums-all')).toBe(0)
  await app.hover('recommended-0-card-0')
  await app.press('next-recommended-0')
  await app.waitUntil(() => Math.abs(app.layout('recommended-0-card-1')!.x - x) < 1)
  await app.scroll('playlist-square', 600)
  await app.waitFor('albums-all-card-0')
  expect(app.count('slides-recommended-0')).toBe(0)
  await app.scroll('playlist-square', -600)
  await app.waitFor('recommended-0-card-1')
  await app.waitUntil(() => Math.abs(app.layout('recommended-0-card-1')!.x - x) < 1)
  expect(app.count('slides-albums-all')).toBe(0)
})

test('卡片分页去重后保留原视口，切换类型不复用旧专辑', async () => {
  const app = await open('./tests/SearchFixture.tsx', {
    width: 920,
    height: 680,
    platform: 'macos',
    reducedMotion: true,
  })
  await app.type('search', '分页卡片')
  await app.submit('search')
  await app.waitFor('song-row-1')
  await app.press('专辑')
  await app.waitFor('已加载 40 / 118')
  await app.waitFor('result-card-0')
  const first = app.layout('result-card-0')!.y
  await app.wheel('result-grid', { y: 293 * 4 })
  await app.waitFor('result-card-16')
  await app.press('load-more')
  await app.waitFor('已加载 79 / 118')
  expect(Math.abs(app.layout('result-card-16')!.y - first)).toBeLessThan(1)
  await app.wheel('result-grid', { y: 293 * 6 })
  await app.waitFor('result-card-40')
  expect(app.texts()).toContain('专辑号40')
  await app.press('歌单')
  await app.waitFor('歌单结果')
  expect(app.count('result-card-40')).toBe(0)
  expect(app.texts().includes('专辑号0')).toBe(false)
})

test('卡片网格变更列数后连续滚动覆盖上下两端的半行', async () => {
  const app = await open('./tests/CardRangeFixture.tsx', {
    width: 920,
    height: 650,
    platform: 'macos',
    clock: {},
  })
  await app.waitFor('tile-0')
  for (const [width, columns, stride] of [
    [688, 3, 290],
    [1128, 5, 290],
  ]) {
    await app.setViewport(width, 720)
    await app.waitUntil(
      () =>
        app.layout('tile-' + columns)?.x === 24 &&
        app.layout('tile-' + columns)?.y === app.layout('tile-0')!.y + stride,
    )
    const top = app.layout('tile-0')!.y
    let y = 0
    for (const delta of [145, 145, 435, 145, 145, -290, -435, -290]) {
      await app.wheel('grid', { y: delta })
      y += delta
      const titles = app.texts()
      for (let row = Math.floor(y / stride); row * stride < y + 720 - top; row++) {
        for (let col = 0; col < columns; col++) {
          const index = row * columns + col
          const box = app.layout('tile-' + index)!
          expect(box.y).toBe(top + row * stride - y)
          expect(box.x).toBe(24 + col * 220)
          expect(titles).toContain('专辑' + index)
        }
      }
    }
  }
})

function boundImages(app: import('nsh/test').App, prefix: string) {
  const found: string[] = []
  function visit(nodes: ReturnType<typeof app.layoutTree>) {
    for (const n of nodes) {
      if (n.testID?.startsWith(prefix) && n.type === 'image') found.push(n.testID)
      visit(n.children)
    }
  }
  visit(app.layoutTree())
  return found.sort()
}
function ids(prefix: string, start: number, end: number) {
  return Array.from(
    { length: end - start },
    (_, i) => prefix + (start + i) + (prefix === 'song-cover-' ? '-image' : '-cover-image'),
  ).sort()
}
test('封面按可见范围绑定，纵向回收、横向复用和后台恢复', async () => {
  const app = await open('./tests/CardRangeFixture.tsx', {
    width: 920,
    height: 650,
    platform: 'macos',
    clock: {},
  })
  await app.waitFor('tile-0-cover-image')
  expect(boundImages(app, 'tile-')).toEqual(ids('tile-', 0, 12))
  await app.wheel('grid', { y: 293 * 3 })
  await app.waitFor('tile-12-cover-image')
  // Padding leaves the previous row partially visible, plus a warm row each side.
  expect(boundImages(app, 'tile-')).toEqual(ids('tile-', 4, 24))
  await app.setLifecycle('background')
  expect(boundImages(app, 'tile-')).toEqual([])
  await app.setLifecycle('active')
  expect(boundImages(app, 'tile-')).toEqual(ids('tile-', 4, 24))
  await app.press('轮播')
  await app.waitFor('slide-0-cover-image')
  expect(boundImages(app, 'tile-')).toEqual([])
  expect(boundImages(app, 'slide-')).toEqual(ids('slide-', 0, 5))
  await app.wheel('slides-fixture', { x: 220 * 3, y: 0 })
  expect(boundImages(app, 'slide-')).toEqual(ids('slide-', 2, 8))
  await app.failImages('https://example.invalid/*/tile-3.jpg')
  expect(boundImages(app, 'slide-')).toEqual(ids('slide-', 2, 8).filter((id) => id !== 'slide-3-cover-image'))
  expect(app.layout('slide-3-cover')!.width).toBe(200)
  await app.wheel('slides-fixture', { x: 220 * 8, y: 0 })
  await app.waitFor('slide-11-cover-image')
  expect(boundImages(app, 'slide-')).toEqual(ids('slide-', 10, 16))
})
test('封面歌曲表仅保留可见十行与上下各两行', async () => {
  const app = await open('./tests/DatasetFixture.tsx', {
    width: 1100,
    height: 648,
    platform: 'macos',
    clock: {},
  })
  await app.waitFor('song-cover-0-image')
  expect(boundImages(app, 'song-cover-')).toEqual(ids('song-cover-', 0, 12))
  await app.wheel('song-table', { y: 600 })
  expect(boundImages(app, 'song-cover-')).toEqual(ids('song-cover-', 8, 22))
  await app.failImages('https://example.invalid/*/song-11.jpg')
  expect(app.count('song-cover-10-image')).toBe(0)
  expect(app.count('song-cover-11-image')).toBe(1)
})
test('封面按像素比和长边选图，保留签名、转义字符和本地路径', () => {
  expect([46, 54, 96, 128, 203, 550].map((n) => coverPixels(n, n, 2))).toEqual([
    100, 150, 240, 400, 800, 1600,
  ])
  expect(coverPixels(150, 240, 2)).toBe(800)
  expect(coverPixels(0, 150, 2)).toBe(0)
  const cdn = 'https://imgessl.kugou.com/stdmusic/1600/path%2Fimage.jpg'
  expect(coverUrl(cdn, 100)).toBe(cdn.replace('/1600/', '/100/'))
  expect(coverUrl(cdn + '?token=abc', 100)).toBe(cdn + '?token=abc')
  expect(coverUrl('https://example.invalid/%7Bsize%7D/a?x={size}', 400)).toBe(
    'https://example.invalid/400/a?x={size}',
  )
  for (const raw of [
    'file:///tmp/{size}/a',
    'blob:one',
    'data:image/png;base64,a',
    'https://other.test/custom/800/file',
    'https://c1.kgimg.com/unrelated/800/a',
  ]) {
    expect(coverUrl(raw, 100)).toBe(raw)
  }
})
test('封面缩小复用大图，重新激活重算，迟到事件不能覆盖新绑定', async () => {
  const app = await open('./tests/CoverFixture.tsx', {
    width: 900,
    height: 650,
    platform: 'macos',
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('probe-image')
  const initial = app.texts().find((s) => s.startsWith('https://'))!
  await app.press('放大')
  const big = app.texts().find((s) => s.startsWith('https://'))!
  expect(big === initial).toBe(false)
  await app.press('缩小')
  expect(app.texts()).toContain(big)
  await app.press('显隐')
  expect(app.count('probe-image')).toBe(0)
  await app.press('显隐')
  expect(app.texts()).toContain(initial)
  await app.press('换图')
  await app.press('换图')
  await app.press('首图迟到')
  expect(app.texts()).toContain('未就绪')
  await app.press('加载完成')
  expect(app.texts()).toContain('就绪')
  await app.press('换图')
  expect(app.texts()).toContain('未就绪')
  await app.failImages(initial)
  expect(app.count('probe-image')).toBe(1)
  await app.failImages(initial.replace('a.jpg', 'b.jpg'))
  expect(app.count('probe-image')).toBe(0)
})
test('封面侧栏长歌单只加载滚动区域，折叠回收', async () => {
  const items = Array.from({ length: 100 }, (_, i) => ({
    kind: 'owned',
    cloud_list_id: String(i + 1),
    title: '歌单' + i,
    cover_url: 'https://example.invalid/{size}/' + i + '.jpg',
  }))
  const app = await open('./tests/CoverFixture.tsx', {
    width: 900,
    height: 650,
    platform: 'macos',
    modules: { 'noxus-native': { 'Music.detailLibrary': () => ({ owner: 'fixture', items }) } },
  })
  await app.waitFor('sidebar-owned-0-image')
  expect(boundImages(app, 'sidebar-owned-').length).toBeLessThan(16)
  await app.wheel('sidebar-scroll', { y: 42 * 30 })
  await app.waitFor('sidebar-owned-31-image')
  expect(boundImages(app, 'sidebar-owned-').includes('sidebar-owned-0-image')).toBe(false)
  expect(boundImages(app, 'sidebar-owned-').length).toBeLessThan(16)
  await app.press('collapse')
  await app.waitUntil(() => app.layout('sidebar')?.width === 80)
  await app.waitFor('sidebar-owned-31-image')
  expect(app.count('sidebar-list-owned-0')).toBe(0)
  expect(app.layout('sidebar-owned-31')!.width).toBe(32)
  expect(app.layout('sidebar-list-owned-31')!.width).toBe(42)
  expect(boundImages(app, 'sidebar-owned-').length).toBeLessThan(18)
  await app.wheel('sidebar-scroll', { y: 44 * 45 })
  await app.waitFor('sidebar-owned-75-image')
  expect(app.count('sidebar-owned-31-image')).toBe(0)
  await app.wheel('sidebar-scroll', { y: -44 * 100 })
  await app.press('collapse')
  await app.waitUntil(() => app.layout('sidebar')?.width === 230)
  await app.press('group-owned')
  expect(boundImages(app, 'sidebar-owned-')).toEqual([])
})

test('封面收藏、批量和播放队列深跳不保留首屏图片', async () => {
  const items = Array.from({ length: 360 }, (_, i) => ({
    key: 'song:' + (i + 1),
    id: i + 1,
    title: '曲目' + i,
    artist: '样本',
    album: '合集',
    albumId: 1,
    duration: 180,
    hash: 'f' + i,
    cover: 'https://example.invalid/240/' + i + '.jpg',
    artwork: 'https://example.invalid/{size}/' + i + '.jpg',
  }))
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    clock: {},
    platform: 'macos',
    reducedMotion: true,
    shelves: [
      { shelf: 'favorites', items },
      { shelf: 'queue/default', items },
    ],
    modules: { 'noxus-native': { 'Music.query': () => ({ page: { items: [] } }) } },
  })
  await app.waitFor('manage')
  for (const [press, list, prefix, row] of [
    ['nav-favorites', 'song-table', 'song-cover-', 60],
    ['批量', 'batch-list', 'batch-cover-', 64],
    ['queue', 'queue-list', 'queue-cover-', 56],
  ] as const) {
    await app.press(press)
    await app.waitFor(prefix + '0-image')
    await app.wheel(list, { y: row * 200 })
    await app.waitFor(prefix + '200-image')
    const views = boundImages(app, prefix)
    expect(views.length).toBeGreaterThan(1)
    expect(views.length).toBeLessThan(19)
    expect(views.includes(prefix + '0-image')).toBe(false)
    if (list !== 'song-table') {
      await app.keyboard.press('escape')
      await app.waitUntil(() => !app.layout(list))
      expect(boundImages(app, prefix)).toEqual([])
    }
  }
})
