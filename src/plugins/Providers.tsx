import { View, signal, cleanup } from 'nsh'
import { Label, Button } from '../ui/controls'
import { PreferenceRow } from '../shell/PreferenceRow'
import { settingsBackup, parseBackup } from '../shell/settingsBackup'
import { providers } from './services'
import { outputs, connectOutput, connection, disconnect } from './remote'
import type { BackupEntry, PluginEvent, RemoteDevice } from './echomod'
import { toast } from '../state'
type Provider = ReturnType<typeof providers>[number]
type Output = ReturnType<typeof outputs>[number]

type BackupActions = {
  serialize?: (cancelled: () => boolean) => Promise<string>
  disabled?: boolean
  restore?: (data: ReturnType<typeof settingsBackup>) => void
}
function Backups(p: BackupActions & { provider: Provider }) {
  const busy = signal(false),
    notice = signal(''),
    entries = signal<BackupEntry[]>([]),
    remove = signal('')
  let alive = true,
    generation = 0
  cleanup(() => {
    alive = false
    if (busy()) p.provider.cancel()
  })
  async function run(action: NonNullable<PluginEvent['backup']>['action'], id = '') {
    if (busy()) return
    const run = ++generation
    busy.set(true)
    remove.set('')
    notice.set('正在连接…')
    try {
      const saved = action === 'save'
      const cancelled = () => !alive || run !== generation
      const data = saved ? await p.serialize!(cancelled) : undefined
      if (cancelled()) return
      const result = await p.provider.run({
        action,
        id: saved ? 'Noxus-' + new Date().toISOString().replace(/:/g, '-') + '.noxus-backup' : id,
        data,
      })
      if (!alive || run !== generation) return
      if (result.error) throw Error(result.error)
      if (action === 'list') {
        entries.set(result.entries ?? [])
        notice.set('找到 ' + entries().length + ' 份备份')
      } else if (action === 'load') {
        p.restore?.(parseBackup(result.data ?? ''))
        notice.set('已下载，请确认恢复')
      } else {
        if (action === 'remove') entries.update((rows) => rows.filter((v) => v.id !== id))
        notice.set(saved ? '备份已上传' : '备份已删除')
      }
    } catch (e) {
      if (alive && run === generation) notice.set(String(e))
    } finally {
      if (alive && run === generation) busy.set(false)
    }
  }
  return (
    <View class="gap-2">
      <PreferenceRow
        title={p.provider.name}
        hint={notice() || (p.serialize ? '上传所选内容到远端，备份文件未加密。' : '查看并选择远端备份。')}
      >
        {busy() ? (
          <Button
            label="取消"
            press={() => {
              generation++
              p.provider.cancel()
              notice.set('已取消')
              busy.set(false)
            }}
          />
        ) : p.serialize ? (
          <Button
            id={'backup-upload-' + p.provider.token}
            disabled={p.disabled}
            label="上传备份"
            press={() => void run('save')}
          />
        ) : (
          <Button id={'backup-list-' + p.provider.token} label="查看备份" press={() => void run('list')} />
        )}
      </PreferenceRow>
      {entries().map((v) => (
        <PreferenceRow title={v.name}>
          <Button
            id={'backup-restore-' + p.provider.token + '-' + v.id}
            disabled={busy()}
            label="恢复"
            press={() => void run('load', v.id)}
          />
          {remove() === v.id && <Button label="取消" press={() => remove.set('')} />}
          <Button
            danger
            disabled={busy()}
            label={remove() === v.id ? '确认删除' : '删除'}
            press={() => (remove() === v.id ? void run('remove', v.id) : remove.set(v.id))}
          />
        </PreferenceRow>
      ))}
    </View>
  )
}
export function BackupLocations(p: BackupActions) {
  return (
    <>
      {providers().map((provider) => (
        <Backups provider={provider} restore={p.restore} serialize={p.serialize} disabled={p.disabled} />
      ))}
    </>
  )
}
export function CastOutputs() {
  const confirm = signal(''),
    key = (p: Output, d: RemoteDevice) => p.token + '/' + d.id
  function choose(p: Output, d: RemoteDevice) {
    if (d.direct && confirm() !== key(p, d)) {
      confirm.set(key(p, d))
      return
    }
    confirm.set('')
    void connectOutput(p, d).catch((e) => toast(String(e)))
  }
  return (
    <>
      {connection() && (
        <PreferenceRow title={'正在投放 · ' + connection()!.device.title} hint={connection()!.device.detail}>
          <Button label="停止投放" press={disconnect} />
        </PreferenceRow>
      )}
      {outputs().map((p) => (
        <View class="gap-2">
          <Label weight={600} text={p.name} />
          {p.devices.map((d) => (
            <View class="gap-1">
              <PreferenceRow title={d.title} hint={d.detail}>
                {confirm() === key(p, d) && <Button label="取消" press={() => confirm.set('')} />}
                <Button
                  label={confirm() === key(p, d) ? '允许直链并投放' : '投放'}
                  press={() => choose(p, d)}
                />
              </PreferenceRow>
              {confirm() === key(p, d) && (
                <Label
                  lines={0}
                  text="该插件及设备服务将接收原始播放链接，其中可能含临时签名，发出后无法撤回。HTTP 传输未经加密。"
                />
              )}
            </View>
          ))}
        </View>
      ))}
    </>
  )
}
