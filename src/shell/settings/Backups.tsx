import { signal } from 'nsh'
import { Application } from 'nsh/desktop'
import { AppData, PluginStore } from 'noxus-native'
import { BackupLocations } from '../../plugins/Providers'
import { policy } from '../../plugins/runtime'
import { Body, Host, Footer, Note, Failure, panelNotice } from '../../profile/Surface'
import { requestState } from '../../profile/model'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { PopupSwitch } from '../PopupControls'
import { Soft } from '../ShellPopup'
import { parseBackup, restoreBackup, settingsBackup } from '../settingsBackup'
type Backup = ReturnType<typeof settingsBackup>
export function Backups() {
  const state = requestState(),
    dialog = signal(''),
    pending = signal<Backup | null>(null),
    include = signal(false),
    prefs = signal(true),
    notice = panelNotice()
  const close = () => {
    if (state.busy()) return
    stage.set(false)
    dialog.set('')
    pending.set(null)
    include.set(false)
    prefs.set(true)
    state.error.set('')
  }
  function confirm(data: Backup) {
    prefs.set(data.hasSettings)
    pending.set(data)
    dialog.set('restore')
  }
  const stage = signal(false)
  const archives = () =>
    pending()?.plugins.filter((v) => v.archive && !policy().items.some((i) => i.digest === v.digest)) ?? []
  const installed = () => policy().items.filter((item) => item.digest)
  const matches = () =>
    pending()?.plugins.flatMap((v) => {
      const target = installed().find((i) => i.id === v.id && i.digest === v.digest)
      return target ? [[target.owner, v.values] as const] : []
    }) ?? []
  const empty = () => !prefs() && !include()
  async function serialize(cancelled: () => boolean = () => false) {
    if (empty()) throw Error('请至少选择一项备份内容')
    const withSettings = prefs()
    const data = settingsBackup()
    let size = 0
    if (include())
      for (const item of installed()) {
        if (cancelled()) throw Error('已取消')
        const values = (await PluginStore.exportValues(item.owner)) as Record<string, string>
        const archive = await PluginStore.archiveData(item.digest!)
        size += archive.length + JSON.stringify(values).length
        if (size > 120 << 20) throw Error('备份内容超过 120 MB，请减少备份项')
        data.plugins.push({ id: item.id, digest: item.digest!, values, archive })
      }
    const { plugins, appVersion, createdAt, version } = data
    return JSON.stringify(
      withSettings ? data : { format: 'noxus.plugins', version, appVersion, createdAt, plugins },
    )
  }
  function create() {
    void state.run(
      async () => AppData.exportJson(await serialize()),
      (saved) => {
        if (saved) {
          close()
          notice.show('已创建备份')
        }
      },
    )
  }
  function restore() {
    const data = pending()
    if (!data) return
    void state.run(
      async () => {
        if (stage()) for (const v of archives()) await PluginStore.stageArchive(v.id, v.digest, v.archive!)
        if (include()) {
          const values = matches()
          if (!values.length) throw Error('已安装插件发生变化，请重新选择备份')
          await PluginStore.importValues(JSON.stringify(Object.fromEntries(values)))
        }
        if (prefs()) await restoreBackup(data)
      },
      () => {
        close()
        Application.restart()
      },
    )
  }
  return (
    <>
      <PreferenceRow
        title="备份与恢复"
        hint="备份应用设置和选定的插件数据。账号、曲库、自定义图片与设备配置不会写入应用设置。"
      >
        <Soft id="create-backup" label="创建备份" press={() => dialog.set('create')} />
        <Soft
          id="choose-backup"
          label="恢复备份"
          disabled={state.busy()}
          press={() => dialog.set('choose')}
        />
      </PreferenceRow>
      <Host
        id="backup-source"
        title="选择备份"
        width={490}
        visible={dialog() === 'choose'}
        locked={state.busy()}
        close={close}
        body={() => (
          <>
            <Body id="backup-providers">
              <PreferenceRow title="本地文件" hint="从本机选择一个 Noxus 备份文件">
                <Soft
                  id="choose-local"
                  selected
                  label="选择本地备份"
                  disabled={state.busy()}
                  press={() =>
                    state.run(
                      async () => {
                        const file = await AppData.importJson()
                        return file ? parseBackup(file) : null
                      },
                      (data) => {
                        if (data) confirm(data)
                      },
                    )
                  }
                />
              </PreferenceRow>
              <BackupLocations restore={confirm} />
              <Failure text={state.error()} />
            </Body>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={close} />
            </Footer>
          </>
        )}
      />
      <Host
        id="backup-creation"
        title="创建备份"
        width={480}
        visible={dialog() === 'create'}
        locked={state.busy()}
        close={close}
        body={() => (
          <>
            <Body id="export-options">
              <PreferenceRow title="应用设置" hint="备份外观、播放、歌词、快捷键和窗口设置。">
                <PopupSwitch
                  id="backup-settings"
                  label="备份应用设置"
                  disabled={state.busy()}
                  checked={prefs()}
                  change={prefs.set}
                />
              </PreferenceRow>
              <Rule />
              <PreferenceRow
                title="插件与插件数据"
                hint={
                  installed().length + ' 个已安装插件。插件私有数据可能包含个人信息，文件未加密，请妥善保管。'
                }
              >
                <PopupSwitch
                  id="backup-plugins"
                  label="备份插件数据"
                  disabled={state.busy() || !installed().length}
                  checked={include()}
                  change={include.set}
                />
              </PreferenceRow>
              <Failure text={state.error()} />
              <BackupLocations serialize={serialize} disabled={empty() || state.busy()} />
            </Body>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={close} />
              <Soft
                id="backup-save"
                label="选择位置并创建"
                selected
                loading={state.busy()}
                disabled={state.busy() || empty()}
                press={create}
              />
            </Footer>
          </>
        )}
      />
      <Host
        id="backup-confirmation"
        title="从备份恢复"
        width={510}
        visible={dialog() === 'restore'}
        close={close}
        locked={state.busy()}
        body={() => (
          <>
            <Body id="restore-options">
              <Note text="恢复会覆盖所选项目的同名设置，完成后自动重启。其他插件会保留，自定义背景需重新选择图片。" />
              <Note
                text={
                  '备份版本：Noxus ' +
                  (pending()?.appVersion || '早期版本') +
                  '\n创建时间：' +
                  (pending()?.createdAt ? new Date(pending()!.createdAt).toLocaleString() : '未记录')
                }
              />
              {pending()?.hasSettings && (
                <>
                  <PreferenceRow
                    title="应用设置"
                    hint={
                      Object.keys(settingsBackup().settings).filter((k) =>
                        Object.hasOwn(pending()?.settings ?? {}, k),
                      ).length + ' 组可恢复设置'
                    }
                  >
                    <PopupSwitch
                      id="restore-settings"
                      label="恢复应用设置"
                      checked={prefs()}
                      change={prefs.set}
                    />
                  </PreferenceRow>
                  <Rule />
                </>
              )}
              {!!archives().length && (
                <PreferenceRow
                  title="恢复插件安装包"
                  hint="仅将校验通过的包放入插件目录。重启后请在插件管理中检查、安装并授权。"
                >
                  <PopupSwitch
                    id="restore-archives"
                    label="暂存安装包"
                    checked={stage()}
                    change={stage.set}
                  />
                </PreferenceRow>
              )}
              <PreferenceRow
                title="插件与插件数据"
                hint={
                  matches().length +
                  ' / ' +
                  (pending()?.plugins.length ?? 0) +
                  ' 个插件可恢复，仅覆盖本机已安装且版本与文件一致的插件数据。'
                }
              >
                <PopupSwitch
                  id="restore-plugins"
                  label="恢复插件数据"
                  checked={include()}
                  disabled={!matches().length}
                  change={include.set}
                />
              </PreferenceRow>
              <Failure text={state.error()} />
            </Body>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={close} />
              <Soft
                id="restore-confirm"
                label="恢复并重启"
                selected
                loading={state.busy()}
                disabled={state.busy() || (!prefs() && !include() && !stage())}
                press={restore}
              />
            </Footer>
          </>
        )}
      />
      {notice.render()}
    </>
  )
}
