import { scrollTheme } from './ScrollBar'
import {
  List,
  type ListRef,
  computed,
  effect,
  keymap,
  Overlay,
  reduceMotion,
  signal,
  View,
  type ViewRef,
} from 'nsh'
import { Field, Icon, Label, Scroller } from './controls'
import { fadePresence } from './Surface'
import { outsidePress } from './overlay'
import { palette as c } from './theme'
import type { Option } from './OptionPicker'

// A dropdown owns its own overlay so it can also live inside a dialog.
// Escape and outside presses dismiss only the topmost surface.
export function Select(p: {
  id: string
  popupId?: string
  title: string
  label?: string
  value: string
  choices: Option[]
  change: (value: string) => void
  disabled?: boolean
  plain?: boolean
  filterable?: boolean
  width?: number
  opened?: () => void
  message?: string
  retry?: () => void
}) {
  let anchor!: ViewRef
  const open = signal(false)
  const phase = fadePresence(open, 180, 120)
  const close = () => open.set(false)
  const outside = outsidePress(close)
  const focused = signal(-1)
  const query = signal('')
  const filtered = computed(() => {
    const word = query().trim().toLowerCase()
    return p.filterable && word
      ? p.choices.filter((item) => item.label.toLowerCase().includes(word))
      : p.choices
  })
  const selected = () => p.choices.findIndex((item) => item.id === p.value)
  const show = () => {
    if (p.disabled) return
    if (open()) return close()
    query.set('')
    anchor.focus()
    focused.set(Math.max(0, selected()))
    open.set(true)
    p.opened?.()
  }
  const choose = (i: number) => {
    const item = filtered()[i]
    if (p.disabled || !item || !open()) return
    close()
    if (item.id !== p.value) p.change(item.id)
  }
  let list: ListRef | undefined
  const refs: ViewRef[] = []
  effect(() => {
    if (!open()) return
    const move = (i: number) => {
      const n = filtered().length
      if (!n) return
      const index = (i + n) % n
      focused.set(index)
      if (p.filterable) list?.scrollToIndex({ index, viewPosition: 0.5, animated: !reduceMotion() })
      else refs[index]?.reveal({ animated: !reduceMotion() })
    }
    return keymap.bind(
      {
        up: () => move(focused() - 1),
        down: () => move(focused() + 1),
        home: () => move(0),
        end: () => move(filtered().length - 1),
        enter: () => choose(focused()),
      },
      { forFocus: true, when: 'notEditing' },
    )
  })
  function option(item: () => Option, i: () => number) {
    return (
      <View
        role="option"
        accessibilityState={{ selected: item().id === p.value }}
        ref={(v) => {
          if (!p.filterable) refs[i()] = v
        }}
        testID={p.id + '-' + item().id}
        class="h-9 flex-row items-center px-2 gap-1 cursor-pointer rounded-[6px]"
        onMouseEnter={() => focused.set(i())}
        onPress={() => choose(i())}
        style={{ backgroundColor: focused() === i() ? c().hover : 'transparent' }}
      >
        <Label text={item().label} fill color={item().id === p.value ? c().accent : c().text} />
        {item().id === p.value && <Icon name="check" color={c().accent} size={14} />}
      </View>
    )
  }
  return (
    <View>
      <View
        ref={(v) => (anchor = v)}
        role="combobox"
        focusable={!p.disabled}
        accessibilityLabel={p.title}
        accessibilityState={{ expanded: open(), disabled: p.disabled }}
        testID={p.id}
        class="h-9 px-3 flex-row items-center gap-2 cursor-pointer rounded-[6px]"
        style={{
          width: p.width ?? 108,
          opacity: p.disabled ? 0.4 : 1,
          backgroundColor: p.plain ? 'transparent' : c().muted,
        }}
        hoverStyle={p.disabled ? undefined : { backgroundColor: c().hover }}
        onPress={p.disabled ? undefined : show}
      >
        <Label
          fill
          size={13}
          weight={500}
          text={p.label ?? p.choices[selected()]?.label ?? p.title}
          color={open() ? c().accent : c().text}
        />
        <View
          style={{
            transform: [{ rotate: open() ? '180deg' : '0deg' }],
            transitionProperty: 'transform',
            transitionDuration: reduceMotion() ? 0 : 120,
          }}
        >
          <Icon name="chevron-down" color={c().secondary} size={20} />
        </View>
      </View>
      {phase.mounted() && (
        <Overlay
          anchor={anchor}
          placement="bottom"
          align="start"
          margin={12}
          offset={4}
          closing={!open()}
          onPressOutside={outside}
          onCancel={close}
          accessibilityElementsHidden={!open()}
          testID={open() ? (p.popupId ?? p.id + '-options') : undefined}
          onLayout={phase.ready}
          style={{
            width: Math.max(p.width ?? 108, p.message ? 184 : 108),
            height: Math.min(
              300,
              12 +
                filtered().length * 36 +
                (p.message ? 36 : 0) +
                (p.filterable ? (filtered().length ? 42 : 78) : 0),
            ),
            opacity: phase.opacity,
            pointerEvents: open() ? 'auto' : 'none',
            backgroundColor: c().panel,
            borderRadius: 10,
            boxShadow: '0 6px 24px rgba(0,0,0,.18)',
          }}
        >
          {p.filterable && (
            <View class="px-1.5 pt-1.5">
              <Field
                id={p.id + '-filter'}
                search
                height={36}
                placeholder="搜索"
                value={query()}
                change={(v) => {
                  list?.scrollToOffset({ offset: 0, animated: false })
                  query.set(v)
                  focused.set(0)
                }}
                submit={() => choose(focused())}
              />
            </View>
          )}
          {p.filterable && filtered().length ? (
            <List
              ref={(v) => (list = v)}
              testID={p.id + '-list'}
              class="flex-1"
              scrollbar={scrollTheme()}
              contentStyle={{ padding: 6 }}
              estimatedItemSize={36}
              each={filtered()}
            >
              {option}
            </List>
          ) : (
            <Scroller content={{ padding: 6 }}>
              {p.filterable && !filtered().length && (
                <View class="h-9 px-2 justify-center">
                  <Label text="未找到匹配项" size={12} color={c().secondary} />
                </View>
              )}
              {filtered().map((item, i) =>
                option(
                  () => item,
                  () => i,
                ),
              )}
              {!!p.message && (
                <View class="h-9 px-2 justify-center" onPress={p.retry}>
                  <Label text={p.message} size={12} color={c().secondary} />
                </View>
              )}
            </Scroller>
          )}
        </Overlay>
      )}
    </View>
  )
}
