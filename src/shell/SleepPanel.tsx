import { View, Scroll, windowSize, signal, untracked, cleanup } from 'nsh'
import { MinuteSpin, PopupSwitch } from './PopupControls'
import { Soft } from './ShellPopup'
import { Icon, Label } from '../ui/controls'
import { floatingPalette as c, dark, mix } from '../ui/theme'
import { deadline, finishTrack, timerMinutes, timerAction, waitingForEnd, sleepTimer } from '../music'
const lengths = [10, 20, 30, 60]
const choices = [
  ['pause', 'player-pause', '暂停播放', '保留当前歌曲与播放进度'],
  ['quit', 'logout', '退出应用', '停止音乐并退出应用'],
  ['shutdown', 'power', '关闭电脑', '停止音乐并关闭电脑'],
] as const
export function SleepPanel(p: { registerCancel: (cancel: (() => boolean) | undefined) => void }) {
  const minutes = signal(untracked(timerMinutes))
  const custom = signal(!lengths.includes(minutes()))
  const actionDraft = signal(untracked(timerAction))
  const selectedAction = () => (deadline() ? timerAction() : actionDraft())
  function choose(action: 'pause' | 'quit') {
    actionDraft.set(action)
    if (deadline()) timerAction.set(action)
  }
  function choice(selected: boolean) {
    return {
      borderWidth: 1,
      borderColor: selected ? mix(c().panel, c().accent, 0.65) : c().text + (dark() ? '52' : '42'),
      backgroundColor: selected ? c().accent + '17' : 'transparent',
    }
  }
  const now = signal(Date.now())
  const interval = setInterval(() => now.set(Date.now()), 1000)
  cleanup(() => clearInterval(interval))
  const label = () => (timerAction() === 'quit' ? '退出应用' : '暂停播放')
  const remaining = () => Math.max(0, Math.ceil((deadline() - now()) / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  const countdown = () => pad(Math.floor(remaining() / 60)) + ':' + pad(remaining() % 60)
  function endTime() {
    const d = new Date(deadline())
    return pad(d.getHours()) + ':' + pad(d.getMinutes())
  }
  function start(n: number) {
    now.set(Date.now())
    if (n) timerAction.set(selectedAction())
    sleepTimer(n)
  }
  function select(n: number) {
    minutes.set(n)
    if (deadline()) start(n)
  }
  const stacked = () => windowSize().width < 540
  return (
    <Scroll style={{ maxHeight: Math.min(610, windowSize().height - 145) }}>
      <View class="flex-row gap-3 items-center">
        <View
          testID="timer-moon"
          class="size-[42px] rounded-[10px] items-center justify-center"
          style={{ backgroundColor: c().accent + '1a' }}
        >
          <Icon name="moon" size={22} color={c().accent} />
        </View>
        <View class="gap-0.5">
          <Label text="定时关闭" size={15} weight={700} />
          <Label text="让音乐陪你入睡" size={11} color={c().secondary} />
        </View>
      </View>
      <View
        class="mt-[18px]"
        style={{ gap: stacked() ? 16 : 22, flexDirection: stacked() ? 'column' : 'row' }}
      >
        <View class="gap-3" style={{ flex: stacked() ? undefined : 227 }}>
          <View
            testID="timer-summary"
            class="h-[108px] rounded-md gap-1 items-center justify-center"
            style={{ backgroundColor: deadline() ? mix(c().panel, c().accent, 0.07) : c().muted }}
          >
            <Label
              text={
                deadline()
                  ? waitingForEnd()
                    ? '时间到了，晚安'
                    : '距离' + label() + '还有'
                  : '今晚，听多久？'
              }
              color={deadline() ? c().secondary : c().text}
              size={deadline() ? 11 : 13}
              weight={deadline() ? 400 : 600}
            />
            {!!deadline() && (
              <Label
                text={waitingForEnd() ? '等待本首结束' : countdown()}
                size={waitingForEnd() ? 21 : 36}
                color={c().accent}
                spacing={waitingForEnd() ? 0 : 1}
                weight={650}
              />
            )}
            <Label
              size={11}
              color={c().secondary}
              text={
                !deadline()
                  ? '选择时长与到时动作'
                  : waitingForEnd()
                    ? '本首结束后' + label()
                    : '预计 ' + endTime() + (finishTrack() ? ' 后，播完本首' : ' ') + label()
              }
            />
          </View>
          <View class="flex-row mt-1 gap-2">
            {lengths.map((n) => {
              const active = () => !custom() && minutes() === n
              return (
                <View
                  testID={'timer-duration-' + n}
                  class="flex-1 h-[60px] rounded-md justify-center items-center gap-0.5 cursor-pointer"
                  role="button"
                  accessibilityLabel={n + ' 分钟'}
                  focusable
                  accessibilityState={{ selected: active() }}
                  style={choice(active())}
                  hoverStyle={{ backgroundColor: active() ? c().accent + '17' : c().hover }}
                  onPress={() => {
                    custom.set(false)
                    select(n)
                  }}
                >
                  <Label
                    size={17}
                    weight={700}
                    text={String(n === 60 ? 1 : n)}
                    color={active() ? c().accent : c().text}
                  />
                  <Label size={10} text={n === 60 ? '小时' : '分钟'} color={c().secondary} />
                </View>
              )
            })}
          </View>
          <View
            testID="timer-custom"
            class="h-[38px] flex-row gap-[5px] px-[11px] items-center rounded-md cursor-pointer"
            role="button"
            accessibilityLabel="自定义时长"
            focusable
            accessibilityState={{ selected: custom() }}
            onPress={() => custom.set(true)}
            style={choice(custom())}
            hoverStyle={{ backgroundColor: custom() ? c().accent + '17' : c().hover }}
          >
            <Label text="自定义时长" size={12} color={custom() ? c().accent : c().text} fill />
            {custom() ? (
              <Icon id="custom-check" name="check" size={16} color={c().accent} />
            ) : (
              <Label text="1–180 分钟" color={c().secondary} size={11} />
            )}
          </View>
          {custom() && (
            <View class="flex-row gap-2.5 items-center">
              <MinuteSpin registerCancel={p.registerCancel} value={minutes()} change={select} />
              <Label text="分钟后执行" color={c().secondary} size={12} />
            </View>
          )}
        </View>
        {!stacked() && <View class="w-px" style={{ backgroundColor: c().text + (dark() ? '38' : '29') }} />}
        <View class="gap-2" style={{ flex: stacked() ? undefined : 284 }}>
          <Label text="到时动作" size={11} lineHeight={16} color={c().secondary} weight={600} />
          {choices.map(([action, icon, title, description]) => {
            const active = () => selectedAction() === action
            return (
              <View
                testID={'timer-action-' + action}
                class="flex-row gap-2.5 items-center h-[58px] px-[11px] rounded-md"
                role="button"
                accessibilityLabel={title}
                accessibilityState={{ disabled: action === 'shutdown', selected: active() }}
                focusable={action !== 'shutdown'}
                style={{
                  ...choice(active()),
                  opacity: action === 'shutdown' ? 0.4 : 1,
                  cursor: action === 'shutdown' ? 'default' : 'pointer',
                }}
                hoverStyle={{
                  backgroundColor: active()
                    ? c().accent + '17'
                    : action === 'shutdown'
                      ? 'transparent'
                      : c().hover,
                }}
                onPress={action === 'shutdown' ? undefined : () => choose(action)}
              >
                <Icon
                  id={'timer-icon-' + action}
                  name={icon}
                  size={18}
                  color={active() ? c().accent : c().text}
                />
                <View class="flex-1 gap-1">
                  <Label text={title} size={12} weight={600} color={active() ? c().accent : c().text} />
                  <Label text={description} color={c().secondary} size={10} />
                </View>
                {active() && <Icon id="timer-action-check" name="check" color={c().accent} size={16} />}
              </View>
            )
          })}
          <View class="h-px mt-1.5" style={{ backgroundColor: c().outline }} />
          <View class="flex-row items-center mt-1.5 mb-3.5 gap-2.5">
            <View class="min-w-[120px] gap-1">
              <Label text="播完整首歌再执行" size={12} lineHeight={17} weight={600} />
              <Label text="到时不打断正在播放的歌曲" color={c().secondary} size={10} lineHeight={14} />
            </View>
            <PopupSwitch
              id="timer-finish"
              label="播完整首歌再执行"
              checked={finishTrack()}
              change={finishTrack.set}
            />
          </View>
        </View>
      </View>
      <View
        class="mt-4 pt-3.5 flex-row gap-2 items-center"
        style={{ borderTopWidth: 1, borderColor: c().border }}
      >
        <Label
          text={deadline() ? '当前定时：' + label() : '设置好后，安心听歌'}
          fill
          size={11}
          color={c().secondary}
        />
        {!!deadline() && <Soft height={36} strong label="取消定时" press={() => start(0)} />}
        <Soft
          id="timer-start"
          height={36}
          strong
          selected
          label={deadline() ? '重新计时' : '开启定时'}
          press={() => start(minutes())}
        />
      </View>
    </Scroll>
  )
}
