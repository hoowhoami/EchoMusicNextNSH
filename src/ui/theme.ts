import { colorScheme, setFontScale, computed, setColorScheme, signal } from 'nsh'
import { defineTheme, selectTheme } from 'shadcn-nsh/theme'
import shadcn from 'shadcn-nsh/themes/shadcn'

// Geometry from Theme.qml, Main.qml and Sidebar.qml, in logical points.
export const metrics = {
  window: { width: 1150, height: 750 },
  minimum: { width: 500, height: 500 },
  sidebar: 230,
  rail: 80,
  section: 28,
  navigation: 39,
  railRow: 44,
  inset: 16,
  leading: 28,
  title: 46,
  player: 88,
  pageInset: 24,
  control: 6,
  card: 10,
  dialog: 12,
  option: 42,
  optionGap: 6,
  optionIcon: 18,
  optionAction: 28,
}
type Scheme = 'light' | 'dark' | 'system'
const schemeValue = signal<Scheme>('system')
export const scheme = () => schemeValue()
export function setScheme(value: Scheme) {
  if (value === scheme()) return
  schemeValue.set(value)
  setColorScheme(value)
}
export const dark = computed(() => colorScheme() === 'dark')
const accentValue = signal('#0071e3')
export const accent = () => accentValue()
export function setAccent(value: string) {
  if (value === accent()) return
  accentValue.set(value)
  applyControlTheme()
}

function colors(isDark: boolean) {
  return isDark
    ? {
        base: '#171718',
        panel: '#29292b',
        text: '#ffffff',
        secondary: '#bcbcbc',
        border: '#444446',
        muted: '#ffffff0d',
        hover: '#ffffff1a',
        icon: '#ffffffcc',
        accent: accent() === '#0071e3' ? '#5aaaff' : accent(),
        selected: accent() + '1f',
      }
    : {
        base: '#f6f6f6',
        panel: '#ffffff',
        text: '#000000',
        secondary: '#666666',
        border: '#dedede',
        muted: '#0000000d',
        hover: '#0000001a',
        icon: '#000000cc',
        accent: accent(),
        selected: accent() + '1f',
      }
}

// Keep the software preference separate from each theme's explicit override.
export type Builtin = 'echo' | 'solid' | 'custom'
export type Profile = {
  mode: Scheme | 'inherit' | 'default'
  accent: string
  seed: string
  shade: number
  player: number
  atmosphere: boolean
  image: string
  zoom: number
  x: number
  y: number
}
export function defaultProfile(): Profile {
  return {
    mode: 'inherit',
    accent: '#0071e3',
    seed: '#6b9bd1',
    shade: 0,
    player: 50,
    atmosphere: false,
    image: '',
    zoom: 100,
    x: 50,
    y: 50,
  }
}
export const builtin = signal<Builtin>('echo')
export const profiles = signal({ echo: defaultProfile(), solid: defaultProfile(), custom: defaultProfile() })
export const backgroundPreview = signal<Profile | null>(null)
export const externalProfile=signal<(Profile&{opacity:number;frost:boolean;floatingFrost:boolean})|null>(null)
export const liquid=signal(false)
export const appearance = computed(() => backgroundPreview() ?? externalProfile() ?? profiles()[builtin()])
export const softwareScheme = signal<Scheme>('system')
export const fontFamily = signal('')
export const fontWeightOffset = signal(0)
export const textScale = signal(100)
export function syncAppearance() {
  const profile = appearance()
  setScheme(
    profile.mode === 'inherit' ? softwareScheme() : profile.mode === 'default' ? 'system' : profile.mode,
  )
  setAccent(profile.accent)
}
export function restoreAppearance(raw: unknown) {
  const saved = raw as Partial<{
    active: Builtin
    profiles: Record<Builtin, Profile>
    mode: Scheme
    family: string
    weight: number
    scale: number
  }>
  const all = { echo: defaultProfile(), solid: defaultProfile(), custom: defaultProfile() }
  all.echo.accent = accent()
  for (const key of ['echo', 'solid', 'custom'] as const) {
    const from = saved?.profiles?.[key],
      to = all[key]
    if (!from) continue
    if (['system', 'light', 'dark', 'inherit', 'default'].includes(from.mode)) to.mode = from.mode
    for (const k of ['seed', 'accent'] as const) if (/^#[0-9a-f]{6}$/i.test(from[k])) to[k] = from[k]
    for (const k of ['shade', 'player', 'x', 'y'] as const)
      if (Number.isFinite(from[k])) to[k] = Math.min(100, Math.max(0, from[k]))
    if (Number.isFinite(from.zoom)) to.zoom = Math.max(100, Math.min(300, from.zoom))
    if (typeof from.image === 'string' && from.image.startsWith('file://')) to.image = from.image
    to.atmosphere = from.atmosphere === true
  }
  profiles.set(all)
  builtin.set(
    saved?.active === 'solid' || (saved?.active === 'custom' && !!all.custom.image) ? saved.active : 'echo',
  )
  softwareScheme.set(saved?.mode && ['system', 'light', 'dark'].includes(saved.mode) ? saved.mode : scheme())
  fontFamily.set(typeof saved?.family === 'string' ? saved.family : '')
  fontWeightOffset.set([100, 200, 300].includes(saved?.weight ?? 0) ? saved.weight! : 0)
  textScale.set([80, 90, 110, 125, 150].includes(saved?.scale ?? 0) ? saved.scale! : 100)
  if (textScale() !== 100) setFontScale(textScale() / 100)
  syncAppearance()
}
export function appearanceSnapshot() {
  return {
    active: builtin(),
    profiles: profiles(),
    mode: softwareScheme(),
    family: fontFamily(),
    weight: fontWeightOffset(),
    scale: textScale(),
  }
}

export const palette = computed(() => {
  const base = colors(dark())
  const key = backgroundPreview() ? 'custom' : externalProfile()?'echo':builtin()
  const profile = appearance()
  const tinted = key === 'solid' ? mix(base.base, profile.seed, dark() ? 0.32 : 0.22) : base.base
  return { ...base, base: mix(tinted, dark() ? '#000000' : '#ffffff', profile.shade / 100) }
})
export const gainColor = computed(() => mix('#f59e0b', palette().text, 0.28))

// ThemeStore mixes the floating foreground toward its elevated background by 25%.
export const floatingPalette = computed(() => ({
  ...palette(),
  secondary: dark() ? '#cacaca' : '#404040',
  outline: dark() ? '#ffffff1a' : '#0000001a',
  subtleBorder: palette().border + 'b8',
  shadow: dark()
    ? '0 12px 38.4px rgba(0,0,0,.36), 0 2px 7.2px rgba(0,0,0,.18)'
    : '0 12px 38.4px rgba(0,0,0,.12), 0 2px 7.2px rgba(0,0,0,.06)',
}))

function tokens(isDark: boolean) {
  const c = colors(isDark)
  return {
    background: c.base,
    foreground: c.text,
    card: c.panel,
    popover: c.panel,
    muted: c.muted,
    'muted-foreground': c.secondary,
    secondary: c.muted,
    accent: c.hover,
    primary: c.accent,
    ring: c.accent,
    border: c.border,
  }
}

// Both appearances share the shell palette. Only an accent change rebuilds the theme.
export function applyControlTheme() {
  selectTheme(
    defineTheme({
      id: 'noxus',
      label: 'Noxus',
      extends: shadcn.spec,
      tokens: { light: tokens(false), dark: tokens(true) },
      feedback: { press: { compactScale: 1 } },
      controls: {
        badge: { corner: 4 },
        track: { face: 'accent' },
        slider: {
          height: 4,
          band: 16,
          thumb: { size: 12, dragging: 12, face: 'primary', edge: 'none', shadow: null },
        },
      },
    }),
  )
}

// Theme.mix applied to the opaque sRGB surface and accent tokens.
export function mix(base: string, tint: string, fraction: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) => {
        const a = parseInt(base.slice(i, i + 2), 16),
          b = parseInt(tint.slice(i, i + 2), 16)
        return Math.round(a + (b - a) * fraction)
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}
