import { test, expect } from 'nsh/test'
import { open, snapshot } from './tests/open'
import { validateEngine, readerOptions } from './src/shell/enginePreferences'
import { compareReleases } from './src/shell/settings/About'
const initial = { shortcuts: '["purchased","home"]' }

test('播放引擎校验枚举与边界，前后向缓存按 MiB 传递', () => {
  const v = validateEngine({
    buffer: -1,
    forward: 12,
    backward: Infinity,
    rate: 'broken',
    cache: 'no',
    wait: 0.125,
    stallLimit: 300,
  })
  expect(v.stallLimit).toBe(10)
  expect(readerOptions(v)).toEqual({
    ...readerOptions(validateEngine({})),
    audio_buffer_secs: 0,
    demuxer_max_bytes: 12582912,
    cache: 'no',
    cache_pause_wait_secs: 0.125,
  })
})
test('设置更改真实下发播放器并持久化，蝰蛇选项与默认音质同步', async () => {
  let value = 0
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial,
    modules: {
      'noxus-native': {
        'Player.readerOptions': (v: { audio_buffer_secs: number }) => {
          value = v.audio_buffer_secs
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-player')
  await app.press('增加音频设备缓冲')
  await app.waitUntil(() => JSON.parse(snapshot(app).engine || '{}').buffer === 0.25)
  expect(value).toBe(0.25)
  await app.press('settings-playback')
  await app.press('viper-enabled')
  await app.press('default-quality')
  await app.press('default-quality-viper_clear')
  await app.waitUntil(() => JSON.parse(snapshot(app).playback || '{}').quality === 'viper_clear')
  await app.press('viper-enabled')
  await app.waitUntil(() => JSON.parse(snapshot(app).playback || '{}').quality === 'standard')
})
test('账号导入需确认覆盖，取消不写入，关闭内层弹窗保留设置', async () => {
  const calls: boolean[] = []
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial,
    modules: {
      'noxus-native': {
        'Session.importAccount': (_: string, overwrite: boolean) => {
          calls.push(overwrite)
          return overwrite ? { added: true } : { confirm: '42' }
        },
        'Session.deviceDetails': () => ({ guid: 'mock-id' }),
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-experimental')
  await app.press('account-info')
  await app.waitFor('account-info-content')
  await app.keyboard.press('escape')
  await app.press('account-import')
  await app.type('import-account-text', 'test;42')
  await app.press('import-submit')
  await app.waitFor('覆盖')
  await app.keyboard.press('escape')
  expect(calls).toEqual([false])
  await app.press('import-submit')
  await app.press('覆盖')
  await app.waitUntil(() => calls.length === 3)
  expect(calls).toEqual([false, false, true])
  await app.press('device-reset')
  await app.waitFor('重置并重启')
  await app.keyboard.press('escape')
  await app.press('settings-about')
  await app.press('disclaimer-open')
  await app.press('我知道了')
  await app.waitFor('settings-interface')
})
import { responseShape } from './src/shell/diagnostics'
import { PageMemory, setPageLimit } from './src/pageMemory'
import { parseBackup, settingsBackup } from './src/shell/settingsBackup'
test('页面状态跨页面类型按最近使用淘汰，关闭立即失效', () => {
  const a = new PageMemory<object, string>(),
    b = new PageMemory<object, number>()
  const keys = [{}, {}, {}, {}]
  setPageLimit(3)
  a.set(keys[0], 'one')
  b.set(keys[0], 9)
  b.set(keys[1], 10)
  b.set(keys[2], 11)
  expect(a.get(keys[0])).toBe('one')
  b.set(keys[3], 12)
  expect(b.has(keys[1])).toBe(false)
  expect(b.get(keys[0])).toBe(9)
  setPageLimit(0)
  expect(a.has(keys[0])).toBe(false)
  setPageLimit(20)
})
test('备份排除代理和设备标识，响应日志不写入请求值', () => {
  const data = parseBackup(JSON.stringify(settingsBackup()))
  expect(Object.hasOwn(data.settings.engine, 'agent')).toBe(false)
  expect(Object.hasOwn(data.settings.engine, 'port')).toBe(false)
  expect(data.settings['wall-lyrics'].displays).toEqual({})
  expect(responseShape({ data: [{ token: 'secret', code: 123, id: 42 }], auth: 'secret' })).toEqual({
    data: { count: 1, first: { code: 'number' } },
  })
})
test('备份文件先预览，取消后不替换设置，诊断包可只导出说明', async () => {
  let file = '',
    report = '',
    logs = true
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial,
    modules: {
      'noxus-native': {
        'AppData.exportJson': (data: string) => {
          file = data
          return true
        },
        'AppData.importJson': () => file,
        'AppData.exportReport': (data: string, include: boolean) => {
          report = data
          logs = include
          return true
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-experimental')
  await app.press('create-backup')
  await app.press('backup-save')
  await app.waitUntil(() => !!file)
  expect(JSON.parse(file).settings.engine.pageLimit).toBe(20)
  await app.press('engine-pages')
  await app.waitUntil(() => JSON.parse(snapshot(app).engine || '{}').pages === false)
  await app.press('choose-backup')
  await app.press('choose-local')
  await app.waitFor('restore-settings')
  await app.keyboard.press('escape')
  expect(JSON.parse(snapshot(app).engine).pages).toBe(false)
  await app.press('diagnostic-export')
  await app.type('report-comment', '反馈测试')
  await app.press('report-logs')
  await app.press('report-save')
  await app.waitUntil(() => !!report)
  expect(JSON.parse(report).comment).toBe('反馈测试')
  expect(logs).toBe(false)
})
test('独占受设备能力限制，停止 AirPlay 后恢复原设备', async () => {
  const calls: unknown[] = []
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial,
    modules: {
      'noxus-native': {
        'Player.devices': () => [
          { name: 'pipewire:1', description: 'USB' },
          { name: 'air', description: 'AirPlay' },
        ],
        'Player.inputs': () => [{ name: 'mic', description: '麦克风' }],
        'Player.output': (name: string, exclusive: boolean) => {
          calls.push([name, exclusive])
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-audioDevice')
  await app.press('audio-input')
  await app.press('audio-input-mic')
  await app.press('audio-output')
  await app.press('id:audio-output-pipewire:1')
  await app.waitUntil(() => JSON.parse(snapshot(app)['audio-devices'] || '{}').output === 'pipewire:1')
  expect(JSON.parse(snapshot(app)['audio-devices']).input).toBe('mic')
  await app.press('settings-cast')
  await app.press('AirPlay')
  await app.press('停止投放')
  await app.waitUntil(() => calls.length === 3)
  expect(calls).toEqual([
    ['pipewire:1', false],
    ['air', false],
    ['pipewire:1', false],
  ])
})
test('音效导入、启用、重命名和移除只操作托管副本', async () => {
  const applied: string[] = [],
    removed: string[] = []
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial,
    modules: {
      'noxus-native': {
        'Player.importEffect': () => ({ id: 'test.wav', name: '演示', bytes: 1200, source: 'local' }),
        'Player.impulse': (id: string) => {
          applied.push(id)
        },
        'Player.removeEffect': (id: string) => {
          removed.push(id)
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-spatialAudio')
  await app.press('effect-files')
  await app.press('import-effect')
  await app.waitFor('apply-test.wav')
  await app.press('apply-test.wav')
  await app.waitFor('停用')
  await app.press('重命名')
  await app.type('effect-name', '混响')
  await app.press('save-effect-name')
  await app.press('移除')
  expect(removed).toEqual([])
  await app.press('remove-confirm')
  await app.waitFor('暂无本地导入音效')
  expect(removed).toEqual(['test.wav'])
  expect(applied).toEqual(['test.wav', ''])
})
import { resumeKey, resumePosition } from './src/resume'
test('续播按来源分别记忆，短音频和临近结束时不续播', () => {
  expect(resumeKey('album/42')).toBe('album/42')
  expect(resumeKey('author/42')).toBe('author/42')
  expect(resumeKey('special/42')).toBe('special/42')
  expect(resumeKey('search/42')).toBe('single')
  expect(resumePosition(41.7, 120)).toBe(39)
  expect(resumePosition(27, 29)).toBe(0)
  expect(resumePosition(119, 120)).toBe(0)
})
test('清除应用数据必须另行确认，取消时未安排重启清除', async () => {
  let calls = 0
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial,
    modules: {
      'noxus-native': {
        'AppData.resetOnRestart': () => {
          calls++
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-experimental')
  await app.press('clear-app')
  await app.waitFor('clear-app-confirm')
  await app.keyboard.press('escape')
  await app.waitFor('settings-about')
  expect(calls).toBe(0)
})
test('安全 DNS 和代理草稿确认后才生效，不持久化含凭证的地址', async () => {
  let route: unknown
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial,
    modules: {
      'noxus-native': {
        'Player.network': (_a: number, _s: number, _u: string, _p: number, r: unknown) => {
          route = r
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-network')
  await app.press('dns-provider')
  await app.press('dns-provider-google')
  await app.press('proxy-mode')
  await app.press('proxy-mode-manual')
  await app.type('proxy-rules', 'http://127.0.0.1:7890')
  expect(route).toBe(undefined)
  await app.press('network-apply')
  await app.waitUntil(() => JSON.parse(snapshot(app).engine || '{}').mode === 'manual')
  expect(route).toEqual({
    mode: 'manual',
    rules: 'http://127.0.0.1:7890',
    bypass: '',
    dns: 'google',
    endpoint: '',
  })
  expect(validateEngine({ rules: 'http://u:p@localhost:8888' }).rules).toBe('')
})
test('预载下一曲不消费候播，收到解码器交接才提交队列且不重新载入', async () => {
  let loads = 0,
    prepared = '',
    accepted = false,
    switched = false
  const rows = ['甲', '乙', '丙'].map((title, i) => ({
    id: i + 1,
    hash: 'hash-' + i,
    key: 'song-' + i,
    albumId: 0,
    album: '',
    artist: '演示',
    cover: '',
    duration: 150,
    title,
  }))
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial: { ...initial, queue: JSON.stringify(rows), engine: JSON.stringify({ transition: 'fade' }) },
    modules: {
      'noxus-native': {
        'Player.load': () => {
          loads++
        },
        'Player.transitions': () => 35,
        'Player.prepareNext': (_: number, t: { title: string }) => {
          prepared = t.title
          return true
        },
        'Player.acceptNext': () => {
          accepted = true
          return true
        },
        'Player.state': () => ({
          position: switched ? 2 : 130,
          duration: 150,
          playing: true,
          seekable: true,
          switched: switched && !accepted,
        }),
        'Music.query': () => null,
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('play')
  await app.waitUntil(() => !!prepared)
  expect(prepared).toBe('乙')
  expect(JSON.parse(snapshot(app).position).index).toBe(0)
  switched = true
  await app.waitUntil(() => accepted)
  expect(JSON.parse(snapshot(app).position).index).toBe(1)
  expect(loads).toBe(1)
})
test('域名分数选择、重置确认与退出不改变其他设置', async () => {
  const actions: boolean[] = []
  const app = await open('./App.tsx', {
    width: 1150,
    height: 750,
    platform: 'macos',
    reducedMotion: true,
    initial,
    modules: {
      'noxus-native': {
        'Player.domainScores': (reset: boolean) => {
          actions.push(reset)
          return {
            current: '测试网络',
            groups: [
              { name: '测试网络', rows: reset ? [] : [{ domain: 'audio.example', score: 21, failures: 2 }] },
            ],
          }
        },
      },
    },
  })
  await app.waitFor('purchased-guest')
  await app.press('设置')
  await app.press('settings-playback')
  await app.press('domain-view')
  await app.waitFor('audio.example')
  await app.press('domain-reset')
  await app.keyboard.press('escape')
  expect(actions).toEqual([false])
  await app.press('domain-reset')
  await app.press('domain-confirm')
  await app.waitUntil(() => actions.length === 2)
  expect(actions).toEqual([false, true])
})

test('更新检查按版本号与预发布标识排序，同版本正式版优先', () => {
  const versions = ['v0.1.1-rc.10', 'v0.1.1-rc.2', '0.1.1', '0.1.0', '0.1.1-beta', '0.1.1-rc', '0.1.10']
  expect(versions.sort(compareReleases)).toEqual([
    '0.1.0',
    '0.1.1-beta',
    '0.1.1-rc',
    'v0.1.1-rc.2',
    'v0.1.1-rc.10',
    '0.1.1',
    '0.1.10',
  ])
})
