import { type Signal, signal, View, windowSize } from 'nsh'
import { Button, Scroller } from './controls'
import { Dialog, Tabs } from './Surface'
import { popup, toggle, close } from '../state'

export type Option = { id: string; label: string }
type Selection =
  | { value: string; change: (v: string) => void; multiple?: false }
  | { multiple: true; value: string[]; change: (v: string[]) => void }
export function OptionPicker(
  p: Selection & {
    id: string
    title: string
    label: string
    choices: { heading?: string; items: Option[] }[]
    groupIndex?: Signal<number>
    dialogId?: string
    prefix?: string
    small?: boolean
    width?: number
  },
) {
  const id = () => p.dialogId ?? p.id + '-picker'
  const open = () => popup() === id()
  const selected = (key: string) => (p.multiple ? p.value.includes(key) : p.value === key)
  // Only pick the initial group on open. A second selection may be in a
  // different group, and updating the recommendations must not move the tab.
  const tab = p.groupIndex ?? signal(0)
  const show = () => {
    if (!open())
      tab.set(
        Math.max(
          0,
          p.choices.findIndex((g) => g.items.some((t) => selected(t.id))),
        ),
      )
    toggle(id())
  }
  const index = () => Math.max(0, Math.min(tab(), p.choices.length - 1))
  const choices = () => p.choices[index()]?.items ?? []
  const tabs = () => p.choices.length > 1
  const contentHeight = signal(50)
  const height = () =>
    Math.max(36, Math.min(320, contentHeight() + 14, windowSize().height - 240 - 104 - (tabs() ? 56 : 0)))
  function choose(key: string) {
    if (p.multiple) p.change(selected(key) ? p.value.filter((k) => k !== key) : [...p.value, key])
    else {
      close()
      p.change(key)
    }
  }
  return (
    <View class="shrink min-w-0">
      <Button
        id={p.id}
        small={p.small}
        label={p.label}
        expanded={open()}
        disabled={!p.choices.some((g) => g.items.length)}
        press={show}
      />
      <Dialog id={id()} open={open()} title={p.title} close={close} width={p.width ?? 500}>
        {tabs() && (
          <View class="mr-6 mb-1">
            <Tabs
              id={p.id + '-groups'}
              labels={p.choices.map((g) => g.heading ?? '')}
              selected={index()}
              choose={tab.set}
            />
          </View>
        )}
        <View style={{ height: height() }}>
          <Scroller id={p.id + '-choices'} content={{ paddingRight: 24, paddingBottom: 14 }}>
            <View
              class="flex-row flex-wrap gap-2.5"
              onLayout={(e) => contentHeight.set(e.bounds.size.height)}
            >
              {choices().map((option) => (
                <Button
                  id={(p.prefix ?? p.id + '-') + option.id}
                  label={option.label}
                  optionRole={p.multiple ? 'checkbox' : 'radio'}
                  selected={selected(option.id)}
                  press={() => choose(option.id)}
                />
              ))}
            </View>
          </Scroller>
        </View>
        {p.multiple && (
          <View class="mr-6 mt-2 flex-row justify-end">
            <Button id={p.id + '-done'} primary label="完成" press={close} />
          </View>
        )}
      </Dialog>
    </View>
  )
}
