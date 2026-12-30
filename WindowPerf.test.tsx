import { test, open, expect } from 'nsh/test'

test('窗口连续缩放与侧栏开合', async () => {
  const app = await open('./tests/WindowPerf.tsx', { width: 1150, height: 750 })
  await app.waitFor('recommendation-daily-0', { timeout: 8000 })
  await app.waitFor('workspace', { state: 'gone', timeout: 30000 })
  if (app.count('bench-done')) return

  // In the headless runner, count native updates without timing the test machine.
  await app.setViewport(1149, 750)
  const before = app.workCounts()
  for (let width = 1148; width >= 1139; width--) await app.setViewport(width, 750)
  const after = app.workCounts()
  expect(app.layout('bench-count')!.width).toBe(909)
  // The visible actions do not change at these widths. Leave room for
  // incidental geometry changes but catch re-creating whole button strips.
  expect(after.ops - before.ops).toBeLessThan(200)
  expect(after.mountItems - before.mountItems).toBeLessThan(2200)
}, 45000)

test('缩放跨过分栏阈值时复用下一组，停止缩放后离屏回收', async () => {
  const app = await open('./tests/WindowPerf.tsx', {
    width: 815,
    height: 630,
    clock: {},
    reducedMotion: true,
  })
  const song = 'recommendation-style-0'
  await app.waitFor(song)
  await app.clock!.pause()
  await app.setViewport(811, 630)
  await app.clock!.runFor(64)
  expect(app.layout('recommendation-daily-1')!.y - app.layout('recommendation-daily-0')!.y).toBe(84)
  expect(app.count('song-previews-style')).toBe(1)
  expect(app.count(song)).toBe(0)
  await app.setViewport(815, 630)
  await app.clock!.runFor(40)
  expect(app.count(song)).toBe(1)
  await app.setViewport(811, 630)
  await app.clock!.runFor(220)
  expect(app.count('song-previews-style')).toBe(0)
  await app.setViewport(815, 630)
  await app.waitFor(song)
  await app.setViewport(811, 630)
  await app.clock!.runFor(34)
  expect(app.count('song-previews-style')).toBe(1)
  await app.scroll('home', 20)
  await app.clock!.runFor(34)
  expect(app.count('song-previews-style')).toBe(0)
})
