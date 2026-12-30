import { combine, listing, normalize, official, officialRepo } from './src/plugins/market'
import { test, expect } from 'nsh/test'
import { open } from './tests/open'
import { planPlugins, incompatible, type Installation } from './src/plugins/policy'
import type { Plugin } from './src/plugins/sdk'
import { PluginStore } from 'noxus-native'
const id = 'org.example.now-playing'
function graph(...rows: Plugin[]) {
  const items = rows.map((p) => ({ id: p.id, enabled: true }) as Installation)
  return planPlugins(items, new Map(rows.map((p) => [p.id, p])), new Map())
}
const plugin: Plugin = { id: 'a.x', name: 'A', requires: [], start: () => ({}) }
test('依赖优先，隔离环路、缺失项和不兼容目标', () => {
  expect(graph({ ...plugin, dependencies: ['b.x'] }, { ...plugin, id: 'b.x' }).order).toEqual(['b.x', 'a.x'])
  const plan = graph(
    { ...plugin, dependencies: ['b.x'] },
    { ...plugin, id: 'b.x', dependencies: ['a.x'] },
    { ...plugin, id: 'c.x', optionalDependencies: ['d.x'] },
  )
  expect(plan.order).toEqual(['c.x'])
  expect(plan.failed.size).toBe(2)
  expect(graph({ ...plugin, dependencies: ['d.x'] }).order).toEqual([])
  expect(incompatible({ platforms: ['macos-arm64'] }, 'macos-x64', '1.0.0')).toContain('macos-arm64')
  expect(incompatible({ minHostVersion: '1.10.0' }, 'macos-x64', '1.9.1')).toContain('1.10.0')
})
test('私有数据的试运行副本独立，清空不影响原版本', async () => {
  const original = PluginStore.identity(),
    trial = PluginStore.identity()
  await PluginStore.dataWrite(original, 'volume', '8')
  await PluginStore.dataCopy(original, trial)
  await PluginStore.dataWrite(trial, 'volume', '4')
  expect(await PluginStore.dataRead(original, 'volume')).toBe('8')
  await PluginStore.dataClear(trial)
  expect(await PluginStore.dataRead(trial, 'volume')).toBe(null)
  await PluginStore.dataClear(original)
})
const pkg = {
  id,
  version: '0.1.0',
  build: 1,
  name: '正在播放',
  enabled: false,
  grants: [],
  requires: [],
  digest: 'sample',
  identity: 'sample',
  owner: 'sample',
  time: 1,
}
async function start(width = 1150, hasPackage = false) {
  const stored: Record<string, string> = {
    sources: '[]',
    'open-mods': JSON.stringify({
      safe: false,
      theme: '',
      items: hasPackage ? [pkg] : [],
      retained: [],
    }),
  }
  const app = await open('./App.tsx', {
    platform: 'macos',
    width,
    height: width === 500 ? 500 : 750,
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
    modules: {
      'noxus-native': {
        'PluginStore.get': (key: string) => stored[key] ?? null,
        'PluginStore.commit': (value: string) => {
          stored['open-mods'] = value
        },
        'PluginStore.put': (k: string, v: string) => {
          stored[k] = v
        },
        'PluginStore.packages': () => ['tests/plugins/bad.echomod'],
      },
    },
  })
  await app.waitFor('purchased-guest')
  return { app, stored }
}
test('标题栏插件管理、检查器、授权、保留数据及安全模式', async () => {
  const { app, stored } = await start()
  await app.press('more')
  await app.press('title-app-plugin-management')
  await app.waitFor('plugin-management')
  await app.waitFor('暂无插件')
  for (const [label, key] of [
    ['界面扩展检查器', 'inspect'],
    ['保留数据', 'retained'],
    ['插件授权', 'permissions'],
  ]) {
    await app.press(label)
    await app.waitFor('plugin-dialog-' + key)
    await app.press('关闭')
    await app.waitFor('plugin-dialog-' + key, { state: 'gone' })
  }
  await app.press('plugin-safe')
  await app.waitUntil(() => Object.values(stored).some((v) => v.includes('"safe":true')))
  await app.waitUntil(() => !!app.accessibility('plugin-install')?.disabled)
  await app.press('plugin-safe')
  await app.waitUntil(() => !app.accessibility('plugin-install')?.disabled)
  await app.press('plugin-install')
  await app.waitFor('无法安装插件')
})
test('设置进入独立管理页', async () => {
  const { app } = await start()
  await app.press('设置')
  await app.press('settings-plugins')
  await app.press('管理面板')
  await app.waitFor('plugin-management')
})
test('窄窗切换在线、来源和已安装', async () => {
  const { app } = await start(500, true)
  await app.press('more')
  await app.press('title-app-plugin-management')
  await app.waitFor('plugin-card-' + id)
  await app.press('plugin-tab-1')
  await app.waitFor('plugin-query')
  await app.press('管理插件源')
  await app.waitFor('source-url')
  await app.press('关闭')
  await app.press('plugin-tab-0')
  await app.waitFor('plugin-card-' + id)
  await app.press('插件数据')
  await app.waitFor('plugin-dialog-data')
})

test('拖入插件包与刷新目录共用预检，不接受格式错误的包', async () => {
  const { app } = await start()
  await app.dropFiles('workspace', ['file:///tmp/noxus-missing-' + PluginStore.identity() + '.echomod'])
  await app.waitFor('无法安装插件')
  await app.waitFor('plugin-dialog-error')
  expect(app.texts().some((s) => s.includes('普通文件'))).toBe(true)
  await app.keyboard.press('Escape')
  await app.waitFor('plugin-dialog-error', { state: 'gone' })
  await app.press('刷新插件列表')
  await app.waitFor('插件管理')
  await app.waitFor('plugin-dialog-error')
  expect(app.texts().some((s) => s.includes('插件包格式错误'))).toBe(true)
})

test('插件源选择同仓最高兼容版本，拒绝跨仓覆盖及不安全地址', () => {
  const repo = 'https://github.com/sample/music'
  const source = { name: '测试', enabled: true, url: normalize(repo + '.git') }
  expect(source.url).toBe('https://raw.githubusercontent.com/sample/music/HEAD/echo-plugins.json')
  expect(() => normalize('http://test.invalid/index.json')).toThrow()
  const pkg = {
    id,
    name: '音乐',
    version: '1.0.0',
    runtime: 'noxus-js',
    api: '1.0',
    distribution: { artifact: 'music.echomod', sha256: 'b'.repeat(64) },
    build: 1,
  }
  const first = listing(pkg, source, repo, repo, '')
  const newer = { ...first, build: 2 }
  const foreign = { ...first, repo: 'https://test.invalid/other', build: 4 }
  const versions = [first, newer, { ...first, platforms: ['linux'], build: 3 }, foreign]
  const selected = combine(versions, [], 'macos-arm64', '0.1.0')[0]
  expect(selected.build).toBe(2)
  expect(selected.conflict).toBe(true)
  expect(combine([foreign], [{ id, repo } as Installation], 'macos-arm64', '0.1.0')[0].reason).toBe(
    '来源冲突',
  )
  expect(listing({ ...pkg, distribution: undefined }, source, repo, repo, '').reason).toContain('SHA-256')
})

test('个人源直接收录相对路径，下载到错误文件时不写入安装记录', async () => {
  const url = 'https://example.org/music/echo-plugins.json'
  const source = { name: '个人源', url, enabled: true }
  const record = {
    id,
    name: '播放信息',
    version: '1.0.0',
    build: 1,
    runtime: 'noxus-js',
    api: '1.0',
    distribution: { artifact: 'track.echomod', sha256: '1'.repeat(64) },
  }
  let requested = false,
    committed = false
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1000,
    height: 750,
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
    network: {
      [url]: { body: { schemaVersion: 2, plugins: [record] } },
      'https://example.org/music/track.echomod': () => {
        requested = true
        return { body: 'invalid package' }
      },
    },
    modules: {
      'noxus-native': {
        'PluginStore.get': (key: string) => (key === 'sources' ? JSON.stringify([source]) : null),
        'PluginStore.put': () => {},
        'PluginStore.commit': () => {
          committed = true
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('more')
  await app.press('title-app-plugin-management')
  await app.press('plugin-tab-1')
  await app.waitFor('market-action-' + id)
  await app.press('market-action-' + id)
  await app.waitFor('无法安装插件')
  expect(requested).toBe(true)
  expect(committed).toBe(false)
})

test('官方源的通用包和六种原生包按宿主目标精确匹配，缺少架构时不回退', () => {
  const source = { name: '官方源', enabled: true, url: official }
  expect(normalize(officialRepo + '.git')).toBe(official)
  const root = officialRepo + '/releases/download/plugins-123-1/'
  const platforms = ['macos-arm64', 'macos-x64', 'windows-arm64', 'windows-x64', 'linux-arm64', 'linux-x64']
  const targets = Object.fromEntries(
    platforms.map((key, i) => [
      key,
      {
        artifact: root + id + '-' + key + '.echomod',
        sha256: String(i).repeat(64),
      },
    ]),
  )
  const pkg = { id, name: '测试', version: '1.0.0', runtime: 'noxus-js', api: '1.0', build: 1 }
  const native = { ...pkg, platforms, distribution: { targets } }
  for (const key of platforms) {
    const row = listing(native, source, officialRepo, officialRepo, '', key)
    expect(row.reason).toBe('')
    expect(row.artifact).toBe(targets[key].artifact)
    expect(row.digest).toBe(targets[key].sha256)
    const any = listing(
      { ...pkg, distribution: { artifact: root + 'any.echomod', sha256: 'b'.repeat(64) } },
      source,
      officialRepo,
      officialRepo,
      '',
      key,
    )
    expect(any.artifact).toBe(root + 'any.echomod')
  }
  const missing = listing(native, source, officialRepo, officialRepo, '', 'linux-arm')
  expect(missing.reason).toContain('linux-arm')
  expect(missing.artifact).toBe('')
})

test('官方源刷新不复用旧架构的下载地址和摘要', async () => {
  const target = PluginStore.target()
  const asset = officialRepo + '/releases/download/plugins-123-1/arm.echomod'
  const row = {
    id,
    name: '目标包',
    version: '1.0.0',
    runtime: 'noxus-js',
    api: '1.0',
    build: 1,
    distribution: { targets: { [target]: { artifact: asset, sha256: 'e'.repeat(64) } } },
  }
  let cache: any
  const app = await open('./App.tsx', {
    platform: 'macos',
    width: 1000,
    height: 750,
    reducedMotion: true,
    initial: { shortcuts: '["purchased","home"]' },
    network: {
      [official]: { body: { schemaVersion: 2, plugins: [row, { id: 'org.test.old', path: '../bad' }] } },
    },
    modules: {
      'noxus-native': {
        'PluginStore.get': (key: string) =>
          key === 'open-catalog'
            ? JSON.stringify({
                [official]: { target: 'other-arch', time: 1, rows: [{ id: 'org.test.old', name: '旧包' }] },
              })
            : null,
        'PluginStore.put': (key: string, value: string) => {
          if (key === 'open-catalog') cache = JSON.parse(value)
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('more')
  await app.press('title-app-plugin-management')
  await app.press('plugin-tab-1')
  await app.waitFor('market-action-' + id)
  expect(cache[official].target).toBe(target)
  expect(cache[official].rows.length).toBe(1)
  expect(cache[official].rows[0].artifact).toBe(asset)
  expect(cache[official].rows[0].repo).toBe(officialRepo)
})
