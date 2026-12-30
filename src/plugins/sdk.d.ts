import type { Accessor, Component } from 'nsh'

import type { Permission, Slot } from './echomod'
export type { Permission, Slot } from './echomod'
export interface Playback {
  readonly title: string
  readonly artist: string
  readonly playing: boolean
}
export interface Session {
  readonly playback: Accessor<Playback | null>
  readonly signal: AbortSignal
  readonly clock: Accessor<{ position: number; duration: number }>
  readonly lyrics: Accessor<readonly { time: number; text: string; translation?: string }[]>
  readonly colors: Accessor<{ text: string; accent: string; panel: string; secondary: string }>
  control(action: 'toggle' | 'next' | 'previous'): Promise<void>
  spectrum(listener: (bins: readonly number[], frame?: import('./echomod').SpectrumFrame) => void): () => void
  read(key: string): Promise<string | null>
  write(key: string, value: string | null): Promise<void>
}
export interface Contributions {
  themes?: import('./Scenes').Registered[]
  Settings?: Component
  Page?: Component
  surfaces?: Partial<Record<Slot, Component>>
  theme?: { name: string; Background: Component }
  commands?: readonly { id: string; label: string; run: () => void | Promise<void> }[]
  stop?(): void
}
export interface Plugin {
  readonly id: string
  readonly name: string
  readonly author?: string
  readonly description?: string
  readonly changelog?: string
  readonly requires: readonly Permission[]
  readonly dependencies?: readonly string[]
  readonly optionalDependencies?: readonly string[]
  readonly conflicts?: readonly string[]
  readonly platforms?: readonly string[]
  readonly minHostVersion?: string
  start(session: Session): Contributions | Promise<Contributions>
}
export interface HostApi {
  register(plugin: Plugin): () => void
}
