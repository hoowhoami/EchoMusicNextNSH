import { splitLyrics } from './src/shell/lyricShape'
import { defaultText, resolveInk } from './src/shell/coverStyle'
import { rubyUnits, scheduleLyrics, interlude } from './src/shell/lyricSchedule'
import { lyricInk } from './src/shell/TimedLine'
import { snapTime, parseLyrics } from './src/model'
import { test, expect } from 'nsh/test'
import { open, snapshot } from './tests/open'
import { preferredImages, clipFor, videoTime } from './src/shell/playbackMedia'
import { delayFor, sample, retarget } from './src/shell/lyricMotion'
import { revealDistance } from './src/shell/TimedLine'
import { validateEngine } from './src/shell/enginePreferences'
import { parseBackup, settingsBackup } from './src/shell/settingsBackup'
const start = () =>
  open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
  })
test('设置图标与选项对齐，窄窗和大字号不挤压开关', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  const rect = (id: string) => app.layout(id)!
  expect(rect('sidebar-settings-icon').width).toBe(18)
  expect(rect('sidebar-settings-icon').y).toBe(rect('collapse-icon').y)
  await app.press('设置')
  await app.waitFor('default-search')
  expect(rect('settings-interface-icon').x - rect('settings-interface').x).toBe(12)
  expect(rect('settings-search-open-icon').width).toBe(18)
  await app.press('global-size')
  await app.press('global-size-5')
  await app.waitUntil(() => JSON.parse(snapshot(app).shell || '{}').appearance?.scale === 150)
  for (const width of [1150, 620, 500]) {
    await app.setViewport(width, 750)
    await app.waitUntil(() => rect('preferences').width === Math.min(820, width - 16))
    if (width <= 640) {
      expect(rect('settings-interface').width).toBeGreaterThan(127)
      expect(rect('settings-interface-icon').x - rect('settings-interface').x).toBe(8)
    }
    const select = rect('global-font')
    for (const id of ['appearance-mode', 'global-size', 'global-weight']) {
      expect(rect(id).x).toBe(select.x)
      expect(rect(id).width).toBe(select.width)
    }
    const track = rect('default-search')
    expect(track.x + track.width).toBe(select.x + select.width)
    expect(track.width).toBe(44)
    expect(track.height).toBe(24)
    expect(rect('default-search-knob').width).toBe(16)
    expect(rect('default-search-knob').y - track.y).toBe(4)
  }
})

test('偏好设置居中、分类搜索、嵌套退出和重新打开', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.waitFor('preferences')
  expect(app.layout('preferences')!.width).toBe(820)
  expect(app.layout('preferences')!.height).toBe(620)
  expect(app.layout('settings-interface')!.width).toBe(168)
  expect(app.layout('settings-interface')!.height).toBe(38)
  expect(app.layout('section-interface')!.x - app.layout('preferences')!.x).toBe(222)
  await app.press('settings-playback')
  await app.waitFor('输出增益补偿')
  await app.press('settings-search-open')
  await app.type('settings-search', '字体')
  await app.waitFor('section-interface')
  await app.press('global-weight')
  await app.press('global-weight-1')
  await app.waitUntil(() => JSON.parse(snapshot(app).shell || '{}').appearance?.weight === 100)
  await app.keyboard.press('escape')
  await app.waitFor('preferences')
  await app.keyboard.press('escape')
  await app.waitFor('preferences', { state: 'gone' })
  expect(app.count('purchased-guest')).toBe(1)
  await app.press('设置')
  await app.waitFor('section-interface')
  await app.setViewport(500, 520)
  await app.waitUntil(() => app.layout('preferences')!.width === 484)
  expect(app.layout('preferences')!.height).toBe(488)
  expect(app.count('全局设置')).toBe(0)
  expect(app.layout('settings-interface')!.width).toBe(116)
  await app.press('下一组设置')
  await app.press('下一组设置')
  await app.press('下一组设置')
  await app.press('settings-lyric')
  await app.waitFor('section-lyric')
})
test('主题卡片响应宽度、切换、独立设置、自定义背景预览与退出', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('主题中心')
  await app.waitFor('theme-center')
  const root = app.layout('theme-center')!,
    card = app.layout('theme-card-echo')!
  expect(card.x - root.x).toBe(24)
  expect(app.layout('theme-card-solid')!.x - card.x - card.width).toBe(18)
  expect(Math.abs(card.width - 204.5)).toBeLessThan(1)
  await app.press('theme-edit-solid')
  await app.waitFor('theme-settings')
  expect(app.layout('theme-settings')!.width).toBe(520)
  await app.press('theme-mode')
  await app.press('theme-mode-dark')
  await app.press('应用此主题')
  await app.waitFor('正在使用 · 纯色')
  await app.waitUntil(() => JSON.parse(snapshot(app).shell || '{}').scheme === 'dark')
  await app.press('theme-card-custom')
  await app.waitFor('预览中 · 自定义')
  await app.keyboard.press('escape')
  await app.waitFor('正在使用 · 纯色')
  await app.press('theme-card-echo')
  await app.waitFor('正在使用 · Echo')
  await app.waitUntil(() => JSON.parse(snapshot(app).shell).scheme === 'system')
  await app.setViewport(500, 630)
  await app.waitUntil(() => app.layout('theme-card-solid')!.y > app.layout('theme-card-echo')!.y)
})

test('换肤抽屉的卡片大小、单独编辑、当前项进入设置和全局歌词入口', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('打开播放页')
  await app.press('歌词设置')
  await app.waitFor('cover-settings')
  const drawer = app.layout('cover-settings')!
  expect(drawer.width).toBe(360)
  expect(drawer.height).toBe(588)
  expect(drawer.x).toBe(778)
  expect(drawer.y).toBe(62)
  const card = app.layout('lyric-skin-cover')!
  expect(card.width).toBe(156)
  expect(app.layout('lyric-skin-portrait')!.x - card.x - card.width).toBe(8)
  await app.press('lyric-skin-settings-portrait')
  await app.press('lyric-fallback')
  await app.waitUntil(() => JSON.parse(snapshot(app)['lyric-styles'] || '{}').portrait?.fallback === true)
  expect(app.count('playback-cover')).toBe(1)
  await app.press('返回换肤')
  await app.press('lyric-skin-portrait')
  expect(app.count('playback-cover')).toBe(0)
  expect(app.count('lyric-background')).toBe(0)
  await app.press('lyric-skin-portrait')
  await app.waitFor('skin-options')
  await app.press('返回换肤')
  await app.press('lyric-skin-photoWall')
  await app.waitFor('photo-wall')
  await app.press('lyric-background')
  await app.press('lyric-background-aurora')
  await app.waitFor('motion-background')
  await app.press('lyric-skin-ktv')
  expect(app.count('motion-background')).toBe(0)
  await app.press('全局设置')
  await app.waitFor('section-lyric')
  expect(app.count('cover-settings')).toBe(0)
  await app.keyboard.press('escape')
  await app.waitFor('playback-page')
  await app.press('歌词设置')
  await app.waitFor('skin-catalog')
  await app.setViewport(500, 500)
  await app.waitUntil(() => app.layout('cover-settings')!.height === 338)
  await app.press('cover-settings-dimmer', { position: { x: 16, y: 180 } })
  expect(app.count('cover-settings')).toBe(0)
})
test('普通动画在弹窗退出后释放内容，抽屉退出时保留播放页', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    clock: {},
    initial: { shortcuts: '["purchased","home"]' },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.clock!.runFor(200)
  expect(app.viewStyle('preferences')!.effectiveOpacity).toBe(1)
  await app.press('关闭设置')
  expect(app.count('preferences')).toBe(0)
  await app.clock!.runFor(200)
  expect(app.count('preferences-leaving')).toBe(0)
  expect(app.count('section-interface')).toBe(0)
  await app.press('打开播放页')
  await app.clock!.runFor(500)
  await app.press('歌词设置')
  await app.clock!.runFor(260)
  expect(app.viewStyle('cover-settings')!.effectiveOpacity).toBe(1)
  await app.press('关闭皮肤设置')
  expect(app.count('cover-settings')).toBe(0)
  await app.clock!.runFor(200)
  expect(app.count('skin-catalog')).toBe(0)
  expect(app.count('playback-page')).toBe(1)
})

test('吸附优先下一句，精确起点、首尾和十秒回退边界', () => {
  const times = [4, 6, 25, 30]
  expect(snapTime(times, 0, 30)).toBe(0)
  expect(snapTime(times, 1, 30)).toBe(1)
  expect(snapTime(times, 1.5, 30)).toBe(4)
  expect(snapTime(times, 4, 30)).toBe(4)
  expect(snapTime(times, 4.01, 30)).toBe(6)
  expect(snapTime(times, 16, 30)).toBe(6)
  expect(snapTime(times, 16.01, 30)).toBe(16.01)
  expect(snapTime(times, 29.9, 30)).toBe(25)
  expect(snapTime(times, 30, 30)).toBe(30)
  const words = parseLyrics('[100,500]<0,200,0>甲<200,300,0>乙')[0].words!
  expect(words[1].duration).toBe(0.3)
  expect(words[1].text).toBe('乙')
})
test('全局歌词设置跨弹窗保存并同步换肤入口', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-lyric')
  await app.press('snap-lyrics')
  await app.press('dynamic-lyrics')
  await app.waitUntil(() => JSON.parse(snapshot(app).playback || '{}').lyricOptions?.snap === true)
  await app.press('关闭设置')
  await app.press('打开播放页')
  await app.press('歌词设置')
  await app.press('全局设置')
  expect(app.accessibility('snap-lyrics')?.checked).toBe('true')
  expect(app.accessibility('dynamic-lyrics')?.checked).toBe('true')
})

test('启动恢复主题与皮肤，取消预览后保留深色和原强调色', async () => {
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    reducedMotion: true,
    colorScheme: 'light',
    initial: {
      shortcuts: '["purchased","home"]',
      shell: JSON.stringify({
        scheme: 'dark',
        accent: '#00936b',
        appearance: {
          active: 'solid',
          mode: 'light',
          profiles: { solid: { mode: 'dark', accent: '#00936b' } },
        },
      }),
      'lyric-skin': '"lyric"',
      'lyric-background': '"water"',
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('主题中心')
  await app.waitFor('正在使用 · 纯色')
  const color = () => app.viewStyle('theme-accent')!.backgroundColor
  expect(color()).toBe('#00936bff')
  await app.press('theme-edit-custom')
  await app.press('swatch-dd5c6d')
  expect(color()).toBe('#dd5c6dff')
  await app.keyboard.press('escape')
  expect(color()).toBe('#00936bff')
  expect(app.spanStyle('text:个性主题').color).toBe('#ffffffff')
  await app.press('打开播放页')
  await app.waitFor('motion-background')
  expect(app.count('playback-cover')).toBe(0)
  await app.press('歌词设置')
  await app.press('lyric-skin-lyric')
  await app.waitFor('skin-options')
  await app.press('idle-controls')
  await app.waitUntil(() => JSON.parse(snapshot(app)['lyric-styles'] || '{}').lyric?.collapse === true)
  await app.press('返回换肤')
  await app.press('lyric-skin-settings-cover')
  expect(app.accessibility('idle-controls')?.checked).toBe('false')
})

test('写真分组优先级、跨歌手去重和 KTV 时间段映射', () => {
  const a = { url: 'https://fixture.invalid/a' },
    b = { url: 'https://fixture.invalid/b' }
  expect(preferredImages([[{ images: { '4': [a] } }, { images: { '3': [b, b, a] } }]])).toEqual([
    b.url,
    a.url,
  ])
  expect(preferredImages([[], [{ images: { '3': [a] } }]])).toEqual([])
  expect(preferredImages([[{ images: { '3': [{ url: null }], '2': [b] } }]])).toEqual([b.url])
  const first = { song_id: 12, urls: [a.url] }
  const clip = clipFor(
    [
      first,
      {
        song_id: '15',
        urls: ['file:///no', b.url, b.url, a.url],
        audio_start_ms: '2000',
        audio_end_ms: 5000,
        video_start_ms: 500,
        video_end_ms: 3500,
      },
    ],
    15,
  )!
  expect(clip.urls).toEqual([b.url, a.url])
  expect(clipFor([first], 15)).toBe(null)
  expect(videoTime(clip, 1, 10)).toBe(-1)
  expect(videoTime(clip, 2, 10)).toBe(0.5)
  expect(videoTime(clip, 4, 10)).toBe(2.5)
  expect(videoTime(clip, 5, 10)).toBe(-1)
  expect(videoTime({ ...clip, video_start_ms: null }, 4, 10)).toBe(4)
  expect(videoTime({ ...clip, backup: true }, 25, 10)).toBe(5)
  expect(videoTime(first, 45, 10)).toBe(-1)
})
test('歌词弹簧错峰、快速切句保留速度、字间间隙停止填色', () => {
  expect(delayFor(2, 2, 4)).toBe(0)
  expect(delayFor(2, 6, 4)).toBe(198)
  const p = sample({ x: 72, v: 0 }, 0.12, 400)
  const next = retarget(p, 75, 400, 100, true)
  expect(next(0).v).toBe(p.v)
  expect(next(80).x).toBeLessThan(next(0).x)
  expect(next(100).v).toBeLessThan(0)
  expect(next(1500).x).toBe(0)
  expect(sample({ x: 64, v: 0 }, 0.25, 500, false).x).toBe(8)
  const words = parseLyrics('[0,3000]<0,1000,0>一<2000,1000,0>二')[0].words!
  expect(revealDistance(words, [20, 20], 10, 1.5)).toBe(20)
  expect(revealDistance(words, [20, 20], 10, 3)).toBe(45)
})
test('外观备份忽略路径和敏感字段，网络设置过滤无效值', () => {
  const raw = settingsBackup()
  raw.appearance.profiles.custom.image = 'file:///private/example'
  expect(parseBackup(JSON.stringify(raw)).appearance.profiles.custom.image).toBe('')
  expect(validateEngine({ agent: 'a\nb', port: -2, api: 400 }).agent).toBe('')
  expect(validateEngine({ api: 400 }).api).toBe(300)
})
test('偏好设置打开网络、插件、投放、诊断，参数下发并在重新打开后保留', async () => {
  const calls: number[][] = []
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
    modules: {
      'noxus-native': {
        'Player.network': (api: number, stream: number) => {
          calls.push([api, stream])
        },
        'Player.devices': () => [{ name: 'air', description: 'AirPlay', isDefault: false }],
        'AppData.cacheStats': (clear: boolean) => ({ entries: clear ? 0 : 12, bytes: clear ? 0 : 2048 }),
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-playback')
  await app.press('engine-fade')
  await app.waitFor('engine-fadeMs')
  await app.press('settings-network')
  await app.press('增加酷狗 API 超时')
  await app.waitUntil(() => JSON.parse(snapshot(app).engine || '{}').api === 10)
  expect(calls).toEqual([[10, 60]])
  await app.press('settings-plugins')
  await app.waitFor('管理面板')
  await app.press('settings-cast')
  await app.waitFor('AirPlay')
  await app.press('settings-experimental')
  await app.waitFor('清除缓存')
  await app.press('清除缓存')
  await app.press('确认清除缓存')
  await app.waitFor('曲库元数据缓存 · 0 条 · 0.0 KB')
  await app.press('关闭设置')
  await app.press('设置')
  await app.press('settings-playback')
  expect(app.accessibility('engine-fade')?.checked).toBe('true')
})

test('写真收起与展开独立，KTV 关闭后视频选项原位禁用，恢复默认重新启用', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('打开播放页')
  await app.press('歌词设置')
  await app.press('lyric-skin-portrait')
  await app.keyboard.press('escape')
  await app.press('收起歌词')
  await app.waitFor('展开歌词')
  await app.press('展开歌词')
  await app.press('歌词设置')
  await app.press('lyric-skin-portrait')
  await app.waitFor('lyric-carousel')
  await app.press('lyric-carousel')
  await app.waitUntil(() => JSON.parse(snapshot(app)['lyric-styles'] || '{}').portrait?.carousel === false)
  await app.press('返回换肤')
  await app.press('lyric-skin-ktv')
  await app.press('lyric-skin-ktv')
  await app.waitFor('ktv-quality')
  const y = app.layout('ktv-quality')!.y
  await app.press('ktv-quality')
  await app.press('ktv-quality-4')
  await app.press('ktv-fit')
  await app.press('ktv-fit-fit')
  await app.press('lyric-video')
  await app.waitUntil(() => JSON.parse(snapshot(app)['lyric-styles'] || '{}').ktv?.video === false)
  expect(app.layout('ktv-quality')!.y).toBe(y)
  expect(app.accessibility('ktv-quality')?.disabled).toBe(true)
  const style = () => JSON.parse(snapshot(app)['lyric-styles']).ktv
  expect(style().quality).toBe(4)
  expect(style().fit).toBe(true)
  await app.press('恢复全部默认')
  await app.waitUntil(() => style().video && style().quality === 2 && !style().fit)
})

test('KTV 仅播放中按曲目和画质请求，暂停释放视频并保留歌词，恢复命中缓存', async () => {
  const track = {
    key: 'motion-track',
    title: '时钟测试',
    artist: '测试',
    album: '',
    cover: '',
    duration: 150,
    hash: '1'.repeat(32),
    albumId: 0,
    id: 802,
  }
  const user = { id: '8', nickname: '测试', avatar_url: '' }
  const queries: unknown[] = []
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: false,
    initial: { shortcuts: '["home"]', queue: JSON.stringify([track]), 'lyric-skin': '"ktv"' },
    modules: {
      'noxus-native': {
        'Session.restore': () => user,
        'Session.renew': () => user,
        'Session.panel': () => ({}),
        'Music.query': (op: string, input: unknown) => {
          if (op === 'ktv_bg_video') {
            queries.push(input)
            return [
              { song_id: '802', urls: ['https://fixture.invalid/clip'], duration_ms: 6000, backup: true },
            ]
          }
          if (op === 'lyrics') return '[00:00]计时开始\n[00:04]计时结束'
          return { page: { items: [] } }
        },
        'Player.load': () => {},
        'Player.pause': () => {},
        'Player.play': () => {},
        'Player.state': () => ({ position: 1, duration: 150, playing: true, seekable: true }),
      },
    },
  })
  await app.waitFor('manage')
  await app.press('打开播放页')
  await app.waitFor('playback-page')
  expect(queries.length).toBe(0)
  await app.press('play')
  await app.waitFor('ktv-video')
  await app.waitFor('ktv-lines')
  expect(queries).toEqual([{ ids: [802], quality: 2 }])
  await app.press('play')
  await app.waitFor('ktv-video', { state: 'gone' })
  expect(app.count('ktv-lines')).toBe(1)
  await app.press('play')
  await app.waitFor('ktv-video')
  expect(queries.length).toBe(1)
})

test('写真轮播手动翻页后重新计时，首尾循环且收起歌词隐藏导航', async () => {
  const track = {
    key: 'portrait-track',
    title: '写真测试',
    artist: '测试',
    album: '',
    cover: '',
    duration: 150,
    hash: '2'.repeat(32),
    albumId: 0,
    id: 803,
  }
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    clock: {},
    initial: {
      shortcuts: '["purchased","home"]',
      queue: JSON.stringify([track]),
      'lyric-skin': '"portrait"',
      'lyric-styles': JSON.stringify({ portrait: { interval: 5 } }),
    },
    modules: {
      'noxus-native': {
        'Music.query': (op: string) =>
          op === 'images_audio'
            ? [
                [
                  {
                    images: {
                      '3': [{ url: 'https://fixture.invalid/a' }, { url: 'https://fixture.invalid/b' }],
                    },
                  },
                ],
              ]
            : [],
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('打开播放页')
  await app.waitFor('portrait-nav')
  await app.clock!.runFor(3100)
  await app.press('上一张写真')
  expect(app.count('2 / 2')).toBe(1)
  await app.clock!.runFor(2200)
  expect(app.count('2 / 2')).toBe(1)
  await app.clock!.runFor(3000)
  expect(app.count('1 / 2')).toBe(1)
  await app.press('收起歌词')
  expect(app.count('portrait-nav')).toBe(0)
})

test('写真浏览时延后收起，手动展开保持打开', async () => {
  const track = {
    key: 'fold-track',
    title: '写真收起测试',
    artist: '测试',
    album: '',
    cover: '',
    duration: 150,
    hash: '3'.repeat(32),
    albumId: 0,
    id: 804,
  }
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    clock: {},
    initial: {
      shortcuts: '["purchased","home"]',
      queue: JSON.stringify([track]),
      'lyric-skin': '"portrait"',
      'lyric-styles': JSON.stringify({ portrait: { collapse: true, delay: 5, hideControls: true } }),
    },
    modules: {
      'noxus-native': {
        'Music.query': (op: string) => (op === 'lyrics' ? '[00:00]第一行\n[00:05]第二行\n[00:10]第三行' : []),
        'Player.load': () => {},
        'Player.play': () => {},
        'Player.pause': () => {},
        'Player.state': () => ({ position: 1, duration: 150, playing: true, seekable: true }),
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('打开播放页')
  await app.press('play')
  await app.waitFor('lyric-list')
  await app.clock!.runFor(3500)
  await app.wheel('lyric-list', { y: 80 })
  await app.waitFor('回到当前歌词')
  await app.clock!.runFor(5400)
  expect(app.count('收起歌词')).toBe(1)
  await app.clock!.runFor(3000)
  expect(app.count('展开歌词')).toBe(1)
  await app.press('展开歌词')
  await app.clock!.runFor(6200)
  expect(app.count('收起歌词')).toBe(1)
})

test('注音组按原词分段，音节数量不同也保留原始时间', () => {
  const row = parseLyrics('[100,5000]<0,600,0>甲<700,800,0>乙<2000,1000,0>丙')[0]
  const groups = rubyUnits({ ...row, romanization: 'one   two' })
  expect(groups.map((g) => g.text)).toEqual(['甲乙', '丙'])
  expect(groups[0].words).toEqual(row.words!.slice(0, 2))
  expect(Math.round(groups[0].duration * 1000)).toBe(1500)
  expect(rubyUnits({ ...row, romanization: 'a b c d e' }).map((g) => g.ruby)).toEqual(['a b', 'c', 'd e'])
  expect(rubyUnits({ ...row, text: '未匹配', romanization: 'a' })).toEqual([])
  expect(
    rubyUnits({ time: 0, text: '甲', romanization: 'a', words: [{ time: 0, duration: 0, text: '甲' }] }),
  ).toEqual([])
  expect(lyricInk('#ffffff', '#ffffff33', 1).dark).toBe('#ffffff66')
  expect(lyricInk('#ffffff', '#ffffff33', 0).light).toBe('#ffffff33')
})
test('提前跟随不改填色时钟，重叠行、短冲突、间奏与回退定位', () => {
  const rows = parseLyrics(
    '[0,1200]<0,1200,0>甲\n[3000,3000]<0,3000,0>乙\n[5300,3200]<0,3200,0>丙\n[8450,1000]<0,1000,0>丁\n[20000,3000]<0,3000,0>戊',
  )
  const s = scheduleLyrics(rows)
  expect(s.at(2.39).focus).toBe(0)
  expect(s.at(2.4).focus).toBe(1)
  expect(s.rows[1].words![0].time).toBe(3)
  expect(s.at(5.5).focus).toBe(1)
  expect(s.at(5.5).latest).toBe(2)
  expect(s.at(8.45).focus).toBe(3)
  expect(s.at(13).gap).toBe(19.4)
  expect(s.at(20).highlighted).toBe(true)
  expect(s.at(24).highlighted).toBe(false)
  expect(s.at(6).focus).toBe(1)
  expect(interlude(2, 12, 2.35, false).opacity).toBe(0)
  expect(interlude(2, 12, 5, false).scale).toBeGreaterThan(1)
  expect(interlude(2, 12, 12, false).opacity).toBe(0)
})
test('偏好设置切换音译样式、过滤规则和播放休眠策略', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-playback')
  expect(app.accessibility('engine-preventSleep')?.checked).toBe('true')
  await app.press('engine-preventSleep')
  await app.press('settings-lyric')
  await app.press('lyric-romanization')
  await app.press('romanization-style')
  await app.press('romanization-style-1')
  await app.press('lyric-filter')
  await app.waitFor('lyric-filter-pattern')
  await app.type('lyric-filter-pattern', '^Test')
  await app.keyboard.press('enter')
  await app.waitUntil(() => JSON.parse(snapshot(app).playback || '{}').lyricOptions?.pattern === '^Test')
  await app.press('关闭设置')
  const settings = snapshot(app)
  expect(JSON.parse(settings.engine).preventSleep).toBe(false)
  expect(JSON.parse(settings['lyric-secondary']).ruby).toBe(true)
  expect(JSON.parse(settings.playback).lyricOptions.filter).toBe(true)
})
test('KTV 默认字色独立，全局颜色确认后生效，皮肤单独设色优先', async () => {
  const empty = { played: '', unplayed: '', subtitle: '' }
  expect(resolveInk('ktv', empty)).toEqual({ played: '#345bff', unplayed: '#ffffff', subtitle: '#fffffff0' })
  expect(
    resolveInk('cover', { ...empty, played: '#ffaaaa' }, { ...defaultText, played: '#00aa00' }).played,
  ).toBe('#00aa00')
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-lyric')
  await app.press('ink-played')
  await app.waitFor('lyric-color-picker')
  await app.press('ink-preset-3')
  await app.press('关闭颜色选择')
  expect(snapshot(app)['lyric-colors']).toBe(undefined)
  await app.press('ink-played')
  await app.press('ink-preset-4')
  await app.press('确定')
  await app.waitUntil(() => JSON.parse(snapshot(app)['lyric-colors'] || '{}').played === '#ef476f')
  expect(app.count('preferences')).toBe(1)
})
test('过滤制作信息后按原始时间显示注音，暂停解除防休眠', async () => {
  const track = {
    key: 'ruby-track',
    title: '注音样例',
    artist: '测试',
    album: '',
    cover: '',
    duration: 45,
    hash: '5'.repeat(32),
    albumId: 0,
    id: 806,
  }
  const language = btoa(
    JSON.stringify({ content: [{ language: 0, type: 0, lyricContent: [[], ['jia ', 'yi']] }] }),
  )
  const document =
    '[language:' + language + ']\n[0,500]<0,500,0>作词：测试\n[600,3000]<0,1400,0>甲<1500,1300,0>乙'
  const activity: boolean[] = []
  let active = true
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial: {
      shortcuts: '["purchased","home"]',
      queue: JSON.stringify([track]),
      'lyric-secondary': JSON.stringify({ romanization: true, ruby: true }),
      playback: JSON.stringify({ lyricOptions: { filter: true } }),
    },
    modules: {
      'noxus-native': {
        'Music.query': (op: string) => (op === 'lyrics' ? document : []),
        'Player.load': () => {},
        'Player.play': () => {
          active = true
        },
        'Player.pause': () => {
          active = false
        },
        'Player.state': () => ({ position: 1, duration: 45, playing: active, seekable: true }),
        'Player.playbackActivity': (v: boolean) => activity.push(v),
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('打开播放页')
  await app.press('play')
  await app.waitUntil(() => app.count('ruby-reading') === 2)
  await app.waitUntil(() => app.count('lyric-row-1') === 0)
  expect(app.count('作词：测试')).toBe(0)
  expect(activity.at(-1)).toBe(true)
  await app.press('play')
  await app.waitUntil(() => activity.at(-1) === false)
})

test('双向歌词按逻辑时间推进，数字保持左到右，连字共享字形', () => {
  const row = (text: string) => ({
    text,
    bounds: { origin: { x: 13, y: 3 }, size: { width: 300, height: 38 } },
  })
  const compute = (parts: string[]) =>
    splitLyrics(
      [row(parts.join(''))],
      parts.map((text, i) => ({ text, time: i, duration: 1 })),
      32,
      true,
      'Hoefler Text',
      400,
      (s) => s.length * 10,
    )
  const { fragments: f, widths } = compute(['a ', 'א', 'ב', 'ג ', '1', '2'])
  const x = (i: number) => f.find((g) => g.i === i)!.x
  expect(x(1)).toBeGreaterThan(x(2))
  expect(x(4)).toBeLessThan(x(5))
  expect(x(5)).toBeLessThan(x(2))
  expect(Math.round(widths.reduce((a, b) => a + b, 0))).toBe(300)
  const joined = compute(['f', 'i'])
  if (joined.fragments.length === 1) {
    expect(joined.widths).toEqual([150, 150])
    expect(joined.fragments[0].label).toBe('fi')
  }
  const marks = compute(['e', '\u0301', '👩‍🚀'])
  expect(marks.fragments.length).toBe(2)
  expect(marks.fragments[1].label).toBe('é👩‍🚀')
})
test('跟随封面取色独立保存，取消不改值，恢复后可以改回固定色', async () => {
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: {
      shortcuts: '["purchased","home"]',
      'lyric-colors': JSON.stringify({ played: 'cover', unplayed: '#123456', subtitle: '' }),
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-lyric')
  expect(app.viewStyle('ink-unplayed')!.backgroundColor).toBe('#123456ff')
  await app.press('ink-played')
  expect(app.accessibility('ink-follow')?.checked).toBe('true')
  await app.press('ink-preset-4')
  await app.press('取消')
  await app.press('ink-played')
  expect(app.accessibility('ink-follow')?.checked).toBe('true')
  await app.press('ink-preset-4')
  await app.press('确定')
  await app.press('ink-subtitle')
  await app.press('ink-follow')
  await app.press('确定')
  await app.waitUntil(() => JSON.parse(snapshot(app)['lyric-colors']).subtitle === 'cover')
  expect(JSON.parse(snapshot(app)['lyric-colors'])).toEqual({
    played: '#ef476f',
    unplayed: '#123456',
    subtitle: 'cover',
  })
  for (const scope of ['desktop', 'mini']) {
    await app.press(scope + '-ink-unplayed')
    await app.press('ink-follow')
    await app.press('确定')
    await app.waitUntil(() => JSON.parse(snapshot(app)[scope + '-ink'] || '{}').unplayed === 'cover')
  }
})
test('全屏封面裁边与皮肤颜色独立，明确选择白色优先于全局取色', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('打开播放页')
  await app.press('歌词设置')
  await app.press('lyric-skin-settings-fullCover')
  expect(app.accessibility('lyric-autoTrim')?.checked).toBe('true')
  await app.press('lyric-autoTrim')
  await app.press('fullCover-ink-played')
  await app.press('ink-preset-2')
  await app.press('确定')
  await app.press('fullCover-ink-unplayed')
  await app.press('ink-follow')
  await app.press('确定')
  const style = () => JSON.parse(snapshot(app)['lyric-styles'] || '{}').fullCover
  await app.waitUntil(() => style()?.unplayed === 'cover')
  expect(style().autoTrim).toBe(false)
  expect(resolveInk('fullCover', { played: 'cover', unplayed: '', subtitle: '' }, style()).played).toBe(
    '#ffffffff',
  )
})
test('播放页默认字号为七成，已保存的字号保留，恢复全部默认回到七成', async () => {
  expect(defaultText.scale).toBe(70)
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: {
      shortcuts: '["purchased","home"]',
      'lyric-styles': JSON.stringify({ cover: { scale: 110 }, lyric: { weight: 600 } }),
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('打开播放页')
  await app.press('歌词设置')
  await app.press('lyric-skin-settings-cover')
  expect(app.texts()).toContain('110%')
  await app.press('恢复全部默认')
  await app.waitUntil(() => JSON.parse(snapshot(app)['lyric-styles']).cover.scale === 70)
  expect(app.texts()).toContain('70%')
  await app.press('返回换肤')
  await app.press('lyric-skin-settings-lyric')
  expect(app.texts()).toContain('70%')
})
test('Mini 字号、字重和桌面歌词置顶、预览分别保存', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-lyric')
  const prefs = () => JSON.parse(snapshot(app)['floating-lyrics'] || '{}')
  await app.press('desktop-top')
  await app.press('desktop-preview')
  await app.press('增加主歌词字号')
  await app.press('mini-weight')
  await app.press('mini-weight-1')
  await app.waitUntil(() => prefs().weight === 600)
  expect([prefs().top, prefs().preview, prefs().size, prefs().secondary, prefs().gap]).toEqual([
    false,
    false,
    15,
    11,
    2,
  ])
  await app.press('恢复默认')
  await app.waitUntil(() => prefs().weight === 780)
  expect([prefs().top, prefs().size, defaultText.scale]).toEqual([false, 14, 70])
})

test('歌词调色板鼠标和键盘修改草稿，Esc 分层关闭且取消不写入', async () => {
  const app = await start()
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-lyric')
  await app.press('ink-played')
  await app.press('ink-follow')
  await app.press('ink-spectrum-open')
  expect(app.layout('ink-spectrum')!.width).toBe(264)
  expect(app.layout('ink-sv')!.height).toBe(160)
  await app.drag('ink-sv', { x: 130, y: -90 })
  await app.drag('ink-hue', { x: -130 })
  expect(app.value('lyric-hex')).toBe('#ff0000')
  await app.keyboard.press('right')
  expect(app.value('lyric-hex')).toBe('#ff0400')
  await app.keyboard.press('escape')
  await app.waitFor('ink-spectrum', { state: 'gone' })
  expect(app.count('lyric-color-picker')).toBe(1)
  await app.press('取消')
  expect(snapshot(app)['lyric-colors']).toBe(undefined)
})

test('系统选图后预览自定义背景，只保存路径，取消后使用原来的图片', async () => {
  let count = 0
  const uri = 'file:///Pictures/Selected%20Background.png'
  const image =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLxkAAAAASUVORK5CYII='
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1150,
    height: 750,
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
    modules: {
      'noxus-native': {
        'AppData.themePicture': (select: boolean) =>
          select ? [++count === 1 ? uri : 'file:///Pictures/second.png', image] : [uri, image],
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('主题中心')
  await app.press('theme-edit-custom')
  await app.press('选择本地图片')
  await app.waitFor('重新选图')
  await app.press('应用')
  const saved = () => JSON.parse(snapshot(app).shell || '{}').appearance?.profiles?.custom?.image
  await app.waitUntil(() => saved() === uri)
  await app.press('theme-edit-custom')
  await app.press('重新选图')
  await app.keyboard.press('escape')
  expect(saved()).toBe(uri)
  expect(snapshot(app).shell.includes('base64')).toBe(false)
})
