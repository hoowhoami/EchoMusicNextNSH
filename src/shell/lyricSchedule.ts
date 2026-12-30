import type { Line } from '../model'

// Presentation intervals only. Seeking, copying and the ink cursor continue
// to read the unmodified source timestamps.
export function scheduleLyrics(lines: Line[]) {
  const bounds = lines
    .map((line, i) => {
      const words = line.words
      const first = words?.[0],
        tail = words?.[words.length - 1]
      const timed = !!first && !!tail && (words!.length > 1 || first.time !== 0 || first.duration > 0)
      return {
        line,
        start: timed ? first.time : line.time,
        end: timed
          ? tail.time + tail.duration
          : line.duration != null
            ? line.time + line.duration
            : (lines[i + 1]?.time ?? Infinity),
      }
    })
    .sort((a, b) => a.start - b.start)
  let groupStart = 0,
    groupEnd = 0,
    previousStart = 0,
    previousEnd = 0,
    through = 0
  const changes: { time: number; focus: number; latest: number; gap?: number; highlighted: boolean }[] = []
  const rows: Line[] = []
  const starts: number[] = []
  const overlaps: number[] = []
  for (const [i, b] of bounds.entries()) {
    for (let j = i + 1; j < bounds.length && bounds[j].start < b.end; j++) {
      const overlap = b.end - bounds[j].start
      if (overlap < 0.5 && (overlap <= 0.100001 || overlap <= (bounds[j].end - bounds[j].start) * 0.1)) {
        b.end = bounds[j].start
        break
      }
    }
    const overlap = previousEnd - b.start
    const duet = i > 0 && overlap > 0
    const lead = !duet ? 0.6 : overlap < 0.4 ? overlap * 0.7 : 0.4
    const time = Math.min(b.start, Math.max(duet ? previousStart : groupEnd, b.start - lead))
    if (i && b.start < groupEnd && b.end > groupStart) {
      groupStart = Math.min(groupStart, b.start)
      groupEnd = Math.max(groupEnd, b.end)
    } else {
      groupStart = b.start
      groupEnd = b.end
    }
    previousStart = time
    previousEnd = b.end
    starts.push(time)
    rows.push(b.line)
    if (time - through >= 7)
      changes.push({ time: through, focus: i, latest: i, gap: time, highlighted: false })
    through = Math.max(through, b.end)
    if (b.end <= time) continue
    while (overlaps.length && bounds[overlaps[0]].end <= time) overlaps.shift()
    overlaps.push(i)
    changes.push({ time, focus: overlaps[0], latest: i, highlighted: true })
  }
  if (Number.isFinite(through) && changes.length) {
    const focus = changes[changes.length - 1].focus
    changes.push({ time: through, focus, latest: focus, highlighted: false })
  }
  const initial: (typeof changes)[number] = { time: 0, focus: 0, latest: 0, highlighted: rows.length === 1 }
  return {
    rows,
    starts,
    at(t: number) {
      let low = 0,
        high = changes.length
      while (low < high) {
        const mid = (low + high) >>> 1
        if (changes[mid].time <= t) low = mid + 1
        else high = mid
      }
      return changes[low - 1] ?? initial
    },
  }
}

// Proportionally partition both sequences exactly as LyricModel::rubyAt.
// A reading never creates extra word timestamps.
export function rubyUnits(line: Line) {
  const words = line.words ?? []
  const tokens = line.romanization?.trim().split(/\s+/).filter(Boolean) ?? []
  const count = Math.min(tokens.length, words.length)
  if (!count || !words.some((w) => w.duration > 0) || words.map((w) => w.text).join('') !== line.text)
    return []
  return Array.from({ length: count }, (_, i) => {
    const part = words.slice(
      Math.round((i * words.length) / count),
      Math.round(((i + 1) * words.length) / count),
    )
    const ruby = tokens
      .slice(Math.round((i * tokens.length) / count), Math.round(((i + 1) * tokens.length) / count))
      .join(' ')
    const time = part[0].time,
      tail = part[part.length - 1]
    return {
      text: part.map((w) => w.text).join(''),
      ruby,
      words: part,
      time,
      duration: Math.max(0.001, tail.time + tail.duration - time),
    }
  })
}

const clamp = (n: number) => Math.max(0, Math.min(1, n))
function bezier(x: number, a: number, b: number, c: number, d: number) {
  if (x <= 0 || x >= 1) return clamp(x)
  let lo = 0,
    hi = 1
  for (let j = 0; j < 12; j++) {
    const t = (lo + hi) / 2,
      u = 1 - t
    if (3 * t * u * (u * a + t * c) + t ** 3 < x) lo = t
    else hi = t
  }
  const t = (lo + hi) / 2,
    u = 1 - t
  return 3 * t * u * (u * b + t * d) + t ** 3
}
const breath = [
  [0, 0.000117847, 0.000944377, 0.0444],
  [0.0444, 0.087855623, 0.178028547, 0.266],
  [0.266, 0.353971453, 0.427308506, 0.4624],
  [0.4624, 0.497491494, 0.499851904, 0.5],
  [0.5, 0.500148096, 0.500944377, 0.5444],
  [0.5444, 0.587855623, 0.678028547, 0.766],
  [0.766, 0.853971453, 0.927308506, 0.9624],
  [0.9624, 0.997491494, 0.999821655, 1],
]
export function interlude(start: number, end: number, time: number, intro: boolean) {
  const hold = intro ? 0 : 500,
    body = Math.round((end - start) * 1000) - hold - 1000,
    t = (time - start) * 1000 - hold
  if (t <= 0 || time >= end || body < 910) return { opacity: 0, scale: 1, dots: [0, 0, 0] }
  const part = Math.round((body + 750) / 3),
    last = body - 2 * part,
    goal = body < 3000 ? 1 : last / part
  const dots = [0, 1, 2].map((i) => {
    let f =
      body < 3000
        ? 1
        : bezier((t - i * part) / (i === 2 ? last : part), 0.56, 0.01, 0.45, 1) * (i === 2 ? goal : 1)
    if (t >= body) f = i === 2 ? goal + (1 - goal) * clamp((t - body) / 750) : 1
    return (0.2 + 0.7 * clamp(f)) * clamp((t - i * 80) / 750) ** 2
  })
  const tail = t - body
  let scale = 1
  if (tail >= 0)
    scale =
      tail < 750
        ? 1 + 0.25 * bezier(tail / 750, 0.14, 0.06, 0.25, 1)
        : 1.25 - 0.85 * bezier((tail - 750) / 250, 0.29, 0.03, 1, 0.38)
  else if (body >= 3000) {
    const period = body / Math.max(1, Math.floor(body / 4000)),
      phase = ((t % period) / period) * 8
    const [a, b, c, d] = breath[Math.min(7, Math.floor(phase))],
      x = phase % 1,
      u = 1 - x
    const v = a * u ** 3 + 3 * b * u * u * x + 3 * c * u * x * x + d * x ** 3
    scale = 1 + 0.5 * Math.min(v, 1 - v)
  }
  return {
    scale,
    dots,
    opacity: bezier(t / 180, 0.59, 0.02, 0.07, 1) * (1 - bezier((tail - 750) / 250, 0.43, 0.08, 0.83, 0.31)),
  }
}
