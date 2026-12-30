import { expect, test } from 'nsh/test'
import { open, snapshot } from './tests/open'

const desktop = { width: 1150, height: 750, platform: 'macos', clock: {} } as const
function launch(overrides: Record<string, (...args: any[]) => unknown> = {}, fresh = false, narrow = false) {
  return open('./App.tsx', {
    ...desktop,
    ...(narrow ? { width: 500, height: 500, colorScheme: 'dark' as const } : {}),
    initial: { userAgreementAccepted: JSON.stringify(!fresh) },
    modules: {
      'noxus-native': {
        'Music.query': () => ({ page: { items: [] } }),
        'Music.searchHot': () => [],
        ...overrides,
      },
    },
  })
}
test('启动按顺序检查服务，完成态保持 200 毫秒，布局就绪后卸载', async () => {
  const stages: string[] = []
  let first = true
  const app = await launch({
    'Session.prepare': () => {
      if (first) throw Error('初始化失败')
      stages.push('runtime')
      return false
    },
    'Session.registerDevice': () => {
      stages.push('device')
    },
    'Session.restore': () => {
      stages.push('account')
      return null
    },
    'Player.prepare': () => {
      stages.push('player')
    },
  })
  await app.waitFor('startup-retry')
  first = false
  app.clock!.pause()
  await app.press('startup-retry')
  await app.waitFor('引擎就绪，正在开启音乐世界...')
  expect(stages).toEqual(['runtime', 'device', 'account', 'player'])
  expect(app.count('sidebar')).toBe(0)
  const mark = app.layout('startup-mark')!
  const dots = app.layout('startup-dots')!
  expect(mark.width).toBe(120)
  expect(mark.height).toBe(120)
  expect(mark.x).toBe(515)
  expect(dots.width).toBe(36)
  expect(dots.y - mark.y - mark.height).toBe(60)
  expect(app.layout('startup-status')!.y - dots.y - dots.height).toBe(24)
  const footer = app.layout('startup-footer')!
  expect(footer.y + footer.height).toBe(710)
  expect(app.layout('startup-title')!.height).toBe(46)
  await app.clock!.runFor(100)
  expect(app.count('startup-page')).toBe(1)
  await app.clock!.runFor(101)
  app.clock!.resume()
  await app.waitFor('manage')
  expect(app.count('startup-page')).toBe(0)
  expect(app.count('user-agreement')).toBe(0)
  await app.press('主题中心')
  await app.press('theme-edit-echo')
  await app.press('theme-mode')
  await app.press('theme-mode-dark')
  await app.press('swatch-00936b')
  expect(stages.length).toBe(4)
})
test('本地数据失败不进入空库，复制详情后可以重试', async () => {
  let offline = true
  const app = await launch({
    'AppData.read': (key: string) => {
      if (key === 'shell' && offline) throw Error('无法读取设置')
      return key === 'userAgreementAccepted' ? 'true' : null
    },
  })
  await app.waitFor('startup-error')
  expect(app.count('startup-force')).toBe(0)
  expect(app.count('playerbar')).toBe(0)
  expect(app.count('startup-footer')).toBe(0)
  expect(app.count('startup-dots')).toBe(0)
  await app.press('startup-copy')
  expect(app.clipboard()?.includes('无法读取设置')).toBe(true)
  offline = false
  await app.press('startup-retry')
  await app.waitFor('manage')
  expect(app.count('startup-error')).toBe(0)
})
test('设备失败允许受限进入，仍恢复账号和播放引擎', async () => {
  const events: string[] = []
  const app = await launch(
    {
      'Session.prepare': () => false,
      'Session.registerDevice': () => {
        throw Error('设备注册失败')
      },
      'Session.restore': () => {
        events.push('account')
        return null
      },
      'Player.prepare': () => {
        events.push('player')
      },
    },
    false,
    true,
  )
  await app.waitFor('startup-force')
  expect(app.texts()).toContain('启动未完全就绪')
  expect(app.texts()).toContain('可继续进入，部分在线功能受限。')
  expect(events.length).toBe(0)
  for (const id of ['startup-force', 'startup-retry', 'startup-copy', 'startup-exit']) {
    const b = app.layout(id)!
    expect(b.x + b.width).toBeLessThan(501)
    expect(b.y + b.height).toBeLessThan(501)
  }
  await app.press('startup-force')
  await app.waitFor('manage')
  expect(events).toEqual(['account', 'player'])
})
test('播放引擎故障支持重试及跳过，不会重复注册已有设备', async () => {
  let calls = 0
  const app = await launch({
    'Player.prepare': () => {
      calls++
      throw Error('不可用')
    },
  })
  await app.waitFor('startup-force')
  expect(app.texts()).toContain('可继续进入，播放功能暂不可用。')
  await app.press('startup-retry')
  await app.waitUntil(() => calls === 2)
  await app.waitFor('startup-force')
  await app.press('startup-force')
  await app.waitFor('manage')
  expect(calls).toBe(2)
})
test('首次进入歌曲推荐必须明确选择，保存后返回不再弹出', async () => {
  const app = await launch({}, true)
  await app.waitFor('agreement-accept')
  const panel = app.layout('user-agreement')!
  expect(panel.width).toBe(600)
  expect(panel.height).toBeLessThan(561)
  expect(Math.abs(panel.y + panel.height / 2 - 345)).toBeLessThan(2)
  await app.keyboard.press('escape')
  expect(app.count('user-agreement')).toBe(1)
  await app.setViewport(500, 500)
  const small = app.layout('user-agreement')!
  expect(small.width).toBe(468)
  expect(small.height).toBeLessThan(361)
  await app.wheel('agreement-body', { y: 900 })
  expect(app.texts()).toContain('争议处理')
  await app.press('agreement-accept')
  await app.waitFor('user-agreement', { state: 'gone' })
  expect(snapshot(app).userAgreementAccepted).toBe('true')
  await app.press('nav-history')
  await app.press('后退')
  await app.waitFor('manage')
  expect(app.count('user-agreement')).toBe(0)
})
test('条款写入失败不放行，拒绝时退出', async () => {
  const app = await launch(
    {
      'AppData.write': () => {
        throw Error('只读')
      },
    },
    true,
    true,
  )
  await app.waitFor('agreement-accept')
  await app.press('agreement-accept')
  await app.waitFor('无法保存用户条款，请重试')
  expect(snapshot(app).userAgreementAccepted).toBe('false')
  await app.press('agreement-reject')
  expect(app.quit()).toBe(true)
})

test('首选页为私人 FM 时访客不请求电台，转到首页再显示条款', async () => {
  let count = 0
  const app = await open('./App.tsx', {
    ...desktop,
    initial: { shortcuts: '["fm","home"]', userAgreementAccepted: 'false' },
    modules: {
      'noxus-native': {
        'Music.fmPreview': () => {
          count++
          return { songs: [] }
        },
        'Music.query': () => ({ songs: [] }),
      },
    },
  })
  await app.waitFor('登录后查看私人 FM')
  expect(count).toBe(0)
  expect(app.count('user-agreement')).toBe(0)
  await app.press('nav-home')
  await app.waitFor('agreement-accept')
  expect(count).toBe(0)
})

test('私人 FM 共享首页模式与预览，独立页吸顶、反馈和续播', async () => {
  const calls: string[] = []
  const user = { id: '42', nickname: '听众', avatar_url: '' }
  const batch = (start: number) => ({
    mark_list: 'batch-' + start,
    songs: [start, start + 1].map((id) => ({
      id: String(id),
      title: '电台歌曲' + id,
      hash: 'audio' + id,
      artists: [{ name: '歌手' }],
      duration_ms: 95000,
      metadata: {
        recommendation: { headline: '喜欢的曲风' },
        language: '中文',
        resources: [{ quality: 'flac' }],
      },
      personal_fm: { mark: 'mark' + id, similarity: '98%' },
    })),
  })
  const app = await launch({
    'Session.restore': () => user,
    'Session.renew': () => user,
    'Music.fmPreview': (mode: number, pool: number, change: boolean) => {
      calls.push([mode, pool, change].join('-'))
      return batch(10 + mode * 10 + pool)
    },
    'Music.query': (op, input) => {
      if (op === 'fm_advance') {
        const q = input.query
        calls.push([input.user, q.mode, q.song_pool_id, q.action, q.cur_mark, q.remain_songcnt].join('-'))
        return batch(50)
      }
      return { songs: [] }
    },
    'Player.load': () => {},
    'Player.stop': () => {},
    'Player.state': () => ({ position: 2, duration: 95, playing: true, seekable: true }),
  })
  await app.waitFor('电台歌曲10 · 歌手')
  await app.press('fm-mode-1')
  await app.waitFor('电台歌曲20 · 歌手')
  await app.press('card-more-fm')
  await app.waitFor('fm-page')
  expect(app.layout('fm-sticky')?.height).toBe(176)
  expect(app.layout('fm-pool')?.width).toBe(280)
  const label = app.layout('fm-type')!,
    page = app.layout('fm-sticky')!
  expect(label.x + label.width).toBe(page.x + page.width - 24)
  expect(label.y + label.height / 2).toBe(page.y + 25)
  expect(calls).toEqual(['0-0-false', '1-0-false'])
  await app.press('fm-pool-2')
  await app.waitFor('电台歌曲22 · 歌手')
  expect(snapshot(app)['personal-fm']).toBe('{"mode":1,"pool":2}')
  await app.wheel('fm-scroll', { y: 300 })
  expect(app.layout('fm-sticky')?.height).toBe(56)
  expect(app.texts()).toContain('喜欢的曲风')
  expect(app.texts()).toContain('相似度98%')
  await app.wheel('fm-scroll', { y: -300 })
  await app.press('fm-play')
  await app.waitFor('暂停私人 FM')
  await app.press('fm-dislike')
  await app.waitFor('电台歌曲23 · 歌手')
  await app.waitUntil(() => JSON.parse(snapshot(app).queue).length === 3)
  expect(calls.at(-1)).toBe('42-small-2-garbage-mark22-1')
  expect(JSON.parse(snapshot(app).queue).map((v: { title: string }) => v.title)).toEqual([
    '电台歌曲23',
    '电台歌曲50',
    '电台歌曲51',
  ])
  await app.press('next')
  await app.waitFor('电台歌曲50 · 歌手')
  await app.press('后退')
  await app.waitFor('manage')
  expect(app.texts()).toContain('小众 Radio')
  expect(app.texts()).toContain('电台歌曲50 · 歌手')
})

test('概念免费听三处入口共用队列、场景、去重追加和刷新', async () => {
  const calls: string[] = []
  let finishPlay!: () => void, finishMore!: () => void
  const pendingPlay = new Promise<void>((resolve) => (finishPlay = resolve))
  const pendingMore = new Promise<void>((resolve) => (finishMore = resolve))
  const batch = (ids: number[]) => ({
    songs: ids.map((id) => ({
      id: String(id),
      title: '发现' + id,
      hash: 'hash' + id,
      artists: [{ name: '歌手' }],
    })),
  })
  const app = await open('./App.tsx', {
    ...desktop,
    initial: { shortcuts: '["home","3107"]', cards: '["3107"]' },
    modules: {
      'noxus-native': {
        'Music.query': (op: string, input: any) => {
          calls.push(op)
          if (op === 'ai_free_scene') return [{ id: 'relax', name: '放松', tagid: 55 }]
          if (op === 'discovery_card_single') return batch([1, 2])
          if (op === 'ai_recommend_song')
            return input.page === 1 ? batch([3, 4]) : pendingMore.then(() => batch([4, 5]))
          if (op === 'home_discover') return { items: batch([9, 10]).songs.map((song) => ({ song })) }
          if (op === 'ai_free_scene_recommend') return input.tagid === 55 ? batch([7, 8]) : batch([])
          return {}
        },
        'Player.load': () => pendingPlay,
        'Player.stop': () => {},
        'Player.pause': () => {},
        'Player.state': () => ({ position: 0, duration: 180, playing: true, seekable: true }),
      },
    },
  })
  await app.waitFor('card-play-3107')
  await app.waitUntil(() => app.enabled('card-play-3107'))
  await app.press('card-play-3107')
  await app.waitUntil(() => JSON.parse(snapshot(app).queue)?.length === 2)
  await app.press('nav-3107')
  await app.waitFor('flow-title')
  expect(app.texts('flow-title')).toEqual(['发现1'])
  expect(app.enabled('flow-prev')).toBe(false)
  await app.waitFor('flow-play-spinner')
  expect(app.layout('flow-play-spinner')!.width).toBe(26)
  expect(app.enabled('flow-play')).toBe(false)
  finishPlay()
  await app.waitFor('flow-play-spinner', { state: 'gone' })
  await app.press('flow-next')
  await app.waitUntil(() => app.texts('flow-title')[0] === '发现2')
  await app.press('刷新')
  await app.waitUntil(() => app.texts('flow-title')[0] === '发现3')
  await app.press('flow-like')
  await app.waitUntil(() => JSON.parse(snapshot(app).favorites).length === 1)
  await app.press('flow-play')
  await app.waitUntil(() => JSON.parse(snapshot(app).queue)[0]?.title === '发现3')
  await app.keyboard.press('down')
  await app.waitUntil(() => app.texts('flow-title')[0] === '发现4')
  await app.press('flow-next')
  await app.waitFor('flow-more-spinner')
  const spinner = app.layout('flow-more-spinner')!
  const next = app.layout('flow-next')!
  expect(spinner.width).toBe(16)
  expect(spinner.y - next.y - next.height).toBe(8)
  expect(spinner.x + spinner.width / 2).toBe(next.x + next.width / 2)
  finishMore()
  await app.waitUntil(() => app.texts('flow-title')[0] === '发现5')
  expect(app.texts('flow-progress')).toEqual(['3 / 3'])
  await app.wheel('flow-page', { y: -64 })
  await app.waitUntil(() => app.texts('flow-title')[0] === '发现4')
  await app.wheel('flow-page', { y: -64 })
  expect(app.texts('flow-title')).toEqual(['发现4'])
  await app.press('flow-scene')
  await app.press('flow-scene-relax')
  await app.waitUntil(() => app.texts('flow-title')[0] === '发现7')
  await app.press('flow-mode')
  await app.press('flow-mode-classic')
  await app.waitUntil(() => app.texts('flow-title')[0] === '发现9')
  expect(app.count('flow-scene')).toBe(0)
  await app.press('后退')
  await app.waitFor('manage')
  await app.press('more')
  await app.press('title-app-discover-flow')
  await app.waitFor('flow-page')
  expect(app.texts('flow-title')).toEqual(['发现9'])
  expect(calls.filter((v) => v === 'home_discover').length).toBe(1)
  expect(JSON.parse(snapshot(app)['discover-flow'])).toEqual({ mode: 'classic', scene: 'relax' })
})

test('详情标题保留右侧标签，数量异步出现和字体缩放不改变标签定位', async () => {
  const app = await open('./tests/TitleFixture.tsx', { ...desktop, width: 660, height: 500 })
  await app.waitFor('load')
  function aligned(width: number) {
    for (const prefix of ['short', 'long']) {
      const row = app.layout(prefix + '-title')!,
        text = app.layout(prefix + '-title-text')!,
        badge = app.layout(prefix + '-type')!
      expect(badge.x + badge.width).toBe(width - 24)
      expect(badge.x - text.x - text.width).toBe(12)
      expect(badge.y + badge.height / 2).toBe(row.y + row.height / 2)
    }
    const bar = app.layout('tabs')!
    for (const i of [0, 1, 2, 3, 4]) {
      const label = app.layout('tabs-label-' + i)!,
        count = app.layout('tabs-count-' + i)!
      expect(count.width).toBeGreaterThan(18)
      expect(count.x - label.x - label.width).toBe(3)
      expect(label.y + label.height).toBe(bar.y + 42)
      expect(count.y + count.height / 2).toBe(label.y + label.height / 2)
      const digits = app.layout('tabs-count-' + i + '-text')
      if (digits) expect(digits.y + digits.height / 2).toBe(label.y + label.height / 2 - 1)
    }
    const line = app.layout('tabs-indicator')!
    expect(line.y + line.height).toBe(bar.y + 46)
  }
  aligned(660)
  const before = app.layout('tabs-1')!.x
  await app.press('load')
  await app.waitFor('tabs-count-0-text')
  expect(app.layout('tabs-1')!.x).toBe(before)
  aligned(660)
  await app.press('tabs-2')
  await app.press('dark')
  await app.press('scale')
  await app.wait(320)
  aligned(660)
  await app.setViewport(360, 500)
  await app.wait(150)
  await app.press('tabs-2')
  await app.keyboard.press('end')
  await app.wait(350)
  expect(app.layout('tabs-4')!.x + app.layout('tabs-4')!.width).toBeLessThan(337)
  expect(app.layout('long-type')!.x + app.layout('long-type')!.width).toBe(336)
})
