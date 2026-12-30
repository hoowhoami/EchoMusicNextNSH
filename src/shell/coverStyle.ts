import { artworkPalette } from './artworkPalette'
import { computed, effect, signal, type MouseEvent } from 'nsh'
import { playbackPage, popup, type SettingsReader, save } from '../state'

const defaults = { interactive: false, collapse: false, delay: 5 }
export const coverStyle = signal(defaults)
function validate(value: typeof defaults) {
  return {
    interactive: value.interactive === true,
    collapse: value.collapse === true,
    delay: Number.isFinite(value.delay) ? Math.max(5, Math.min(60, Math.round(value.delay))) : 5,
  }
}
export async function restoreCoverStyle(read: SettingsReader) {
  floatingStyle.set(validateFloating(await read('floating-lyrics', floatingDefaults)))
  globalInk.set(validateInk(await read('lyric-colors', emptyInk)))
  miniInk.set(validateInk(await read('mini-ink', emptyInk)))
  desktopInk.set(validateInk(await read('desktop-ink', emptyInk)))
  const secondary = await read('lyric-secondary', { translation: false, romanization: false, ruby: false })
  secondaryLines.set({
    translation: secondary?.translation === true,
    romanization: secondary?.romanization === true,
    ruby: secondary?.ruby === true,
  })
  coverStyle.set(validate(await read('cover-style', defaults)))
  const name = await read<Skin>('lyric-skin', 'cover')
  if (Object.hasOwn(skins, name)) skin.set(name)
  const bg = await read<Background>('lyric-background', 'solid')
  if (Object.hasOwn(backgrounds, bg)) background.set(bg)
  restoreStyles(await read<Styles>('lyric-styles', {}), await read('lyric-scale', 1))
}
export function changeCoverStyle(patch: Partial<typeof defaults>) {
  coverStyle.set(validate({ ...coverStyle(), ...patch }))
  save('cover-style', coverStyle())
}

export const controlsFor = (key: Skin) => (key === 'cover' ? coverStyle() : styleFor(key))
export function changeControls(key: Skin, patch: Partial<Pick<typeof defaults, 'collapse' | 'delay'>>) {
  if (key === 'cover') changeCoverStyle(patch)
  else changeStyle(key, patch)
}
export function resetSkin(key: Skin) {
  changeStyle(key, defaultText)
  if (key === 'cover') changeCoverStyle(defaults)
}
export function idleControls(portrait: {
  heldOpen: () => boolean
  browsing: () => boolean
  collapsed: { (): boolean; set: (v: boolean) => void }
  scrollable: () => boolean
}) {
  const active = computed(
    () =>
      !!playbackPage() &&
      (controlsFor(skin()).collapse ||
        (skin() === 'portrait' && lyricStyle().hideControls && portrait.collapsed() === true)),
  )
  const pressing = signal(false)
  const activity = signal(0)
  const session = computed(() =>
    active() && !popup() && !pressing() && !(skin() === 'portrait' && portrait.browsing())
      ? { delay: controlsFor(skin()).delay, tick: activity() }
      : null,
  )
  const hiddenFor = signal<ReturnType<typeof session>>(null)
  effect(() => {
    const pending = session()
    if (!pending) return
    const fold = skin() === 'portrait' && !portrait.collapsed()
    if (fold && (!portrait.scrollable() || portrait.heldOpen() || !lyricStyle().collapse)) return
    if (skin() === 'portrait' && !fold && !lyricStyle().hideControls) return
    const timer = setTimeout(() => {
      if (fold) portrait.collapsed.set(true)
      hiddenFor.set(pending)
    }, pending.delay * 1000)
    return () => clearTimeout(timer)
  })
  let x = -1,
    y = -1
  function reveal() {
    if (active()) activity.update((n) => n + 1)
  }
  return {
    active,
    hidden: computed(
      () =>
        !!session() &&
        session() === hiddenFor() &&
        (skin() !== 'portrait' || (portrait.collapsed() && lyricStyle().hideControls)),
    ),
    move(e: MouseEvent) {
      // Layout changes under a stationary pointer aren't user activity.
      if (x === e.pagePosition.x && y === e.pagePosition.y) return
      x = e.pagePosition.x
      y = e.pagePosition.y
      reveal()
    },
    reveal,
    down: () => pressing.set(true),
    up: () => pressing.set(false),
  }
}

export const skins = {
  cover: '封面歌词',
  portrait: '写真',
  lyric: '简洁歌词',
  fullCover: '全屏封面',
  photoWall: '照片墙',
  ktv: 'KTV',
}
export type Skin = keyof typeof skins
export const skin = signal<Skin>('cover')
export const backgrounds = {
  solid: '纯色',
  mesh: '封面模糊',
  soft: '封面柔焦',
  flow: '律动',
  sand: '流沙',
  aurora: '极光',
  water: '水光',
  galaxy: '星河',
  dunes: '沙丘',
}
export type Background = keyof typeof backgrounds
export const background = signal<Background>('solid')
export function changeBackground(key: Background) {
  background.set(key)
  save('lyric-background', key)
}
export function changeSkin(next: Skin) {
  skin.set(next)
  save('lyric-skin', next)
}
export const defaultText = {
  scale: 70,
  weight: 700,
  spacing: 100,
  secondary: 100,
  align: 50,
  hide: false,
  spring: true,
  blur: true,
  zoom: true,
  fade: 50,
  played: '#ffffff',
  unplayed: '#ffffff33',
  subtitle: '#ffffff4d',
  collapse: false,
  delay: 5,
  hideControls: false,
  carousel: true,
  interval: 15,
  video: true,
  quality: 2,
  fit: false,
  autoTrim: true,
  fallback: false,
  opacity: 50,
  wallScale: 100,
  wallSpeed: 100,
  lift: 12,
}
type Style = typeof defaultText
type Styles = Partial<Record<Skin, Style>>
const styles = signal<Styles>({})
export const styleFor = (key: Skin) => styles()[key] ?? defaultText
export const floatingDefaults = {
  miniFamily: '',
  desktopFamily: '',
  size: 14,
  secondary: 11,
  gap: 2,
  weight: 780,
  miniAlign: 1,
  desktopAlign: 3,
  vertical: false,
  shadow: 2,
  showUnlock: true,
  locked: false,
  desktopEnabled: false,
  blur: true,
  bold: false,
  preview: true,
  top: true,
}
type Floating = typeof floatingDefaults
export const floatingStyle = signal(floatingDefaults)
function validateFloating(raw: Floating) {
  const value = { ...floatingDefaults }
  for (const key of ['desktopFamily', 'miniFamily'] as const)
    if (typeof raw?.[key] === 'string') value[key] = raw[key]
  for (const key of [
    'top',
    'bold',
    'preview',
    'blur',
    'vertical',
    'showUnlock',
    'locked',
    'desktopEnabled',
  ] as const)
    if (typeof raw?.[key] === 'boolean') value[key] = raw[key]
  for (const [key, min, max] of [
    ['size', 12, 22],
    ['secondary', 10, 18],
    ['gap', 0, 12],
    ['miniAlign', 0, 2],
    ['desktopAlign', 0, 3],
    ['shadow', 0, 3],
  ] as const)
    if (Number.isFinite(raw?.[key])) value[key] = Math.min(max, Math.max(min, Math.round(raw[key])))
  if ([400, 600, 780].includes(raw?.weight)) value.weight = raw.weight
  return value
}
export function changeFloating(patch: Partial<Floating>) {
  floatingStyle.set(validateFloating({ ...floatingStyle(), ...patch }))
  save('floating-lyrics', floatingStyle())
}
const emptyInk = { played: '', unplayed: '', subtitle: '' }
export type Ink = typeof emptyInk
export const globalInk = signal(emptyInk)
export const miniInk = signal(emptyInk),
  desktopInk = signal(emptyInk)
export type InkScope = 'page' | 'mini' | 'desktop' | Skin
const validColor = (v: unknown) =>
  typeof v === 'string' && (v === 'cover' || /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(v))
function validateInk(ink: Ink) {
  const restored = { ...emptyInk }
  for (const k of Object.keys(emptyInk) as (keyof Ink)[]) if (validColor(ink?.[k])) restored[k] = ink[k]
  return restored
}
export function inkFor(scope: InkScope): Ink {
  if (scope === 'page') return globalInk()
  if (scope === 'mini') return miniInk()
  if (scope === 'desktop') return desktopInk()
  const local = styleFor(scope)
  const read = (k: keyof Ink) => (local[k] === defaultText[k] ? '' : local[k])
  return { played: read('played'), unplayed: read('unplayed'), subtitle: read('subtitle') }
}
export function setInk(scope: InkScope, patch: Partial<Ink>) {
  if (scope === 'page' || scope === 'mini' || scope === 'desktop') {
    const store = scope === 'page' ? globalInk : scope === 'mini' ? miniInk : desktopInk
    store.set({ ...store(), ...patch })
    save(scope === 'page' ? 'lyric-colors' : scope + '-ink', store())
    return
  }
  const local: Partial<Ink> = {}
  for (const key of Object.keys(patch) as (keyof Ink)[]) {
    const v = patch[key]
    // A chosen opaque white must override a later global colour change.
    local[key] = v === defaultText.played ? v + 'ff' : v || defaultText[key]
  }
  changeStyle(scope, local)
}
function resolve(value: string) {
  return value === 'cover' ? artworkPalette().accent : value
}
export function compactInk(scope: 'mini' | 'desktop', text: string) {
  const ink = inkFor(scope)
  const color =
    scope === 'mini' ? (parseInt(text.slice(1, 3), 16) > 127 ? '#ffffff' : '#000000') : text.slice(0, 7)
  const played = resolve(ink.played) || (scope === 'desktop' ? '#31cfa1' : color)
  const unplayed = resolve(ink.unplayed) || (scope === 'desktop' ? '#7a7a7a' : color + '33')
  return {
    played,
    unplayed,
    subtitle: resolve(ink.subtitle) || (scope === 'desktop' ? unplayed : played.slice(0, 7) + '4d'),
  }
}
export function resolveInk(name: Skin, global: Ink, local: Ink = defaultText) {
  const custom = (k: keyof Ink) => resolve(local[k] !== defaultText[k] ? local[k] : global[k])
  const ktv = name === 'ktv'
  const played = custom('played') || (ktv ? '#345bff' : defaultText.played)
  return {
    played,
    unplayed: custom('unplayed') || (ktv ? '#ffffff' : defaultText.unplayed),
    subtitle: custom('subtitle') || (ktv ? '#fffffff0' : played.slice(0, 7) + '4d'),
  }
}
export const lyricStyle = computed(() => {
  const style = styleFor(skin())
  return { ...style, ...resolveInk(skin(), globalInk(), style) }
})
export function changeStyle(key: Skin, patch: Partial<Style>) {
  styles.set({ ...styles(), [key]: { ...styleFor(key), ...patch } })
  save('lyric-styles', styles())
}
function restoreStyles(raw: Styles, scale: number) {
  const restored: Styles = {}
  for (const key of Object.keys(skins) as Skin[]) {
    const entry = raw?.[key]
    const next = { ...defaultText }
    if (!entry && scale === 1) continue
    if (scale !== 1 && Number.isFinite(scale)) next.scale = Math.min(140, Math.max(70, scale * 100))
    if (entry) {
      for (const k of [
        'hide',
        'spring',
        'blur',
        'zoom',
        'fallback',
        'collapse',
        'hideControls',
        'carousel',
        'video',
        'fit',
        'autoTrim',
      ] as const)
        if (typeof entry[k] === 'boolean') next[k] = entry[k]
      for (const k of ['played', 'unplayed', 'subtitle'] as const)
        if (validColor(entry[k])) next[k] = entry[k]
      for (const [k, min, max] of [
        ['delay', 5, 60],
        ['scale', 70, 140],
        ['weight', 100, 900],
        ['spacing', 50, 200],
        ['secondary', 0, 200],
        ['align', 0, 100],
        ['fade', 5, 100],
        ['opacity', 10, 100],
        ['interval', 5, 60],
        ['quality', 1, 4],
        ['wallScale', 50, 150],
        ['wallSpeed', 0, 200],
        ['lift', 0, 40],
      ] as const)
        if (Number.isFinite(entry[k])) next[k] = Math.min(max, Math.max(min, entry[k]))
    }
    next.quality = Math.round(next.quality)
    restored[key] = next
  }
  styles.set(restored)
}
export const secondaryLines = signal({ translation: false, romanization: false, ruby: false })
export function toggleSecondary(key: 'translation' | 'romanization' | 'ruby') {
  secondaryLines.update((old) => ({ ...old, [key]: !old[key] }))
  save('lyric-secondary', secondaryLines())
}

export function skinSnapshot() {
  return {
    'lyric-secondary': secondaryLines(),
    'lyric-colors': globalInk(),
    'floating-lyrics': floatingStyle(),
    'mini-ink': miniInk(),
    'desktop-ink': desktopInk(),
    'cover-style': coverStyle(),
    'lyric-skin': skin(),
    'lyric-background': background(),
    'lyric-styles': styles(),
  }
}
