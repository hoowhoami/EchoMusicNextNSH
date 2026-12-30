// One LRU budget for all pages. Several independent widgets can save state on
// the same route. A route disappears as a unit when the budget is exceeded.
const recent = new Map<object, Map<symbol, unknown>>()
let limit = 20
export function setPageLimit(capacity: number) {
  limit = capacity
  while (recent.size > limit) recent.delete(recent.keys().next().value!)
}
export function clearPageMemory() {
  recent.clear()
}
export class PageMemory<K extends object, V> {
  private readonly slot = Symbol()
  get(route: K) {
    const page = recent.get(route)
    if (!page) return
    recent.delete(route)
    recent.set(route, page)
    return page.get(this.slot) as V | undefined
  }
  set(route: K, value: V) {
    if (!limit) return this
    const page = recent.get(route) ?? new Map<symbol, unknown>()
    page.set(this.slot, value)
    recent.delete(route)
    recent.set(route, page)
    setPageLimit(limit)
    return this
  }
  has(route: K) {
    return recent.get(route)?.has(this.slot) ?? false
  }
  delete(route: K) {
    return recent.get(route)?.delete(this.slot) ?? false
  }
}
