import { test, expect, open } from 'nsh/test'

// Exercise the same NSH methods as the player bar and the lyric page.
// This is Next's synthetic metadata fixture. Keep the engine output muted.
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
    storage: { 'noxus.queue': JSON.stringify([track]), 'noxus.playback': JSON.stringify(playback) },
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
