import { open, test, expect } from 'nsh/test'
test('直链需确认，中转只提供本机 URL，撤销设备立即断连', async () => {
  const sent: any[] = [],
    resolved: any[] = []
  const app = await open('./tests/plugins/Remote.tsx', {
    platform: 'macos',
    width: 800,
    height: 600,
    modules: {
      'noxus-native': {
        'PluginStore.helper': (_token: string, op: string, data: string) => {
          if (op === 'send') {
            sent.push(JSON.parse(data))
            return []
          }
          const last = sent[sent.length - 1]
          return [JSON.stringify({ ...last, event: 'connected' })]
        },
        'Player.remoteSource': (_track: unknown, quality: string, address: string, fraction: number) => {
          resolved.push([quality, address, fraction])
          return address ? 'http://192.168.2.9:1234/one' : 'https://example.invalid/audio'
        },
        'Player.clearRelay': () => {},
        'Player.select': () => {},
        'Player.stop': () => {},
      },
    },
  })
  await app.press('投放')
  await app.waitFor('允许直链并投放')
  expect(sent.length).toBe(0)
  await app.press('允许直链并投放')
  await app.press('反馈连接')
  await app.waitFor('已连接')
  await app.press('播放测试曲目')
  await app.press('降低音质')
  await app.waitFor('已连接')
  await app.press('播放测试曲目')
  await app.press('暂停设备')
  await app.press('切换中转')
  await app.waitFor('未连接')
  await app.press('投放')
  await app.press('反馈连接')
  await app.waitFor('已连接')
  await app.press('定位播放进度')
  await app.press('撤销设备')
  await app.waitFor('未连接')
  expect(resolved).toEqual([
    ['higher', '', 0],
    ['standard', '', 0],
    ['higher', '192.168.2.6', 0.1],
  ])
  expect(sent.map((v) => v.action)).toEqual([
    'connect',
    'load',
    'play',
    'load',
    'play',
    'pause',
    'disconnect',
    'connect',
    'load',
    'play',
    'disconnect',
  ])
})
