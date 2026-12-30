import {
  Animated,
  createAnimatedValue,
  effect,
  cleanup,
  untracked,
  windowSize,
  computed,
  linkedSignal,
  signal,
  View,
  List,
  reduceMotion,
} from 'nsh'
import { FileDialog } from 'nsh/desktop'
import { Input } from 'nsh/base'
import { Music } from 'noxus-native'
import { account } from '../music'
import { save, read } from '../state'
import { Icon, Label, Field } from '../ui/controls'
import { Tabs } from '../ui/Surface'
import { Select } from '../ui/Select'
import { floatingPalette as c, mix } from '../ui/theme'
import { scrollTheme } from '../ui/Page'
import { Soft } from '../shell/ShellPopup'
import { PopupSwitch } from '../shell/PopupControls'
import { Body, Failure, Footer, Host, Note } from '../profile/Surface'
import { dismiss, modal, message, show } from './model'
import { progress, job, start, inputError, confirmName, stop, targets } from './importer'

const preference = 'playlistImportBackgroundMuted'
const confirmBackground = linkedSignal(() => {
  account()
  return false
})
async function leave() {
  const active = job()
  if (!active?.busy) {
    confirmBackground.set(false)
    dismiss()
    stop()
    inputError.set('')
    return
  }
  if (active.duplicate || confirmBackground()) return
  const muted = await read(preference, false)
  if (modal() !== 'import' || job()?.run !== active.run) return
  if (muted || !job()?.busy) dismiss()
  else confirmBackground.set(true)
}
function Draft() {
  const owner = account()
  const mode = signal(0),
    targetMode = signal(0),
    name = signal(''),
    link = signal(''),
    paths = signal<string[]>([]),
    target = signal('')
  const choices = signal<{ id: string; label: string }[]>([]),
    pending = signal(false),
    selecting = signal(false)
  let tick = 0
  cleanup(() => {
    tick++
  })
  async function choose(i: number) {
    mode.set(i)
    inputError.set('')
    const request = ++tick
    if (!i) return
    pending.set(true)
    try {
      const lists = await targets()
      if (tick !== request) return
      choices.set(lists.map((v) => ({ id: v.cloud_list_id, label: v.title })))
      if (!lists.some((v) => v.cloud_list_id === target())) target.set('')
    } catch (e) {
      if (tick === request && account() === owner) inputError.set(message(e))
    } finally {
      if (request === tick) pending.set(false)
    }
  }
  async function pick() {
    if (!owner || selecting()) return
    selecting.set(true)
    try {
      const files = await FileDialog.openFiles({
        title: '选择歌单截图',
        filters: [{ name: '歌单截图', extensions: ['jpg', 'jpeg', 'png'] }],
      })
      if (!files.length || account() !== owner) return
      const selected = files.slice(0, 9)
      await Music.playlistAction(owner.id, { action: 'inspect', paths: selected })
      if (account() !== owner) return
      paths.set(selected)
      inputError.set(files.length > 9 ? '一次最多选择 9 张截图' : '')
    } catch (e) {
      paths.set([])
      if (account() === owner) inputError.set(message(e))
    } finally {
      selecting.set(false)
    }
  }
  const disabled = () =>
    !!job() ||
    selecting() ||
    (!mode() ? !link().trim() : !paths().length || !(targetMode() ? name().trim() : target()))
  return (
    <>
      <Body id="playlistImportInput" limit={620}>
        <View class="flex-row gap-3">
          {['链接导入', '截图导入'].map((title, i) => {
            const hover = signal(false),
              active = () => mode() === i
            return (
              <View
                role="button"
                focusable
                accessibilityLabel={title}
                testID={'playlistImportMode-' + i}
                class="flex-1 flex-row items-center h-16 gap-3 px-4 rounded-[10px] cursor-pointer transition-colors duration-120"
                style={{
                  backgroundColor: active() || hover() ? c().accent + '17' : c().muted,
                  borderColor: active() ? mix(c().border, c().accent, 0.5) : c().border,
                  borderWidth: 1,
                }}
                onMouseEnter={() => hover.set(true)}
                onMouseLeave={() => hover.set(false)}
                onPress={() => void choose(i)}
              >
                <Icon
                  name={i ? 'playlist-add' : 'external-link'}
                  size={19}
                  color={active() ? c().accent : c().secondary}
                />
                <View class="gap-0.5 flex-1">
                  <Label text={title} size={13} weight={700} />
                  <Note text={i ? '上传截图，自动识别其中的歌曲' : '粘贴歌单链接，自动完成导入'} size={11} />
                </View>
              </View>
            )
          })}
        </View>
        {!mode() ? (
          <Input
            multiline
            testID="playlistImportLink"
            value={link()}
            onChange={(e) => link.set(e.value)}
            placeholder="粘贴外部平台的歌单链接"
            style={{
              height: 112,
              fontSize: 13,
              color: c().text,
              backgroundColor: c().muted,
              padding: 12,
              borderWidth: 1,
              borderColor: c().border,
              borderRadius: 6,
              outlineWidth: 0,
            }}
          />
        ) : (
          <View class="gap-3">
            <View
              testID="playlistImportImages"
              role="button"
              focusable
              accessibilityLabel="选择歌单截图"
              class="items-center justify-center gap-1.5 rounded-[10px] h-[126px] cursor-pointer transition-colors duration-120"
              style={{ backgroundColor: c().muted, borderWidth: 1, borderColor: c().border }}
              hoverStyle={{ backgroundColor: c().hover }}
              onPress={() => void pick()}
            >
              <Icon name="playlist-add" size={24} color={c().accent} />
              <Label
                weight={600}
                text={paths().length ? '已选择 ' + paths().length + ' 张截图' : '选择歌单截图'}
              />
              <Note size={12} text="JPEG / PNG，最多 9 张，单张不超过 10 MB" />
            </View>
            {!!paths().length && (
              <View class="flex-row flex-wrap gap-1.5">
                {paths().map((path) => (
                  <View class="px-2 py-1 rounded-md" style={{ maxWidth: 180, backgroundColor: c().muted }}>
                    <Label text={path.split(/[\\/]/).pop() || ''} size={11} />
                  </View>
                ))}
              </View>
            )}
            <View class="w-[210px]">
              <Tabs
                id="playlistImportTargetMode"
                labels={['选择歌单', '新建歌单']}
                selected={targetMode()}
                choose={targetMode.set}
              />
            </View>
            {targetMode() ? (
              <Field
                id="playlistImportTitle"
                height={40}
                value={name()}
                change={name.set}
                submit={name.set}
                placeholder="请输入新歌单名称"
              />
            ) : (
              <Select
                id="playlistImportTarget"
                filterable={choices().length > 8}
                width={Math.max(100, Math.min(632, windowSize().width - 80))}
                title={pending() ? '正在加载歌单…' : '选择要写入的歌单'}
                disabled={pending()}
                value={target()}
                choices={choices()}
                change={target.set}
                message={choices().length ? undefined : '暂无可选歌单'}
                retry={() => void choose(1)}
              />
            )}
            <Note text="识别结果会添加到所选歌单，或写入新建歌单。" size={12} />
          </View>
        )}
        <Failure text={inputError()} />
      </Body>
      <Footer>
        <Soft label="取消" height={36} disabled={!!job()} press={() => void leave()} />
        <Soft
          label="开始导入"
          height={36}
          strong
          selected
          id="playlistImportStart"
          disabled={disabled()}
          press={() =>
            void start(
              mode()
                ? { paths: paths(), target: targetMode() ? '' : target(), name: name() }
                : { link: link() },
            )
          }
        />
        {!!job() && <BackgroundButtons />}
      </Footer>
    </>
  )
}
function BackgroundButtons() {
  return (
    <>
      <Soft height={36} id="playlistImportStop" label={job()?.task ? '停止查看' : '停止导入'} press={stop} />
      <Soft height={36} selected id="playlistImportBackground" label="后台运行" press={dismiss} />
    </>
  )
}
function Wave(p: { index: number }) {
  const scale = createAnimatedValue(1)
  effect(() => {
    if (reduceMotion() || modal() !== 'import') {
      scale.set(1)
      return
    }
    const motion = { duration: 450, easing: [0.45, 0, 0.55, 1] as [number, number, number, number] }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(p.index * 120),
        Animated.timing(scale, { ...motion, toValue: 2 }),
        Animated.timing(scale, { ...motion, toValue: 7 / 9 }),
      ]),
      { resetBeforeIteration: false },
    )
    void loop.start()
    return () => loop.stop()
  })
  return (
    <View
      class="w-0.5 h-[9px] rounded-full"
      style={{ backgroundColor: c().accent, transform: [{ scaleY: scale }] }}
    />
  )
}
function Progress() {
  const track = signal(0)
  // Native recycled rows can receive one last update during the dismiss
  // animation after the task has been cleared.
  const initial = untracked(job)
  if (!initial) return null
  const value = () => job() ?? initial
  const stages = computed(() => {
    const v = value()
    if (v.error) return [['导入失败', v.error, '失败']]
    if (!v.task) return [[v.label, '请稍候', '解析中']]
    return [
      ['提交导入任务', '已提交', '完成'],
      [
        '读取歌单信息',
        v.total || !v.busy ? v.title + ' · ' + v.total + ' 首' : '正在读取歌单信息',
        v.total || !v.busy ? '完成' : '解析中',
      ],
      ['创建新歌单', v.target ? '歌单已创建' : '等待创建歌单', v.target || !v.busy ? '完成' : '等待'],
      [
        '添加歌曲',
        v.total ? '已导入 ' + v.imported + ' / ' + v.total : '等待歌曲信息',
        !v.busy ? '完成' : v.target || v.total ? '导入中' : '等待',
      ],
    ]
  })
  const details = computed(() => [
    ...stages(),
    ...value().rows.map((row) => [row.title, [row.artist, row.reason].filter(Boolean).join(' · '), '未匹配']),
  ])
  const active = computed(
    () => stages().find((row) => row[2] === '解析中' || row[2] === '导入中') ?? stages()[0],
  )
  const ratio = () => {
    const v = value(),
      n = Math.max(1, v.total, v.imported + v.missed)
    return !v.busy ? 1 : v.total ? Math.min(n - 1, v.imported) / n : v.task ? 0.25 : 0
  }
  return (
    <>
      <Body id="playlistImportProgress" limit={620} gap={12}>
        <Label
          size={12}
          weight={500}
          text={
            value().busy
              ? '正在导入 · ' + (value().total ? value().imported : 1) + ' / ' + (value().total || 4)
              : '已处理 ' + (value().total || (value().error ? 1 : 0)) + ' 首'
          }
        />
        <View
          onLayout={(e) => track.set(e.bounds.size.width)}
          class="rounded-full h-1.5 overflow-hidden"
          style={{ backgroundColor: c().muted }}
        >
          <View
            class="rounded-full h-full"
            style={{
              backgroundColor: !value().busy && !value().error ? '#10b981' : c().accent,
              transform: [{ translateX: track() * (ratio() - 1) }],
              transitionProperty: 'transform',
              transitionDuration: reduceMotion() ? 0 : 180,
            }}
          />
        </View>
        {value().busy && (
          <View
            class="h-[76px] px-4 flex-row items-center gap-3 rounded-[10px]"
            style={{
              // muted is translucent. Composite it on the dialog before tinting.
              backgroundColor: mix(mix(c().panel, c().muted, 13 / 255), c().accent, 0.08),
              borderColor: c().accent + '38',
              borderWidth: 1,
            }}
          >
            <View
              class="flex-row gap-0.5 w-8 h-8 rounded-full items-center justify-center"
              style={{ backgroundColor: c().accent + '29' }}
            >
              {[0, 1, 2, 3].map((index) => (
                <Wave index={index} />
              ))}
            </View>
            <View class="gap-0.5">
              <Note text="正在处理" size={10} />
              <Label text={active()[0]} size={13} weight={600} />
              <Note text={active()[1]} size={11} />
            </View>
          </View>
        )}
        <List
          testID="playlistImportMissed"
          each={details()}
          estimatedItemSize={58}
          class="rounded-[10px] overflow-hidden"
          scrollbar={scrollTheme()}
          style={{
            backgroundColor: c().muted,
            height: Math.max(
              92,
              Math.min(320, details().length * 58, windowSize().height - (value().busy ? 424 : 300)),
            ),
          }}
        >
          {(row, i) => <Stage data={row()} last={i() === details().length - 1} />}
        </List>
        {value().busy && (
          <Note
            size={12}
            text={
              value().task
                ? '停止查看不会取消当前任务，稍后仍可在歌单列表中查看导入结果。'
                : '停止导入后将不再继续上传或添加歌曲，已提交的内容会保留。'
            }
          />
        )}
      </Body>
      <Footer>
        {value().busy ? (
          <BackgroundButtons />
        ) : (
          <>
            <View
              class="flex-row gap-2 px-3 py-2 items-center rounded-[10px]"
              style={{ backgroundColor: value().imported ? '#10b9811a' : '#e451511a' }}
            >
              <Icon
                id="playlistImportSummaryIcon"
                name={value().imported ? 'check' : 'alert-triangle'}
                size={15}
              />
              <Label
                id="playlistImportSummary"
                size={12}
                text={
                  '成功 ' +
                  value().imported +
                  ' · 未匹配 ' +
                  value().missed +
                  ' · 失败 ' +
                  (value().error ? 1 : 0)
                }
              />
            </View>
            <View class="flex-1" />
            <Soft height={36} selected label="完成" id="playlistImportDone" press={() => void leave()} />
          </>
        )}
      </Footer>
    </>
  )
}
function Stage(p: { data: string[]; last: boolean }) {
  const color = () =>
    p.data[2] === '未匹配'
      ? '#f59e0b'
      : p.data[2] === '失败'
        ? '#e45151'
        : p.data[2] === '完成'
          ? '#10b981'
          : c().accent
  return (
    <View
      class="h-[58px] px-4 flex-row items-center gap-3"
      style={{ borderBottomWidth: p.last ? 0 : 1, borderColor: c().border }}
    >
      <View class="rounded-full w-1.5 h-1.5" style={{ backgroundColor: color() }} />
      <View class="flex-1 gap-0.5">
        <Label text={p.data[0]} weight={500} size={13} />
        <Label text={p.data[1]} color={c().secondary} size={11} />
      </View>
      <Label text={p.data[2]} color={c().secondary} size={11} />
    </View>
  )
}
function Background() {
  const muted = signal(false)
  function stay() {
    confirmBackground.set(false)
  }
  return (
    <>
      <View class="mr-6 gap-4">
        <Note text="关闭弹窗不会中断查询，你可以在标题栏任务中心查看进度。" size={14} />
        <View class="flex-row items-center gap-2">
          <PopupSwitch id="playlistMute" label="以后不再提醒" compact checked={muted()} change={muted.set} />
          <Label text="以后不再提醒" size={13} />
        </View>
      </View>
      <Footer>
        <Soft label="留在本页" press={stay} height={36} />
        <Soft
          id="playlistBackgroundConfirm"
          selected
          label="我知道了"
          height={36}
          press={() => {
            if (muted()) void save(preference, true)
            stay()
            dismiss()
          }}
        />
      </Footer>
    </>
  )
}
function Duplicate() {
  const name = signal(job()?.duplicate || '')
  return (
    <>
      <View class="mr-6 gap-4">
        <Note text="已有同名歌单。你可以修改名称，或保留原名称继续创建。" size={14} />
        <Field
          id="playlistDuplicateName"
          height={40}
          placeholder="请输入新歌单名称"
          value={name()}
          change={name.set}
          submit={confirmName}
        />
      </View>
      <Footer>
        <Soft label="取消" press={stop} height={36} />
        <Soft
          id="playlistDuplicateConfirm"
          selected
          height={36}
          label="确定"
          disabled={!name().trim()}
          press={() => confirmName(name())}
        />
      </Footer>
    </>
  )
}
export function ImportDialog() {
  const open = () => modal() === 'import'
  return (
    <>
      <Host
        id="playlistImportDialog"
        visible={open()}
        title="导入外部歌单"
        width={680}
        close={() => void leave()}
        actions={() => (
          <View class="flex-row gap-1.5 items-center">
            {['1 输入', '2 导入'].map((v, i) => (
              <>
                {i === 1 && <View class="w-3 h-px" style={{ backgroundColor: c().border }} />}
                <View
                  class="px-2 py-1 rounded-full"
                  style={{ backgroundColor: progress() === !!i ? c().selected : c().muted }}
                >
                  <Label
                    text={v}
                    size={11}
                    weight={600}
                    color={progress() === !!i ? c().accent : c().secondary}
                  />
                </View>
              </>
            ))}
          </View>
        )}
        body={() => <>{progress() ? <Progress /> : <Draft />}</>}
      />
      <Host
        id="playlistImportDuplicate"
        visible={open() && !!job()?.duplicate}
        title="歌单名称重复"
        width={420}
        close={stop}
        body={Duplicate}
      />
      <Host
        id="playlistImportReminder"
        visible={open() && !!job() && confirmBackground()}
        title="导入将在后台继续"
        width={420}
        close={() => confirmBackground.set(false)}
        body={Background}
      />
    </>
  )
}
export function ImportTask() {
  return (
    <View class="flex-row items-center gap-3 p-4 rounded-[10px]" style={{ backgroundColor: c().muted }}>
      <Icon name="playlist-add" size={20} />
      <View class="flex-1 gap-1">
        <Label text={job()?.title || '歌单导入'} weight={600} />
        <Note text={job()?.label || ''} />
      </View>
      <Soft id="playlistImportResume" label="查看进度" press={() => show('import')} />
    </View>
  )
}
