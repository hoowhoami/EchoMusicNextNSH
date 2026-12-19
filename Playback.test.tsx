import { test, expect, open } from 'nsh/test'

// Exercise the same NSH methods as the player bar and the lyric page.
// Keep the engine output muted and show only the account-gated guest FM card,
// so the homepage does not request unrelated recommendations.
test('本地播放、内嵌歌词和 OpenCC', async () => {
  const track = {
    path: 'ext/echo/crates/echo-audio/tests/fixtures/embedded-metadata.flac',
    title: '内嵌标题',
    key: 'fixture',
    artist: '',
    album: '',
    duration: 20,
    hash: '',
    id: 0,
    albumId: 0,
    cover: '',
  }
  const playback = {
    volume: 0,
    speed: 1,
    quality: 'standard',
    mode: 0,
    gains: Array(10).fill(0),
    lyricProfile: 's2t',
  }
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    storage: {
      'noxus.cards': '["fm"]',
      'noxus.queue': JSON.stringify([track]),
      'noxus.playback': JSON.stringify(playback),
    },
  })
  await app.waitFor('manage')
  await app.press('quality')
  await app.press('无损')
  await app.press('关闭')
  await app.press('play')
  await app.waitUntil(() => app.count('暂停') > 0)
  await app.press('打开播放页')
  await app.waitUntil(() => app.texts().includes('內嵌歌詞'))
  await app.waitUntil(() => app.texts().includes('00:01') || app.texts().includes('00:02'))
  await app.press('play')
  await app.waitUntil(() => app.count('播放') > 0)
  expect(JSON.parse(app.storage()['noxus.playback']).quality).toBe('flac')
})

test('歌词滚动后单击不跳转，双击按原始时间恢复播放', async () => {
  const track = {
    path: 'tests/fixtures/lyric-navigation.flac',
    title: '歌词导航静音样本',
    key: 'lyric-navigation-fixture',
    artist: '',
    album: '',
    duration: 24,
    hash: '',
    id: 0,
    albumId: 0,
    cover: '',
  }
  const playback = {
    volume: 0,
    speed: 1,
    quality: 'standard',
    mode: 0,
    gains: Array(10).fill(0),
    lyricProfile: 'original',
  }
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    storage: {
      'noxus.cards': '["fm"]',
      'noxus.queue': JSON.stringify([track]),
      'noxus.playback': JSON.stringify(playback),
    },
  })
  await app.waitFor('manage')
  await app.press('play')
  await app.waitUntil(() => app.count('暂停') > 0)
  await app.press('打开播放页')
  await app.waitFor('lyric-viewport')
  await app.press('play')
  await app.waitUntil(() => app.count('播放') > 0)

  await app.scroll('lyric-viewport', 340)
  // LRC shows this cue 2.5 s earlier, but the seek must still target 12.20 s.
  const target = '静音测试第 13 行'
  await app.press(target)
  expect(app.count('播放')).toBeGreaterThan(0)
  expect(app.texts()).not.toContain('00:12')
  await app.press(target)
  await app.waitUntil(() => app.count('暂停') > 0)
  await app.waitUntil(() => app.texts().includes('00:12') || app.texts().includes('00:13'))
  await app.press('play')
  await app.waitUntil(() => app.count('播放') > 0)
})
