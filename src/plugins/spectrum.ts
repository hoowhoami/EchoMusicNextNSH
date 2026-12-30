import { signal } from 'nsh'
import { Player } from 'noxus-native'

import type { Spectrum, SpectrumFrame } from './echomod'
const requests = new Map<Listener, Spectrum>()
type Listener = (bins: readonly number[], frame?: SpectrumFrame) => void
const listeners = new Set<Listener>()
export const subscribers = signal(0)
let mesh = false,
  wide = false,
  generation = 0,
  work = Promise.resolve(),
  timer: number | undefined
let bass = 0
function configure() {
  const run = ++generation
  clearTimeout(timer)
  bass = 0
  const full = wide,
    enabled = full || mesh
  const ordered = [...requests.values()].sort((a, b) => b.fftSize - a.fftSize)
  const fastest = Math.max(...ordered.map((o) => o.fps || 120), listeners.size > requests.size ? 30 : 0)
  const options: (Partial<Spectrum> & { waveform: boolean }) | undefined =
    full && ordered.length
      ? {
          ...ordered[0],
          fps: fastest,
          waveform:
            ordered.some((o) => o.mode === 'hybrid' || o.mode === 'wave') || listeners.size > requests.size,
          binCount: Math.max(...ordered.map((o) => o.binCount)),
        }
      : full
        ? { waveform: true }
        : undefined
  if (!full)
    queueMicrotask(() => {
      if (run === generation) for (const listener of listeners) listener([])
    })
  work = work.then(() => Player.bassCapture(enabled, full, options)).catch(() => {})
  if (full)
    void work.then(async function sample() {
      if (run !== generation) return
      const frame = (await Player.spectrumFrame().catch(() => null)) as SpectrumFrame | null
      const bins = frame?.bins ?? []
      if (run !== generation) return
      // Keep the cover pulse in the same 80–180 Hz range when plugins change the scale.
      const axis = (hz: number) =>
        options?.scale === 'linear' ? hz : options?.scale === 'mel' ? Math.log1p(hz / 700) : Math.log(hz)
      const band = (hz: number) => (bins.length * (axis(hz) - axis(20))) / (axis(20000) - axis(20))
      const low = bins.slice(Math.floor(band(80)), Math.ceil(band(180)))
      const rms = Math.sqrt(low.reduce((s, v) => s + v * v, 0) / Math.max(1, low.length))
      bass = Math.min(1, Math.max(0, (0.7 * rms + 0.3 * Math.max(0, ...low) - 0.16) * 2.2))
      for (const listener of listeners) listener(bins.slice(), frame ?? undefined)
      timer = setTimeout(sample, Math.max(4, Math.floor(1000 / (fastest || 30)) - 1))
    })
  return work
}
export function meshCapture(on: boolean) {
  mesh = on
  return wide ? work : configure()
}
export function bassEnergy() {
  return wide ? Promise.resolve(bass) : Player.bassEnergy()
}
export function analyze(on: boolean) {
  if (on === wide) return
  wide = on
  void configure()
}
export function listenSpectrum(listener: Listener, options?: Spectrum) {
  if (options) {
    requests.set(listener, options)
    if (wide) queueReconfigure()
  }
  listeners.add(listener)
  subscribers.set(listeners.size)
  return () => {
    const had = requests.delete(listener)
    listeners.delete(listener)
    subscribers.set(listeners.size)
    if (had && wide) queueReconfigure()
  }
}

let pending = false
function queueReconfigure() {
  if (pending) return
  pending = true
  queueMicrotask(() => {
    pending = false
    if (wide) void configure()
  })
}
