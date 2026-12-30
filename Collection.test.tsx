import { expect, test } from 'nsh/test'
import { open } from './tests/open'
import { normalize } from './src/model'

test('已购音乐未登录居中，不发请求，常用功能直达分类歌单', async () => {
  let calls = 0
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial: { shortcuts: '["purchased","playlist-categories","home"]' },
    modules: {
      'noxus-native': {
        'Music.query': (op: string) => {
          if (op.startsWith('user_purchased')) calls++
          return []
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  expect(app.viewStyle('route-content')!.opacity).toBe(1)
  const page = app.layout('purchased-page')!,
    icon = app.layout('purchased-bag')!
  expect(calls).toBe(0)
  expect(icon.x + 36).toBe(page.x + page.width / 2)
  expect(icon.y + 36).toBe(page.y + page.height / 2)
  expect(app.layout('purchased-guest')!.y - icon.y - 72).toBe(22)
  await app.press('nav-playlist-categories')
  await app.waitFor('暂时没有歌单')
  await app.press('nav-purchased')
  await app.waitFor('purchased-guest')
  expect(calls).toBe(0)
})

test('已购音乐双计数、吸顶、筛选和专辑返回', async () => {
  const app = await open('./tests/PurchasedFixture.tsx', {
    width: 920,
    height: 700,
    platform: 'macos',
    reducedMotion: true,
  })
  await app.waitFor('song-row-0')
  await app.waitFor('36 首歌曲')
  await app.waitFor('34 张专辑')
  expect(app.layout('library-type')!.x + app.layout('library-type')!.width).toBe(896)
  expect(app.layout('song-row-0')!.y).toBe(276)
  expect(app.count('purchased-tabs-count-0-text')).toBe(1)
  expect(app.count('purchased-tabs-count-1-text')).toBe(1)
  await app.wheel('song-row-0', { y: 280 })
  await app.waitUntil(() => app.layout('library-heading')!.height === 56)
  await app.press('purchased-tabs-1')
  await app.waitFor('purchased-album-0')
  expect(app.layout('purchased-album-0')!.y).toBe(248)
  expect(app.layout('purchased-album-0')!.width).toBe(203)
  expect(app.count('song-columns')).toBe(0)
  expect(app.count('library-actions')).toBe(0)
  await app.type('purchased-album-filter', '创作者34')
  await app.submit('purchased-album-filter')
  await app.waitFor('专辑作品34')
  await app.press('purchased-album-0')
  await app.waitFor('album/34')
  await app.press('返回')
  await app.waitFor('专辑作品34')
  await app.press('purchased-tabs-0')
  await app.waitFor('song-row-4')
  await app.waitUntil(() => app.layout('library-heading')!.height === 56)
  await app.type('library-filter', '单曲作品36')
  await app.waitFor('单曲作品36')
  await app.press('purchased-tabs-1')
  await app.waitFor('专辑作品34')
  await app.press('purchased-tabs-0')
  await app.waitFor('单曲作品36')
  expect(app.count('单曲作品1')).toBe(0)
})

test('已购音乐只重试失败的分页，空单曲、零值和未匹配专辑独立显示', async () => {
  const user = { id: '83', nickname: '听众', avatar_url: '' }
  const calls: string[] = []
  let reject = true
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 500,
    height: 600,
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
    modules: {
      'noxus-native': {
        'Session.restore': () => user,
        'Session.renew': () => user,
        'Music.query': (op: string, input: { user: string; page: number }) => {
          if (!op.startsWith('user_purchased')) return []
          calls.push([op, input.user, input.page].join('/'))
          if (op === 'user_purchased_songs') return { total: 0, items: [] }
          if (input.page === 1) return { total: 2, items: [{ id: 1, title: '第一张' }] }
          if (reject) {
            reject = false
            throw Error('第二页请求失败')
          }
          return { total: 2, items: [{ id: 2, title: '下一张' }] }
        },
      },
    },
  })
  await app.waitFor('暂无已购单曲')
  await app.waitFor('0 首歌曲')
  const type = app.layout('library-type')!
  expect(type.x + type.width).toBe(476)
  expect(app.count('purchased-tabs-count-0-text')).toBe(1)
  expect(app.count('purchased-tabs-count-1-text')).toBe(1)
  await app.press('purchased-tabs-1')
  await app.waitFor('第一张')
  await app.wheel('purchased-albums', { y: 280 })
  await app.waitFor('purchased-album-retry')
  expect(calls.length).toBe(3)
  await app.press('purchased-album-retry')
  await app.waitFor('下一张')
  expect(calls.filter((v) => v === 'user_purchased_albums/83/2').length).toBe(2)
  expect(calls.filter((v) => v === 'user_purchased_songs/83/1').length).toBe(1)
  await app.type('purchased-album-filter', '找不到')
  await app.waitFor('未找到匹配专辑')
  await app.press('purchased-tabs-0')
  await app.waitFor('暂无已购单曲')
})
test('分类目录读取失败仍显示默认歌单，重试恢复类别后允许重新选择', async () => {
  let tries = 0
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: { shortcuts: '["playlist-categories","home"]' },
    modules: {
      'noxus-native': {
        'Music.query': (op: string, input: { category_id: string }) => {
          if (op === 'playlist_tags') {
            if (!tries++) throw Error('目录读取失败')
            return [{ name: '风格', children: [{ id: '42', name: '摇滚' }] }]
          }
          if (op === 'top_playlist') return [{ title: '推荐编号' + input.category_id, id: 41 }]
          return []
        },
      },
    },
  })
  await app.waitFor('推荐编号0')
  await app.waitFor('directory-retry')
  expect(app.layout('directory-sticky')!.height).toBe(160)
  await app.press('directory-retry')
  await app.waitFor('推荐编号42')
  expect(app.layout('directory-sticky')!.height).toBe(112)
  expect(app.count('directory-retry')).toBe(0)
})

test('歌曲定位按可见范围判断，已可见不动，遮住或离屏后居中', async () => {
  const tracks = Array.from({ length: 45 }, (_, i) =>
    normalize({ id: String(i + 1), title: '曲目' + (i + 1), hash: '', album_id: '2' }),
  )
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 780,
    initial: {
      favorites: JSON.stringify(tracks),
      queue: JSON.stringify([tracks[22]]),
      position: JSON.stringify({ index: 0, time: 0 }),
    },
  })
  await app.waitFor('nav-favorites')
  await app.press('nav-favorites')
  await app.waitFor('song-row-0')
  const list = app.layout('song-table')!
  const button = app.layout('song-locate')!
  expect(app.viewStyle('song-locate')!.backgroundColor).toBe('#0000000d')
  await app.hover('song-locate')
  await app.waitUntil(() => app.viewStyle('song-locate')!.backgroundColor === '#0000001a')
  expect(button.width).toBe(36)
  expect(button.height).toBe(36)
  expect(app.viewStyle('song-locate')!.cornerRadii).toEqual([6, 6, 6, 6])
  expect(button.x + 36).toBe(list.x + list.width - 24)
  expect(
    button.x - app.layout('library-filter-surface')!.x - app.layout('library-filter-surface')!.width,
  ).toBe(8)
  expect(app.count('library-filter-icon')).toBe(0)
  expect(app.layout('song-locate-icon')!.x - button.x).toBe(9)
  expect(app.layout('song-locate-icon')!.width).toBe(18)
  await app.press('song-locate')
  await app.waitFor('song-row-22')
  const center = list.y + (list.height - 60) / 2
  const y = () => app.layout('song-row-22')!.y
  expect(Math.abs(y() - center)).toBeLessThan(1)
  await app.wheel('song-table', { y: 40 })
  await app.waitUntil(() => Math.abs(y() - center + 40) < 1)
  await app.press('song-locate')
  expect(Math.abs(y() - center + 40)).toBeLessThan(1)
  await app.wheel('song-table', { y: y() - list.y - 140 })
  await app.waitUntil(() => y() < list.y + 156)
  await app.press('song-locate')
  await app.waitUntil(() => Math.abs(y() - center) < 1)
})

test('搜索结果随窗口收窄给标签留位，未播放时禁用定位', async () => {
  const app = await open('./tests/SearchFixture.tsx', { platform: 'macos', width: 920, height: 720 })
  await app.type('search', '长列表')
  await app.submit('search')
  await app.waitFor('song-row-0')
  expect(app.enabled('song-locate')).toBe(false)
  expect(app.viewStyle('song-locate')!.backgroundColor).toBe('#0000000d')
  expect(app.layout('result-filter-surface')!.width).toBe(180)
  expect(app.layout('result-filter-icon')!.width).toBe(14)
  await app.setViewport(420, 650)
  await app.waitUntil(() => app.layout('result-filter-surface')?.width === 112)
  expect(app.count('result-filter-icon')).toBe(0)
  expect(app.layout('song-locate')!.x + 36).toBe(396)
  expect(app.layout('search-play')!.width).toBe(36)
  expect(app.layout('search-play')!.x).toBe(app.layout('song-locate')!.x)
  expect(app.layout('search-tabs')!.y + 28).toBe(app.layout('song-locate')!.y + 18)
  await app.press('search-tabs-1')
  await app.waitFor('result-card-0')
  expect(app.count('song-locate')).toBe(0)
  await app.press('search-tabs-0')
  await app.waitFor('song-locate')
})

test('路由入场期间可以再次切换，不保留上一层', async () => {
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    clock: {},
    initial: { shortcuts: '["purchased","home"]' },
  })
  await app.waitFor('purchased-guest')
  await app.clock!.pause()
  await app.clock!.runFor(400)
  await app.press('nav-favorites')
  await app.clock!.runFor(65)
  expect(app.count('purchased-guest')).toBe(0)
  await app.press('nav-purchased')
  await app.clock!.runFor(80)
  expect(app.count('library-heading')).toBe(0)
  await app.clock!.runFor(180)
  expect(app.count('purchased-guest')).toBe(1)
  expect(app.viewStyle('route-content')!.opacity).toBe(1)
  app.clock!.resume()
})
