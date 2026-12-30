import { cleanup, signal, View, fontScale, type ViewRef } from 'nsh'
import {
  defaults,
  commands,
  recording,
  recordKey,
  bindings,
  bindingLabel,
  assign,
  changeKeys,
  resetKeys,
  notice,
  registrationErrors,
  type Column,
} from '../shortcuts'
import { Label, IconButton } from '../../ui/controls'
import { Soft } from '../ShellPopup'
import { floatingPalette as c } from '../../ui/theme'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { PopupSwitch } from '../PopupControls'

function Recorder(p: { row: number; column: Column; width: number }) {
  const id = 'shortcut-' + p.column + '-' + p.row
  const global = p.column === 'global'
  const disabled = () => global && !bindings().enabled
  const selected = () => recording()?.row === p.row && recording()?.column === p.column
  const value = () => bindings()[p.column][p.row]
  const showClear = () => !!value() && !disabled() && !selected()
  let ref!: ViewRef
  return (
    <View
      testID={id}
      ref={(v) => (ref = v)}
      role="button"
      focusable={!disabled()}
      accessibilityLabel={
        (global ? '全局快捷键 ' : '快捷键 ') + commands[p.row][0] + ' ' + bindingLabel(value())
      }
      hoverStyle={
        disabled() ? undefined : { borderColor: selected() ? c().accent : c().accent.slice(0, 7) + '80' }
      }
      accessibilityState={{ disabled: disabled() }}
      class="h-9 rounded-md flex-row items-center pl-2"
      style={{
        width: p.width,
        gap: 2,
        paddingRight: showClear() ? 4 : value() ? 24 : 8,
        backgroundColor: selected() ? c().accent.slice(0, 7) + '0d' : c().muted,
        borderWidth: 1,
        borderColor: selected()
          ? c().accent
          : global && registrationErrors().includes(p.row)
            ? '#e35151'
            : c().border,
        opacity: disabled() ? 0.5 : 1,
        cursor: disabled() ? 'default' : 'pointer',
      }}
      onPress={
        disabled()
          ? undefined
          : () => {
              notice.set('')
              ref.focus()
              recording.set({ row: p.row, column: p.column })
            }
      }
      onFocus={() => {
        if (!disabled()) recording.set({ row: p.row, column: p.column })
      }}
      onFocusOut={() => {
        if (selected()) recording.set(null)
      }}
      captureKeys={selected() ? 'all' : 'none'}
      onKeyDown={(e) => {
        if (selected()) {
          recordKey(e)
          if (!selected()) ref.blur()
        }
      }}
    >
      <Label
        center
        fill
        size={13}
        weight={500}
        spacing={0.325}
        color={selected() ? c().accent : value() ? c().text : c().secondary}
        text={
          selected()
            ? '按键盘输入快捷键'
            : value()
              ? bindingLabel(value())
              : disabled()
                ? '开启后可录制'
                : '点击录制'
        }
      />
      {showClear() && (
        <IconButton
          size={18}
          glyph={12}
          label={global ? '清除全局快捷键' : '清除快捷键'}
          id={id + '-clear'}
          icon="x"
          press={() => assign(p.row, p.column, '')}
        />
      )}
    </View>
  )
}
export function Shortcuts() {
  const width = signal(500),
    stack = () => width() < 488 * fontScale(),
    size = () => Math.min(140, (width() - 16 - 56) / 2)
  cleanup(() => {
    recording.set(null)
    notice.set('')
  })
  function switches(name: 'enabled' | 'prompt' | 'suppress', title: string, hint: string) {
    return (
      <PreferenceRow title={title} hint={hint}>
        <PopupSwitch
          id={'shortcut-' + name}
          label={title}
          checked={bindings()[name]}
          change={(v) => changeKeys({ [name]: v })}
        />
      </PreferenceRow>
    )
  }
  return (
    <View class="gap-5" onLayout={(e) => width.set(e.bounds.size.width)}>
      <View class="flex-row gap-4 items-center">
        {!stack() && <Label fill text="功能说明" color={c().secondary} size={12} weight={600} />}
        {['快捷键', '全局快捷键'].map((t) => (
          <View style={{ width: size() }}>
            <Label center weight={600} color={c().secondary} lines={0} size={12} text={t} />
          </View>
        ))}
        <View class="w-10" />
      </View>
      <Rule />
      <View class="gap-3">
        {commands.map(([title, hint], i) => (
          <>
            <View class="gap-4" classList={{ 'flex-row items-center': !stack() }}>
              <View class="gap-1" classList={{ 'flex-1': !stack() }}>
                <Label text={title} weight={600} lines={0} />
                <Label size={12} text={hint} color={c().secondary} lines={0} />
              </View>
              <View class="flex-row items-center gap-4">
                <Recorder row={i} column="local" width={size()} />
                <Recorder row={i} column="global" width={size()} />
                <View class="w-10 items-center">
                  {(defaults.local[i] !== bindings().local[i] ||
                    defaults.global[i] !== bindings().global[i]) && (
                    <View
                      class="h-9 w-11 justify-center rounded-md cursor-pointer"
                      style={{ backgroundColor: c().outline }}
                      testID={'reset-key-' + i}
                      role="button"
                      onPress={() => resetKeys(i)}
                    >
                      <Label center size={12} color={c().accent} text="重置" />
                    </View>
                  )}
                </View>
              </View>
            </View>
            {recording()?.row === i && !!notice() && <Label text={notice()} color="#e35151" lines={0} />}
          </>
        ))}
      </View>
      <Rule />
      {switches('enabled', '启用全局快捷键', '应用在后台也可响应快捷键')}
      <Rule />
      {!!registrationErrors().length && (
        <Label
          text={
            '无法注册全局快捷键 ' +
            registrationErrors()
              .map((i) => commands[i][0])
              .join('、')
          }
          lines={0}
          size={12}
          color="#e35151"
        />
      )}
      {switches('prompt', '快捷键冲突提示', '录制或注册快捷键发生冲突时弹出提示')}
      <Rule />
      {switches(
        'suppress',
        '屏蔽默认按键行为',
        '非输入状态下屏蔽方向键、Home/End、PageUp/PageDown 的默认操作；空格始终用于播放/暂停',
      )}
      <Rule />
      {!recording() && !!notice() && <Label text={notice()} color="#e35151" lines={0} />}
      <PreferenceRow title="恢复默认" hint="恢复所有快捷键为默认">
        <Soft label="恢复默认" press={() => resetKeys()} />
      </PreferenceRow>
    </View>
  )
}
