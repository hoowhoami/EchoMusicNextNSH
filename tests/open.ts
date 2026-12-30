import { open as launch, type App, type OpenOptions } from 'nsh/test'
import { OfflineFixture } from 'noxus-native'

type Seed = {
  shelf: string
  items?: unknown[]
  count?: number
  index?: number
  prefix?: string
  title?: string
  padding?: number
  time?: number
}
type Setup = OpenOptions & { initial?: Record<string, string>; shelves?: Seed[] }
const states = new WeakMap<App, Record<string, string>>()
export function snapshot(app: App) {
  return states.get(app)!
}
export function reads() {
  return OfflineFixture.reads() as [string, number, number][]
}

export async function open(path: string, { initial = {}, shelves, ...opts }: Setup = {}) {
  const state: Record<string, string> = { userAgreementAccepted: 'true', ...initial }
  const get = (key: string) => JSON.parse(initial[key] ?? 'null')
  const sources = get('queueCatalog')
  const position = get('position')
  const data: Seed[] = shelves ?? []
  if (initial.queue)
    data.push({
      shelf: 'queue/' + (sources?.active.key ?? 'default'),
      title: sources?.active.title ?? '播放队列',
      items: get('queue'),
      index: position?.index,
      time: position?.time,
      ...{ priorities: get('priorities'), created: sources?.active.created, used: 10 },
    })
  for (const [i, q] of (sources?.history ?? []).entries())
    data.push({
      ...q,
      shelf: 'queue/' + q.source.key,
      title: q.source.title,
      created: q.source.created,
      used: 9 - i,
    })
  for (const shelf of ['favorites', 'history', 'files'])
    if (initial[shelf]) data.push({ shelf, items: get(shelf) })
  await OfflineFixture.reset(data)
  const names = ['history', 'queue', 'favorites', 'queueCatalog', 'priorities', 'position']
  for (const name of names)
    Object.defineProperty(state, name, { get: () => JSON.stringify(OfflineFixture.inspect(name)) })
  const app = await launch(path, {
    ...opts,
    modules: {
      ...opts.modules,
      'noxus-native': {
        'AppData.read': (key: string) => {
          if (names.includes(key)) throw Error('应用不应从设置中整表读取 ' + key)
          return state[key] ?? null
        },
        'AppData.write': (key: string, value: string) => {
          state[key] = value
        },
        'Session.prepare': () => true,
        'Session.registerDevice': () => {
          throw Error('离屏测试禁止设备注册')
        },
        'Session.restore': () => null,
        'Player.prepare': () => undefined,
        ...opts.modules?.['noxus-native'],
      },
    },
  })
  states.set(app, state)
  return app
}
