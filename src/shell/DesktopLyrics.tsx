import { showMain } from './windowBehavior'
import { View, Text, computed, signal, effect, reduceMotion } from 'nsh'
import { Window, currentWindow, Menu, type MenuItem } from 'nsh/desktop'
import { Player } from 'noxus-native'
import { type Glyph } from '../icons'
import { agreementAccepted } from '../state'
import { song, skip, playing, playPause, lyricOffset, adjustLyrics, lines, lyricOptions } from '../music'
import { Icon, Hint } from '../ui/controls'
import { fontFamily } from '../ui/theme'
import { changeFloating, floatingStyle as prefs, secondaryLines, toggleSecondary } from './coverStyle'
import { DesktopViewport } from './DesktopViewport'

// Reserve the same lanes even before language and offset data arrive.
export function desktopBar(width: number, height: number, vertical: boolean) {
  const extent = vertical ? height : width
  const inset = extent < 240 ? 8 : vertical ? 10 : 12
  const length = extent - inset * 2
  const compact = vertical || length < 564
  const size = compact ? 30 : 32,
    gap = compact ? 2 : 6,
    space = compact ? 6 : 12
  const title = vertical ? 0 : 64,
    transport = size * 3 + 12
  const skips = length >= transport + 2 * (space + Math.max(title, size))
  const center = skips ? transport : size
  const side = Math.floor((length - center) / 2) - space
  const buttons = (n: number) => size * n + (n - 1) * gap
  const offsets = 60 + (compact ? 30 : 29) + 2 * gap
  const all = skips && side >= buttons(4) + buttons(2) && side >= title + offsets + gap
  const lock = side >= buttons(3)
  const unlock = !lock
    ? { left: width - 44, top: 12, size: 32 }
    : vertical
      ? { left: width - 44 + (36 - size) / 2, top: height - inset - buttons(2), size }
      : { left: width - inset - buttons(2), top: 12 + (36 - size) / 2, size }
  return {
    vertical,
    inset,
    length,
    size,
    gap,
    side,
    compact,
    skips,
    all,
    lock,
    unlock,
    close: side >= buttons(2),
    texts: side >= buttons(3) + buttons(2),
    title: !vertical && side >= 64,
    centerAt: side < size ? 0 : (length - center) / 2,
  }
}

const unlock = () => changeFloating({ locked: false })
const lock = () => changeFloating({ locked: true })
const close = () => changeFloating({ desktopEnabled: false })
const settings = () => showMain('desktop-preferences')
const source = () => showMain('lyric-source')
const languages = ['translation', 'romanization'] as const
const languageName = (k: (typeof languages)[number]) => (k === 'translation' ? '翻译' : '音译')
const offsetLabel = (n: number) =>
  n ? '歌词' + (n < 0 ? '后退 ' : '前进 ') + (lyricOptions().step / 1000).toFixed(1) + ' 秒' : '重置单曲偏移'
type Bar = ReturnType<typeof desktopBar>
function Toolbar(p: { bar: Bar; visible: boolean; menu: (v: boolean) => void }) {
  const track = computed(() => [song()?.title, song()?.artist].filter(Boolean).join(' - '))
  const available = computed(() => languages.filter((k) => lines().some((row) => row[k])))
  const axis = () => (p.bar.vertical ? ('flex-col' as const) : ('flex-row' as const))
  const lane = (pos: 'start' | 'middle' | 'end') => {
    const b = p.bar
    const start = pos === 'start' ? 0 : pos === 'middle' ? b.centerAt : undefined
    const end = pos === 'end' ? 0 : undefined
    return b.vertical ? { top: start, bottom: end, width: 36 } : { left: start, right: end, height: 36 }
  }
  async function more() {
    const b = p.bar
    const items: MenuItem[] = []
    if (!b.title && track()) items.push({ label: track(), disabled: true })
    if (!b.skips)
      items.push({ label: '上一首', onSelect: () => skip(-1) }, { label: '下一首', onSelect: () => skip(1) })
    if (!b.texts)
      for (const k of available())
        items.push({
          label: languageName(k),
          checked: secondaryLines()[k],
          onSelect: () => toggleSecondary(k),
        })
    if (lines().length)
      for (const n of [-1, 1, 0] as const)
        items.push({ label: offsetLabel(n), disabled: !n && !lyricOffset(), onSelect: () => adjustLyrics(n) })
    items.push(
      { label: '选择歌词', disabled: !song(), onSelect: source },
      { label: '桌面歌词设置', onSelect: settings },
    )
    if (!b.lock) items.push({ label: '锁定桌面歌词', onSelect: lock })
    if (!b.close) items.push({ label: '关闭桌面歌词', onSelect: close })
    p.menu(true)
    try {
      await Menu.popup(items)
    } finally {
      p.menu(false)
    }
  }
  function button(
    id: string,
    label: string,
    glyph: Glyph,
    press: () => void,
    size = p.bar.size,
    pad = 6,
    disabled = false,
  ) {
    return (
      <View
        testID={'strip-' + id}
        role="button"
        accessibilityLabel={label}
        tooltip={<Hint label={id === 'lock' ? '锁定后鼠标穿透，从解锁按钮或托盘解锁' : label} />}
        class="items-center justify-center rounded-md cursor-pointer shrink-0"
        hoverStyle={{ backgroundColor: '#ffffff4d' }}
        style={{
          width: size,
          height: size,
          pointerEvents: disabled ? 'none' : 'auto',
          opacity: disabled ? 0 : 1,
        }}
        onPress={press}
      >
        <Icon name={glyph} size={size - 2 * pad} color="#ffffff" />
      </View>
    )
  }
  return (
    <View
      testID="strip-toolbar"
      class="absolute"
      style={{
        ...(p.bar.vertical
          ? { right: 8, top: p.bar.inset, width: 36, height: p.bar.length }
          : { left: p.bar.inset, top: 12, width: p.bar.length, height: 36 }),
        opacity: p.visible ? 1 : 0,
        pointerEvents: p.visible ? 'box-none' : 'none',
        transitionProperty: 'opacity',
        transitionDuration: reduceMotion() ? 0 : 300,
        transitionTimingFunction: 'linear',
      }}
    >
      <View
        class={'absolute items-center ' + axis()}
        style={{
          ...lane('start'),
          gap: p.bar.gap,
          ...(!p.bar.vertical ? { width: Math.max(0, p.bar.side) } : {}),
        }}
      >
        {p.bar.title && !!track() && (
          <Text
            testID="strip-title"
            style={{
              fontFamily: fontFamily() || undefined,
              fontSize: 14,
              fontWeight: 400,
              flex: 1,
              marginHorizontal: p.bar.compact ? 0 : 8,
              numberOfLines: 1,
              color: '#ffffff',
            }}
          >
            {track()}
          </Text>
        )}
        {p.bar.all &&
          !!lines().length &&
          ([-1, 1, 0] as const).map((n) =>
            button(
              'offset' + n,
              offsetLabel(n),
              n < 0 ? 'rotate-2' : n ? 'rotate-clockwise-2' : 'refresh',
              () => adjustLyrics(n),
              !n && !p.bar.compact ? 29 : 30,
              6,
              !n && !lyricOffset(),
            ),
          )}
      </View>
      <View class={'absolute items-center gap-1.5 ' + axis()} style={lane('middle')}>
        {p.bar.skips &&
          button('prev', '上一首', 'player-skip-back', () => skip(-1), p.bar.size, p.bar.compact ? 5 : 6)}
        {button(
          'play',
          playing() ? '暂停' : '播放',
          playing() ? 'pause' : 'play',
          () => playPause(),
          p.bar.size,
          p.bar.compact ? 5 : 6,
        )}
        {p.bar.skips &&
          button('next', '下一首', 'player-skip-forward', () => skip(1), p.bar.size, p.bar.compact ? 5 : 6)}
      </View>
      <View class={'absolute items-center ' + axis()} style={{ ...lane('end'), gap: p.bar.gap }}>
        {p.bar.all && button('source', '选择歌词', 'list', source)}
        {p.bar.texts && !!available().length && (
          <View class={'rounded-md ' + axis()} style={{ backgroundColor: '#ffffff1a' }}>
            {available().map((k) => (
              <View
                testID={'strip-' + k}
                role="checkbox"
                accessibilityLabel={languageName(k)}
                accessibilityState={{ checked: secondaryLines()[k] }}
                class="items-center justify-center cursor-pointer rounded-md"
                hoverStyle={{ backgroundColor: '#ffffff4d' }}
                style={{ width: p.bar.size, height: p.bar.size, pointerEvents: 'box-only' }}
                onPress={() => toggleSecondary(k)}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: secondaryLines()[k] ? '#31cfa1' : '#ffffff',
                  }}
                >
                  {k === 'translation' ? '译' : '音'}
                </Text>
              </View>
            ))}
          </View>
        )}
        {p.bar.all
          ? button('settings', '桌面歌词设置', 'settings', settings, p.bar.size, p.bar.compact ? 5.5 : 6.5)
          : button('more', '更多', 'dots', more)}
        {p.bar.lock && button('lock', '锁定桌面歌词', 'lock', lock, p.bar.size, p.bar.compact ? 5 : 6)}
        {p.bar.close && button('close', '关闭桌面歌词', 'x', close, p.bar.size, p.bar.compact ? 5 : 6)}
      </View>
    </View>
  )
}

export function LyricsStrip() {
  const win = currentWindow()
  const size = signal({ width: 720, height: 200 })
  const bar = computed(() => desktopBar(size().width, size().height, prefs().vertical))
  const hover = signal(false),
    menu = signal(false),
    over = signal(false)
  const locked = computed(() => prefs().locked)
  const controls = computed(() => !locked() && (hover() || menu()))
  const unlockable = computed(() => locked() && prefs().showUnlock)
  effect(() => {
    if (locked()) queueMicrotask(() => hover.set(false))
  })
  effect(() => {
    if (!unlockable()) return
    const state = win.state()
    if (!state?.visible) return
    const { origin, size } = state.bounds
    const poll = () => over.set(Player.hoveringLyrics(origin.x, origin.y, size.width, size.height))
    let live = true
    queueMicrotask(() => {
      if (live) poll()
    })
    const timer = setInterval(poll, 150)
    return () => {
      live = false
      clearInterval(timer)
      queueMicrotask(() => over.set(false))
    }
  })
  return (
    <View
      class="flex-1"
      testID="desktop-panel"
      onLayout={(e) => size.set(e.bounds.size)}
      style={{
        pointerEvents: locked() ? 'box-none' : 'auto',
        backgroundColor: controls() ? '#00000099' : '#00000000',
        borderRadius: 12,
        transitionProperty: 'background-color',
        transitionDuration: reduceMotion() ? 0 : 300,
        transitionTimingFunction: 'linear',
      }}
      onMouseEnter={() => {
        if (!locked()) hover.set(true)
      }}
      onMouseLeave={() => hover.set(false)}
    >
      {!locked() && <View class="absolute inset-0" desktop={{ windowDrag: true }} />}
      <View
        class="absolute overflow-hidden"
        testID="desktop-viewport"
        style={{
          pointerEvents: 'none',
          ...(prefs().vertical
            ? { left: 16, top: 18, right: 62, bottom: 18 }
            : { left: 24, top: 64, right: 24, bottom: 12 }),
        }}
      >
        <DesktopViewport width={size().width} height={size().height} />
      </View>
      {!locked() && <Toolbar bar={bar()} visible={controls()} menu={menu.set} />}
      {unlockable() && over() && (
        <View
          testID="strip-unlock"
          accessibilityLabel="解锁桌面歌词"
          role="button"
          class="absolute items-center justify-center cursor-pointer rounded-md"
          style={{
            pointerEvents: 'box-only',
            top: bar().unlock.top,
            left: bar().unlock.left,
            width: bar().unlock.size,
            height: bar().unlock.size,
            backgroundColor: '#00000073',
          }}
          onPress={unlock}
        >
          <Icon name="lock-open" size={20} color="#ffffff" />
        </View>
      )}
    </View>
  )
}

export function DesktopWindow() {
  return (
    <Window
      id="strip"
      open={agreementAccepted() && prefs().desktopEnabled}
      onOpenChange={(e) => changeFloating({ desktopEnabled: e.open })}
      level={prefs().top ? 'floating' : 'normal'}
      title="桌面歌词"
      defaultSize={{ width: 720, height: 200 }}
      minSize={{ width: 80, height: 80 }}
      frame="none"
      transparent
      shadow={false}
      focusable={false}
      activate={false}
      taskbar={false}
      restoreBounds
      movable={!prefs().locked}
      resizable={!prefs().locked}
      pointerEvents={!prefs().locked ? 'auto' : prefs().showUnlock ? 'box-none' : 'none'}
    >
      {LyricsStrip}
    </Window>
  )
}
