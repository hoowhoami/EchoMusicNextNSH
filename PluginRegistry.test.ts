import { expect, test } from 'nsh/test'
import type { Plugin, Session } from './src/plugins/sdk'
import { createRegistry } from './src/plugins/registry'

const track = { title: '曲目', artist: '歌手', playing: false, path: 'private' }
const plugin: Plugin = {
  id: 'test.reader',
  name: '曲目信息',
  requires: ['playback.read'],
  start: () => ({ Settings: () => null }),
}

test('注册不启动服务，授权后只投影公开字段，撤权后旧引用失效', () => {
  const { api, entries } = createRegistry(() => track)
  const sessions: Session[] = []
  let stops = 0
  api.register({
    ...plugin,
    start(session) {
      sessions.push(session)
      return {
        Settings: () => null,
        stop() {
          stops++
        },
      }
    },
  })
  const entry = entries()[0]
  expect(() => entry.enable([])).toThrow('未获授权')
  expect(sessions.length).toBe(0)
  entry.enable(['playback.read'])
  entry.enable(['playback.read'])
  expect(sessions.length).toBe(1)
  expect(sessions[0].playback()).toEqual({ title: '曲目', artist: '歌手', playing: false })
  entry.stop()
  entry.stop()
  expect(stops).toBe(1)
  expect(sessions[0].signal.aborted).toBe(true)
  entry.enable(['playback.read'])
  expect(sessions.length).toBe(2)
  expect(() => sessions[0].playback()).toThrow('激活已失效')
  expect(sessions[1].signal.aborted).toBe(false)
})

test('重复声明被拒绝，旧清理函数无法移除同 ID 新版本', () => {
  const { api, entries } = createRegistry(() => null)
  const remove = api.register(plugin)
  expect(() => api.register(plugin)).toThrow('ID 重复')
  const old = entries()[0]
  old.enable(['playback.read'])
  remove()
  expect(old.active()).toBe(null)
  expect(() => old.enable(['playback.read'])).toThrow()
  api.register(plugin)
  remove()
  expect(entries().length).toBe(1)
  entries()[0].enable(['playback.read'])
  expect(entries()[0].active()).not.toBe(null)
})

test('启动异常时取消本次工作，其他插件保持运行', () => {
  const { api, entries } = createRegistry(() => null)
  api.register(plugin)
  const sessions: Session[] = []
  api.register({
    ...plugin,
    id: 'test.failed',
    start(session) {
      sessions.push(session)
      throw Error('启动失败')
    },
  })
  const [ok, failed] = entries()
  ok.enable(['playback.read'])
  expect(() => failed.enable(['playback.read'])).toThrow('启动失败')
  expect(failed.active()).toBe(null)
  expect(sessions[0].signal.aborted).toBe(true)
  expect(ok.active()).not.toBe(null)
})
