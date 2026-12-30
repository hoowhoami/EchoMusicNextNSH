import { fontScale, signal, View, windowSize, computed } from 'nsh'
import { Slider } from 'nsh/base'
import { Icon, IconButton, Label } from '../ui/controls'
import { Tabs } from '../ui/Surface'
import { Select } from '../ui/Select'
import { Frame, type Phase } from '../account/AccountDialogs'
import { Blacklist } from './Blacklist'
import { Soft } from '../shell/ShellPopup'
import { floatingPalette as c } from '../ui/theme'
import { api, requestState, type Close } from './model'
import { Body, Footer, Host, Failure, Note, panelNotice } from './Surface'

const choices = (s: string) =>
  s.split(' ').map((token) => {
    const [id, label] = token.split('=')
    return { id, label }
  })
const modes = ['1', '0', '2']
const strength = choices(
  'L1=国语 L2=英语 L5=粤语 L4=韩语 L3=日语 L6=纯音乐 S9=DJ T1=翻唱 N2=现场 S28=AI_歌曲',
)
const languages = choices(
  '1=国语 2=粤语 4=英语 5=日语 6=韩语 19=闽南语 7=德语 8=法语 9=意大利语 11=葡萄牙语 13=俄语 20=藏语 21=泰语 22=越南语 18=小语种',
)
const styles = choices(
  '1=流行 2=摇滚 3=电子 10=民谣 6=嘻哈 14=R&B 21=国风 9=纯音乐 4=古典乐 7=爵士 5=舞曲 12=乡村 15=DJ 16=ACG 23=传统民歌',
)
const genders = choices('=不设置 1=女 2=男')
const ages = choices(
  '=不设置 6=10后 7=05后 1=00后 8=95后 2=90后 9=85后 3=80后 10=75后 4=70后 11=65后 12=60后 0=其它',
)
type Weights = Record<string, number>
type Data = {
  recommendation_mode?: string
  gender?: string
  age?: string
  recommendation?: Weights
  languages?: Weights
  styles?: Weights
}
type Raw = Pick<Data, 'recommendation_mode' | 'gender' | 'age'> &
  Record<'languages' | 'styles' | 'recommendation', { weights?: Weights }>
function diff(before: Data, after: Data) {
  const result: Record<string, string> = {}
  for (const key of ['gender', 'age', 'recommendation_mode'] as const) {
    const a = before[key],
      b = after[key]
    if (b != null && a !== b && !(key === 'recommendation_mode' && a === '' && b === '0')) result[key] = b
  }
  for (const key of ['languages', 'styles', 'recommendation'] as const) {
    const a = before[key],
      b = after[key]
    if (!a || !b || a === b) continue
    const def = key === 'recommendation' ? 50 : undefined
    if (Object.keys({ ...a, ...b }).some((k) => (a[k] ?? def) !== (b[k] ?? def)))
      result[key] = Object.keys(b).length ? JSON.stringify(b) : ''
  }
  return result
}
function defaults(data: Data) {
  const recommendation = data.recommendation && { ...data.recommendation }
  if (recommendation) for (const { id } of strength) recommendation[id] = 50
  return { ...data, recommendation_mode: '0', recommendation }
}
function Strength(p: {
  id: string
  label: string
  value: number
  set: (n: number) => void
  disabled: boolean
}) {
  const status = () =>
    p.value === 0 ? '已屏蔽' : p.value === 50 ? '默认强度' : p.value < 50 ? '减少推荐' : '加大推荐'
  return (
    <View
      class="h-12 flex-1 rounded-[10px] overflow-hidden"
      style={{
        backgroundColor: c().muted,
        borderWidth: 1,
        borderColor: c().border,
        opacity: p.disabled ? 0.5 : 1,
      }}
      hoverStyle={{ borderColor: c().text }}
    >
      <Slider
        testID={'preferenceStrength' + p.id}

        accessibilityLabel={p.label}
        value={p.value}
        min={0}
        max={100}
        step={1}
        disabled={p.disabled}
        class="flex-1 justify-center"
        style={{ height: 46 }}
        trackClass="flex-1 justify-center cursor-pointer"
        trackStyle={{ height: 46 }}
        indicatorStyle={{ height: 48 }}
        rangeStyle={{ backgroundColor: c().selected }}
        thumbStyle={{ width: 1, height: 46, opacity: 0 }}
        onChange={(e) => p.set(Math.round(Number(e.value)))}
      />
      <View class="absolute inset-0 flex-row items-center px-3.5 gap-2.5" style={{ pointerEvents: 'none' }}>
        <Label fill weight={800} text={p.label.replace('_', ' ')} />
        <Label
          size={11}
          color={p.value ? c().secondary : c().text}
          text={status() + (p.value === 50 ? '' : ' · ' + p.value)}
        />
      </View>
    </View>
  )
}
function grid<T>(items: T[], columns: number) {
  return Array.from({ length: Math.ceil(items.length / columns) }, (_, i) =>
    items.slice(i * columns, (i + 1) * columns),
  )
}
function Option(p: { id: string; label: string; selected: boolean; disabled: boolean; press: () => void }) {
  return (
    <View
      testID={p.id}
      role="checkbox"
      accessibilityLabel={p.label}
      accessibilityState={{ checked: p.selected, disabled: p.disabled }}
      focusable={!p.disabled}
      onPress={p.disabled ? undefined : p.press}
      class="flex-1 min-w-0 h-[34px] flex-row items-center px-2.5 gap-[5px] rounded-md"
      style={{
        cursor: p.disabled ? 'default' : 'pointer',
        opacity: p.disabled ? 0.55 : 1,
        backgroundColor: p.selected ? c().selected : c().muted,
        borderWidth: 1,
        borderColor: p.selected ? c().accent + '80' : c().border,
      }}
      hoverStyle={p.disabled || p.selected ? {} : { backgroundColor: c().hover }}
      focusStyle={{ borderColor: c().accent }}
    >
      <Label fill size={12} weight={500} text={p.label} color={p.selected ? c().accent : c().text} />
      <View class="shrink-0" style={{ opacity: p.selected ? 1 : 0 }}>
        <Icon name="check" size={13} color={c().accent} />
      </View>
    </View>
  )
}
function choicesFor(options: typeof ages, current?: string) {
  if (current == null) return [{ id: '-1', label: '未提供' }, ...options]
  return options.some((o) => o.id === current)
    ? options
    : [...options, { id: current, label: '当前设置（其他版本）' }]
}
export function Preferences(p: Close & { phase: Phase }) {
  const notice = panelNotice(),
    state = requestState(),
    saving = signal(false),
    discard = signal(false),
    base = signal<Data | null>(null),
    draft = signal<Data>({}),
    more = signal(false),
    tab = signal(0),
    blacklist = signal(false)
  const changes = computed(() => diff(base() || {}, draft())),
    dirty = () => !!Object.keys(changes()).length
  const width = () => Math.min(640, windowSize().width * 0.92)
  const narrow = computed(() => width() <= 520)
  const optionColumns = () => {
    // Keep room for four characters and the checkmark in each of five columns.
    const available = width() - 2 * (24 + 19) - 4 * 8
    return width() <= 400 ? 2 : narrow() || available < 5 * (40 + 48 * fontScale()) ? 3 : 5
  }
  const dismiss = () => {
    if (!saving()) dirty() ? discard.set(true) : p.close()
  }
  const card = () => ({ backgroundColor: c().muted, borderWidth: 1, borderColor: c().border })
  const mode = () =>
    modes.indexOf(draft().recommendation_mode === '' ? '0' : (draft().recommendation_mode ?? ''))
  function edit(v: Data) {
    if (state.busy()) return
    draft.update((old) => ({ ...old, ...v }))
    state.error.set('')
  }
  const refresh = () =>
    state.run(
      () => api<Raw>('preferences'),
      (v) => {
        const data = {
          ...v,
          languages: v.languages?.weights,
          styles: v.styles?.weights,
          recommendation: v.recommendation?.weights,
        }
        base.set(data)
        draft.set(data)
      },
    )

  void refresh()
  async function save() {
    if (state.busy() || !dirty()) return
    const w = draft().recommendation
    if (w && changes().recommendation) {
      if (strength.slice(0, 6).every((s) => w[s.id] === 0))
        return state.error.set('语种不能全部屏蔽，请至少保留一种。')
      if (w.S9 > 50 && w.T1 === 0)
        return state.error.set('加大 DJ 推荐强度时，请保留翻唱推荐，许多 DJ 歌曲属于翻唱。')
    }
    const submitted = draft()
    saving.set(true)
    try {
      await state.run(
        () => api<{ updated: boolean }>('savePreferences', changes()),
        (v) => {
          if (!v.updated) return state.error.set('保存失败，已保留你的选择，请重试')
          base.set(submitted)
          notice.show('听歌偏好已保存')
        },
      )
    } finally {
      saving.set(false)
    }
  }
  const key = () => (tab() === 0 ? 'languages' : 'styles')
  const options = () => (tab() === 0 ? languages : styles)
  const chosen = (id: string) => (draft()[key()]?.[id] ?? 0) > 50
  function toggle(id: string) {
    const w = { ...draft()[key()] }
    if (chosen(id)) delete w[id]
    else w[id] = 100
    edit({ [key()]: w })
  }
  function hint() {
    const w = draft()[key()]
    if (!w) return '这组偏好暂时无法解析，已保留原值。其他偏好仍可编辑。'
    const n = options().filter((item) => chosen(item.id)).length,
      other = Object.keys(w).filter((id) => !options().some((s) => s.id === id)).length
    return '已选择 ' + n + ' 项' + (other ? '，另保留 ' + other + ' 个其他版本标签' : '')
  }
  return (
    <>
      <Frame
        phase={p.phase}
        id="listeningPreferencesDialog"
        title="听歌偏好设置"
        width={width()}
        close={dismiss}
        locked={saving()}
        actions={() => (
          <IconButton
            id="preferencesRefresh"
            label="刷新听歌偏好"
            icon="refresh"
            size={32}
            glyph={14}
            loading={state.busy() && !saving()}
            disabled={!base() || dirty() || state.busy()}
            press={refresh}
          />
        )}
      >
        {!!state.error() && (
          <View class="mr-6">
            <Failure text={state.error()} retry={!base() && !state.busy() ? refresh : undefined} />
          </View>
        )}
        <Body
          id="listeningPreferencesScroll"
          limit={860}
          margin={100}
          reserve={state.error() ? 70 : 30}
          gap={12}
        >
          <View class="p-[18px] rounded-[10px] gap-3" style={card()}>
            <View class="flex-row gap-2 items-center">
              <Label fill text="推荐偏好" weight={800} />
              <Soft
                id="preferencesBlacklist"
                disabled={saving()}
                label="黑名单"
                before="shield"
                height={36}
                press={() => blacklist.set(true)}
              />
            </View>
            {base() ? (
              <>
                <Tabs
                  id="preferenceMode"
                  disabled={state.busy()}
                  labels={['熟悉模式', '默认模式', '尝鲜模式']}
                  selected={mode()}
                  choose={(i) => edit({ recommendation_mode: modes[i] })}
                />
                <Label
                  center
                  size={12}
                  color={c().secondary}
                  text={
                    ['多听熟悉的音乐', '在熟悉与新鲜之间平衡', '发现更多新鲜音乐'][mode()] ||
                    '当前为其他版本的推荐模式，可选择新的模式。'
                  }
                />
              </>
            ) : (
              <Note text={state.busy() ? '正在读取你的听歌偏好' : '尚未读取听歌偏好'} />
            )}
          </View>
          {!!base() && (
            <>
              <View class="p-[18px] rounded-[10px] gap-2.5" style={card()}>
                <Label weight={800} text="语种与内容偏好" />
                <Note size={12} text="拖动调整推荐强度，居中为默认，最左侧为屏蔽。" />
                {grid(strength, narrow() ? 1 : 2).map((row) => (
                  <View class="flex-row gap-2.5">
                    {row.map((s) => (
                      <Strength
                        id={s.id}
                        label={s.label}
                        value={draft().recommendation?.[s.id] ?? 50}
                        set={(v) => edit({ recommendation: { ...draft().recommendation, [s.id]: v } })}
                        disabled={!draft().recommendation || state.busy()}
                      />
                    ))}
                  </View>
                ))}
                {!draft().recommendation && (
                  <Note text="这组偏好暂时无法解析，已保留原值。其他偏好仍可编辑。" />
                )}
              </View>
              <View class="p-[18px] rounded-[10px] gap-3" style={card()}>
                <View
                  role="button"
                  testID="morePreferences"
                  class="flex-row h-7 items-center gap-3 cursor-pointer"
                  onPress={saving() ? undefined : () => more.set(!more())}
                >
                  <Label weight={800} fill text="更多偏好" />
                  <Note size={12} text="细化你的音乐口味" />
                  <Icon name={more() ? 'chevron-up' : 'chevron-down'} size={16} />
                </View>
                {more() && (
                  <>
                    <Tabs
                      id="moreTabs"
                      disabled={saving()}
                      labels={['语言', '风格', '关于你']}
                      selected={tab()}
                      choose={(v) => tab.set(v)}
                    />
                    {tab() < 2 ? (
                      <>
                        <Note text={(tab() ? '喜欢的风格' : '喜欢的语言') + ' · ' + hint()} />
                        {grid(options(), optionColumns()).map((row) => (
                          <View class="flex-row gap-2">
                            {row.map((s) => (
                              <Option
                                selected={chosen(s.id)}
                                id={'listeningPreferenceOption-' + s.id}
                                label={s.label}
                                disabled={!draft()[key()] || state.busy()}
                                press={() => toggle(s.id)}
                              />
                            ))}
                          </View>
                        ))}
                      </>
                    ) : (
                      (['gender', 'age'] as const).map((k, i) => (
                        <View class="flex-row items-center">
                          <Label fill text={i ? '年龄段' : '性别'} />
                          <Select
                            id={'pref-' + k}
                            title={i ? '年龄段' : '性别'}
                            disabled={state.busy()}
                            choices={choicesFor(i ? ages : genders, base()?.[k])}
                            value={draft()[k] ?? '-1'}
                            width={160}
                            change={(v) => edit({ [k]: v === '-1' ? undefined : v })}
                          />
                        </View>
                      ))
                    )}
                  </>
                )}
              </View>
            </>
          )}
        </Body>
        <View class="mr-6 mt-2 flex-row gap-3">
          <Soft
            fill
            height={36}
            label="恢复默认"
            disabled={!base() || state.busy() || !Object.keys(diff(draft(), defaults(draft()))).length}
            press={() => edit(defaults(draft()))}
          />
          <Soft
            fill
            selected
            height={36}
            id="preferencesSave"
            disabled={!dirty() || state.busy()}
            label={saving() ? '正在保存…' : '保存偏好'}
            press={save}
          />
        </View>
        <View class="mr-6">
          <Label
            center
            lines={0}
            size={10}
            color={c().secondary}
            text="恢复默认仅重置推荐模式与强度，点击保存后生效。"
          />
        </View>
        {notice.render()}
      </Frame>
      <Host
        visible={blacklist()}
        id="contentBlacklistDialog"
        title="黑名单管理"
        width={500}
        close={() => blacklist.set(false)}
        body={() => <Blacklist />}
      />
      <Host
        visible={discard()}
        id="listeningDiscardConfirm"
        title="放弃未保存的偏好？"
        width={420}
        close={() => discard.set(false)}
        body={() => (
          <>
            <View class="mr-6">
              <Note text="你的选择还没有保存，关闭后将丢弃本次修改。" />
            </View>
            <Footer>
              <Soft label="继续编辑" press={() => discard.set(false)} />
              <Soft
                tone="danger"
                label="放弃修改"
                press={() => {
                  discard.set(false)
                  p.close()
                }}
              />
            </Footer>
          </>
        )}
      />
    </>
  )
}
