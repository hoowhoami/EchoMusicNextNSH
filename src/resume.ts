import { signal } from 'nsh'
import type { QueueInfo } from 'noxus-native'
import type { Track } from './model'
import { save, type SettingsReader } from './state'
export type Resume = {
  owner: string
  track: Track
  key: string
  source: QueueInfo['source']
  generation: number
  index: number
  position: number
  duration: number
}
export const records = signal<Resume[]>([]),
  suggestion = signal<Resume | null>(null)
const collection = /^(album|audiobook|special|cloud-list|author)\//
export const resumeKey = (source: string) => (collection.test(source) ? source : 'single')
export function resumePosition(time: number, duration: number) {
  const rounded = Math.round(time)
  return duration < 30 || time <= 0 || rounded >= duration - 1 || time >= duration - 1
    ? 0
    : Math.max(0, rounded - 3)
}
export async function restoreRecords(read: SettingsReader) {
  const rows = await read('resume-records', [] as Resume[])
  if (Array.isArray(rows))
    records.set(
      rows
        .filter(
          (v) =>
            v?.track?.key &&
            typeof v.track.title === 'string' &&
            v.source?.key &&
            typeof v.owner === 'string' &&
            Number.isFinite(v.position) &&
            Number.isFinite(v.duration),
        )
        .slice(0, 100),
    )
}
export function rememberTrack(owner: string, q: QueueInfo, track: Track, position: number, duration: number) {
  if (
    !Number.isFinite(position) ||
    !Number.isFinite(duration) ||
    duration < 30 ||
    position < 1 ||
    q.index < 0
  )
    return
  const key = resumeKey(q.source.key)
  const others = records().filter((v) => v.owner !== owner || v.key !== key)
  const next = {
    owner,
    track,
    key,
    source: q.source,
    generation: q.generation,
    index: q.index,
    position,
    duration,
  }
  if (position < duration - 1) others.unshift(next)
  records.set(others.slice(0, 100))
  void save('resume-records', records())
}
let timer: number | undefined
export function suggestResume(owner: string, track: Track, seconds: number) {
  clearTimeout(timer)
  const row = records().find(
    (v) => v.owner === owner && v.track.key === track.key && resumePosition(v.position, v.duration) > 0,
  )
  suggestion.set(row ?? null)
  if (row) timer = setTimeout(() => suggestion.set(null), seconds * 1000)
}
