import { cleanup, effect, linkedSignal, reduceMotion, Image, List, signal, View, type ListRef } from 'nsh'
import { LyricFollow, Music, Player } from 'noxus-native'
import { Button, Label, Range, PageHeading, Cover, Scroller } from '../ui/controls'
import { Status, Options } from '../ui/Library'
import { accent, setAccent, scheme, setScheme, palette as c, metrics as m } from '../ui/theme'
import { current, saveShell, go, toast, refresh, revision } from '../state'
import {
  query,
  command,
  lyricProfile,
  setLyricProfile,
  account,
  song,
  line,
  lines,
  position,
  seekLyric,
  lyricStatus,
  gains,
  saveSettings,
  pick,
} from '../music'
import { TimedLyricText } from '../ui/TimedLyricText'
import { QualityOptions } from '../ui/QualityOptions'
import { Home } from '../discovery/Home'
import { Catalog } from '../discovery/Catalog'

function Appearance() {
  const modes = ['system', 'light', 'dark'] as const,
    labels = ['跟随系统', '浅色', '深色']
  return (
    <View class="gap-3.5">
      <Label text="外观" weight={600} size={16} />
      <Options
        labels={labels}
        value={labels[modes.indexOf(scheme())]}
        change={(v) => {
          setScheme(modes[labels.indexOf(v)])
          saveShell()
        }}
      />
      <Label text="主题色" weight={600} size={16} />
      <View class="flex-row gap-3">
        {['#0071e3', '#00936b', '#dd5c6d', '#9660cf', '#be6e21'].map((color) => (
          <View
            class="w-8 h-8"
            style={{
              borderRadius: 16,
              backgroundColor: color,
              borderWidth: accent() === color ? 3 : 0,
              borderColor: c().text,
            }}
            accessibilityLabel={color}
            onPress={() => {
              setAccent(color)
              saveShell()
            }}
          />
        ))}
      </View>
    </View>
  )
}
function Effects() {
  async function update(next: number[]) {
    if (await command(Player.equalizer(next))) {
      gains.set(next)
      saveSettings()
    }
  }
  return (
    <View class="gap-2.5">
      <Label text="均衡器" weight={600} size={16} />
      {['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'].map((hz, i) => (
        <View class="h-7 flex-row gap-3 items-center">
          <View class="w-18">
            <Label text={hz + ' Hz'} />
          </View>
          <Range
            label={hz + ' Hz'}
            min={-12}
            max={12}
            value={gains()[i]}
            set={(v) => update(gains().map((g, k) => (i === k ? v : g)))}
          />
          <View class="w-13">
            <Label text={gains()[i] + ' dB'} />
          </View>
        </View>
      ))}
      <Button label="重置均衡器" press={() => update(Array(10).fill(0))} />
    </View>
  )
}
function Settings() {
  const profiles = ['original', 't2s', 's2t', 's2t-variants', 's2tw', 's2hk']
  const scripts = ['原文', '简体', '繁体', '繁体异体字', '台湾繁体', '香港繁体']
  const devices = signal<{ description: string; name: string }[]>([]),
    selected = signal('')
  const load = () =>
    Player.devices()
      .then(devices.set)
      .catch((e) => toast(String(e)))
  return (
    <View class="gap-3.5">
      <Label text="播放音质" weight={600} size={16} />
      <QualityOptions />
      <Label text="歌词文字转换" weight={600} size={16} />
      <Options
        labels={scripts}
        value={scripts[profiles.indexOf(lyricProfile())]}
        change={(v) => setLyricProfile(profiles[scripts.indexOf(v)])}
      />
      <Label text="音频输出" weight={600} size={16} />
      <Button label="查看可用设备" icon="device-speaker" press={load} />
      {devices().map((device) => (
        <Button
          label={device.description || device.name}
          selected={selected() === device.name}
          press={async () => {
            if (await command(Player.output(device.name, false))) selected.set(device.name)
          }}
        />
      ))}
      <Button label="音效" icon="adjustments-horizontal" press={() => go('effects')} />
      <Label text="本地音乐" weight={600} size={16} />
      <Button label="添加本地音乐" icon="folder-open" press={pick} />
      <Button label="查看本地音乐" press={() => go('local')} />
    </View>
  )
}
function Account() {
  const loginState = linkedSignal(() => {
    revision()
    return { image: '', status: '正在获取登录二维码…', failed: false }
  })
  effect(() => {
    if (account()) return
    revision()
    let active = true,
      timer: number | undefined
    async function login() {
      try {
        const qr = await query<{ image_data_url: string; key: string }>('login_qr_key')
        if (!active) return
        loginState.set({ image: qr.image_data_url, status: '请使用酷狗音乐扫码登录', failed: false })
        async function check() {
          const result = await query<{ state: string; nickname: string; avatar_url: string }>(
            'login_qr_check',
            { key: qr.key },
          )
          if (!active) {
            if (result.state === 'authorized') Music.logout()
            return
          }
          if (result.state === 'authorized') {
            account.set({ nickname: result.nickname, avatar_url: result.avatar_url })
            go('home')
            return
          }
          if (result.state === 'expired') {
            fail('二维码已过期')
            return
          }
          if (result.state === 'scanned') {
            loginState.update((v) => ({ ...v, status: '请在手机上确认登录' }))
          }
          timer = setTimeout(() => check().catch(fail), 2000)
        }
        timer = setTimeout(() => check().catch(fail), 2000)
      } catch (e) {
        fail(e)
      }
    }
    function fail(e: unknown) {
      if (active) loginState.set({ image: '', status: String(e), failed: true })
    }
    login()
    return () => {
      active = false
      clearTimeout(timer)
    }
  })
  return (
    <View class="flex-1 items-center justify-center gap-4">
      {account() ? (
        <View class="items-center gap-4">
          <Cover url={account()?.avatar_url} round size={80} />
          <Label text={account()?.nickname || '已登录'} />
          <Button
            label="退出登录"
            press={() => {
              Music.logout()
              account.set(null)
              go('home')
            }}
          />
        </View>
      ) : (
        <View class="items-center gap-4">
          {!!loginState().image && (
            <Image src={loginState().image} class="w-53 h-53" style={{ backgroundColor: '#ffffff' }} />
          )}
          <Label text={loginState().status} />
          <Label text="登录仅在本次运行期间有效" size={12} color={c().secondary} />
          {loginState().failed && <Button label="重新获取" press={refresh} />}
        </View>
      )}
    </View>
  )
}
function Lyrics() {
  let list: ListRef | undefined
  const follow = new LyricFollow()
  let timer: ReturnType<typeof setTimeout> | undefined
  let trackKey: string | undefined
  let disposed = false

  function clearResume() {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  function center(index: number, animated: boolean) {
    if (index >= 0) list?.scrollToIndex({ index, animated: animated && !reduceMotion(), viewPosition: 0.5 })
  }

  function armResume(delay: number) {
    clearResume()
    if (delay < 0) return
    timer = setTimeout(() => {
      timer = undefined
      if (follow.resume()) center(line(), true)
    }, delay)
  }

  function postponeResume() {
    const delay = follow.motion()
    if (delay >= 0) armResume(delay)
  }

  async function jumpToLyric(seconds: number) {
    const token = follow.beginSeek()
    if (!token) return
    clearResume()
    const confirmed = await seekLyric(seconds)
    if (disposed || !follow.finishSeek(token, confirmed)) return
    if (confirmed) center(line(), false)
    else postponeResume()
  }

  effect(() => {
    const key = song()?.key
    const changed = trackKey !== key
    if (changed) {
      trackKey = key
      clearResume()
      follow.reset()
    }
    const index = line()
    if (follow.following()) center(index, !changed)
  })

  cleanup(() => {
    disposed = true
    clearResume()
    follow.dispose()
  })
  return (
    <View class="flex-1 flex-row items-center px-10 gap-10">
      <View class="items-center gap-4" style={{ width: '40%' }}>
        <Cover size={268} url={song()?.cover} />
        <Label text={song()?.title || ''} size={22} weight={600} />
        <Label text={song()?.artist || ''} color={c().secondary} />
      </View>
      <View class="flex-1 self-stretch">
        {lines().length ? (
          <List
            testID="lyric-viewport"
            each={lines()}
            ref={(v) => (list = v)}
            initialScrollIndex={Math.max(0, line())}
            onWheel={({ delta }) => {
              if (Math.abs(delta.y) > Math.abs(delta.x) && lines().length > 1) armResume(follow.wheel())
            }}
            onScrollDragStart={() => {
              clearResume()
              follow.beginDrag()
            }}
            onScrollDragEnd={() => armResume(follow.endDrag())}
            onScroll={postponeResume}
            onMomentumEnd={postponeResume}
            class="flex-1"
          >
            {(item, i) => (
              <View
                onPress={({ clickCount }) => {
                  if (clickCount === 2 || clickCount === 0) void jumpToLyric(item().seekTime)
                }}
                role="button"
                accessibilityLabel={item().text}
                class="min-h-15.5 py-3.5 justify-center"
              >
                {line() === i() && item().words.length ? (
                  <TimedLyricText words={item().words} seconds={position()} accent={c().accent} dim={c().secondary} />
                ) : (
                  <Label
                    text={item().text}
                    size={line() === i() ? 25 : 22}
                    weight={600}
                    lines={0}
                    color={line() === i() ? c().accent : c().secondary}
                  />
                )}
              </View>
            )}
          </List>
        ) : (
          <Status title={lyricStatus() || '开始播放后显示歌词'} />
        )}
      </View>
    </View>
  )
}
function render(key: string) {
  switch (key) {
    case 'home':
      return <Home />
    case 'login':
      return <Account />
    case 'lyrics':
      return <Lyrics />
    case 'tasks':
      return <Status title="暂无进行中的任务" icon="clipboard-list" />
    case 'settings':
    case 'themes':
    case 'effects':
      return (
        <Scroller>
          <PageHeading title={key === 'settings' ? '设置' : key === 'themes' ? '主题中心' : '音效'} />
          <View class="gap-6 pb-6" style={{ paddingHorizontal: m.pageInset }}>
            {key !== 'effects' && <Appearance />}
            {key === 'settings' && <Settings />}
            {key === 'effects' && <Effects />}
          </View>
        </Scroller>
      )
    default:
      return <Catalog />
  }
}
export function Pages() {
  return <View class="flex-1 min-h-0">{render(current().key)}</View>
}
