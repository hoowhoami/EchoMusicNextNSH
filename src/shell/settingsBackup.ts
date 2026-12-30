import { appInfo } from 'nsh'
import { playbackSnapshot, applyPlayback, saveSettings } from '../music'
import { engine, setEngine, validateEngine, type Engine } from './enginePreferences'
import { bindings, restoreKeys } from './shortcuts'
import { taskStyle, changeTask, menuStyle, wallStyle, changeMenu, changeWall } from './surfaceSettings'
import { windowBehavior, validateBehavior, changeBehavior } from './windowBehavior'
import { setFontScale } from 'nsh'
import { appearanceSnapshot, restoreAppearance, textScale } from '../ui/theme'
import { save, saveShell, defaultSearch, rememberWindow, flushWrites } from '../state'
import { restoreCoverStyle, skinSnapshot, skins, backgrounds } from './coverStyle'
import { arrangement, hiddenBadges, restoreBar } from './playerLayout'

// Keep host permissions, routing and output selection local on both export and import.
function portableEngine(v: Partial<Engine>) {
  const { mode, rules, bypass, dns, endpoint, port, agent, cast, autoplay, ...portable } = validateEngine(v)
  return portable
}
export type PluginData = { archive?: string; id: string; digest: string; values: Record<string, string> }
export const backupVersion = appInfo().version ?? '0.1.0'
// Appearance backups are portable. Never export a local picture path, account,
// device identity, network routing or library. Import also ignores extra fields.
export function settingsBackup() {
  const appearance = appearanceSnapshot()
  const profiles = { ...appearance.profiles }
  for (const k of ['solid', 'custom', 'echo'] as const) profiles[k] = { ...profiles[k], image: '' }
  return {
    format: 'noxus.appearance',
    version: 1,
    hasSettings: true,
    appVersion: backupVersion,
    createdAt: new Date().toISOString(),
    plugins: [] as PluginData[],
    appearance: { ...appearance, profiles },
    settings: {
      ...skinSnapshot(),
      engine: portableEngine(engine()),
      playback: playbackSnapshot(),
      'key-bindings': { ...bindings(), enabled: false },
      'menu-lyrics': { ...menuStyle(), enabled: false },
      'taskbar-lyrics': { ...taskStyle(), enabled:false, dragOffsetX:0 },
      'wall-lyrics': { ...wallStyle(), enabled: false, displays: {} },

      'player-layout': arrangement(),
      'player-badges': hiddenBadges(),
      defaultSearch: defaultSearch(),
      rememberWindow: rememberWindow(),
      'window-behavior': windowBehavior(),
    },
  }
}
type Backup = ReturnType<typeof settingsBackup>
export function parseBackup(data: string): Backup {
  let raw = JSON.parse(data)
  if (
    raw?.format === 'noxus.plugins' &&
    raw.version === 1 &&
    Array.isArray(raw.plugins) &&
    raw.plugins.length
  ) {
    raw = {
      ...settingsBackup(),
      hasSettings: false,
      appVersion: raw.appVersion,
      createdAt: raw.createdAt,
      plugins: raw.plugins,
    }
  }
  const s = raw?.settings
  if (
    raw?.format !== 'noxus.appearance' ||
    raw?.version !== 1 ||
    !raw.appearance?.profiles ||
    !s ||
    !Object.hasOwn(skins, s['lyric-skin']) ||
    !Object.hasOwn(backgrounds, s['lyric-background']) ||
    !s['cover-style'] ||
    !s['lyric-styles'] ||
    !Array.isArray(s['player-badges']) ||
    !s['player-badges'].every((v: unknown) => typeof v === 'string') ||
    !s['player-layout']
  )
    throw Error('无法识别此设置备份')
  for (const k of ['solid', 'custom', 'echo']) {
    const profile = raw.appearance.profiles[k]
    if (!profile || typeof profile !== 'object') throw Error('主题数据不完整')
    profile.image = ''
  }
  if (raw.plugins == null) raw.plugins = []
  const ids = new Set<string>()
  if (!Array.isArray(raw.plugins) || raw.plugins.length > 256) throw Error('无效的插件列表')
  for (const plugin of raw.plugins) {
    if (
      !plugin ||
      typeof plugin.id !== 'string' ||
      ids.has(plugin.id) ||
      typeof plugin.digest !== 'string' ||
      !plugin.digest ||
      !plugin.values ||
      typeof plugin.values !== 'object' ||
      Array.isArray(plugin.values) ||
      Object.values(plugin.values).some((v) => typeof v !== 'string')
    )
      throw Error('插件数据无效')
    if (
      plugin.archive !== undefined &&
      (typeof plugin.archive !== 'string' || plugin.archive.length > 90 << 20)
    )
      throw Error('插件归档内容无效')
    ids.add(plugin.id)
  }
  for (const key of ['playback', 'engine', 'key-bindings', 'menu-lyrics', 'wall-lyrics', 'taskbar-lyrics']) {
    if (key in s && (!s[key] || typeof s[key] !== 'object' || Array.isArray(s[key])))
      throw Error('无效的备份设置')
  }
  if (typeof raw.appVersion !== 'string' || !/^\d+(?:\.\d+){2}/.test(raw.appVersion)) raw.appVersion = ''
  if (!Number.isFinite(Date.parse(raw.createdAt))) raw.createdAt = ''
  raw.hasSettings = raw.hasSettings !== false
  return raw
}
export async function restoreBackup(data: Backup) {
  if (!data.hasSettings) return
  const s = data.settings
  const read = async <T>(k: string, fallback: T): Promise<T> =>
    Object.hasOwn(s, k) ? (s[k as keyof typeof s] as T) : fallback
  if (s.engine) await setEngine(portableEngine(s.engine))
  if (s.playback) {
    applyPlayback(s.playback)
    saveSettings()
  }
  if (s['key-bindings']) {
    const enabled = bindings().enabled
    await restoreKeys(read)
    bindings.set({ ...bindings(), enabled })
    save('key-bindings', bindings())
  }
  if (s['menu-lyrics']) changeMenu({ ...s['menu-lyrics'], enabled: menuStyle().enabled })
  if(s['taskbar-lyrics']) changeTask({...s['taskbar-lyrics'],enabled:taskStyle().enabled,dragOffsetX:taskStyle().dragOffsetX})
  if (s['wall-lyrics'])
    changeWall({ ...s['wall-lyrics'], enabled: wallStyle().enabled, displays: wallStyle().displays })
  await restoreCoverStyle(read)
  await restoreBar(read)
  restoreAppearance(data.appearance)
  setFontScale(textScale() / 100)
  defaultSearch.set(s.defaultSearch === true)
  rememberWindow.set(s.rememberWindow !== false)
  if (s['window-behavior']) changeBehavior(validateBehavior(s['window-behavior']))
  saveShell()
  save('defaultSearch', defaultSearch())
  save('player-layout', arrangement())
  save('player-badges', hiddenBadges())
  for (const [key, value] of Object.entries(skinSnapshot())) save(key, value)
  await flushWrites()
}
