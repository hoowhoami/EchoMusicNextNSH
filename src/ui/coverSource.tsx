import { computed, context, lifecycle, linkedSignal, pixelRatio, signal, Image, reduceMotion } from 'nsh'

// Match EchoImageMetrics' 32-physical-pixel rounding, including portrait posters.
export function coverPixels(width: number, height: number, scale: number) {
  const size = Math.max(width, height) * scale
  if (!(width > 0 && height > 0 && size > 0 && Number.isFinite(size))) return 0
  const n = Math.ceil(size / 32) * 32
  return n <= 100 ? 100 : n <= 150 ? 150 : n <= 240 ? 240 : n <= 400 ? 400 : n <= 800 ? 800 : 1600
}
const sizedHost =
  /^(?:imge\.kugou\.com|imgessl\.kugou\.com|c1\.kgimg\.com|imge\.kgimg\.com|singerimg\.kugou\.com)$/i
const sizePath = /^(\/(?:stdmusic|custom|uploadpic\/softhead)\/)\d+(?=\/)/
export function coverUrl(raw: string, pixels: number) {
  if (!pixels || !raw) return ''
  // Do not round-trip through URL: escaped separators and signed query strings
  // must reach the server byte-for-byte. A path template permits substitution.
  const parts = /^https?:\/\/([^/?#]+)(\/[^?#]*)(.*)$/i.exec(raw)
  if (!parts) return raw
  const [, host, path, tail] = parts
  let next = path
  if (path.includes('{size}') || /%7bsize%7d/i.test(path)) {
    next = path.replace(/\{size\}|%7bsize%7d/gi, String(pixels))
  } else if (!tail.startsWith('?') && sizedHost.test(host)) {
    next = path.replace(sizePath, (_, prefix: string) => prefix + pixels)
  }
  return 'https://' + host + next + tail
}

// A slide may own a poster, avatar and more artwork. Recycle them together
// without taking down its labels or pointer/keyboard targets.
export const CoverActivity = context<() => boolean>(() => true)

type Request = { original: string; pixels: number; src: string }
export function coverRequest(
  url: () => string | undefined,
  width: () => number,
  height: () => number,
  active: () => boolean = () => true,
  fixed?: () => number | undefined,
) {
  const inView = CoverActivity()
  const request = computed<Request | undefined>((prev) => {
    const original = url()
    if (!original || !active() || !inView() || lifecycle() === 'background') return
    const w = width(),
      h = height()
    if (!(w > 0 && h > 0)) return
    const pixels = fixed?.() ?? coverPixels(w, h, pixelRatio())
    if (!pixels) return
    // Shrinking a sticky header must not fetch progressively smaller versions.
    // Unbinding releases this high-water mark along with the native Image.
    if (prev?.original === original && prev.pixels >= pixels) return prev
    return { original, pixels, src: coverUrl(original, pixels) }
  })
  // A fresh binding has a distinct identity even on an A -> B -> A recycle.
  const src = computed(() => request()?.src ?? '')
  const binding = computed(() => (src() ? { url: src() } : undefined))
  const state = linkedSignal<'pending' | 'loaded' | 'failed'>(() => {
    binding()
    return 'pending'
  })
  return {
    src,
    loaded: () => state() === 'loaded',
    image: computed(() => (state() === 'failed' ? undefined : binding())),
    complete: (key: { url: string }, ok: boolean) => {
      if (key === binding()) state.set(ok ? 'loaded' : 'failed')
    },
  }
}

// A scoped observer counts native completions (including cache hits) in window benchmarks.
export const CoverEvents = context<((url: string, ok: boolean) => void) | undefined>(undefined)

// Capture the request in the callbacks rather than reading a recycled
// cell's current URL when an old native event arrives.
export function CoverPicture(p: {
  request: ReturnType<typeof coverRequest>
  id?: string
  position?: string
}) {
  const request = p.request
  const observe = CoverEvents()
  function picture(key: { url: string } | undefined) {
    if (!key) return null
    return (
      <Image
        testID={p.id ? p.id + '-image' : undefined}
        class="absolute inset-0 w-full h-full"
        src={key.url}
        style={{ objectFit: 'cover', objectPosition: p.position, pointerEvents: 'none' }}
        fadeDuration={reduceMotion() ? 0 : 180}
        onLoad={() => {
          request.complete(key, true)
          observe?.(key.url, true)
        }}
        onError={() => {
          request.complete(key, false)
          observe?.(key.url, false)
        }}
      />
    )
  }
  return <>{picture(request.image())}</>
}

// Keep images nearer to the actual viewport than the SQLite read-ahead.
// Native Image schedules visible requests first, shares bytes and decodes,
// and releases its display lease when the last view drops its source.
export function coverRange(pad: () => number = () => 1) {
  const range = signal({ from: 0, to: 0 })
  function visible(items: { index: number }[]) {
    let first = Infinity,
      end = 0
    for (const { index } of items) {
      first = Math.min(first, index)
      end = Math.max(end, index + 1)
    }
    const extra = pad()
    const from = items.length ? Math.max(0, first - extra) : 0,
      to = items.length ? end + extra : 0
    const old = range()
    if (from !== old.from || to !== old.to) range.set({ from, to })
    if (items.length) return { first, end }
  }
  function active(i: number) {
    const { from, to } = range()
    return i >= from && i < to
  }
  return { visible, active }
}

// For the sidebar and statistics panels (plain Scroll rather than List).
type Bounds = { bounds: { origin: { y: number }; size: { height: number } } }
export function coverViewport() {
  const top = signal(0),
    height = signal(0)
  function section() {
    const y = signal(Infinity),
      size = signal(0)
    return {
      layout: (e: Bounds) => {
        y.set(e.bounds.origin.y)
        size.set(e.bounds.size.height)
      },
      active: computed(() => height() > 0 && y() < top() + height() && y() + size() > top()),
      // Cells have a measured parent origin and an integral pitch. Only cross
      // a reactive boundary when the first or last eligible index changes.
      rows: (pitch: () => number, header: () => number) => {
        const start = computed(() => Math.floor((top() - y() - header()) / pitch()) - 1)
        const stop = computed(() => Math.ceil((top() + height() - y() - header()) / pitch()) + 1)
        return (index: number) => index >= start() && index < stop()
      },
    }
  }
  return {
    layout: (e: Bounds) => height.set(e.bounds.size.height),
    scroll: (e: { offset: { y: number } }) => top.set(e.offset.y),
    section,
  }
}
