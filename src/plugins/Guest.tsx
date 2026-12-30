// No guest source, components, URLs or callback objects enter the host VM.
// Only a small, validated JSON vocabulary can describe NSH views.
import { cleanup, signal, untracked, View, lifecycle } from 'nsh'
import { PluginStore as db } from 'noxus-native'
import { Label, Button } from '../ui/controls'
import { account } from '../music'
import { services } from './services'
import { Form, singleBlock, validForm, action, text } from './Forms'
import { themeContributions } from './Scenes'
import { slots } from './registry'
import type { Installation } from './policy'
import type { Session, Contributions } from './sdk'

import type { Block, PluginView as Reply, PluginEvent } from './echomod'
const color = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v)
function blocks(v: unknown) {
  return (
    Array.isArray(v) &&
    v.length <= 128 &&
    v.every(
      (b) =>
        b &&
        typeof b === 'object' &&
        singleBlock(b) &&
        ('text' in b
          ? text(b.text)
          : 'button' in b
            ? text(b.button) && action(b.id)
            : 'bars' in b
              ? color(b.color) &&
                Array.isArray(b.bars) &&
                b.bars.length <= 128 &&
                b.bars.every(Number.isFinite)
              : 'background' in b
                ? color(b.background)
                : validForm(b)),
    )
  )
}
function parse(raw: string): Reply {
  const r: Reply = JSON.parse(raw)
  if (
    !r ||
    typeof r !== 'object' ||
    Array.isArray(r) ||
    (r.settings !== undefined && !blocks(r.settings)) ||
    (r.page !== undefined && !blocks(r.page)) ||
    (r.theme !== undefined && !color(r.theme)) ||
    (r.surfaces !== undefined &&
      (!r.surfaces ||
        typeof r.surfaces !== 'object' ||
        Object.entries(r.surfaces).some(([k, v]) => !slots.some((s) => s === k) || !blocks(v)))) ||
    (r.commands !== undefined &&
      (!Array.isArray(r.commands) ||
        r.commands.length > 16 ||
        !r.commands.every((c) => c && action(c.id) && text(c.label)))) ||
    (r.storage != null && (typeof r.storage !== 'string' || r.storage.length > 16384)) ||
    (r.control !== undefined && !['toggle', 'previous', 'next'].includes(r.control))
  )
    throw Error('插件返回的界面或指令无效')
  return r
}

const observers = signal<(() => void)[]>([])
export function watchGuests() {
  if (lifecycle() !== 'background') for (const read of observers()) read()
}

export async function startGuest(
  item: Installation,
  s: Session,
  fail: (err: unknown) => void,
): Promise<Contributions> {
  const token = await db.launch(item.id, item.digest!)
  const check = () => {
    if (s.signal.aborted) throw Error('会话已结束')
  }
  const close = () => {
    void db
      .dispatch(token, '{"type":"dispose"}')
      .catch(() => {})
      .finally(() => db.terminate(token).catch(() => {}))
  }
  if (s.signal.aborted) {
    close()
    check()
  }
  s.signal.addEventListener('abort', close, { once: true })
  const response = signal<Reply>({})
  const can = (p: Installation['requires'][number]) => item.requires.includes(p)
  let storage = can('storage') ? await s.read('state') : undefined
  const accountKey = 'account.' + (account()?.id ?? 'guest')
  let accountStorage = can('storage') ? await s.read(accountKey) : undefined
  let frame: PluginEvent['frame']
  let spectrum: readonly number[] | undefined
  function snapshot() {
    return {
      colors: s.colors(),
      playback: can('playback.read') ? s.playback() : undefined,
      clock: can('playback.read') ? s.clock() : undefined,
      lyrics: can('lyrics.read')
        ? s
            .lyrics()
            .slice(0, 512)
            .map((l) => ({
              time: l.time,
              text: l.text.slice(0, 128),
              translation: l.translation?.slice(0, 128),
            }))
        : undefined,
      storage,
      accountStorage,
      spectrum,
      frame,
    }
  }
  const actions: Partial<PluginEvent>[] = []
  let running = true,
    changed = false
  function enqueue(event: Partial<PluginEvent>) {
    if (s.signal.aborted) return
    if (actions.length >= 64) {
      fail(Error('插件消息队列已满'))
      return
    }
    actions.push(event)
    void pump()
  }
  const operate = services(item, token, s.signal, enqueue)
  let lastView = ''
  async function send(input: Partial<PluginEvent>) {
    check()
    const event: PluginEvent = { type: 'change', ...input, ...snapshot() }
    let payload = JSON.stringify(event)
    if (payload.length > 60000) payload = JSON.stringify({ ...event, lyrics: event.lyrics?.slice(0, 64) })
    const raw = await db.dispatch(token, payload)
    const next = parse(raw)
    check()
    if (next.control !== undefined) {
      if (event.type !== 'action' || !can('playback.control')) throw Error('未授权播放操作')
      await s.control(next.control)
      check()
    }
    if (next.storage !== undefined && next.storage !== storage) {
      if (!can('storage')) throw Error('未授权插件存储')
      await s.write('state', next.storage)
      storage = next.storage
    }
    check()
    if (next.accountStorage !== undefined && next.accountStorage !== accountStorage) {
      if (
        !can('storage') ||
        (next.accountStorage !== null &&
          (typeof next.accountStorage !== 'string' || next.accountStorage.length > 16384))
      )
        throw Error('账号存储无效')
      await s.write(accountKey, next.accountStorage)
      accountStorage = next.accountStorage
      check()
    }
    if (
      !can('audio.spectrum') &&
      [next.settings, next.page, ...Object.values(next.surfaces ?? {})].some((blocks) =>
        blocks?.some((b) => 'spectrum' in b),
      )
    )
      throw Error('未授权频谱')
    operate(next, event)
    if (raw !== lastView) {
      lastView = raw
      response.set(next)
    }
  }
  await send({ type: 'start' })
  check()
  running = false
  void pump()
  async function pump() {
    if (running || s.signal.aborted) return
    running = true
    try {
      while (!s.signal.aborted && (changed || actions.length)) {
        const action = actions.shift()
        if (!action) changed = false
        await send(action ?? { type: 'change' })
      }
    } catch (error) {
      if (!s.signal.aborted) fail(error)
    } finally {
      running = false
    }
  }
  function press(id: string) {
    enqueue({ type: 'action', id })
  }
  function notify() {
    changed = true
    void pump()
  }
  function track() {
    if (s.signal.aborted) return
    s.colors()
    if (can('playback.read')) {
      s.clock()
      s.playback()
    }
    if (can('lyrics.read')) s.lyrics()
    untracked(notify)
  }
  observers.update((list) => [...list, track])
  s.signal.addEventListener('abort', () => observers.update((list) => list.filter((x) => x !== track)), {
    once: true,
  })
  if (can('audio.spectrum') && !response().managedSpectrum)
    s.spectrum((bins, snapshot) => {
      frame = snapshot
      spectrum = bins
      notify()
    })
  function panel(read: () => Block[] | undefined, slot?: string) {
    return function Panel() {
      if (slot === 'settings')
        cleanup(() => {
          if (!s.signal.aborted) enqueue({ type: 'cancel', id: 'settings.closed' })
        })
      const form: Record<string, string> = Object.create(null)
      function submit(id: string, value?: string | boolean | number) {
        enqueue({ type: 'action', id, value, form: { ...form } })
      }
      return (
        <View classList={{ 'flex-1': !!slot && slot !== 'settings', 'gap-3': !slot || slot === 'settings' }}>
          {read()?.map((b) =>
            'text' in b ? (
              <Label text={b.text} lines={0} />
            ) : 'button' in b ? (
              <Button id={'guest-' + item.id + '-' + b.id} label={b.button} press={() => submit(b.id)} />
            ) : 'bars' in b ? (
              <View class="flex-1 flex-row items-end gap-1">
                {b.bars.map((value) => (
                  <View
                    class="flex-1"
                    style={{
                      backgroundColor: b.color,
                      height: `${Math.round(100 * Math.max(0, Math.min(1, value)))}%` as const,
                    }}
                  />
                ))}
              </View>
            ) : 'background' in b ? (
              <View class="absolute inset-0" style={{ backgroundColor: b.background }} />
            ) : (
              <Form
                b={b}
                prefix={'guest-' + item.id + '-'}
                lyric={slot === 'lyrics.aboveControls'}
                press={submit}
                form={form}
              />
            ),
          )}
        </View>
      )
    }
  }
  const first = response()
  const surfaces: Contributions['surfaces'] = {}
  for (const k of slots) if (first.surfaces?.[k]) surfaces[k] = panel(() => response().surfaces?.[k], k)
  return {
    themes: themeContributions(item, first.themes, token),
    Settings: first.settings ? panel(() => response().settings, 'settings') : undefined,
    Page: first.page ? panel(() => response().page) : undefined,
    commands: first.commands?.map((c) => ({ ...c, run: () => press(c.id) })),
    theme: first.theme
      ? {
          name: item.name,
          Background: () => <View class="absolute inset-0" style={{ backgroundColor: response().theme }} />,
        }
      : undefined,
    surfaces,
  }
}
