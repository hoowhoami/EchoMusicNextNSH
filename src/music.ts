import { signal, computed } from 'nsh'
import { Music, Player } from 'noxus-native'
import { type Track, type Line, lyricIndex, nextIndex, unique } from './model'
import { read, save, toast, go, close } from './state'

export function query<T>(op: string, input: unknown = null) {
  return Music.query(op, input) as Promise<T>
}
export const favorites = signal<Track[]>([]),
  history = signal<Track[]>([]),
  local = signal<Track[]>([]),
  queue = signal<Track[]>([])
export const index = signal(-1),
  song = computed(() => queue()[index()]),
  position = signal(0),
  duration = signal(0),
  playing = signal(false),
  loading = signal(false)
export const volume = signal(60),
  speed = signal(1),
  mode = signal(0),
  quality = signal('standard'),
  gains = signal<number[]>(Array(10).fill(0))
export const lyricProfile = signal('original')
let original: Line[] = []
let lyricVersion = 0
async function displayLyrics(source: Line[]) {
  original = source
  const version = ++lyricVersion
  lines.set(source)
  if (!source.length || lyricProfile() === 'original') return
  try {
    const converted = await Music.convertTimedLyrics(source, lyricProfile())
    if (version === lyricVersion) lines.set(converted)
  } catch (e) {
    if (version === lyricVersion) toast(String(e))
  }
}
export function setLyricProfile(profile: string) {
  lyricProfile.set(profile)
  saveSettings()
  void displayLyrics(original)
}
export const lines = signal<Line[]>([]),
  line = computed(() => lyricIndex(lines(), position())),
  lyricStatus = signal('')
export const deadline = signal(0),
  account = signal<{ nickname: string; avatar_url: string } | null>(null)

let seq = 0,
  loaded = false,
  checking = false,
  lastSaved = 0,
  clockRevision = 0
function settings() {
  return {
    volume: volume(),
    speed: speed(),
    mode: mode(),
    quality: quality(),
    gains: gains(),
    lyricProfile: lyricProfile(),
  }
}
export function saveSettings() {
  save('playback', settings())
}
export function checkpoint() {
  return save('position', { index: index(), time: position() })
}
function saveQueue() {
  save('queue', queue())
  checkpoint()
}
export async function initMusic() {
  favorites.set(await read('favorites', []))
  history.set(await read('history', []))
  local.set(await read('files', []))
  const config = await read('playback', settings())
  volume.set(config.volume)
  speed.set(config.speed)
  mode.set(config.mode)
  lyricProfile.set(config.lyricProfile || 'original')
  quality.set(config.quality)
  gains.set(config.gains)
  queue.set(await read('queue', []))
  const last = await read('position', { index: 0, time: 0 })
  index.set(queue().length ? Math.max(0, Math.min(last.index, queue().length - 1)) : -1)
  duration.set(song()?.duration || 0)
  position.set(last.time)
}
export function like(t: Track) {
  favorites.update((list) =>
    list.some((a) => a.key === t.key) ? list.filter((a) => a.key !== t.key) : [t, ...list],
  )
  save('favorites', favorites())
}
export async function pick() {
  try {
    const tracks = await Music.pick()
    if (!tracks.length) return
    local.update((list) => unique([...tracks, ...list]))
    save('files', local())
    go('local')
  } catch (e) {
    toast(String(e))
  }
}
export async function command(task: Promise<void>) {
  try {
    await task
    return true
  } catch (e) {
    toast(String(e))
    return false
  }
}
export function enqueue(t: Track) {
  if (!queue().some((a) => a.key === t.key)) {
    queue.update((list) => [...list, t])
    if (index() < 0) {
      index.set(0)
      duration.set(t.duration)
    }
    saveQueue()
    toast('已添加到播放队列')
  } else toast('已在播放队列')
}
export function remove(i: number) {
  const wasPlaying = playing() || loading()
  const rest = queue().filter((_, k) => k !== i)
  if (i === index()) {
    if (rest.length) {
      if (wasPlaying) {
        start(rest, Math.min(i, rest.length - 1))
        return
      }
    }
    stop()
    index.set(Math.min(i, rest.length - 1))
    duration.set(rest[index()]?.duration || 0)
  } else if (i < index()) index.update((n) => n - 1)
  queue.set(rest)
  saveQueue()
}
export function stop() {
  Player.select(++seq)
  loaded = false
  loading.set(false)
  playing.set(false)
  position.set(0)
  void displayLyrics([])
  lyricStatus.set('')
  void command(Player.stop(seq))
}
export function clearQueue() {
  stop()
  queue.set([])
  index.set(-1)
  duration.set(0)
  saveQueue()
}
async function fetchLyrics(t: Track, n: number) {
  void displayLyrics([])
  lyricStatus.set('正在加载歌词')
  try {
    let raw = await query<string>(
      'lyrics',
      t.path
        ? { path: t.path }
        : { hash: t.hash, song_id: t.id, duration_ms: Math.round(t.duration * 1000), all_candidates: false },
    )
    if (seq !== n) return
    if (!raw && t.path) raw = (await Player.embeddedLyrics(n)) || ''
    if (seq !== n) return
    const parsed = await Music.parseLyrics(raw)
    if (seq !== n) return
    void displayLyrics(parsed)
    lyricStatus.set(parsed.length ? '' : '暂无歌词')
  } catch {
    if (seq === n) lyricStatus.set('歌词加载失败')
  }
}
export async function start(list: Track[], i = 0, offset = 0) {
  const t = list[i]
  if (!t) return
  const n = ++seq
  Player.select(n)
  close()
  const replace = loaded || loading()
  loaded = false
  playing.set(false)
  loading.set(true)
  queue.set(list)
  index.set(i)
  position.set(offset)
  duration.set(t.duration)
  saveQueue()
  if (t.path) {
    void displayLyrics([])
    lyricStatus.set('')
  } else void fetchLyrics(t, n)
  try {
    if (replace) await Player.stop(n)
    if (n !== seq) return
    await Player.load(n, t, { offset, volume: volume(), speed: speed(), quality: quality(), gains: gains() })
    if (n !== seq) return
    if (t.path) void fetchLyrics(t, n)
    loaded = true
    playing.set(true)
    history.update((old) => unique([t, ...old]).slice(0, 300))
    save('history', history())
  } catch (e) {
    if (n === seq) toast(String(e))
  } finally {
    if (n === seq) loading.set(false)
  }
}
export async function playPause() {
  if (!song() || loading()) return
  if (!loaded) return start(queue(), index(), position())
  const next = !playing(),
    n = seq
  if ((await command(next ? Player.play(n) : Player.pause(n))) && n === seq) {
    playing.set(next)
    checkpoint()
  }
}
export function skip(step: number, auto = false) {
  const i = nextIndex(index(), queue().length, mode(), step, auto)
  if (i < 0) {
    stop()
    checkpoint()
    return
  }
  start(queue(), i)
}
async function seekOnTrack(time: number, n: number) {
  if (loading() || !Number.isFinite(time)) return 0
  const value = Math.min(duration(), Math.max(0, time))
  const request = Player.beginSeek()
  try {
    if (loaded && !(await Player.seek(n, request, value))) return 0
    if (n !== seq || !Player.isSeekCurrent(request)) return 0
    clockRevision++
    position.set(value)
    checkpoint()
    return request
  } catch (e) {
    if (n === seq && Player.isSeekCurrent(request)) toast(String(e))
    return 0
  }
}
export async function seek(time: number) {
  await seekOnTrack(time, seq)
}
// Whether the viewport may follow the new position, not whether playback resumed.
export async function seekLyric(time: number) {
  if (!loaded) return false
  const n = seq
  const resume = !playing()
  const request = await seekOnTrack(time, n)
  const current = () => n === seq && Player.isSeekCurrent(request)
  if (!request || !current()) return false
  if (resume && !playing()) {
    try {
      const resumed = await Player.resumeSeek(n, request)
      if (!resumed || !current()) return false
      playing.set(true)
    } catch (e) {
      if (current()) toast(String(e))
    }
  }
  return current()
}
export async function tick() {
  if (checking) return
  if (deadline() && Date.now() >= deadline()) {
    deadline.set(0)
    if (playing()) await playPause()
    toast('已定时暂停')
  }
  if (!loaded || !playing()) return
  checking = true
  const n = seq
  const revision = clockRevision
  try {
    const state = await Player.state(n)
    if (n !== seq || revision !== clockRevision) return
    if (state.ended) {
      skip(1, true)
      return
    }
    if (state.failed) {
      stop()
      toast('播放中断，请检查输出设备与音源')
      return
    }
    position.set(state.position)
    if (state.duration > 0) duration.set(state.duration)
    if (Date.now() - lastSaved > 5000) {
      checkpoint()
      lastSaved = Date.now()
    }
  } catch (e) {
    if (n === seq && revision === clockRevision) {
      stop()
      toast(String(e))
    }
  } finally {
    checking = false
  }
}
