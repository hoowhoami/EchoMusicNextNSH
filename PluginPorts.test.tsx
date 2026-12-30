import { test, expect, open } from 'nsh/test'
test('五个公开 SDK 安装包、主题、频谱及备份服务', async () => {
  const app = await open('./tests/plugins/Ports.tsx', {
    network: 'live',
    platform: 'macos',
    width: 1080,
    height: 860,
    reducedMotion: true,
  })
  try {
    await app.waitFor('就绪 5 / 6', { timeout: 15000 })
    await app.waitFor('订阅 1 · 默认')
    await app.press('guest-org.noxus.spectrum-visualizer-mode-mist')
    await app.waitFor('雾气浓度')
    if (app.texts().includes('visual')) await app.screenshot('.local/ports-spectrum.png')
    await app.press('guest-org.noxus.spectrum-visualizer-showLyricControls')
    await app.waitFor('订阅 0 · 默认')
    for (const name of ['秋日枫叶', '幻彩', '金丝带', '杨柳依依', '旋转摩天轮', '液态玻璃']) {
      await app.press(name)
      await app.waitFor('订阅 0 · ' + name + (name === '液态玻璃' ? ' 折射' : ''))
      if (app.texts().includes('visual')) {
        await new Promise((r) => setTimeout(r, 300))
        await app.screenshot('.local/ports-' + name + '.png')
      }
    }
    await app.press('org.noxus.xiaomi-cast')
    await app.waitFor('扫码登录')
    if (app.texts().includes('visual')) await app.screenshot('.local/ports-cast.png')
    await app.press('org.noxus.webdav-backup')
    await app.waitFor('测试连接')
    if (app.texts().includes('visual')) await app.screenshot('.local/ports-dav.png')
    await app.press('验证备份')
    await app.waitFor('备份验证通过', { timeout: 15000 })
    await app.press('安全模式')
    await app.waitFor('订阅 0 · 默认')
    expect(app.texts().includes('扫码登录')).toBe(false)
  } catch (e) {
    throw Error(String(e) + ' ' + app.texts().slice(0, 30).join('|'))
  }
})
