import {clearPageMemory} from './pageMemory'
import type { Track } from './model'
import { AppData } from 'noxus-native'
import { signal, computed } from 'nsh'
import { accent, setAccent, scheme, setScheme, appearanceSnapshot, restoreAppearance } from './ui/theme'
import { validOrder, editors, type Editor } from './layout'
export const rememberWindow=signal(true)
export const agreementAccepted = signal(false)
export const folds = signal<string[]>([])
// Match ShellSettings. Only an explicit wide-window choice survives resizing.
const savedRail = signal(false)
const narrow = signal(false)
const expanded = signal(false)
export const overlayNavigation = signal(false)
export const rail = computed(() => (narrow() ? !expanded() : savedRail()))
export const navigationOpen = computed(() => overlayNavigation() && !rail())
export function updateViewport(width: number) {
  if (width <= 0) return
  const next = width < 1000
  if (next !== narrow()) {
    if (popup() === 'sidebar-account' || popup() === 'playlist-add') close()
    expanded.set(false)
    narrow.set(next)
  }
  overlayNavigation.set(width < 600)
}
export function toggleSidebar() {
  if (popup() === 'sidebar-account' || popup() === 'playlist-add') close()
  if (narrow()) expanded.update((v) => !v)
  else {
    savedRail.update((v) => !v)
    saveShell()
  }
}
export function dismissNavigation() {
  if (navigationOpen()) expanded.set(false)
}
export const layout = {
  cards: signal(editors.cards.defaults),
  shortcuts: signal(editors.shortcuts.defaults),
  groups: signal(editors.groups.defaults),
  library: signal(editors.library.defaults),
}
export const titleDefaults = [
  'recognize',
  'tasks',
  'new-song',
  'listen-together',
  'discover-flow',
  'plugin-management',
]
export const titleOrder = signal(titleDefaults)
export const toolbar = signal(titleDefaults.slice(0, 2))
export function updateTitle(order: string[], pinned: string[]) {
  titleOrder.set(order)
  toolbar.set(order.filter((k) => pinned.includes(k)))
  save('toolbar', toolbar())
  save('title-order', order)
}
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
export const flushWrites = () => writes
export function save(key: string, value: unknown) {
  const data = JSON.stringify(value)
  writes = writes.then(() => AppData.write(key, data)).catch(() => toast('无法保存本机设置'))
  return writes
}
export async function read<T>(key: string, fallback: T): Promise<T> {
  try {
    return JSON.parse((await AppData.read(key)) ?? 'null') ?? fallback
  } catch {
    toast('无法读取本机数据')
    return fallback
  }
}
export const searches = signal<string[]>([])
export const defaultSearch = signal(false)
export function storeSearches(terms: string[]) {
  searches.set([...new Set(terms)].slice(0, 20))
  save('searches', searches())
}
export type SettingsReader = typeof read
export async function restore(read: SettingsReader) {
  const p = await read('shell', { folds: [] as string[], rail: false, scheme: scheme(), accent: accent() })
  folds.set(Array.isArray(p.folds) ? p.folds : [])
  savedRail.set(p.rail === true)
  if (['light', 'dark', 'system'].includes(p.scheme)) setScheme(p.scheme)
  if (/^#[0-9a-f]{6}$/i.test(p.accent)) setAccent(p.accent)
  rememberWindow.set((p as {rememberWindow?:boolean}).rememberWindow!==false)
  restoreAppearance((p as {appearance?:unknown}).appearance)
  agreementAccepted.set((await read('userAgreementAccepted', false)) === true)
  const recent = await read<string[]>('searches', [])
  if (Array.isArray(recent))
    searches.set(recent.filter((term) => typeof term === 'string' && term.trim()).slice(0, 20))
  defaultSearch.set((await read('defaultSearch', false)) === true)
  for (const key of Object.keys(editors) as Editor[]) layout[key].set(validOrder(key, await read(key, [])))
  const ordered = await read<string[]>('title-order', titleDefaults)
  const actions = await read<string[]>('toolbar', titleDefaults.slice(0, 2))
  if (
    Array.isArray(ordered) &&
    ordered.length === titleDefaults.length &&
    titleDefaults.every((k) => ordered.includes(k))
  )
    titleOrder.set(ordered)
  if (Array.isArray(actions)) toolbar.set(titleOrder().filter((k) => actions.includes(k)))
  const hidden = await read<string[]>('hidden', [])
  hiddenEntries.set(Array.isArray(hidden) ? hidden : [])
  stack.set([{ key: layout.shortcuts()[0] }])
  at.set(0)
}
export function saveShell() {
  save('shell', { folds: folds(), rail: savedRail(), scheme: scheme(), accent: accent(), appearance: appearanceSnapshot(),rememberWindow:rememberWindow() })
}
export function setOrder(key: Editor, order: string[]) {
  const next = validOrder(key, order)
  layout[key].set(next)
  save(key, next)
}
export interface Route {
  track?: Track
  tags?: string[]
  key: string
  title?: string
  id?: string
  kind?: string
  artwork?: string
  subtitle?: string
}
const stack = signal<Route[]>([{ key: 'home' }]),
  at = signal(0)
export const current = computed(() => stack()[at()]),
  previous = computed(() => at() > 0),
  forward = computed(() => at() < stack().length - 1),
  revision = signal(0)
export const playlistRevision = signal(0)
export const artistBlockRevision = signal(0)
// The playback page is a modal surface. Keep the route, scroll position and
// forward history intact until a metadata action actually navigates.
export const playbackPage = signal<{ x: number; y: number; size: number } | null>(null)
export const popup = signal('')
export function toggle(name: string) {
  popup.set(popup() === name ? '' : name)
}
export function close() {
  popup.set('')
}
export const loginMode = signal<'' | 'normal' | 'confirm'>('')
export function go(route: string | Route) {
  playbackPage.set(null)
  close()
  const next = typeof route === 'string' ? { key: route } : route
  if (next.key === 'login') {
    dismissNavigation()
    loginMode.set('normal')
    return
  }
  if (JSON.stringify(next) === JSON.stringify(current())) return
  const items = [...stack().slice(0, at() + 1), next].slice(-50)
  dismissNavigation()
  stack.set(items)
  at.set(items.length - 1)
}
export function travel(step: number) {
  if (playbackPage()) {
    close()
    playbackPage.set(null)
    return
  }
  close()
  if (step === 1 ? forward() : previous()) {
    dismissNavigation()
    at.update((i) => i + step)
  }
}
// Account-bound pages must not be reachable via Back after a session change.
export function resetAccountRoute() {
  clearPageMemory()
  playbackPage.set(null)
  dismissNavigation()
  at.set(0)
  stack.set([{ key: layout.shortcuts()[0] }])
  refresh()
}
export function refresh() {
  close()
  revision.update((i) => i + 1)
}
