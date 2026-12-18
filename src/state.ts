import { Storage, signal, computed } from 'nsh'
import { accent, setAccent, scheme, setScheme } from './ui/theme'
import { validOrder, editors, type Editor } from './layout'
export const ready = signal(false),
  rail = signal(false),
  folds = signal<string[]>([])
export const layout = {
  cards: signal(editors.cards.defaults),
  shortcuts: signal(editors.shortcuts.defaults),
  groups: signal(editors.groups.defaults),
  library: signal(editors.library.defaults),
}
export const toolbar = signal(['recognize', 'tasks'])
export const hiddenEntries = signal<string[]>([])
export function toggleHidden(key: string) {
  const current = hiddenEntries()
  setHidden(current.includes(key) ? current.filter((k) => k !== key) : [...current, key])
}
export function setHidden(keys: string[]) {
  hiddenEntries.set(keys)
  save('hidden', keys)
}
export const message = signal('')
let timer: number | undefined
export function toast(s: string) {
  clearTimeout(timer)
  message.set(s)
  timer = setTimeout(() => message.set(''), 3200)
}
let writes = Promise.resolve()
export function save(key: string, value: unknown) {
  const data = JSON.stringify(value)
  writes = writes.then(() => Storage.setItem('noxus.' + key, data)).catch(() => toast('无法保存本机设置'))
  return writes
}
export async function read<T>(key: string, fallback: T): Promise<T> {
  try {
    return JSON.parse((await Storage.getItem('noxus.' + key)) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
export async function restore() {
  for (const key of Object.keys(editors) as Editor[]) layout[key].set(validOrder(key, await read(key, [])))
  const actions = await read<string[]>('toolbar', [])
  if (
    Array.isArray(actions) &&
    actions.length === 2 &&
    actions.includes('tasks') &&
    actions.includes('recognize')
  )
    toolbar.set(actions)
  const hidden = await read<string[]>('hidden', [])
  hiddenEntries.set(Array.isArray(hidden) ? hidden : [])
  stack.set([{ key: layout.shortcuts()[0] }])
  at.set(0)
  const p = await read('shell', { folds: [] as string[], rail: false, scheme: scheme(), accent: accent() })
  folds.set(p.folds)
  rail.set(p.rail)
  setScheme(p.scheme)
  setAccent(p.accent)
}
export function saveShell() {
  save('shell', { folds: folds(), rail: rail(), scheme: scheme(), accent: accent() })
}
export function setOrder(key: Editor, order: string[]) {
  const next = validOrder(key, order)
  layout[key].set(next)
  save(key, next)
}
export interface Route {
  key: string
  title?: string
  id?: string
  kind?: string
}
const stack = signal<Route[]>([{ key: 'home' }]),
  at = signal(0)
export const current = computed(() => stack()[at()]),
  previous = computed(() => at() > 0),
  forward = computed(() => at() < stack().length - 1),
  revision = signal(0)
export const popup = signal('')
export function toggle(name: string) {
  popup.set(popup() === name ? '' : name)
}
export function close() {
  popup.set('')
}
export function go(route: string | Route) {
  close()
  const next = typeof route === 'string' ? { key: route } : route
  if (JSON.stringify(next) === JSON.stringify(current())) return
  const items = [...stack().slice(0, at() + 1), next].slice(-50)
  stack.set(items)
  at.set(items.length - 1)
}
export function travel(step: number) {
  close()
  if (step === 1 ? forward() : previous()) at.update((i) => i + step)
}
export function refresh() {
  close()
  revision.update((i) => i + 1)
}
