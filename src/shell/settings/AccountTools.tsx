import { View, signal } from 'nsh'
import { Input } from 'nsh/base'
import { Session } from 'noxus-native'
import { Application } from 'nsh/desktop'
import { account, type Profile } from '../../music'
import { resetAccountRoute, toast } from '../../state'
import { floatingPalette as c } from '../../ui/theme'
import { Host, Body, Footer, Failure, Note, panelNotice } from '../../profile/Surface'
import { Label } from '../../ui/controls'
import { requestState } from '../../profile/model'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { Soft } from '../ShellPopup'

function Information() {
  const state = requestState(),
    feedback = panelNotice(),
    values = signal<Record<string, string>>({})
  const refresh = () =>
    state.run(() => Session.deviceDetails() as Promise<Record<string, string>>, values.set)
  void refresh()
  function copy(header: boolean) {
    const uid = values().userid
    if (!uid) return
    void state.run(
      () => Session.copyAccountInfo(uid, header),
      () => feedback.show(header ? '鉴权头已复制' : '用户信息已复制'),
    )
  }
  return (
    <>
      <Body id="account-info-content" gap={10}>
        {values().userid ? (
          <Note text="复制内容包含登录凭证，请勿分享或粘贴到非可信页面。" />
        ) : (
          !state.busy() && <Note text="暂无用户信息，请先登录" />
        )}
        {Object.entries({
          userid: '用户 ID',
          nickname: '昵称',
          guid: 'guid',
          mid: 'mid',
          dfid: 'dfid',
          device_name: '设备名称',
          mac: 'mac',
        }).map(
          ([key, label]) =>
            !!values()[key] && (
              <View class="p-2.5 rounded-md gap-1" style={{ backgroundColor: c().muted }}>
                <Label size={11} color={c().secondary} text={label} />
                <Label lines={0} text={String(values()[key])} />
              </View>
            ),
        )}
        <Failure text={state.error()} retry={refresh} />
      </Body>
      <Footer>
        {['复制用户信息', '复制鉴权头'].map((label, i) => (
          <Soft label={label} disabled={!values().userid || state.busy()} press={() => copy(!!i)} />
        ))}
      </Footer>
      {feedback.render()}
    </>
  )
}
export function AccountTools() {
  const dialog = signal(''),
    text = signal(''),
    existing = signal(''),
    state = requestState(),
    feedback = panelNotice()
  const close = () => {
    if (!state.busy()) {
      dialog.set('')
      text.set('')
      state.error.set('')
      existing.set('')
    }
  }
  function submit(overwrite: boolean) {
    if (state.busy() || !text().trim()) return
    void state.run(
      () => Session.importAccount(text().trim(), overwrite) as Promise<{ confirm?: string; user?: Profile }>,
      (data) => {
        if (data.confirm) {
          existing.set(data.confirm)
          return
        }
        close()
        if (data.user) {
          account.set(data.user)
          resetAccountRoute()
          toast('已导入用户信息')
        } else feedback.show('已添加到已保存账号')
      },
    )
  }
  function reset() {
    if (state.busy()) return
    void state.run(
      () => Session.resetDevice(),
      () => {
        account.set(null)
        close()
        resetAccountRoute()
        Application.restart()
      },
    )
  }
  return (
    <>
      <PreferenceRow title="用户信息" hint="查看当前账号与设备信息，可复制鉴权头用于调试接口">
        <Soft id="account-info" label="查看" press={() => dialog.set('info')} />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="导入用户信息" hint="支持用户信息 JSON 或鉴权头，仅在本机保存">
        <Soft id="account-import" label="导入" press={() => dialog.set('import')} />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="重置设备身份" hint="清除本机 guid、mid、dfid，并在重启后重新生成设备身份">
        <Soft id="device-reset" label="重置" press={() => dialog.set('reset')} />
      </PreferenceRow>
      <Host
        visible={dialog() === 'info'}
        title="用户信息"
        id="user-info"
        close={close}
        width={520}
        body={() => <Information />}
      />
      <Host
        visible={dialog() === 'import'}
        title="导入用户信息"
        id="import-user"
        close={close}
        locked={state.busy()}
        width={520}
        body={() => (
          <>
            <Body id="account-import-body">
              <Input
                testID="import-account-text"
                multiline
                readonly={state.busy()}
                style={{
                  height: 120,
                  padding: 10,
                  color: c().text,
                  fontSize: 13,
                  backgroundColor: c().muted,
                  borderRadius: 6,
                }}
                placeholder="粘贴账号 JSON 或鉴权头"
                maxLength={32768}
                value={text()}
                onChange={(e) => text.set(e.value)}
              />
              <Note text="未登录时导入会直接恢复登录。账号已存在时会先询问是否覆盖。" />
              {!existing() && <Failure text={state.error()} />}
            </Body>
            <Footer>
              <Soft tone="outline" label="取消" disabled={state.busy()} press={close} />
              <Soft
                selected
                id="import-submit"
                label="导入"
                disabled={!text().trim() || state.busy()}
                loading={state.busy()}
                press={() => submit(false)}
              />
            </Footer>
          </>
        )}
      />
      <Host
        visible={!!existing()}
        title="账号已存在"
        id="import-overwrite"
        close={() => existing.set('')}
        locked={state.busy()}
        width={420}
        body={() => (
          <>
            <View class="mr-6 gap-2">
              <Note text={'是否覆盖账号 ' + existing() + ' 在本机保存的登录信息？'} />
              <Failure text={state.error()} />
            </View>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={() => existing.set('')} />
              <Soft tone="danger" label="覆盖" disabled={state.busy()} press={() => submit(true)} />
            </Footer>
          </>
        )}
      />
      <Host
        visible={dialog() === 'reset'}
        title="重置设备身份"
        id="reset-device"
        close={close}
        locked={state.busy()}
        width={420}
        body={() => (
          <>
            <View class="mr-6 gap-2">
              <Note text="这会清除本机设备标识并退出当前账号。重启后将生成新的设备身份，酷狗可能会把它视为一台新设备。" />
              <Failure text={state.error()} />
            </View>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={close} />
              <Soft label="重置并重启" tone="danger" disabled={state.busy()} press={reset} />
            </Footer>
          </>
        )}
      />
      {feedback.render()}
    </>
  )
}
