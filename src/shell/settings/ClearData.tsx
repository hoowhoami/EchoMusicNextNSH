import { signal } from 'nsh'
import { Application } from 'nsh/desktop'
import { AppData } from 'noxus-native'
import { Host, Body, Footer, Note, Failure } from '../../profile/Surface'
import { requestState } from '../../profile/model'
import { Soft } from '../ShellPopup'
import { PreferenceRow } from '../PreferenceRow'
export function ClearData() {
  const open = signal(false),
    state = requestState()
  const close = () => {
    if (!state.busy()) {
      open.set(false)
      state.error.set('')
    }
  }
  return (
    <>
      <PreferenceRow title="清除应用数据" hint="移除本机持久化设置及缓存信息">
        <Soft id="clear-app" tone="danger" label="立即清除" press={() => open.set(true)} />
      </PreferenceRow>
      <Host
        id="clear-app-dialog"
        visible={open()}
        title="确认清除应用数据？"
        width={460}
        locked={state.busy()}
        close={close}
        body={() => (
          <>
            <Body id="app-clear-warning">
              <Note text="应用将重启并移除所有本机账号、设备身份、设置、播放记录、曲库索引、音效副本、已安装插件及其数据、日志和元数据缓存。无法撤销。" />
              <Note text="原始音乐文件、插件目录里的安装包和已导出的备份会保留。" />
              <Failure text={state.error()} />
            </Body>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={close} />
              <Soft
                id="clear-app-confirm"
                tone="danger"
                disabled={state.busy()}
                label="确认清除"
                press={() =>
                  state.run(
                    () => AppData.resetOnRestart(),
                    () => Application.restart(),
                  )
                }
              />
            </Footer>
          </>
        )}
      />
    </>
  )
}
