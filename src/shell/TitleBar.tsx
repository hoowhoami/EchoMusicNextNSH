import { Surfaces } from '../plugins/Surfaces'
import { SearchBox } from '../discovery/SearchBox'
import { move, sameKeys } from '../layout'
import { reorder } from '../ui/reorder'
import { windowBehavior } from './windowBehavior'
import { Window, windows, currentWindow } from 'nsh/desktop'
import { Mini } from './PlayerBar'
import { MoreHeading, ShellPopup, Soft } from './ShellPopup'
import type { Glyph } from '../icons'
import { platform, View, Scroll, signal, computed, type ViewRef } from 'nsh'
import { TitleBar as Caption } from 'nsh/base'
import { Label, Icon, IconButton } from '../ui/controls'
import { metrics as m, palette as c, floatingPalette as floating, mix } from '../ui/theme'
import {
  toolbar,
  titleDefaults,
  titleOrder,
  updateTitle,
  previous,
  forward,
  go,
  refresh,
  travel,
  toggle,
  popup,
} from '../state'
const apps: Record<string, [string, Glyph, string?]> = {
  recognize: ['听歌识曲', 'microphone'],
  tasks: ['任务中心', 'clipboard-list', 'tasks'],
  'new-song': ['新歌速递', 'vinyl', 'new'],
  'listen-together': ['一起听', 'headphones'],
  'discover-flow': ['概念免费听', 'gift', '3107'],
  'plugin-management': ['插件管理', 'puzzle', 'plugin-management'],
}
function launch(path: string) {
  go(path)
}
function menuRows(order: string[]) {
  const commit = (from: number, to: number) => updateTitle(move(order, from, to), toolbar())
  const drag = reorder(order.length, 41, commit)
  return (
    <View class="gap-[3px]">
      {drag.from() >= 0 && (
        <View
          testID="title-reorder-slot"
          class="absolute top-0.5 left-[3px] right-[3px] h-[34px] rounded-md"
          style={{
            pointerEvents: 'none',
            transform: [{ translateY: drag.slot }],
            borderWidth: 1,
            borderColor: floating().accent + '2e',
            backgroundColor: floating().accent + '0b',
          }}
        />
      )}
      {order.map((key, i) => {
        const [label, icon, path] = apps[key]
        const row = drag.rows[i]
        const hover = signal(false),
          focus = signal(false)
        const held = () => drag.from() === i
        const highlighted = () => !!path && drag.from() < 0 && (hover() || focus())
        const pinned = () => toolbar().includes(key)
        return (
          <View
            testID={'title-row-' + key}
            class="h-[38px] flex-row items-center gap-1"
            style={{
              transform: [{ translateY: row.offset }, { scale: row.scale }],
              zIndex: held() ? 1 : 0,
            }}
          >
            {held() && (
              <View
                testID="title-reorder-card"
                class="absolute inset-y-0 inset-x-1 rounded-md"
                style={{
                  pointerEvents: 'none',
                  boxShadow: floating().shadow,
                  borderWidth: 1,
                  borderColor: floating().accent + '3d',
                  backgroundColor: mix(floating().panel, floating().accent, 0.04),
                }}
              />
            )}
            <View
              testID={'title-app-' + key}
              class="flex-1 h-full flex-row items-center gap-2.5 px-2.5 rounded-md"
              role="button"
              focusable
              accessibilityLabel={label}
              accessibilityState={{ disabled: !path }}
              style={{
                backgroundColor: highlighted() ? floating().hover : 'transparent',
                transform: [{ translateX: held() ? 4 : 0 }],
                opacity: path ? 1 : 0.4,
              }}
              onFocusIn={() => focus.set(true)}
              onFocusOut={() => focus.set(false)}
              captureKeys={['alt+up', 'alt+down']}
              onMouseEnter={() => hover.set(true)}
              onMouseLeave={() => hover.set(false)}
              pan={{ y: row.offset }}
              panActivation={{ activeOffsetY: 5 }}
              onPanStart={(e) => drag.begin(i, e)}
              onPanEnd={(e) => drag.end(i, e)}
              onKeyDown={(e) => {
                if (e.modifiers.alt) {
                  if (e.key === 'ArrowUp' && i) commit(i, i - 1)
                  if (e.key === 'ArrowDown' && i < order.length - 1) commit(i, i + 1)
                }
              }}
              onPress={() => {
                if (path && drag.from() === -1) launch(path)
              }}
            >
              <Icon id={'title-icon-' + key} name={icon} size={20} color={floating().text} />
              <Label
                text={label}
                id={'title-label-' + key}
                fill
                weight={500}
                size={13}
                lines={2}
                color={highlighted() ? floating().accent : floating().text}
              />
            </View>
            <View style={{ opacity: held() ? 0 : 1, pointerEvents: drag.from() >= 0 ? 'none' : 'auto' }}>
              <IconButton
                id={'title-pin-' + key}
                size={32}
                glyph={18}
                pin
                selected={pinned()}
                color={pinned() ? floating().accent : floating().secondary}
                icon={pinned() ? 'pinned' : 'pin'}
                label={(pinned() ? '取消固定' : '固定') + label}
                hint={pinned() ? '取消固定，收进更多' : '固定到顶栏'}
                press={() =>
                  updateTitle(order, pinned() ? toolbar().filter((k) => k !== key) : [...toolbar(), key])
                }
              />
            </View>
          </View>
        )
      })}
    </View>
  )
}
function toolbarItems(order: string[]) {
  const drag = reorder(
    order.length,
    38,
    (from, to) => {
      const next = move(order, from, to)
      let index = 0
      updateTitle(
        titleOrder().map((k) => (order.includes(k) ? next[index++] : k)),
        toolbar(),
      )
    },
    undefined,
    'x',
  )
  return order.map((key, i) => {
    const row = drag.rows[i],
      [label, icon, path] = apps[key]
    return (
      <View
        testID={'action-' + key}
        pan={{ x: row.offset }}
        panActivation={{ activeOffsetX: 5 }}
        onPanStart={(e) => drag.begin(i, e)}
        onPanEnd={(e) => drag.end(i, e)}
        style={{
          transform: [{ translateX: row.offset }, { scale: row.scale }],
          zIndex: drag.from() === i ? 2 : 0,
        }}
      >
        <IconButton
          feedback="title"
          icon={icon}
          label={label}
          disabled={!path}
          color={drag.from() === i ? c().accent : undefined}
          press={() => path && launch(path)}
        />
      </View>
    )
  })
}
export function Fullscreen(p: { inverse?: boolean }) {
  const win = currentWindow()
  const full = () => win.state()?.mode === 'fullScreen'
  return (
    <>
      {platform.os !== 'macos' && windowBehavior().fullscreenButton && (
        <IconButton
          id="window-fullscreen"
          inverse={p.inverse}
          feedback="title"
          glyph={14}
          icon="arrows-maximize"
          label={full() ? '退出全屏' : '全屏'}
          press={() => win.setMode(full() ? 'normal' : 'fullScreen')}
        />
      )}
    </>
  )
}
export function TitleBar() {
  let menu!: ViewRef
  const width = signal(920)
  const pinned = computed(
    () =>
      toolbar().slice(
        0,
        Math.max(
          0,
          Math.floor(
            (width() - 526 - (platform.os !== 'macos' && windowBehavior().fullscreenButton ? 38 : 0)) / 38,
          ),
        ),
      ),
    {
      equals: sameKeys,
    },
  )
  return (
    <Caption style={{ height: m.title }}>
      <View
        class="flex-1 flex-row items-center gap-1 pl-4 pr-3"
        onLayout={(e) => width.set(e.bounds.size.width)}
      >
        <IconButton
          feedback="title"
          icon="chevron-left"
          label="后退"
          glyph={22}
          disabled={!previous()}
          press={() => travel(-1)}
        />
        <IconButton
          feedback="title"
          icon="chevron-right"
          label="前进"
          glyph={22}
          disabled={!forward()}
          press={() => travel(1)}
        />
        <IconButton feedback="title" icon="refresh" label="刷新" press={refresh} />
        <SearchBox />
        {toolbarItems(pinned())}
        <Surfaces slot="titlebar" />
        <View desktop={{ windowDrag: true }} class="flex-1 min-w-3" style={{ height: m.title }} />
        <IconButton
          feedback="title"
          icon="dots"
          label="更多"
          id="more"
          anchor={(v) => (menu = v)}
          press={() => toggle('more')}
        />
        <ShellPopup
          id="titlebar-more"
          open={popup() === 'more'}
          anchor={() => menu}
          width={280}
          below
          body={() => (
            <>
              <MoreHeading
                text="更多应用"
                after={
                  <Soft
                    id="restore-titlebar"
                    regular
                    label="恢复默认"
                    press={() => updateTitle(titleDefaults, titleDefaults.slice(0, 2))}
                  />
                }
              />
              <Scroll style={{ maxHeight: 359 }}>{menuRows(titleOrder())}</Scroll>
            </>
          )}
        />
        <View class="w-px h-5 mx-[1.5px]" style={{ backgroundColor: c().border }} />
        <IconButton feedback="title" icon="picture-in-picture" label="Mini 模式" press={toggleMini} />
        <Fullscreen />
      </View>
    </Caption>
  )
}

export function toggleMini() {
  const existing = windows().find((w) => w.id === 'mini')
  if (existing) return existing.close()
  Window.open(Mini, {
    id: 'mini',
    title: 'Mini',
    titleBar: { style: 'hidden' },
    level: 'floating',
    defaultSize: { width: 414, height: 110 },
    minSize: { width: 360, height: 104 },
  })
}
