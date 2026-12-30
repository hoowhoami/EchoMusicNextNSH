import { signal } from 'nsh'
import { Player } from 'noxus-native'
import { save, toast, type SettingsReader } from '../state'
export type Effect = { id: string; name: string; bytes: number; source: string }
const defaults = { items: [] as Effect[], active: '', mix: 50, reverb: false }
export const impulses = signal(defaults)
export async function restoreEffects(read: SettingsReader) {
  const raw = await read('impulses', defaults)
  if (!Array.isArray(raw.items)) return
  const items = raw.items.filter(
    (v) => v && typeof v.id === 'string' && typeof v.name === 'string' && Number.isFinite(v.bytes),
  )
  const mix = Number.isFinite(raw.mix) ? Math.max(0, Math.min(100, raw.mix)) : 50
  const config = {
    items,
    active: items.some((v) => v.id === raw.active) ? raw.active : '',
    mix,
    reverb: raw.reverb === true,
  }
  if (config.active)
    try {
      await Player.impulse(config.active, mix / 100, config.reverb)
    } catch {
      config.active = ''
      toast('无法恢复上次使用的音效文件')
    }
  impulses.set(config)
}
export function updateEffects(p: Partial<typeof defaults>) {
  const next = { ...impulses(), ...p }
  impulses.set(next)
  return save('impulses', next)
}
export async function applyEffect(active: string, mix = impulses().mix, reverb = impulses().reverb) {
  await Player.impulse(active, mix / 100, reverb)
  await updateEffects({ active, mix, reverb })
}
