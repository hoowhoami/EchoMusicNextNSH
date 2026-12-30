import { computed, effect, lifecycle, reduceMotion, linkedSignal, untracked } from 'nsh'
import { visibleLyrics } from './lyricFilter'
import { account, playing, query, song } from '../music'
import { lyricStyle, skin } from './coverStyle'

type Artist = { images: Record<string, { url: string | null }[]> }
type Millis = number | string | null
export type Clip = {
  song_id: Millis
  urls: string[]
  backup?: boolean
  duration_ms?: Millis
  audio_start_ms?: Millis
  audio_end_ms?: Millis
  video_start_ms?: Millis
  video_end_ms?: Millis
}
function remote(url: unknown): url is string {
  return typeof url === 'string' && /^https?:\/\/[^/\s]+\//i.test(url)
}
export function preferredImages(groups: Artist[][]) {
  for (const category of ['3', '4', '2']) {
    const urls = new Set<string>()
    for (const artist of groups[0] ?? [])
      for (const { url } of artist.images[category] ?? []) if (remote(url)) urls.add(url)
    if (urls.size) return [...urls].slice(0, 5)
  }
  return []
}
export function clipFor(rows: Clip[], id: number) {
  for (const row of rows) {
    if (Number(row.song_id) !== id) continue
    const urls = [...new Set(row.urls.filter(remote))]
    if (urls.length) return { ...row, urls }
  }
  return null
}
// The tracker supplies two half-open intervals, in milliseconds. Missing endpoints
// are not zeros. A generic fallback is independent of the song's timeline.
export function videoTime(c: Clip, audio: number, duration: number) {
  if (!Number.isFinite(audio) || audio < 0 || !(duration > 0)) return -1
  if (c.backup) return audio % duration
  const [a, b, v, w] = [c.audio_start_ms, c.audio_end_ms, c.video_start_ms, c.video_end_ms].map((n) =>
    n == null || n === '' ? NaN : Number(n),
  )
  let time = audio * 1000
  if (a >= 0 && v >= 0 && b > a && w > v && Math.abs(b - a - (w - v)) <= 1000) {
    if (time < a || time >= b) return -1
    time += v - a
    if (time >= w) return -1
  }
  return time < duration * 1000 ? time / 1000 : -1
}
function cache<T>() {
  const values = new Map<string, { value: T; expires: number }>()
  return async (key: string, fetch: () => Promise<T>, minutes: (v: T) => number) => {
    const old = values.get(key)
    if (old && old.expires > Date.now()) return old.value
    const value = await fetch()
    if (values.size >= 64) values.delete(values.keys().next().value!)
    values.set(key, { value, expires: Date.now() + minutes(value) * 60000 })
    return value
  }
}
const photos = cache<string[]>(),
  videos = cache<Clip | null>()
export function playbackMedia(wallpaper = false) {
  const enabled = computed(() => lifecycle() !== 'background')
  const quality = computed(() =>
    skin() === 'ktv' && playing() && lyricStyle().video && !reduceMotion() ? lyricStyle().quality : 0,
  )
  const user = computed(() => account()?.id)
  const key = computed(() => ({ t: song(), mode: skin(), uid: user(), q: quality(), active: enabled() }))
  const urls = linkedSignal<string[]>(() => {
    key()
    return []
  })
  const index = linkedSignal(() => {
    key()
    return 0
  })
  const clip = linkedSignal<Clip | null>(() => {
    key()
    return null
  })
  const autoCollapse = computed(() => skin() === 'portrait' && lyricStyle().collapse)
  const scrollable = computed(() => visibleLyrics().length > 1)
  const heldOpen = linkedSignal(() => {
    autoCollapse()
    return false
  })
  const collapsed = linkedSignal(() => {
    key()
    autoCollapse()
    scrollable()
    return false
  })
  function toggleLyrics() {
    heldOpen.set(collapsed())
    collapsed.set(!collapsed())
  }
  const source = computed(() => urls()[index()] || '')
  effect(() => {
    const { t, mode, uid, q } = key()
    if (!t || !enabled()) return
    let alive = true
    if (mode === 'portrait' && t.hash?.length === 32) {
      void photos(
        [uid, t.id, t.hash].join(':'),
        async () =>
          preferredImages(
            await query<Artist[][]>('images_audio', {
              resources: [{ hash: t.hash, album_audio_id: t.id, audio_id: 0, filename: t.title }],
              count: 5,
            }),
          ),
        (a) => (a.length ? 30 : 5),
      )
        .then((a) => {
          if (alive) urls.set(a)
        })
        .catch(() => {})
    } else if (q && uid && !t.path && t.id > 0) {
      void videos(
        [uid, t.id, q].join(':'),
        async () => clipFor(await query<Clip[]>('ktv_bg_video', { ids: [t.id], quality: q }), t.id),
        () => 5,
      )
        .then((c) => {
          if (alive) clip.set(c)
        })
        .catch(() => {})
    }
    return () => {
      alive = false
    }
  })
  function step(d: number) {
    const n = urls().length
    if (n) index.set((index() + d + n) % n)
  }
  function failed(url: string) {
    if (!url || source() !== url) return
    const next = urls().filter((x) => x !== url)
    index.set(index() % Math.max(1, next.length))
    urls.set(next)
  }
  effect(() => {
    if ((wallpaper && !playing()) || urls().length < 2 || !lyricStyle().carousel || reduceMotion()) return
    index()
    const timer = setTimeout(() => untracked(() => step(1)), lyricStyle().interval * 1000)
    return () => clearTimeout(timer)
  })
  return { wallpaper, urls, index, source, step, failed, clip, collapsed, heldOpen, toggleLyrics, scrollable }
}
export type PlaybackMedia = ReturnType<typeof playbackMedia>
