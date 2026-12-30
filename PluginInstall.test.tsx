import { readArchive, matchRelease } from './src/plugins/download'
import type { RecordInfo } from './src/plugins/policy'
import { test, expect, open } from 'nsh/test'
import { PluginStore } from 'noxus-native'

// tests/plugins/package-smoke.py supplies a unique test root and three unsigned builds.
test('真实未签名安装包 · 取消、用户授权、交互、升级回退、移除', async () => {
  const root = await PluginStore.directory()
  if (!root.includes('open-mod-test-'))
    throw Error('请使用 python3 tests/plugins/package-smoke.py 创建隔离测试目录')
  const binary = await PluginStore.readPackage(root + '/../1.echomod')
  const downloaded = await readArchive(new Response(binary), () => {}, 64 << 20)
  const metadata = (await PluginStore.inspect(downloaded)) as RecordInfo
  matchRelease(metadata, { ...metadata })
  expect(() => matchRelease(metadata, { ...metadata, digest: '0'.repeat(64) })).toThrow()
  expect(() => matchRelease(metadata, { ...metadata, id: 'other.author' })).toThrow()
  const id = 'org.example.now-playing'
  let build = 1
  const app = await open('./PluginWindow.tsx', {
    platform: 'macos',
    width: 1000,
    height: 750,
    reducedMotion: true,
    modules: {
      'noxus-native': { 'PluginStore.packages': () => [root + '/../' + build + '.echomod'] },
    },
  })
  async function choose() {
    await app.press('plugin-install')
    await app.waitFor('confirm-install')
    expect(app.texts().some((t) => t.includes('未签名'))).toBe(true)
    expect(app.texts().some((t) => t.includes('读取当前曲目'))).toBe(true)
  }
  async function close() {
    await app.press('关闭')
    await app.waitFor('关闭', { state: 'gone' })
  }
  async function accept() {
    await app.press('confirm-install')
    await app.waitFor('安装结果')
    expect(app.texts().some((t) => t.includes(build === 3 ? '已恢复上一版' : '安装成功'))).toBe(true)
    await close()
  }
  await app.waitFor('暂无插件')
  await choose()
  await app.press('取消')
  await app.waitFor('confirm-install', { state: 'gone' })
  expect(await PluginStore.get('open-mods')).toBe(null)
  await choose()
  await accept()
  await app.waitFor('待授权')
  await app.press('enable-' + id)
  await app.waitFor('grant-confirm')
  await app.press('grant-confirm')
  await app.waitFor('运行中')
  await app.press('plugin-settings-' + id)
  await app.waitFor('暂停 · 测试曲目')
  await app.press('guest-' + id + '-toggle-artist')
  await app.waitFor('暂停 · 测试曲目 / 测试歌手')
  await close()
  await app.press('plugin-safe')
  await app.waitFor('未加载')
  await app.press('plugin-safe')
  await app.waitFor('运行中')
  for (build of [2, 3]) {
    await choose()
    await accept()
    await app.waitFor('运行中')
    expect(JSON.parse((await PluginStore.get('open-mods'))!).items[0].build).toBe(2)
  }
  await app.press('移除')
  await app.press('确认移除')
  await app.waitFor('暂无插件')
  expect(JSON.parse((await PluginStore.get('open-mods'))!).items.length).toBe(0)
})
