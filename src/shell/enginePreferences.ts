import { setPageLimit } from '../pageMemory'
import { resolutions } from './quality'
import { signal, platform } from 'nsh'
import { Player } from 'noxus-native'
import { save, toast, type SettingsReader } from '../state'

export const readerChoices = {
  cache: ['auto', 'yes', 'no'],
  rate: ['auto', '44100', '48000', '96000', '192000'],
  channels: ['auto-safe', 'auto', 'stereo', 'mono'],
  format: ['auto', 'float', 's16', 's32'],
  gapless: ['weak', 'yes', 'no'],
}
export const dnsProviders = ['system', 'off', 'cloudflare', 'google', 'quad9', 'alidns', 'dnspod', 'custom']
export const proxyModes = ['direct', 'system', 'manual', 'local']
export const transitionModes = ['automix-pro', 'automix-basic', 'fade', 'gapless', 'none']
export const transitionLead = signal(10)
export const defaults = {
  affinity: platform.os !== 'macos',
  transition: 'none',
  transitionSeconds: 5,
  matchTempo: false,
  mode: 'direct',
  rules: '',
  bypass: '',
  dns: 'system',
  endpoint: '',
  ahead: 1,
  cacheSecs: 3600000,
  cache: 'auto',
  disk: true,
  pauseCache: true,
  wait: 1,
  forward: 150,
  backward: 50,
  buffer: 0.2,
  rate: 'auto',
  channels: 'auto-safe',
  format: 'auto',
  gapless: 'weak',
  resumeTimeout: 5,
  stallLimit: 3,
  resumeAuto: false,
  resumeCards: true,
  resumeDetail: true,
  resumeList: true,
  resumeSearch: true,
  resumeSeconds: 10,
  pages: true,
  pageLimit: 20,
  viper: false,
  normalize: false,
  reference: -14,
  mvResolution: 1080,
  mvFallback: false,
  preventSleep: true,
  autoplay: false,
  remember: true,
  fade: false,
  fadeMs: 300,
  autoNext: false,
  delay: 3,
  attempts: 3,
  stall: 8,
  disconnect: false,
  cast: true,
  api: 0,
  stream: 60,
  agent: '',
  port: 0,
}
export type Engine = typeof defaults
export const engine = signal(defaults)
export function validateEngine(v: Partial<Engine>) {
  const next = { ...defaults }
  for (const k of [
    'affinity',
    'matchTempo',
    'resumeAuto',
    'resumeCards',
    'resumeDetail',
    'resumeList',
    'resumeSearch',
    'pages',
    'viper',
    'normalize',
    'mvFallback',
    'preventSleep',
    'autoplay',
    'remember',
    'fade',
    'autoNext',
    'disconnect',
    'cast',
    'disk',
    'pauseCache',
  ] as const)
    if (typeof v?.[k] === 'boolean') next[k] = v[k]
  for (const key of Object.keys(readerChoices) as (keyof typeof readerChoices)[]) {
    const candidate = v?.[key]
    if (candidate && readerChoices[key].includes(candidate)) next[key] = candidate
  }
  for (const [key, min, max] of [
    ['ahead', 0, 3600000],
    ['cacheSecs', 0, 3600000],
    ['wait', 0, 3600000],
    ['forward', 0, 4096],
    ['backward', 0, 4096],
    ['buffer', 0, 10],
    ['resumeTimeout', 0, 30],
    ['stallLimit', 1, 10],
    ['transitionSeconds', 0, 15],
    ['resumeSeconds', 3, 60],
    ['pageLimit', 3, 30],
    ['reference', -20, -8],
    ['api', 0, 300],
    ['stream', 1, 300],
    ['port', 0, 65535],
    ['stall', 0, 60],
    ['fadeMs', 0, 3000],
    ['delay', 0, 600],
    ['attempts', 1, 999],
  ] as const) {
    const n = v?.[key]
    if (typeof n === 'number' && Number.isFinite(n))
      next[key] = Math.max(
        min,
        Math.min(max, key === 'buffer' || key === 'wait' ? Number(n.toFixed(6)) : Math.round(n)),
      )
  }
  if (v?.mode && proxyModes.includes(v.mode)) next.mode = v.mode
  else if (next.port > 0) next.mode = 'local'
  if (v?.dns && dnsProviders.includes(v.dns)) next.dns = v.dns
  for (const k of ['endpoint', 'rules', 'bypass'] as const) {
    const val = v?.[k]
    if (typeof val === 'string' && val.length <= 2048 && !/[\r\n@]/.test(val)) next[k] = val.trim()
  }
  if (resolutions.includes(v?.mvResolution ?? 0)) next.mvResolution = v.mvResolution!
  if (typeof v?.agent === 'string' && /^[\x20-\x7e]{0,512}$/.test(v.agent)) next.agent = v.agent.trim()
  if (v?.transition && transitionModes.includes(v.transition)) next.transition = v.transition
  return next
}
export function readerOptions(v: Engine) {
  return {
    demuxer_readahead_secs: v.ahead,
    cache_secs: v.cacheSecs,
    cache: v.cache,
    cache_on_disk: v.disk,
    cache_pause: v.pauseCache,
    cache_pause_wait_secs: v.wait,
    demuxer_max_bytes: v.forward * 1048576,
    demuxer_max_back_bytes: v.backward * 1048576,
    audio_buffer_secs: v.buffer,
    audio_samplerate: v.rate,
    audio_channels: v.channels,
    audio_format: v.format,
    gapless_audio: v.gapless,
  }
}
async function apply(previous: Engine, next: Engine) {
  if (
    previous.transition !== next.transition ||
    previous.transitionSeconds !== next.transitionSeconds ||
    previous.matchTempo !== next.matchTempo ||
    previous.gapless !== next.gapless
  )
    transitionLead.set(
      await Player.transitions(
        next.gapless === 'no' ? 'none' : next.transition,
        next.transitionSeconds,
        next.matchTempo,
      ),
    )
  if (previous.normalize !== next.normalize || previous.reference !== next.reference)
    await Player.normalization(next.normalize, next.reference)
  if (previous.affinity !== next.affinity) Player.domainAffinity(next.affinity)
  setPageLimit(next.pages ? next.pageLimit : 0)
  const options = readerOptions(next)
  if (JSON.stringify(readerOptions(previous)) !== JSON.stringify(options)) await Player.readerOptions(options)

  if (
    previous.api !== next.api ||
    previous.stream !== next.stream ||
    previous.agent !== next.agent ||
    previous.port !== next.port ||
    previous.mode !== next.mode ||
    previous.rules !== next.rules ||
    previous.bypass !== next.bypass ||
    previous.dns !== next.dns ||
    previous.endpoint !== next.endpoint
  )
    await Player.network(next.api, next.stream, next.agent, next.port, {
      mode: next.mode,
      rules: next.rules,
      bypass: next.bypass,
      dns: next.dns,
      endpoint: next.endpoint,
    })
  if (previous.stall !== next.stall || previous.disconnect !== next.disconnect)
    await Player.recovery(next.stall, next.disconnect)
}
export async function restoreEngine(read: SettingsReader) {
  const config = validateEngine(await read('engine', defaults))
  try {
    await apply(defaults, config)
    engine.set(config)
  } catch {
    toast('播放器参数载入失败')
  }
}
let pending = Promise.resolve()
export function setEngine(patch: Partial<Engine>) {
  pending = pending
    .then(async () => {
      const next = validateEngine({ ...engine(), ...patch })
      await apply(engine(), next)
      engine.set(next)
      await save('engine', next)
    })
    .catch((e) => toast(String(e)))
  return pending
}
