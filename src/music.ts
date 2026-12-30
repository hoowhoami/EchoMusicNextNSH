import {transitionLead} from './shell/enginePreferences'
import {rememberTrack,suggestResume,suggestion,resumePosition,type Resume} from './resume'
import {logEvent,observeQuery} from './shell/diagnostics'
import {availableLevels} from './shell/quality'
import {connection,onOutput,remoteCommand,remoteLoad} from './plugins/remote'
import {engine} from './shell/enginePreferences'
import { flowKey, flowCursor, flowTitle, nextBatch, type Cursor } from './discovery/flowSource'
import { station, advanceStation } from './discovery/station'
import { Application } from 'nsh/desktop'
import { signal, computed, resource, untracked } from 'nsh'
import { defaultSource, manualKey, sameTrack, sourceFor } from './queue'
import { elapsedTick, historyKey } from './history'
import { arraySource, everything, type TrackSource, type Choice } from './ui/trackSource'
import { emptyLoop, validLoop, type Segment } from './loop'
import {
  Library,
  Music,
  Player,
  Session,
  Queues,
  type QueueInfo,
  type QueueState,
  type ListSelection,
} from 'noxus-native'
import { type Track, type Line, parseLyrics, lyricIndex, snapTime } from './model'
import {
  read,
  save,
  toast,
  go,
  close,
  current,
  popup,
  type Route,
  type SettingsReader,
  flushWrites,
} from './state'

export function query<T>(op: string, input: unknown = null) {
  return observeQuery(op,Music.query(op, input) as Promise<T>)
}
export const favoritesRevision = signal(0),
  historyRevision = signal(0),
  statsRevision = signal(0),
  filesRevision = signal(0)
export const song = signal<Track | undefined>(undefined),
  position = signal(0),
  duration = signal(0),
  playing = signal(false),
  loading = signal(false)
export const loop = signal(emptyLoop),
  seekable = signal(false)
export const canLoop = computed(() => seekable() && !loading() && duration() > 0)
export const outputGain = signal(0),
  unmuted = signal(60)
export const singleSelection = signal(false)
export function cycleMode(next = (mode() + 1) % 4) {
  mode.set(next)
  void mutate(() => Queues.resetShuffle())
  saveSettings()
}
export const volume = signal(60),
  speed = signal(1),
  mode = signal(0),
  quality = signal('standard'),
  gains = signal<number[]>(Array(10).fill(0))
// Commit the newest curve at most once per 100 ms. A late native response
// must never replace a newer drag or a preset selected in the meantime.
let acceptedGains = gains()
let equalizerTimer: number | undefined
let applyingGains = false
export function setEqualizer(next: number[]) {
  gains.set(next)
  if (equalizerTimer !== undefined || applyingGains) return
  equalizerTimer = setTimeout(applyGains, 100)
}
async function applyGains() {
  equalizerTimer = undefined
  applyingGains = true
  const next = gains()
  const ok = await command(Player.equalizer(next))
  applyingGains = false
  if (ok) acceptedGains = next
  if (next !== gains()) {
    equalizerTimer = setTimeout(applyGains, 100)
    return
  }
  if (!ok) gains.set(acceptedGains)
  saveSettings()
}
const embeddedCover = signal('')
export function artwork(size: 800 | 1600) {
  const track = song()
  if (!track) return ''
  return embeddedCover() || track.artwork?.replace('{size}', String(size)) || track.cover
}
export const lyricProfile = signal('original')
let original: Line[] = []
let lyricVersion = 0
async function displayLyrics(source: Line[]) {
  original = source
  const version = ++lyricVersion
  lines.set(source)
  if (!source.length || lyricProfile() === 'original') return
  try {
    const converted = await Music.convertLyrics(
      source.flatMap((item) => [item.text,item.translation??'',item.romanization??'']),
      lyricProfile(),
    )
    if (version !== lyricVersion) return
    lines.set(
      source.map((item, i) => {
        const text = converted[i*3]
        const chars = Array.from(text)
        let pos = 0
        const words =
          chars.length === Array.from(item.text).length
            ? item.words?.map((word) => {
                const start = pos
                pos += Array.from(word.text).length
                return { ...word, text: chars.slice(start, pos).join('') }
              })
            : undefined
        return { ...item, text: words || !item.words?.length ? text : item.text, words: words ?? item.words, translation:converted[i*3+1]||undefined, romanization:converted[i*3+2]||undefined }
      }),
    )
  } catch (e) {
    if (version === lyricVersion) toast(String(e))
  }
}
export function setLyricProfile(profile: string) {
  lyricProfile.set(profile)
  saveSettings()
  void displayLyrics(original)
}
// Presentation offsets never modify the source timestamps used by seek.
export const lyricOffset = signal(0)
export const lyricDefaults={offset:0,step:100,player:false,snap:false,freeze:false,fps:60,bass:true,family:'',filter:false,pattern:''}
export const lyricOptions=signal(lyricDefaults)
export function setLyricOptions(patch:Partial<typeof lyricDefaults>){
 lyricOptions.set({...lyricOptions(),...patch})
 saveSettings()
}
export const combinedOffset=computed(()=>lyricOptions().offset+lyricOffset())
export const lyricReset = signal(0)
export const lyricClock = computed(() => position() + combinedOffset() / 1000)
export function adjustLyrics(direction: -1 | 0 | 1) {
  const key = song()?.key
  if (!key || !lines().length) return
  const ms = direction ? Math.min(20000, Math.max(-20000, lyricOffset() + direction * lyricOptions().step)) : 0
  lyricOffset.set(ms)
  save('lyric-offset/' + key, ms)
  toast(direction ? '歌词偏移 ' + (ms > 0 ? '+' : '') + (ms / 1000).toFixed(1) + ' 秒' : '已重置单曲偏移')
}
export const lines = signal<Line[]>([]),
  line = computed(() => lyricIndex(lines(), lyricClock())),
  lyricStatus = signal('')
const onsets=computed(()=>lyricOptions().snap?lines().map(v=>v.words?.[0]?.time??v.time).sort((a,b)=>a-b):[])
export const progressTarget=(value:number)=>lyricOptions().snap?snapTime(onsets(),value,duration()):value
export const deadline = signal(0),
  finishTrack = signal(false),
  timerMinutes = signal(30),
  timerAction = signal<'pause' | 'quit'>('pause'),
  waitingForEnd = signal('')
export function sleepTimer(minutes: number) {
  waitingForEnd.set('')
  if (minutes) timerMinutes.set(Math.max(1, Math.min(180, Math.round(minutes))))
  deadline.set(minutes ? Date.now() + timerMinutes() * 60000 : 0)
}
async function timerDone() {
  const action = timerAction()
  sleepTimer(0)
  if (playing()) await playPause()
  if (action === 'quit') {
    await checkpoint()
    Application.quit()
  } else toast('已定时暂停')
}
export type Profile = { id: string; nickname: string; avatar_url: string; badge?: 'singer' | 'talent' | '' }
export const account = signal<Profile | null>(null)
export async function restoreAccount(active: () => boolean) {
  const saved = (await Session.restore()) as Profile | null
  if (!active()) return
  account.set(saved)
  if (saved) {
    void Session.renew()
      .then((value) => {
        if (account() !== saved) return
        account.set(value as Profile | null)
        if (!value) toast('登录已过期，请重新登录')
      })
      .catch(() => toast('账号暂时无法刷新'))
  }
}

let seq = 0,
  loaded = false,
  checking = false,
  lastSaved = 0
export function playbackSnapshot() {
  return {
    volume: volume(),
    unmuted: unmuted(),
    outputGain: outputGain(),
    speed: speed(),
    mode: mode(),
    queueMode: singleSelection() ? 'single' : 'context',
    quality: quality(),
    gains: gains(),
    lyricProfile: lyricProfile(),
    lyricOptions:lyricOptions(),
  }
}
export function saveSettings() {
  save('playback', playbackSnapshot())
}
// Playback metadata is tiny even when the queue contains tens of thousands
// of rows. Song payloads belong to the current player and mounted windows.
const blank: QueueInfo = { source: defaultSource, index: -1, currentTitle: '', count: 0, generation: 0 }
const book = signal<{ active: QueueInfo; history: QueueInfo[] }>({ active: blank, history: [] })
export const activeQueue = computed(() => book().active)
export const drawerQueues = computed(() => {
  const { active, history } = book()
  return [
    ...(active.count ? [active] : []),
    ...history.filter((q) => q.source.key === manualKey),
    ...history.filter((q) => q.source.key !== manualKey),
  ]
})
let writes = Promise.resolve()
function mutate(task: () => Promise<void>) {
  writes = writes.then(task).catch((e) => toast(String(e)))
  return writes
}
function publish(state: QueueState, replace = false) {
  const track = state.track as Track | undefined
  if (replace || song()?.key !== track?.key) {
    song.set(track ?? undefined)
    duration.set(track?.duration || 0)
  }
  book.set({ active: state.active, history: state.history })
}
function refreshHistory() {
  historyRevision.update((n) => n + 1)
  statsRevision.update((n) => n + 1)
}
let listening: { key: string; at: number; ms: number } | undefined
function sampleClock() {
  if (!listening || !playing()) return
  const now = Date.now()
  listening.ms += elapsedTick(listening.at, now)
  listening.at = now
}
function settleHistory() {
  if (!listening?.ms) return
  const { key, ms } = listening
  listening.ms = 0
  void mutate(async () => {
    await Library.listen(key, Math.round(ms))
    statsRevision.update((n) => n + 1)
  })
}
export function removeHistory(target: Track | ListSelection) {
  return mutate(async () => {
    if ('view' in target) await Library.removeHistory(target)
    else await Library.removeRecord(historyKey(target))
    // Time updates only affect existing rows. A removed, still playing
    // version stays removed until its next successful start.
    refreshHistory()
  })
}
export async function checkpoint() {
  sampleClock()
  settleHistory()
  await Promise.all([mutate(saveTime), flushWrites()])
}
async function saveTime() {
  const q = activeQueue()
  if(engine().remember&&song()&&loaded)rememberTrack(account()?.id??'',q,song()!,position(),duration())
  if (q.index >= 0) await Queues.saveTime(q.source.key, q.index, q.generation, engine().remember ? position() : 0)
}
export function applyPlayback(config: ReturnType<typeof playbackSnapshot>){
  volume.set(Number.isFinite(config.volume)?Math.min(150,Math.max(0,config.volume)):60)
  unmuted.set(volume() || (Number.isFinite(config.unmuted)&&config.unmuted>0&&config.unmuted<=150?config.unmuted:60))
  outputGain.set(config.outputGain >= 0 && config.outputGain <= 6 ? config.outputGain : 0)
  speed.set(Number.isFinite(config.speed)&&config.speed>=0.25&&config.speed<=4?config.speed:1)
  mode.set([0,1,2,3].includes(config.mode)?config.mode:0)
  singleSelection.set(config.queueMode === 'single')
  lyricProfile.set(['original','t2s','s2t','s2t-variants','s2tw','s2hk'].includes(config.lyricProfile)?config.lyricProfile:'original')
  const opts=config.lyricOptions??lyricDefaults
  lyricOptions.set({
    step:Number.isFinite(opts.step)?Math.max(100,Math.min(5000,Math.round(opts.step/100)*100)):100,
    offset:Number.isFinite(opts.offset)?Math.max(-20000,Math.min(20000,Math.round(opts.offset))):0,
    player:opts.player===true,snap:opts.snap===true,freeze:opts.freeze===true,
    fps:[0,30,60].includes(opts.fps)?opts.fps:60,bass:opts.bass!==false,
    filter:opts.filter===true,pattern:typeof opts.pattern==='string'?opts.pattern.slice(0,4096):'',
    family:typeof opts.family==='string'?opts.family.slice(0,256):''
  })
  quality.set(availableLevels(engine().viper).some(([key])=>key===config.quality)?config.quality:'standard')
  if (Array.isArray(config.gains) && config.gains.length === 10 && config.gains.every(Number.isFinite))
    gains.set(config.gains.map((v) => Math.max(-12, Math.min(12, v))))
  acceptedGains = gains()
}
export async function initMusic(read: SettingsReader, active: () => boolean) {
  // The fallback is a snapshot. Subscribing the app root here would
  // restart initialization when it restores the equalizer array.
  const config = await read('playback', untracked(playbackSnapshot))
  applyPlayback(config)
  const state = await Queues.restore()
  if (!active()) return
  publish(state, true)
  position.set(engine().remember ? state.time : 0)
}
export async function setVolume(value: number) {
  if (await command(connection()?remoteCommand('volume',{volume:Math.round(value)}):Player.volume(value))) {
    volume.set(value)
    if (value) unmuted.set(value)
    saveSettings()
  }
}
export async function setOutputGain(value: number) {
  const db = Math.round(value * 10) / 10
  if (await command(Player.outputGain(db))) {
    outputGain.set(db)
    saveSettings()
  }
}
// Batch the membership reads of newly mounted rows. There is no resident
// all-favorites index in the JS realm.
let liking = new Map<string, Array<(value: boolean) => void>>()
export function liked(key: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!liking.size)
      queueMicrotask(async () => {
        const requests = liking
        liking = new Map()
        const keys = new Set(await Library.liked([...requests.keys()]).catch(() => []))
        for (const [key, callbacks] of requests) for (const done of callbacks) done(keys.has(key))
      })
    const callbacks = liking.get(key) ?? []
    callbacks.push(resolve)
    liking.set(key, callbacks)
  })
}
export function likeState(track: () => Track | undefined) {
  const result = resource(
    () => (track()?.key ? { key: track()!.key, revision: favoritesRevision() } : null),
    async ({ key }) => ({ key, active: await liked(key) }),
  )
  return () => result()?.key === track()?.key && !!result()?.active
}
export function like(t: Track) {
  return mutate(async () => {
    await Library.toggleLike(t)
    favoritesRevision.update((n) => n + 1)
  })
}
export async function pick() {
  try {
    const tracks = await Music.pick()
    if (!tracks.length) return
    await Library.addFiles(tracks)
    filesRevision.update((n) => n + 1)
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
export function addSource(
  source: TrackSource,
  destination: 'favorites' | 'queue',
  choice: Choice = everything,
) {
  return mutate(async () => {
    const state = await source.transfer({ source: defaultSource, destination, index: 0 }, choice)
    const n = state.added
    if (destination === 'favorites') {
      if (n) favoritesRevision.update((x) => x + 1)
      toast(n ? '已收藏 ' + n + ' 首歌曲' : '已在我最喜爱')
    } else {
      publish(state)
      toast(!n ? '已在播放队列' : n === 1 ? '已添加到播放队列' : '已添加 ' + n + ' 首歌曲到播放队列')
    }
  })
}
// Serialize prepared transfers with playback edits. Let the dialog handle
// errors itself so a failed target stays retryable.
export function applyPrepared(
  token: string,
  destination: 'next' | 'pending' | 'named' | 'favorites',
  source: QueueInfo['source'] = defaultSource,
  slots: number[] = [],
  owner = account(),
) {
  const task = writes.then(async () => {
    if (account() !== owner) throw Error('账号已切换')
    const state = await Queues.applyPrepared(token, { source, destination, index: 0 }, slots)
    if (destination === 'favorites') {
      if (state.added) favoritesRevision.update((x) => x + 1)
    } else {
      publish(state)
      if (destination !== 'named') await saveTime()
    }
  })
  writes = task.catch(() => {})
  return task
}
export function enqueue(t: Track) {
  return addSource(arraySource([t]), 'queue')
}
export function scheduleSong(t: Track, first: boolean) {
  return mutate(async () => {
    const state = await Queues.schedule(t, first)
    if (!state.added) return toast('已是当前歌曲')
    publish(state)
    await saveTime()
    toast(first ? '已设为下一首' : '已排队候播')
  })
}
export function playNow(t: Track) {
  return mutate(async () => {
    if (song() && sameTrack(song()!, t)) {
      if (!playing() && !loading()) void playPause()
      return
    }
    begin(await Queues.single(null, t, false))
  })
}
export function stop() {
  clearTimeout(pendingSkip)
  resetTrackState()
  Player.select(++seq)
  loaded = false
  loading.set(false)
  playing.set(false)
  position.set(0)
  void displayLyrics([])
  lyricStatus.set('')
  if(connection()){connection()!.generation=String(seq);void command(remoteCommand('stop'));Player.clearRelay()}
  void command(Player.stop(seq))
}
let sourceVersion = 0
export function applyLyrics(track:Track,parsed:Line[]) {
  if(song()!==track||!parsed.length)return false
  ++sourceVersion
  void displayLyrics(parsed)
  lyricStatus.set('')
  return true
}
async function fetchLyrics(t: Track, n: number) {
  const version = ++sourceVersion
  void displayLyrics([])
  lyricStatus.set('正在加载歌词')
  try {
    const metadata = t.path ? await Player.embedded(n).catch(() => null) : null
    if (seq !== n) return
    embeddedCover.set(metadata?.cover || '')
    const [offset, document] = await Promise.all([
      read('lyric-offset/' + t.key, 0),
      query<string>(
        'lyrics',
        t.path
          ? { path: t.path }
          : {
              hash: t.hash,
              song_id: t.id,
              duration_ms: Math.round(t.duration * 1000),
              all_candidates: false,
            },
      ),
    ])
    if (seq !== n) return
    lyricOffset.set(Number.isInteger(offset) ? Math.max(-20000, Math.min(20000, offset)) : 0)
    if (version !== sourceVersion) return
    let raw = document
    if (!raw && t.path) raw = metadata?.lyric || ''
    void displayLyrics(parseLyrics(raw))
    lyricStatus.set(lines().length ? '' : '暂无歌词')
  } catch {
    if (seq === n && version === sourceVersion) lyricStatus.set('歌词加载失败')
  }
}
export function locateResume(row:Resume){
 return mutate(async()=>{
   if(row.owner!==(account()?.id??'')||!engine().remember)return
   const offset=resumePosition(row.position,row.duration)
   const q=drawerQueues().find(v=>v.source.key===row.source.key&&v.generation===row.generation&&row.index<v.count)
   const state=q?await Queues.select(q.source.key,q.generation,row.index):await Queues.single(row.source,row.track,false)
   if(row.owner!==(account()?.id??''))return
   stop()
   publish(state,true)
   position.set(offset)
   await saveTime()
   if(song()&&engine().resumeAuto)void start(song()!,offset)
   else if(song())void fetchLyrics(song()!,seq)
 })
}
function begin(state: QueueState,hint=false) {
  const cfg=engine()
  if(hint&&state.track&&cfg.remember&&cfg.resumeList&&cfg.resumeCards)
    suggestResume(account()?.id??'',state.track as Track,cfg.resumeSeconds)
  else suggestion.set(null)
  publish(state, true)
  if (song()) void start(song()!)
}
export function playSingle(t: Track, route = current()) {
  const source = sourceFor(route)
  return mutate(async () => {
    const keep = !!song() && sameTrack(song()!, t)
    const state = await Queues.single(source, t, keep)
    if (!keep) return begin(state,true)
    publish(state)
    await saveTime()
    if (!playing() && !loading()) void playPause()
  })
}
export function playSource(
  source: Pick<TrackSource, 'length' | 'transfer'>,
  selected?: number,
  route: Route = current(),
  choice: Choice = everything,
) {
  const length = choice.inverted ? source.length - choice.indices.length : choice.indices.length
  if (!length) return
  const index = selected ?? (mode() === 2 ? Math.floor(Math.random() * length) : 0)
  const target = { destination: 'play', source: sourceFor(route), index }
  return mutate(async () => begin(await source.transfer(target, choice),selected!==undefined))
}
export function playContext(list: Track[], selected?: number, route = current()) {
  if (selected !== undefined && singleSelection() && route.key !== 'fm' && list[selected])
    return playSingle(list[selected], route)
  return playSource(arraySource(list), selected, route)
}
export function playFromQueue(q: QueueInfo, i?: number) {
  if (q === activeQueue() && (i === undefined || i === q.index)) return playPause()
  return mutate(async () => begin(await Queues.select(q.source.key, q.generation, i)))
}
export function changeQueue(q: QueueInfo, from: number, to?: number) {
  if (from < 0 || from >= q.count || (to !== undefined && (to === from || to < 0 || to >= q.count))) return
  return mutate(async () => {
    const active = q.source.key === activeQueue().source.key
    const removed = active && from === activeQueue().index && to === undefined
    const state = await Queues.edit(q.source.key, q.generation, from, to)
    if (removed) {
      if (state.track && (playing() || loading())) return begin(state)
      stop()
    }
    publish(state, removed)
    if (active) await saveTime()
  })
}
export function deleteQueue(q: QueueInfo) {
  return mutate(async () => {
    const state = await Queues.clear(q.source.key, q.generation)
    if (q.source.key === activeQueue().source.key) stop()
    publish(state)
  })
}
let consecutiveFailures=0
let pendingSkip:number|undefined
function failedTrack(n:number,message:string) {
  logEvent('音频播放失败',-2)
  toast(message)
  const config=engine()
  if(!config.autoNext||consecutiveFailures>=config.attempts||activeQueue().count<2)return
  ++consecutiveFailures
  pendingSkip=setTimeout(()=>{
    if(n===seq&&engine().autoNext&&!playing()&&!loading())void skip(1,true)
  },config.delay*1000)
}
let recoveries=0
let resumeWatch: {from:number; until:number}|undefined
let playingMv=false
function tryMv(t:Track){
 return !playingMv&&!connection()&&!t.path&&!t.cloud&&t.id>0&&engine().mvFallback
}
async function start(t: Track, offset = 0, recovering=false,mv=false):Promise<void> {
  playingMv=mv
  logEvent('载入音源',2,{mv,recovering,local:!!t.path})
  if(mv&&!recovering)toast('已尝试从头播放 MV 音轨')
  if(!recovering)recoveries=0
  resumeWatch=undefined
  clearTimeout(pendingSkip)
  const n = ++seq
  if(!recovering)resetTrackState()
  Player.select(n)
  if (!recovering && popup() !== 'queue') close()
  const replace = loaded || loading()
  loaded = false
  playing.set(false)
  loading.set(true)
  const device = connection()?.device
  if (device) {
    const useDirect = device.direct && !t.path
    if (useDirect) offset = 0
    seekable.set(!useDirect && !!device.address)
  }
  position.set(offset)
  duration.set(t.duration)
  if (!recovering&&t.path) {
    void displayLyrics([])
    lyricStatus.set('')
  } else if(!recovering)void fetchLyrics(t, n)
  try {
    if (replace) await Player.stop(n)
    if (n !== seq) return
    if(connection())await remoteLoad(t,offset,quality())
    else await Player.load(n, t, {
      mv:mv?(t.versionId||String(t.id)):undefined,
      resolution:engine().mvResolution,
      fadeMs: engine().fade ? engine().fadeMs : 0,
      offset,
      volume: volume(),
      outputGainDb: outputGain(),
      speed: speed(),
      quality: quality(),
      gains: gains(),
    })
    if (n !== seq) return
    if (t.path&&!recovering&&!connection()) void fetchLyrics(t, n)
    loaded = true
    playing.set(true)
    if(recovering){
      if(listening)listening.at=Date.now()
      return
    }
    const now = Date.now()
    listening = { key: historyKey(t), at: now, ms: 0 }
    void mutate(async () => {
      await Library.record(t, now)
      refreshHistory()
    })
    void tick()
  } catch (e) {
    if(!connection()&&n===seq&&tryMv(t))return await start(t,0,recovering,true)
    if (n === seq) failedTrack(n,String(e))
  } finally {
    if (n === seq) loading.set(false)
  }
}
export async function playPause() {
  if (!song() || loading()) return
  if (!loaded) return start(song()!, position())
  const next = !playing(),
    n = seq
  const ms=engine().fade?engine().fadeMs:0
  if ((await command(connection()?remoteCommand(next?"play":"pause"):ms?Player.fade(n,next,volume(),ms):next ? Player.play(n) : Player.pause(n))) && n === seq) {
    if (!next) sampleClock()
    if (next && listening) listening.at = Date.now()
    resumeWatch=next&&engine().resumeTimeout>0?{from:position(),until:Date.now()+engine().resumeTimeout*1000}:undefined
    playing.set(next)
    checkpoint()
  }
}
export function playFlow(tracks: Track[], index: number, cursor: Cursor) {
  return mutate(async () => {
    const state = await Queues.transfer(tracks, {
      source: { key: flowKey, title: flowTitle },
      destination: 'play',
      index,
    })
    flowCursor.set(cursor)
    begin(state)
  })
}
export const flowAppending = signal(false)
async function advanceFlow(auto: boolean) {
  const q = activeQueue(),
    cursor = flowCursor(),
    expected = seq
  if (q.index + 1 < q.count) return stepQueue(1, auto, 3)
  if (flowAppending()) return
  function end() {
    if (auto) stop()
    toast('暂时没有新的推荐歌曲，请稍后重试')
  }
  if (!cursor || cursor.end) return end()
  flowAppending.set(true)
  const valid = () => seq === expected && activeQueue() === q && flowCursor() === cursor
  try {
    const next = await nextBatch(cursor)
    if (!valid()) return
    await mutate(async () => {
      if (!valid()) return
      const state = await Queues.transfer(next.tracks, { source: q.source, destination: 'queue', index: 0 })
      flowCursor.set(next.cursor)
      if (!state.added) return end()
      publish(state)
      const advanced = await Queues.step(3, 1, auto)
      if (advanced) begin(advanced)
    })
  } catch (e) {
    if (valid()) {
      if (auto) stop()
      toast(String(e))
    }
  } finally {
    flowAppending.set(false)
  }
}
let fmWaiting: number | undefined,
  fmRequest = 0
async function advanceFm(auto: boolean, disliked: boolean) {
  const base = station(),
    track = song(),
    queue = activeQueue(),
    expected = seq
  if (fmWaiting === expected || !base || !track || base.user !== account()?.id || !base.info.has(track.key))
    return
  const request = ++fmRequest
  const valid = () =>
    request === fmRequest &&
    station() === base &&
    base.user === account()?.id &&
    activeQueue().source.key === 'fm'
  const remaining = Math.max(0, queue.count - queue.index - 1)
  // Step through buffered tracks immediately, and observe feedback errors
  // from the moment the request starts. Only the latest reply can refill.
  if (!remaining) fmWaiting = expected
  try {
    const [{ updated, fresh }] = await Promise.all([
      advanceStation(base, track, position(), remaining, auto, disliked),
      remaining ? (disliked ? changeQueue(queue, queue.index) : stepQueue(1, auto, 3)) : undefined,
    ])
    if (!valid()) return
    await mutate(async () => {
      if (!valid() || (!remaining && expected !== seq)) return
      const state = fresh.length
        ? await Queues.transfer(fresh, { source: queue.source, destination: 'queue', index: 0 })
        : null
      if (state) publish(state)
      station.set(updated)
      if (remaining) return
      if (!state?.added) {
        stop()
        toast('暂时没有更多私人 FM 推荐')
        return
      }
      if (disliked) begin(await Queues.edit('fm', state.active.generation, queue.index))
      else {
        const next = await Queues.step(3, 1, auto)
        if (next) begin(next)
      }
    })
  } catch (e) {
    if (valid()) {
      if (!remaining && expected === seq && auto) stop()
      toast(String(e))
    }
  } finally {
    if (!remaining && fmWaiting === expected) fmWaiting = undefined
  }
}
export function dislikeFm() {
  return advanceFm(false, true)
}
export function skip(step: number, auto = false) {
  if (activeQueue().source.key === flowKey) {
    if (step > 0) return advanceFlow(auto)
    if (activeQueue().index <= 0) return
    return stepQueue(step, auto, 3)
  }
  if (activeQueue().source.key === 'fm') {
    const base = station()
    if (step > 0 && base && base.user === account()?.id && base.info.has(song()?.key ?? ''))
      return advanceFm(auto, false)
    return stepQueue(step, auto, 3)
  }
  return stepQueue(step, auto, mode())
}
function stepQueue(step: number, auto: boolean, currentMode: number) {
  const expected = seq
  return mutate(async () => {
    if (auto && expected !== seq) return
    const state = await Queues.step(currentMode, step, auto)
    if (state) begin(state)
    else {
      stop()
      await saveTime()
    }
  })
}
let seekVersion = 0,
  seeking = false
function resetTrackState() {
  sampleClock()
  settleHistory()
  listening = undefined
  embeddedCover.set('')
  lyricOffset.set(0)
  seekVersion++
  seeking = false
  seekable.set(false)
  loop.set(emptyLoop)
}
export function configureLoop(next: Segment) {
  if (!canLoop() || (next.enabled && !validLoop(next))) return
  const jump = next.enabled && (!loop().enabled || position() * 1000 < next.a || position() * 1000 >= next.b)
  loop.set(next)
  if (jump) void seek(next.a / 1000)
}
export async function seek(time: number, persist = true) {
  if (loading()) return false
  if (connection()?.device.direct && !song()?.path) {
    toast('公网直链无法定位，请使用局域网中转')
    return false
  }
  const value = Math.min(duration(), Math.max(0, time))
  const version = ++seekVersion
  const previous = position()
  lyricReset.update(n=>n+1)
  position.set(value)
  seeking = true
  const ok = !loaded || (await command(connection()?remoteLoad(song()!,value,quality(),playing()):Player.seek(seq, value)))
  if (version !== seekVersion) return false
  seeking = false
  if (ok) {
    if (persist) checkpoint()
  } else {
    lyricReset.update(n=>n+1)
    position.set(previous)
    loop.update((v) => ({ ...v, enabled: false }))
  }
  return ok
}
// Resolve and decode outside the queue mutation chain. Only file-loaded from
// the renderer commits a prepared choice, so playback errors still take the
// existing end-of-file path and manual skips never advance the queue twice.
let prepared: { seq:number; key:string; track?:Track } | undefined
function planTransition(n:number,remaining:number){
  const cfg=engine(),q=activeQueue()
  const enabled=cfg.gapless!=='no'&&cfg.transition!=='none'&&!connection()&&!playingMv&&
    !loop().enabled&&!waitingForEnd()&&mode()!==2&&q.count>1&&q.source.key!==flowKey
  const key=enabled?JSON.stringify([n,q.source.key,q.generation,q.index,mode(),quality(),cfg.transition,cfg.transitionSeconds,cfg.matchTempo,cfg.normalize,cfg.reference]):''
  const previous=prepared
  if(previous&&previous.key!==key){
    prepared=undefined
    if(previous.seq===n)void Player.cancelNext(n).catch(()=>{})
    return
  }
  if(!enabled||prepared||remaining<=0||remaining>transitionLead())return
  const plan:{seq:number;key:string;track?:Track}={seq:n,key}
  prepared=plan
  void Queues.previewNext(mode()).then(async state=>{
    if(prepared!==plan||seq!==n||!state?.track)return
    plan.track=state.track as Track
    await Player.prepareNext(n,plan.track,quality())
  }).catch(()=>logEvent('歌曲预载不可用',-1))
}
async function finishTransition(n:number,time:number){
  const plan=prepared
  prepared=undefined
  await mutate(async()=>{
    if(n!==seq)return
    try{
      const state=await Queues.step(mode(),1,true)
      if(n!==seq)return
      if(!state?.track){stop();return}
      const track=state.track as Track
      if(!plan?.track||plan.seq!==n||!sameTrack(plan.track,track)||!Player.acceptNext(n)){
        begin(state)
        return
      }
      ++seq
      resetTrackState()
      publish(state,true)
      position.set(time)
      recoveries=0
      resumeWatch=undefined
      playingMv=false
      void fetchLyrics(track,seq)
      const now=Date.now()
      listening={key:historyKey(track),at:now,ms:0}
      await Library.record(track,now)
      refreshHistory()
    }catch(e){
      if(seq===n)stop()
      throw e
    }
  })
}

export async function tick() {
  if (checking) return
  if (deadline() && Date.now() >= deadline()) {
    const key = song()?.key
    if (!finishTrack() || !key || !playing() || (waitingForEnd() && waitingForEnd() !== key)) {
      await timerDone()
      return
    }
    waitingForEnd.set(key)
  }
  if (!loaded || !playing() || seeking) return
  if(connection()){sampleClock();if(Date.now()-lastSaved>5000)checkpoint();return}
  checking = true
  const n = seq,
    version = seekVersion
  try {
    const state = await Player.state(n)
    if (n !== seq || version !== seekVersion) return
    if(state.switched){await finishTransition(n,state.position);return}
    if (state.failed) {
      if(song()&&tryMv(song()!)){
        toast('播放中断，正在尝试 MV 音轨')
        await start(song()!,0,true,true)
        return
      }
      stop()
      failedTrack(seq,'播放中断，请检查输出设备与音源')
      return
    }
    if(resumeWatch&&Math.abs(state.position-resumeWatch.from)>0.1)resumeWatch=undefined
    const timeout=resumeWatch&&engine().resumeTimeout>0&&Date.now()>=resumeWatch.until
    if(!state.ended&&playing()&&song()&&((state.stalled&&engine().stall>0)||timeout)){
      if(recoveries>=engine().stallLimit){
        stop()
        failedTrack(seq,'播放恢复次数已达上限，请检查音源或网络')
      }else{
        recoveries++
        sampleClock()
        await start(song()!, Math.max(position(),state.position),true,playingMv)
      }
      return
    }
    if(state.playing&&state.position>0)consecutiveFailures=0
    if(engine().disconnect&&!state.playing&&!state.ended&&playing()){
      sampleClock()
      playing.set(false)
      void checkpoint()
      return
    }
    sampleClock()
    if (state.duration > 0) duration.set(state.duration)
    seekable.set(state.seekable)
    if (state.ended && waitingForEnd()) {
      await timerDone()
      return
    }
    const range = loop()
    const length = Math.round(duration() * 1000)
    if (!state.seekable || range.a >= length || range.b > length) loop.set(emptyLoop)
    if (loop().enabled && playing() && (state.ended || state.position * 1000 >= range.b)) {
      const ok = await seek(range.a / 1000, false)
      if (ok && state.ended && n === seq && playing()) {
        if (!(await command(Player.play(n))) && n === seq) stop()
      }
      return
    }
    if (state.ended) {
      skip(1, true)
      return
    }
    planTransition(n,duration()-state.position)
    position.set(state.position)
    if (Date.now() - lastSaved > 5000) {
      checkpoint()
      lastSaved = Date.now()
    }
  } catch (e) {
    if (n === seq) {
      stop()
      toast(String(e))
    }
  } finally {
    checking = false
  }
}

// A switch invalidates outstanding local and remote loads before replaying.
onOutput(
  () => {
    const t = song(),
      resume = playing() || loading(),
      at = position()
    Player.select(++seq)
    loaded = false
    loading.set(false)
    playing.set(false)
    void command(Player.stop(seq))
    const c = connection()
    const direct = c?.device.direct && !t?.path
    seekable.set(!c || (!direct && !!c.device.address))
    if (direct) position.set(0)
    if (t && resume) void start(t, direct ? 0 : at)
  },
  (e) => {
    if (!loaded) return
    if (e.event === 'volume' && Number.isFinite(e.volume)) {
      volume.set(Math.min(100, Math.max(0, e.volume)))
      return
    }
    if (e.event === 'ended') {
      if (waitingForEnd()) void timerDone()
      else if (loop().enabled) void seek(loop().a / 1000)
      else void skip(1, true)
      return
    }
    if (Number.isFinite(e.positionMs) && !seeking) position.set(Math.max(0, e.positionMs / 1000))
    if (e.event === 'stopped') {
      loaded = false
      playing.set(false)
    }
    if (e.event === 'state') {
      playing.set(e.playing === true)
      if (loop().enabled && playing() && !seeking && position() * 1000 >= loop().b) void seek(loop().a / 1000)
    }
  },
)
