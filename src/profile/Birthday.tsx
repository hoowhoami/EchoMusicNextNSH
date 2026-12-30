import { effect, keymap, Overlay, signal, View, type ViewRef, type InputRef } from 'nsh'
import { Input } from 'nsh/base'
import { outsidePress } from '../ui/overlay'
import { IconButton, Label } from '../ui/controls'
import { floatingPalette as c } from '../ui/theme'
import { localDate } from './model'

const pad = (s: string) => s.padStart(2, '0')
export function Birthday(p: { value: string; disabled: boolean; change: (value: string) => void }) {
  const now = new Date(),
    today = localDate(now)
  const parts = signal((p.value || today).split('-')),
    open = signal(false),
    editing = signal(false)
  const focus = signal(now)
  let anchor!: ViewRef
  const inputs: InputRef[] = []
  function setPart(i: number, value: string) {
    const values = [...parts()]
    values[i] = value.replace(/\D/g, '')
    parts.set(values)
    const [y, m, d] = values
    p.change(y + '-' + pad(m) + '-' + pad(d))
  }
  function select(value: string) {
    parts.set((value || today).split('-'))
    p.change(value)
    editing.set(false)
    open.set(false)
  }
  const valid = (d: Date) => d.getFullYear() >= 1900 && localDate(d) <= today
  function toggle() {
    if (p.disabled) return
    const date = new Date(p.value + 'T12:00:00')
    focus.set(valid(date) ? date : now)
    anchor.focus()
    open.set(!open())
  }
  const close = () => open.set(false)
  const outside = outsidePress(close)
  function cell(index: number) {
    const d = focus(),
      first = new Date(d.getFullYear(), d.getMonth(), 1, 12)
    return new Date(d.getFullYear(), d.getMonth(), 1 - first.getDay() + index, 12)
  }
  function step(n: number) {
    const date = new Date(focus())
    date.setDate(date.getDate() + n)
    if (valid(date)) focus.set(date)
  }
  function move(months: number) {
    const d = focus()
    const end = new Date(d.getFullYear(), d.getMonth() + months + 1, 0, 12)
    end.setDate(Math.min(d.getDate(), end.getDate()))
    focus.set(end > now ? now : end)
  }
  function arrow(n: number) {
    return (
      <IconButton
        size={28}
        glyph={14}
        icon={
          n === -12 ? 'chevrons-left' : n === 12 ? 'chevrons-right' : n < 0 ? 'chevron-left' : 'chevron-right'
        }
        label={n === -12 ? '上一年' : n === 12 ? '下一年' : n < 0 ? '上个月' : '下个月'}
        disabled={!valid(new Date(focus().getFullYear(), focus().getMonth() + n, 1))}
        press={() => move(n)}
      />
    )
  }
  effect(() => {
    if (!open()) return
    if (p.disabled) {
      close()
      return
    }
    return keymap.bind(
      {
        left: () => step(-1),
        right: () => step(1),
        up: () => step(-7),
        down: () => step(7),
        enter: () => select(localDate(focus())),
      },
      { forFocus: true, when: 'notEditing' },
    )
  })
  return (
    <View
      class="h-9 flex-row items-center pl-2 pr-1 rounded-md"
      style={{ backgroundColor: c().muted }}
      ref={(v) => (anchor = v)}
      focusable={!p.disabled}
      testID="profileEditBirthday"
      accessibilityLabel="生日"
    >
      <View class="flex-1 min-w-0" onFocusIn={() => editing.set(true)} onFocusOut={() => editing.set(false)}>
        {!editing() && !p.value && (
          <View class="absolute inset-0 justify-center" style={{ pointerEvents: 'none' }}>
            <Label text="请选择生日" color={c().secondary} />
          </View>
        )}
        <View class="flex-row items-center" style={{ opacity: p.value || editing() ? 1 : 0 }}>
          {['年', '月', '日'].map((name, i) => (
            <>
              {i > 0 && <Label text="/" color={c().secondary} />}
              <Input
                ref={(v) => (inputs[i] = v)}
                readonly={p.disabled}
                keyboardType="number-pad"
                selectTextOnFocus
                maxLength={i ? 2 : 4}
                testID={['dateYear', 'dateMonth', 'dateDay'][i]}
                accessibilityLabel={'生日' + name}
                value={parts()[i]}
                onChange={(e) => setPart(i, e.value)}
                onSubmit={() => (i < 2 ? inputs[i + 1]?.focus() : anchor.focus())}
                onBlur={() => {
                  if (i && parts()[i].length === 1) setPart(i, pad(parts()[i]))
                }}
                style={{
                  width: i ? 26 : 44,
                  height: 28,
                  flexShrink: 0,
                  textAlign: 'center',
                  padding: 0,
                  backgroundColor: 'transparent',
                  color: c().text,
                  fontSize: 13,
                  fontWeight: 600,
                  outlineWidth: 0,
                }}
              />
            </>
          ))}
        </View>
      </View>
      {!!p.value && (
        <IconButton
          id="dateClear"
          icon="x"
          glyph={13}
          size={28}
          label="清除日期"
          disabled={p.disabled}
          press={() => select('')}
        />
      )}
      <IconButton
        id="dateCalendar"
        label="打开日期选择器"
        icon="calendar"
        size={28}
        glyph={15}
        disabled={p.disabled}
        press={toggle}
      />
      {open() && (
        <Overlay
          testID="datePickerCalendar"
          anchor={anchor}
          placement="bottom"
          align="end"
          offset={4}
          margin={8}
          onPressOutside={outside}
          onCancel={close}
          style={{
            width: 290,
            padding: 10,
            borderRadius: 10,
            backgroundColor: c().panel,
            boxShadow: c().shadow,
          }}
        >
          <View class="flex-row items-center">
            {arrow(-12)}
            {arrow(-1)}
            <Label
              fill
              center
              weight={600}
              text={focus().getFullYear() + '年 ' + (focus().getMonth() + 1) + '月'}
            />
            {arrow(1)}
            {arrow(12)}
          </View>
          <View class="flex-row h-6 items-center">
            {Array.from('日一二三四五六', (day) => (
              <Label center fill size={11} color={c().secondary} text={day} />
            ))}
          </View>
          {Array.from({ length: 6 }, (_, r) => (
            <View class="flex-row">
              {Array.from({ length: 7 }, (_, i) => {
                const date = () => cell(r * 7 + i),
                  iso = () => localDate(date())
                return (
                  <View
                    role="button"
                    testID={'date-' + iso()}
                    accessibilityLabel={iso()}
                    accessibilityState={{ disabled: !valid(date()), selected: iso() === p.value }}
                    class="flex-1 h-7 rounded-md justify-center items-center"
                    style={{
                      opacity: valid(date()) ? 1 : 0.35,
                      backgroundColor: iso() === localDate(focus()) ? c().selected : 'transparent',
                    }}
                    hoverStyle={valid(date()) ? { backgroundColor: c().hover } : {}}
                    onPress={() => {
                      if (valid(date())) select(iso())
                    }}
                  >
                    <Label
                      text={String(date().getDate())}
                      size={12}
                      weight={iso() === today ? 700 : 400}
                      color={
                        iso() === today || iso() === p.value
                          ? c().accent
                          : date().getMonth() === focus().getMonth()
                            ? c().text
                            : c().secondary
                      }
                    />
                  </View>
                )
              })}
            </View>
          ))}
        </Overlay>
      )}
    </View>
  )
}
