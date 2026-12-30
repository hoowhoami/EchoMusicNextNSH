import type { Plugin, Permission } from './sdk'
export type RecordInfo = {
  id: string
  name: string
  version: string
  build: number
  author?: string
  description?: string
  changelog?: string
  repo?: string
  artifact?: string
  digest?: string
  signer?: string
  dependencies?: string[]
  optionalDependencies?: string[]
  conflicts?: string[]
  source?: string
  platforms?: readonly string[]
  minHostVersion?: string
}
export type Installation = RecordInfo & {
  identity: string
  owner: string
  enabled: boolean
  grants: Permission[]
  requires: Permission[]
  time: number
  error?: string
  previous?: Installation
}
export type Policy = {
  safe: boolean
  theme: string
  items: Installation[]
  retained: Installation[]
}
export function incompatible(
  item: Pick<Plugin, 'platforms' | 'minHostVersion'>,
  target: string,
  version: string,
) {
  if (
    item.platforms?.length &&
    !item.platforms.includes(target) &&
    !item.platforms.includes(target.split('-')[0])
  )
    return '仅支持 ' + item.platforms.join('、')
  if (item.minHostVersion) {
    if (!/^\d+\.\d+\.\d+$/.test(item.minHostVersion)) return '主程序版本要求无效'
    const have = version.split('.').map(Number)
    const delta = item.minHostVersion
      .split('.')
      .map((v, i) => Number(v) - (have[i] || 0))
      .find((v) => v !== 0)
    if (delta && delta > 0) return '需要 Noxus ' + item.minHostVersion + ' 或更高版本'
  }
  return ''
}
export function planPlugins(
  items: Installation[],
  plugins: ReadonlyMap<string, Plugin>,
  base: Map<string, string>,
) {
  const enabled = new Set(items.filter((i) => i.enabled).map((i) => i.id))
  const failed = new Map(base),
    order: string[] = [],
    stack: string[] = []
  function visit(id: string): boolean {
    if (failed.has(id) || !enabled.has(id)) return false
    if (order.includes(id)) return true
    if (stack.includes(id)) {
      const loop = stack.slice(stack.indexOf(id))
      for (const key of loop) failed.set(key, '循环依赖 · ' + [...loop, id].join(' → '))
      return false
    }
    const plugin = plugins.get(id)
    if (!plugin) {
      failed.set(id, '插件未注册')
      return false
    }
    const conflict = [...enabled].find(
      (other) =>
        other !== id &&
        (plugin.conflicts?.includes(other) || plugins.get(other)?.conflicts?.includes(id)),
    )
    if (conflict) {
      failed.set(id, '与 ' + conflict + ' 冲突')
      return false
    }
    stack.push(id)
    const dep = [
      ...(plugin.dependencies ?? []),
      ...(plugin.optionalDependencies ?? []).filter((k) => enabled.has(k)),
    ].find((k) => !visit(k))
    stack.pop()
    if (dep) {
      if (!failed.has(id))
        failed.set(id, '待依赖 · ' + dep + (failed.has(dep) ? ' · ' + failed.get(dep) : ''))
      return false
    }
    order.push(id)
    return true
  }
  for (const id of enabled) visit(id)
  return { failed, order }
}
