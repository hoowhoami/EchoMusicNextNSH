import { colorScheme, computed, setColorScheme, signal } from 'nsh'
import { defineTheme, selectTheme } from 'shadcn-nsh/theme'
import shadcn from 'shadcn-nsh/themes/shadcn'

// Geometry from Theme.qml, Main.qml and Sidebar.qml, in logical points.
export const metrics = {
  window: { width: 1150, height: 750 },
  minimum: { width: 1100, height: 650 },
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
        muted: '#ffffff10',
        hover: '#ffffff19',
        icon: '#ffffffcc',
        accent: accent() === '#0071e3' ? '#5aaaff' : accent(),
        selected: accent() + '36',
      }
    : {
        base: '#f6f6f6',
        panel: '#ffffff',
        text: '#000000',
        secondary: '#666666',
        border: '#dedede',
        muted: '#0000000d',
        hover: '#00000016',
        icon: '#000000cc',
        accent: accent(),
        selected: accent() + '1c',
      }
}

export const palette = computed(() => colors(dark()))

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
          thumb: { size: 9, dragging: 11, face: 'primary', edge: 'none', shadow: null },
        },
      },
    }),
  )
}
