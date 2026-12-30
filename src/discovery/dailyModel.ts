import type { Track } from '../model'

export type HistoryDay = { date: string; history_name: string }
export function dailyDate(raw = '') {
  const iso = raw.slice(0, 10).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return ''
  const time = Date.parse(iso)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === iso ? iso : ''
}
export function historyDays(days: HistoryDay[], today: string) {
  const seen = new Set([today])
  return days.flatMap(({ date, history_name }) => {
    if (!/^\d{8}$/.test(date) || !history_name.trim()) return []
    const iso = dailyDate(date)
    if (!iso || seen.has(iso)) return []
    seen.add(iso)
    return [{ date, history_name, iso }]
  })
}

// Preserve the original order and duplicates in the base catalog. Only filter the additions.
export function additions(base: Track['id'][], batch: Track[]) {
  const ids = new Set(base)
  return batch.filter(({ id }) => !id || (!ids.has(id) && ids.add(id)))
}
