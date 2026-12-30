import type { Track } from './model'

export type PlayRecord = { track: Track; plays: number; listenedMs: number; playedAt: number }

// History follows a catalog version across sources and qualities. Queue and
// favorite identities stay independent. A file's numeric id is not a catalog id.
export function historyKey(t: Track) {
  if (t.path) return 'file:' + t.path
  const id = t.versionId ?? (!t.cloud && Number.isSafeInteger(t.id) && t.id > 0 ? String(t.id) : '')
  if (id) return 'catalog:' + id
  return t.hash?.trim() ? 'hash:' + t.hash.trim().toLowerCase() : 'source:' + t.key
}

export function recordPlay(rows: PlayRecord[], track: Track, playedAt: number) {
  const key = historyKey(track)
  const old = rows.find((r) => historyKey(r.track) === key)
  const record = { track, playedAt, plays: (old?.plays ?? 0) + 1, listenedMs: old?.listenedMs ?? 0 }
  return [record, ...rows.filter((r) => r !== old)].slice(0, 300)
}

// Next counts elapsed listening ticks, not the distance between two media positions.
export function elapsedTick(previous: number, now: number) {
  const delta = now - previous
  return previous > 0 && delta > 0 && delta < 2000 ? delta : 0
}

export function listenDuration(ms: number) {
  const seconds = Math.floor(ms / 1000)
  if (!seconds) return '0 分钟'
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return minutes + ' 分钟'
  const hours = seconds / 3600
  const n = hours < 100 ? hours : hours / 24
  return n.toFixed(n < 10 ? 1 : 0) + (hours < 100 ? ' 小时' : ' 天')
}

export function playDate(time: number) {
  if (!time) return '未知'
  const d = new Date(time)
  const pad = (n: number) => String(n).padStart(2, '0')
  return d.getMonth() + 1 + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

export function historyStats(rows: PlayRecord[], today = new Date()) {
  const artists = new Map<string, { name: string; plays: number; songs: number }>()
  const hours = Array<number>(24).fill(0)
  const dates = new Map<string, number>()
  let total = 0,
    listened = 0,
    replayed = 0
  for (const { track, plays, listenedMs, playedAt } of rows) {
    total += plays
    listened += listenedMs
    if (plays > 1) replayed++
    for (const name of new Set(
      (track.artist || '未知歌手')
        .split(' / ')
        .map((s) => s.trim())
        .filter(Boolean),
    )) {
      const artist = artists.get(name) ?? { name, plays: 0, songs: 0 }
      artist.songs++
      artist.plays += plays
      artists.set(name, artist)
    }
    if (playedAt) {
      const d = new Date(playedAt)
      hours[d.getHours()]++
      const key = d.toDateString()
      dates.set(key, (dates.get(key) ?? 0) + 1)
    }
  }
  // Only each version's last play is known. Align five weeks to Monday.
  const start = today.getDate() - ((today.getDay() + 6) % 7) - 28
  const days = Array.from({ length: 35 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), start + i)
    return { date: d, count: dates.get(d.toDateString()) ?? 0 }
  })
  return {
    total,
    listened,
    replayed,
    hours,
    days,
    percent: rows.length ? Math.round((replayed * 100) / rows.length) : 0,
    artists: [...artists.values()].sort(
      (a, b) => b.plays - a.plays || b.songs - a.songs || a.name.localeCompare(b.name),
    ),
    top: [...rows].sort((a, b) => b.plays - a.plays || b.playedAt - a.playedAt).slice(0, 12),
  }
}
