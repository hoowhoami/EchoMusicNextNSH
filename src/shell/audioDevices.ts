import { signal } from 'nsh'
import { Player } from 'noxus-native'
import { save, type SettingsReader, toast } from '../state'

const defaults = { input: '', output: '', exclusive: false }
export const devicePrefs = signal(defaults),
  appliedOutput = signal(''),
  airPlay = signal(false)
export function sharedServer(output: string) {
  return /^(pipewire|pulse|pulseaudio):/.test(output)
}
export function chooseInput(input: string) {
  devicePrefs.set({ ...devicePrefs(), input })
  return save('audio-devices', devicePrefs())
}
let pending = Promise.resolve()
export function applyOutput(name: string, exclusive: boolean, temporary = false) {
  const action = pending.then(async () => {
    const mode = !temporary && !sharedServer(name) && exclusive
    await Player.output(name, mode)
    airPlay.set(temporary)
    appliedOutput.set(name)
    if (!temporary) {
      devicePrefs.set({ ...devicePrefs(), output: name, exclusive: mode })
      await save('audio-devices', devicePrefs())
    }
  })
  pending = action.catch(() => {})
  return action
}
export async function restoreDevices(read: SettingsReader) {
  const v = await read('audio-devices', defaults)
  const name = (s: string) => (typeof s === 'string' && s.length < 1024 ? s : '')
  const output = name(v.output)
  const exclusive = v.exclusive === true && !sharedServer(output)
  devicePrefs.set({ input: name(v.input), output, exclusive })
  if (output || exclusive) {
    try {
      await Player.output(output, exclusive)
      appliedOutput.set(output)
    } catch {
      toast('首选音频设备不可用，继续使用系统默认输出')
    }
  }
}
