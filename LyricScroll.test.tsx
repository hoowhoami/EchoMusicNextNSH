import { test, expect } from 'nsh/test'
import { openFixture } from './audioFixture'

// The macOS test driver cannot inject a wheel or isolate the system clipboard.
test('歌词滚轮暂停跟随，三秒后恢复，复制当前行', async () => {
  const app = await openFixture()
  await app.press('play')
  await app.waitFor('暂停')
  await app.press('打开播放页')
  await app.waitUntil(() => app.texts().includes('內嵌歌詞'))
  await app.wait(400)
  await app.wheel('lyric-list', { y: 80 })
  await app.waitFor('回到当前歌词')
  await app.wait(1100)
  expect(app.count('回到当前歌词')).toBe(1)
  await app.waitFor('回到当前歌词', { state: 'gone' })
  await app.press('复制歌词')
  await app.press('复制已选（1）')
  await app.waitUntil(() => app.clipboardItem()?.text === '內嵌歌詞')
  await app.press('play')
})
