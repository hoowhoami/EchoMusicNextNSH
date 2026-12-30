import { computed, effect, List, signal, View, windowSize, untracked } from 'nsh'
import { account } from '../music'
import { Frame } from '../account/AccountDialogs'
import { fadePresence } from '../ui/Surface'
import { Footer } from '../profile/Surface'
import { Check } from '../ui/Check'
import { roundedArea } from '../ui/hit'
import { Icon, Label } from '../ui/controls'
import { scrollTheme } from '../ui/ScrollBar'
import { PopupSwitch } from '../shell/PopupControls'
import { Soft } from '../shell/ShellPopup'
import { floatingPalette as c } from '../ui/theme'
import { addModel, adding, dismissAdd, prepared, type Section, type Target } from './add'

type Model = ReturnType<typeof addModel>
type Entry = { section: Section; target?: Target }
function Row(p: { entry: Entry; m: Model }) {
  const m = p.m,
    area = roundedArea(6),
    hover = signal(false),
    focus = signal(false)
  const header = () => (p.entry.section === 'queues' ? '播放队列' : '我的歌单')
  const folded = () => m.collapsed().includes(p.entry.section)
  const target = () => p.entry.target!
  const selected = () => m.selected().has(target().key)
  const disabled = () => adding() || (m.multiple() && m.failures())
  const trailing = () => {
    const result = m.results().get(target().key)
    return result && !result.failed?.length ? result.text : target().count + ' 首'
  }
  return (
    <>
      {!p.entry.target ? (
        <View
          role="button"
          focusable
          testID={'addToSection-' + p.entry.section}
          accessibilityLabel={(folded() ? '展开' : '收起') + header()}
          class="h-7 flex-row items-center gap-1.5 cursor-pointer"
          onMouseEnter={() => hover.set(true)}
          onMouseLeave={() => hover.set(false)}
          onFocusIn={() => focus.set(true)}
          onFocusOut={() => focus.set(false)}
          onPress={() => m.fold(p.entry.section)}
        >
          <Label
            size={11}
            weight={600}
            color={focus() ? c().accent : hover() ? c().text : c().secondary}
            text={header()}
          />
          <Icon
            size={10}
            name={folded() ? 'chevron-right' : 'chevron-down'}
            color={focus() ? c().accent : hover() ? c().text : c().secondary}
          />
        </View>
      ) : (
        <View
          {...area.events}
          role={m.multiple() ? 'checkbox' : 'button'}
          focusable={!disabled()}
          testID={'addToTarget-' + target().key}
          accessibilityLabel={target().title}
          accessibilityState={{ disabled: disabled(), checked: m.multiple() ? selected() : undefined }}
          focusVisibleStyle={{ borderColor: c().accent }}
          onPress={disabled() ? undefined : area.press(() => m.choose(target()))}
          class="flex-row h-10 items-center gap-1.5 rounded-[6px]"
          style={{
            paddingHorizontal: 11,
            cursor: disabled() ? 'default' : 'pointer',
            backgroundColor: c().text + '12',
            borderWidth: 1,
            borderStyle: target().queue ? 'dashed' : 'solid',
            borderColor: selected() || (!disabled() && area.hover()) ? c().accent : c().border + 'c2',
          }}
        >
          {m.multiple() && <Check checked={selected()} disabled={disabled()} />}
          {!!target().queue && <Icon name="list" size={16} color={c().text} />}
          <Label fill text={target().title} size={13} weight={600} color={c().text} />
          <Label text={trailing()} size={11} color={c().secondary} />
        </View>
      )}
    </>
  )
}
function Content(p: { phase: ReturnType<typeof fadePresence> }) {
  const job = untracked(prepared)!
  const m = addModel(job)
  const entries = computed(() => {
    const rows: Entry[] = []
    for (const section of ['queues', 'playlists'] as const) {
      const targets = m.targets().filter((t) => !!t.queue === (section === 'queues'))
      if (!targets.length) continue
      rows.push({ section })
      if (!m.collapsed().includes(section)) for (const target of targets) rows.push({ section, target })
    }
    return rows
  })
  const height = computed(() => {
    const content = entries().reduce((n, row) => n + (row.target ? 40 : 28) + 10, 0) - 10
    const limit = windowSize().height - 240 - 104 - 50 - (m.multiple() ? 36 : 0)
    return Math.max(0, Math.min(content, Math.max(80, limit)))
  })
  const count = () => m.selected().size
  const total = () => m.targets().length
  return (
    <Frame
      id="addToPlaylistDialog"
      width={420}
      title="添加到"
      notice={m.notice()}
      phase={p.phase}
      close={dismissAdd}
      actions={() => (
        <View class="flex-row items-center gap-2">
          <Label
            id="addToMultipleLabel"
            text="多选"
            color={c().secondary}
            size={12}
            weight={600}
            lineHeight={20}
          />
          <PopupSwitch
            compact
            id="addToMultipleSwitch"
            label="多选模式"
            checked={m.multiple()}
            disabled={m.locked()}
            change={m.setMultiple}
          />
        </View>
      )}
    >
      <View class="gap-2.5">
        <View class="flex-row gap-2.5 mr-6">
          <Soft
            id="addToPlayNext"
            height={40}
            fill
            strong
            before="player-skip-forward"
            glyphSize={16}
            label="下一首播放"
            hint="插到候播最前面，不打断当前播放"
            disabled={m.locked()}
            press={() => void m.enqueue(true)}
          />
          <Soft
            id="addToEnqueue"
            height={40}
            fill
            strong
            before="playlist-add"
            glyphSize={16}
            label="排队候播"
            hint="接在已有候播歌曲后面，不打断当前播放"
            disabled={m.locked()}
            press={() => void m.enqueue(false)}
          />
        </View>
        {!!entries().length && (
          <List
            testID="playlistAddTargets"
            each={entries()}
            estimatedItemSize={40}
            style={{ height: height() }}
            contentStyle={{ paddingRight: 24, gap: 10 }}
            scrollbar={scrollTheme()}
          >
            {(row) => <Row entry={row()} m={m} />}
          </List>
        )}
      </View>
      {m.multiple() && (
        <Footer>
          <Check
            id="addToSelectAll"
            label="全选"
            checked={!count() ? false : count() === total() ? true : 'mixed'}
            disabled={m.locked()}
            press={() => m.selectAll(count() !== total())}
          />
          <Label id="addToCount" fill text={count() + '/' + total()} size={11} color={c().secondary} />
          <Soft height={36} strong label="取消" disabled={adding()} press={dismissAdd} />
          <Soft
            id="addToSubmit"
            height={36}
            strong
            selected
            label={m.failures() ? '重试失败项' : '添加到 ' + count() + ' 个目标'}
            disabled={adding() || !count()}
            press={() => void m.submit()}
          />
        </Footer>
      )}
    </Frame>
  )
}
export function AddToDialog() {
  const phase = fadePresence(() => !!prepared(), 180, 140)
  effect(() => {
    const job = prepared()
    if (job && account() !== job.owner)
      queueMicrotask(() => {
        if (prepared() === job) dismissAdd()
      })
  })
  return <>{phase.mounted() && <Content phase={phase} />}</>
}
