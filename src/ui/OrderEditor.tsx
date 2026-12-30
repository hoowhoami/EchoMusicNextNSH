import { Dialog } from './Surface'
import { scrollTheme } from './Page'
import { signal, View, Scroll, windowSize, type ViewRef, type JSX, type ViewStyle } from 'nsh'
import { editors, move, type Editor, type Entry } from '../layout'
import { popup, close, layout, setOrder, hiddenEntries, toggleHidden, setHidden, go } from '../state'
import { Button, Icon, IconButton, Label, Panel, Scroller } from './controls'
import { metrics as m, palette as c } from './theme'
import { reorder, type Viewport } from './reorder'
type Controller = ReturnType<typeof reorder>
function OrderRow(p: {
  drag?: Controller
  index?: number
  height?: number
  item: Entry
  hiddenKey?: string
  open?: () => void
  add: boolean
  locked: boolean
  action: () => void
  move: (delta: number) => void
}) {
  const index = p.index ?? 0,
    drag = p.drag,
    row = drag?.rows[index]
  const held = () => drag?.from() === index
  const translate = row?.offset.add(row.scroll)
  const height = p.height ?? 40
  return (
    <View
      class="flex-row items-center px-2.5 gap-2"
      style={{
        height,
        zIndex: held() ? 3 : 0,
        transform: row && translate ? [{ translateY: translate }, { scale: row.scale }] : undefined,
        backgroundColor: held() ? c().panel : c().muted,
        boxShadow: held() ? '0 3px 10px rgba(0,0,0,.16)' : undefined,
        outlineWidth: held() ? 1 : 0,
        outlineColor: c().accent + '44',
        borderRadius: m.control,
      }}
    >
      <View
        class="flex-1 flex-row items-center gap-2"
        style={{ height, cursor: held() ? 'grabbing' : p.open ? 'pointer' : p.add ? 'default' : 'grab' }}
        testID={'row-' + p.item.label}
        onPress={p.open}
        focusable={!p.add || !!p.open}
        pan={row ? { y: row.offset } : undefined}
        panActivation={row ? { activeOffsetY: 5 } : undefined}
        onPanStart={(e) => drag?.begin(index, e)}
        onPanEnd={(e) => drag?.end(index, e)}
        onKeyDown={(e) => {
          if (e.modifiers.alt && !p.add && drag?.from() === -1) {
            if (e.key === 'ArrowUp') p.move(-1)
            if (e.key === 'ArrowDown') p.move(1)
          }
        }}
      >
        <Icon name={p.item.icon} size={m.optionIcon} color={c().secondary} />
        <Label text={p.item.label} fill />
      </View>
      <IconButton
        icon={
          p.hiddenKey ? (hiddenEntries().includes(p.hiddenKey) ? 'eye-off' : 'eye') : p.add ? 'plus' : 'minus'
        }
        size={m.optionAction}
        glyph={16}
        label={
          (p.hiddenKey
            ? hiddenEntries().includes(p.hiddenKey)
              ? '显示'
              : '隐藏'
            : p.add
              ? '添加'
              : '移除') + p.item.label
        }
        id={(p.hiddenKey ? 'toggle-' : p.add ? 'add-' : 'remove-') + p.item.label}
        disabled={p.locked || (!!drag && drag.from() >= 0)}
        press={p.action}
      />
    </View>
  )
}

type EntryProps = { name: Editor; candidates?: boolean; viewport?: Viewport }
function Entries(p: EntryProps) {
  const config = editors[p.name],
    selected = layout[p.name]
  const keys = () => (p.candidates ? config.choices.filter((k) => !selected().includes(k)) : selected())
  // A fresh model snapshot owns a fresh gesture. Replacing it cancels
  // any landing still in flight, including when restoring defaults.
  function render(order: string[]) {
    const height = p.name === 'cards' ? m.option : 40
    const gap = p.name === 'cards' ? m.optionGap : 3
    const commit = (from: number, to: number) => {
      if (p.name === 'cards' && popup() !== 'cards') return
      setOrder(p.name, move(order, from, to))
    }
    const drag =
      p.candidates || order.length < 2 ? undefined : reorder(order.length, height + gap, commit, p.viewport)
    return (
      <View style={{ gap }}>
        {drag && drag.from() >= 0 && (
          <View
            class="absolute left-[3px] right-[3px] top-0.5 rounded-[6px]"
            testID={'slot-' + drag.target()}
            style={{
              height: height - 4,
              pointerEvents: 'none',
              transform: [{ translateY: drag.slot }],
              backgroundColor: c().accent + '0c',
              borderWidth: 1,
              borderColor: c().accent + '2e',
            }}
          />
        )}
        {order.map((key, i) => (
          <OrderRow
            item={config.catalog[key]}
            height={height}
            drag={drag}
            index={i}
            add={!!p.candidates}
            open={p.candidates && p.name === 'shortcuts' ? () => go(key) : undefined}
            hiddenKey={p.name === 'groups' ? key : undefined}
            locked={!p.candidates && p.name !== 'groups' && order.length === 1}
            action={() => {
              if (p.name === 'groups') toggleHidden(key)
              else setOrder(p.name, p.candidates ? [...selected(), key] : order.filter((k) => k !== key))
            }}
            move={(delta) => commit(i, i + delta)}
          />
        ))}
        {!order.length && <Label size={12} color={c().secondary} text="暂无可添加的入口。" />}
      </View>
    )
  }
  return <View>{render(keys())}</View>
}
function OrderScroll(p: { id?: string; content: ViewStyle; children: (viewport: Viewport) => JSX.Element }) {
  const viewport: Viewport = { offset: 0 }
  return (
    <Scroll
      scrollbar={scrollTheme()}
      testID={p.id}
      ref={(v) => (viewport.ref = v)}
      class="flex-1 min-h-0"
      contentStyle={p.content}
      onScroll={(e) => (viewport.offset = e.offset.y)}
    >
      {p.children(viewport)}
    </Scroll>
  )
}

function EntryColumns(p: { name: 'shortcuts' | 'library' }) {
  return (
    <View class="flex-1 min-h-0 flex-row gap-4">
      {[false, true].map((candidates) => (
        <View class="gap-2" style={{ flex: candidates ? 1.4 : 1 }}>
          <Label weight={600} text={candidates ? '可添加' : '已添加'} />
          <OrderScroll content={{ paddingRight: 6 }}>
            {(viewport) => <Entries viewport={viewport} name={p.name} candidates={candidates} />}
          </OrderScroll>
        </View>
      ))}
    </View>
  )
}

type OrderProps = { name: Editor; anchor: ViewRef; defaults?: { key: string; label: string }[] }
function SidebarEditor(p: OrderProps) {
  const global = p.name === 'groups'
  const editorWidth = () => {
    const beside = windowSize().width - m.sidebar - 24
    const preferred = global ? 620 : 640
    return beside >= 320 ? Math.min(preferred, beside) : preferred
  }
  const tab = signal<Editor | 'defaults'>(p.name)
  const tips = {
    groups: '拖动分组调整位置，点击眼睛图标切换显示。',
    library: '拖动已添加项调整顺序，点击加减号增减入口。',
    shortcuts: '点击候选直接打开，点 + 添加。已添加项可拖动排序，首项作为首页。',
    defaults: '控制默认歌单的显示，不改变云端歌单。',
    cards: '',
  }
  function reset() {
    const name = tab()
    if (name !== 'defaults') setOrder(name, editors[name].defaults)
    if (name === 'defaults' || name === 'groups')
      setHidden(hiddenEntries().filter((k) => k.startsWith('default-') !== (name === 'defaults')))
  }
  return (
    <Panel
      id="order-editor"
      anchor={p.anchor}
      close={close}
      placement="right"
      offset={global ? 13 : m.inset + 9 + 13}
      align={global ? 'end' : 'start'}
      title={global ? '侧栏布局' : '编辑' + editors[p.name].title}
      action={<Button small label="恢复默认" press={reset} />}
      width={editorWidth()}
      height={global ? 360 : p.name === 'shortcuts' ? 580 : 370}
    >
      {global && (
        <View class="flex-row gap-2">
          {(['groups', 'library', 'defaults'] as const).map((name) => (
            <Button
              id={'tab-' + name}
              label={name === 'defaults' ? '默认歌单' : editors[name].title}
              small
              selected={tab() === name}
              plain={tab() !== name}
              press={() => tab.set(name)}
            />
          ))}
        </View>
      )}
      <Label size={12} color={c().secondary} text={tips[tab()]} />
      {tab() === 'groups' && (
        <Scroller bleed={16}>
          <Entries name="groups" />
        </Scroller>
      )}
      {tab() === 'defaults' && (
        <Scroller bleed={16} content={{ gap: 6 }}>
          {p.defaults?.map((item) => (
            <OrderRow
              item={{ label: item.label, icon: 'playlist-add' }}
              hiddenKey={item.key}
              add
              locked={false}
              action={() => toggleHidden(item.key)}
              move={() => {}}
            />
          ))}
          {!p.defaults?.length && (
            <Label text="登录后可调整默认歌单的显示。" color={c().secondary} size={12} />
          )}
        </Scroller>
      )}
      {tab() === 'library' && <EntryColumns name="library" />}
      {tab() === 'shortcuts' && <EntryColumns name="shortcuts" />}
    </Panel>
  )
}
export function OrderEditor(p: OrderProps) {
  if (p.name !== 'cards') return <SidebarEditor {...p} />
  return (
    <Dialog
      open={popup() === 'cards'}
      id="order-editor"
      anchor={p.anchor}
      title="管理推荐"
      close={close}
      width={520}
    >
      <OrderScroll id="order-scroll" content={{ paddingRight: 24 }}>
        {(viewport) => (
          <View>
            <Label
              lineHeight={18}
              lines={2}
              text="拖动调整推荐顺序，首项显示在页面顶部。至少保留一项推荐。"
              size={12}
              color={c().secondary}
            />
            <View class="flex-row items-center my-4">
              <Label text="已选推荐" weight={600} size={17} fill />
              <Button label="恢复默认" small press={() => setOrder('cards', editors.cards.defaults)} />
            </View>
            <Entries name="cards" viewport={viewport} />
            {layout.cards().length < editors.cards.choices.length && (
              <View class="mt-4 gap-3.5">
                <Label text="更多推荐" lineHeight={24} weight={600} size={17} />
                <Entries name="cards" candidates />
              </View>
            )}
          </View>
        )}
      </OrderScroll>
    </Dialog>
  )
}
