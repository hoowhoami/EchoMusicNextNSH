import { cleanup, signal, View } from 'nsh'
import { Input } from 'nsh/base'
import { Application } from 'nsh/desktop'
import { AppData } from 'noxus-native'
import { configureLogs, logPrefs, levels, incidents, exportReport, type Incident } from '../diagnostics'
import { Label } from '../../ui/controls'
import { Select } from '../../ui/Select'
import { floatingPalette as c } from '../../ui/theme'
import { Body, Host, Footer, Note, Failure } from '../../profile/Surface'
import { requestState } from '../../profile/model'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { PopupSwitch } from '../PopupControls'
import { Soft } from '../ShellPopup'
export function Logs() {
  const state = requestState(),
    show = signal(false),
    exporting = signal(false),
    details = signal(false),
    currentOnly = signal(false),
    selected = signal<Incident | null>(null),
    text = signal(''),
    logs = signal(true),
    notice = signal(''),
    now = signal(Date.now())
  const remaining = () => Math.max(0, Math.ceil((logPrefs().until - now()) / 60000))
  const timer = setInterval(() => now.set(Date.now()), 10000)
  cleanup(() => clearInterval(timer))
  function open(v: Incident | null) {
    state.error.set('')
    currentOnly.set(false)
    details.set(false)
    selected.set(v)
    text.set('')
    logs.set(true)
    exporting.set(true)
  }
  function close() {
    if (!state.busy()) {
      exporting.set(false)
      state.error.set('')
    }
  }
  function save() {
    void state.run(
      () => exportReport(currentOnly() ? null : selected(), text(), logs()),
      (done) => {
        if (done) {
          close()
          show.set(false)
          notice.set('已保存诊断包')
        }
      },
    )
  }
  const temporary = (active: boolean) => {
    now.set(Date.now())
    return configureLogs({ until: active ? Date.now() + 600000 : 0 })
  }
  return (
    <>
      <PreferenceRow title="日志级别" hint="标准模式只记录关键运行信息、警告和错误">
        <Select
          width={180}
          id="log-level"
          title="日志级别"
          choices={levels.map((label, i) => ({ label, id: String(i) }))}
          value={String(logPrefs().level)}
          change={(v) => configureLogs({ level: Number(v) })}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="API 响应体日志" hint="仅记录脱敏后的响应结构、数据类型和列表长度">
        <PopupSwitch
          id="response-log"
          label="API 响应体日志"
          checked={logPrefs().body}
          change={(body) => configureLogs({ body })}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="临时诊断日志" hint={remaining() ? '剩余约 ' + remaining() + ' 分钟' : '未启用'}>
        <Soft
          id="diagnostic-toggle"
          label={remaining() ? '关闭' : '10 分钟'}
          press={() => temporary(!remaining())}
        />
        <Soft
          label="诊断并重启"
          press={async () => {
            await temporary(true)
            Application.restart()
          }}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="运行日志" hint="打开本地运行日志目录">
        <Soft
          label="打开目录"
          press={() =>
            state.run(
              () => AppData.revealLogs(),
              () => {},
            )
          }
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="故障诊断" hint={notice() || '导出最近一次故障的日志和上下文'}>
        <Soft id="diagnostic-export" label="导出诊断包" press={() => open(incidents()[0] ?? null)} />
        <Soft id="diagnostic-history" label="历史记录" press={() => show.set(true)} />
      </PreferenceRow>
      {!exporting() && <Failure text={state.error()} />}
      <Host
        visible={show()}
        id="incidents"
        title="故障记录"
        width={540}
        close={() => show.set(false)}
        body={() => (
          <>
            <Body id="incident-list">
              <Note text="记录保存在本机，不会自动上传。" />
              {!incidents().length && <Note text="暂无故障记录" />}
              {incidents().map((item, i) => (
                <View class="gap-3">
                  <Rule />
                  <PreferenceRow
                    title={item.event}
                    hint={new Date(item.time).toLocaleString() + ' · ' + item.platform + ' · ' + item.version}
                  >
                    <Soft id={'incident-' + i} label="详情与导出" press={() => open(item)} />
                  </PreferenceRow>
                </View>
              ))}
            </Body>
            <Footer>
              <Label fill text={'共 ' + incidents().length + ' 条记录'} />
              <Soft label="关闭" press={() => show.set(false)} />
            </Footer>
          </>
        )}
      />
      <Host
        visible={exporting()}
        id="report-dialog"
        title="导出诊断包"
        width={520}
        locked={state.busy()}
        close={close}
        body={() => (
          <>
            <Body id="report-body">
              <Note
                text={
                  selected()
                    ? selected()!.event + ' · ' + new Date(selected()!.time).toLocaleString()
                    : '暂无故障记录，将导出本次运行信息。'
                }
              />
              {!!selected() && (
                <>
                  <View class="items-start">
                    <Soft
                      id="incident-details"
                      label={details() ? '收起技术详情' : '技术详情'}
                      press={() => details.set(!details())}
                    />
                  </View>
                  {details() && (
                    <Note
                      text={
                        '类型：' +
                        selected()!.event +
                        '\n版本：' +
                        selected()!.version +
                        ' · ' +
                        selected()!.platform +
                        '\n运行编号：' +
                        (selected()!.session ?? '未知')
                      }
                    />
                  )}
                  <PreferenceRow title="仅导出本次运行日志" hint="不包含上次故障的记录和日志">
                    <PopupSwitch
                      id="only-current"
                      label="仅导出本次运行日志"
                      checked={currentOnly()}
                      change={currentOnly.set}
                    />
                  </PreferenceRow>
                </>
              )}
              <Input
                multiline
                testID="report-comment"
                style={{
                  height: 94,
                  color: c().text,
                  backgroundColor: c().muted,
                  padding: 10,
                  fontSize: 13,
                  borderRadius: 6,
                }}
                value={text()}
                maxLength={2000}
                onChange={(e) => text.set(e.value)}
                placeholder="可选，描述问题和复现步骤，请勿填写个人信息"
              />
              <PreferenceRow title="包含运行日志" hint="诊断包只保存到你指定的位置">
                <PopupSwitch id="report-logs" label="包含运行日志" checked={logs()} change={logs.set} />
              </PreferenceRow>
              <Failure text={state.error()} />
            </Body>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={close} />
              <Soft
                selected
                id="report-save"
                label="导出"
                loading={state.busy()}
                disabled={state.busy()}
                press={save}
              />
            </Footer>
          </>
        )}
      />
    </>
  )
}
