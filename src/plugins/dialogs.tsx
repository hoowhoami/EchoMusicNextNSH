import { signal, View, Scroll, windowSize, cleanup, resource, Clipboard, openUrl } from 'nsh'
import { PluginStore } from 'noxus-native'
import { Modal } from '../ui/Surface'
import { scrollTheme } from '../ui/ScrollBar'
import { Label, IconButton, Button, Field } from '../ui/controls'
import { palette as c } from '../ui/theme'
import { go, toast } from '../state'
import { PopupSwitch } from '../shell/PopupControls'
import { Boundary } from './Surfaces'
import { slots, permissions } from './registry'
import { sources, official, normalize, saveSources, refreshCatalog, sourceName, type Source } from './catalog'
import {
  target,
  messageOf,
  issues,
  registry,
  policy,
  install,
  remove,
  configure,
  clearData,
  restoreData,
  busy,
  installed,
  inspectOnline,
  inspectFile,
  type Candidate,
} from './runtime'
import type { Installation, RecordInfo } from './policy'

export function attempt(job: () => Promise<unknown>) {
  void Promise.resolve()
    .then(job)
    .catch((e) => toast(messageOf(e)))
}
type Sheet = {
  title: string
  kind:
    | 'settings'
    | 'data'
    | 'grant'
    | 'remove'
    | 'logs'
    | 'sources'
    | 'inspect'
    | 'install'
    | 'detail'
    | 'error'
    | 'retained'
    | 'permissions'
  item?: Installation
  content?: string
  batch?: Candidate[]
}
export function dialogs() {
  const sheet = signal<Sheet | null>(null)
  const pending = signal(false)
  const progress = signal('')
  let download: AbortController | undefined
  const cancel = () => download?.abort()
  let live = true
  cleanup(() => {
    live = false
    cancel()
  })
  const close = () => sheet.set(null)
  function show(data: Sheet) {
    if (live) sheet.set(data)
  }
  function details(title: string, content: string) {
    show({ kind: 'error', title, content })
  }
  function log(item: RecordInfo, update = false) {
    show({
      kind: 'logs',
      title: item.name + ' · v' + item.version + (update ? ' 更新公告' : ' 更新日志'),
      content: item.changelog || '该版本未提供更新日志。',
    })
  }
  function confirm(batch: Candidate[], content = '') {
    show({
      kind: 'install',
      batch,
      title:
        batch.length > 1
          ? '确认安装 ' + batch.length + ' 个插件'
          : installed(batch[0].id)
            ? '确认更新插件'
            : '确认安装插件',
      content,
    })
  }
  async function files(paths: string[] | boolean) {
    if (pending() || busy() || policy().safe) return
    pending.set(true)
    try {
      const list = typeof paths === 'boolean' ? await PluginStore.packages(paths) : paths
      const batch: Candidate[] = [],
        errors: string[] = []
      let total = 0
      for (const path of list) {
        if (!live) return
        try {
          const info = await inspectFile(path)
          const old = installed(info.id)
          if (paths === false && old && old.build >= info.build) continue
          if (old && old.build >= info.build) throw Error('已安装相同或更高版本')
          if (old?.artifact) throw Error('来源冲突，请从原插件源更新')
          if (batch.some((i) => i.id === info.id)) throw Error('选择了相同 ID 的多个包')
          total += info.bytes.byteLength
          if (total > 64 * 1024 * 1024) throw Error('本批次已超过 64 MiB，请分批安装')
          batch.push(info)
        } catch (e) {
          errors.push(path.split(/[\\/]/).pop() + ' · ' + messageOf(e))
        }
      }
      if (batch.length) confirm(batch, errors.join('\n'))
      else if (errors.length) details('无法安装插件', errors.join('\n'))
      else if (paths === false) toast('已刷新插件列表')
    } finally {
      pending.set(false)
    }
  }
  async function online(rows: RecordInfo[]) {
    if (pending() || busy() || policy().safe) return
    pending.set(true)
    const batch: Candidate[] = [],
      errors: string[] = []
    let remaining = 64 * 1024 * 1024
    const controller = new AbortController()
    download = controller
    try {
      for (const row of rows) {
        if (controller.signal.aborted || !live) return
        const timer = setTimeout(() => controller.abort(), 60000)
        progress.set('正在下载 ' + row.name)
        try {
          const info = await inspectOnline(
            row,
            controller.signal,
            (n) => progress.set(row.name + ' · ' + Math.ceil(n / 1024) + ' KiB'),
            remaining,
          )
          remaining -= info.bytes.byteLength
          batch.push(info)
        } catch (e) {
          errors.push(row.name + ' · ' + messageOf(e))
        } finally {
          clearTimeout(timer)
        }
      }
      if (controller.signal.aborted) {
        if (live) toast('已取消下载或请求超时')
        return
      }
      if (batch.length) confirm(batch, errors.join('\n'))
      else details('无法安装插件', errors.join('\n'))
    } finally {
      download = undefined
      progress.set('')
      pending.set(false)
    }
  }
  return { sheet, close, show, details, log, online, files, pending, progress, cancel }
}
export type Manager = ReturnType<typeof dialogs>
function Sources() {
  const name = signal(''),
    url = signal(''),
    editing = signal(''),
    error = signal('')
  function reset() {
    name.set('')
    url.set('')
    editing.set('')
    error.set('')
  }
  async function apply(list: Source[]) {
    try {
      await saveSources(list)
      reset()
      await refreshCatalog()
    } catch (e) {
      error.set(messageOf(e))
    }
  }
  function submit() {
    try {
      const address = normalize(url())
      if (address === official || sources().some((s) => s.url !== editing() && s.url === address))
        throw Error('该插件源已存在')
      const row = { name: name().trim() || new URL(address).hostname, url: address, enabled: true }
      void apply(
        editing()
          ? sources().map((s) => (s.url === editing() ? { ...row, enabled: s.enabled } : s))
          : [...sources(), row],
      )
    } catch (e) {
      error.set(messageOf(e))
    }
  }
  function move(i: number, step: number) {
    const next = [...sources()]
    const [entry] = next.splice(i, 1)
    next.splice(i + step, 0, entry)
    void apply(next)
  }
  return (
    <>
      {sources().map((s, i) => (
        <View class="gap-1 py-2">
          <View class="flex-row items-center gap-1">
            <Label text={s.name} fill weight={600} />
            {s.url !== official && (
              <>
                <IconButton
                  icon="arrow-narrow-up"
                  label="提高优先级"
                  disabled={i <= 1}
                  press={() => move(i, -1)}
                />
                <IconButton
                  icon="arrow-narrow-down"
                  label="降低优先级"
                  disabled={i === sources().length - 1}
                  press={() => move(i, 1)}
                />
                <IconButton
                  icon="pencil"
                  label="编辑插件源"
                  press={() => {
                    editing.set(s.url)
                    name.set(s.name)
                    url.set(s.url)
                  }}
                />
                <IconButton
                  icon="trash"
                  label="删除插件源"
                  press={() => void apply(sources().filter((x) => x.url !== s.url))}
                />
              </>
            )}
            <PopupSwitch
              id={'source-' + i}
              label={'启用' + s.name}
              checked={s.enabled}
              change={(enabled) => void apply(sources().map((x) => (x === s ? { ...s, enabled } : x)))}
            />
          </View>
          <Label text={s.url} color={c().secondary} size={12} />
        </View>
      ))}
      <Label text={editing() ? '编辑插件源' : '添加插件源'} weight={600} />
      <Field id="source-name" placeholder="名称（可选）" value={name()} change={name.set} submit={submit} />
      <Field
        id="source-url"
        placeholder="HTTPS 索引地址或 GitHub 仓库"
        value={url()}
        change={url.set}
        submit={submit}
      />
      {!!error() && <Label text={error()} lines={0} />}
      <View class="flex-row justify-end gap-2">
        {!!editing() && <Button label="取消编辑" press={reset} />}
        <Button primary disabled={!url().trim()} label={editing() ? '保存修改' : '添加'} press={submit} />
      </View>
    </>
  )
}
function Data(p: { item: Installation; retained: boolean; close: () => void }) {
  const size = resource(
    async () => (await PluginStore.dataSize(p.item.owner)) as { keys: number; bytes: number },
  )
  const choice = signal('')
  const now = () => installed(p.item.id)
  return (
    <View class="gap-2">
      <Label text={p.item.name + ' · ' + p.item.version} weight={600} />
      <Label
        text={
          size.error()
            ? '读取数据失败'
            : size()
              ? size()!.keys + ' 项 · ' + size()!.bytes + ' 字节 · ' + sourceName(p.item.source)
              : '正在读取…'
        }
        color={c().secondary}
      />
      <View class="flex-row items-center gap-2">
        {!!now() && p.retained && (
          <Button
            small
            label="恢复数据"
            disabled={
              !!now()?.enabled ||
              now()?.repo !== p.item.repo ||
              now()?.signer !== p.item.signer ||
              !!now()?.previous
            }
            press={() => choice.set('restore')}
          />
        )}
        <Button
          small
          danger
          label={p.retained ? '删除保留数据' : '清空数据'}
          press={() => choice.set('clear')}
        />
      </View>
      {!!choice() && (
        <>
          <Label
            lines={0}
            text={
              choice() === 'restore'
                ? '替换当前插件的私有数据，原授权不会恢复。'
                : '此操作不可撤销，确定删除该插件的所有私有数据？'
            }
          />
          <View class="flex-row gap-2">
            <Button label="取消" press={() => choice.set('')} />
            <Button
              primary
              label="确认"
              disabled={!!busy()}
              press={() =>
                attempt(async () => {
                  if (choice() === 'restore') await restoreData(p.item)
                  else await clearData(p.item, p.retained)
                  p.close()
                  toast('插件数据已更新')
                })
              }
            />
          </View>
        </>
      )}
    </View>
  )
}
function Access(p: { item: Installation; close: () => void }) {
  const grants = signal([...p.item.grants])
  return (
    <>
      <Label text={p.item.name} weight={600} />
      <Label
        text="插件在独立脚本环境中运行。只向可信插件开放以下功能，撤销权限会停止运行。"
        lines={0}
        color={c().secondary}
      />
      {p.item.requires.map((k) => (
        <View class="flex-row gap-2 items-center py-1">
          <Label fill text={permissions[k]} />
          <PopupSwitch
            id={'grant-' + k}
            label={permissions[k]}
            checked={grants().includes(k)}
            change={(v) => grants.update((a) => (v ? [...a, k] : a.filter((x) => x !== k)))}
          />
        </View>
      ))}
      <View class="flex-row justify-end gap-2">
        <Button
          label="撤销全部"
          disabled={!!busy()}
          press={() =>
            attempt(async () => {
              await configure(p.item.id, false, [])
              p.close()
            })
          }
        />
        <Button
          primary
          id="grant-confirm"
          label={p.item.requires.every((k) => grants().includes(k)) ? '保存并启用' : '全部允许并启用'}
          disabled={!!busy() || policy().safe}
          press={() =>
            attempt(async () => {
              await configure(p.item.id, true, [...p.item.requires])
              p.close()
            })
          }
        />
        {!p.item.requires.every((k) => grants().includes(k)) && (
          <Button
            label="保存并停用"
            disabled={!!busy()}
            press={() =>
              attempt(async () => {
                await configure(p.item.id, false, grants())
                p.close()
              })
            }
          />
        )}
      </View>
    </>
  )
}
function Inspect() {
  const query = signal('')
  const names = ['settings', 'page', 'theme', ...slots]
  function namesFor(slot: string) {
    return registry
      .entries()
      .filter((e) => {
        const ui = e.active()
        return slot === 'settings'
          ? ui?.Settings
          : slot === 'page'
            ? ui?.Page
            : slot === 'theme'
              ? ui?.theme || ui?.themes?.length
              : ui?.surfaces?.[slot as (typeof slots)[number]]
      })
      .map((e) => e.name + ' · ' + e.id)
  }
  return (
    <>
      <Label text={'Noxus · ' + target + ' · API 1.0'} color={c().secondary} />
      <Field search placeholder="查找区域或插件" value={query()} change={query.set} submit={() => {}} />
      {names
        .filter((k) => [k, ...namesFor(k)].join(' ').toLowerCase().includes(query().toLowerCase()))
        .map((slot) => (
          <View class="gap-1 py-1">
            <View class="flex-row items-center">
              <Label text={slot} weight={600} fill />
              <IconButton
                size={26}
                icon="copy"
                label={'复制 ' + slot}
                press={() => attempt(() => Clipboard.writeText(slot))}
              />
            </View>
            <Label lines={0} color={c().secondary} text={namesFor(slot).join('\n') || '暂无挂载'} />
          </View>
        ))}
    </>
  )
}
function Content(p: { sheet: Sheet; manager: Manager }) {
  const m = p.manager,
    s = p.sheet,
    item = s.item!,
    keep = signal(true)
  const entry = () => registry.find(item.id)
  switch (s.kind) {
    case 'sources':
      return <Sources />
    case 'inspect':
      return <Inspect />
    case 'data':
      return <Data item={item} retained={false} close={m.close} />
    case 'retained':
      return (
        <>
          {!policy().retained.length && <Label text="暂无保留数据" />}
          {policy().retained.map((i) => (
            <Data item={i} retained close={m.close} />
          ))}
        </>
      )
    case 'permissions':
      return (
        <>
          {!policy().items.some((i) => i.requires.length) && <Label text="暂无插件申请授权" />}
          {policy()
            .items.filter((i) => i.requires.length)
            .map((i) => (
              <View class="flex-row items-center">
                <Label fill text={i.name + ' · ' + i.grants.length + '/' + i.requires.length} />
                <Button
                  label="管理授权"
                  press={() => m.show({ kind: 'grant', title: '插件授权', item: i })}
                />
              </View>
            ))}
        </>
      )
    case 'grant':
      return <Access item={item} close={m.close} />
    case 'settings':
      return (
        <>
          {entry()?.active()?.Settings ? (
            <Boundary id={item.id} component={entry()!.active()!.Settings!} />
          ) : (
            <Label text="插件未运行或未提供设置项" />
          )}
        </>
      )
    case 'detail':
      return (
        <>
          <Label text={item.name + ' · v' + item.version + ' (' + item.build + ')'} weight={600} />
          <Label text={item.id} lines={0} />
          <Label lines={0} text={item.signer ? '自签公钥指纹 · ' + item.signer : '未签名'} />
          <Label lines={0} size={12} text={'SHA-256 · ' + item.digest} />
          <Label text={item.description || '暂无描述'} lines={0} />
          <Label text={'来源 · ' + sourceName(item.source)} lines={0} />
          <Label text={'依赖 · ' + (entry()?.plugin.dependencies?.join('、') || '无')} lines={0} />
          {!!issues().get(item.id) && <Label lines={0} text={issues().get(item.id)!} />}
          {!!item.requires.length && (
            <Button label="管理授权" press={() => m.show({ kind: 'grant', title: '插件授权', item })} />
          )}
          {!!item.repo && <Button label="打开仓库" press={() => attempt(() => openUrl(item.repo!))} />}
          {!!entry()?.active()?.Page && (
            <Button label="打开页面" press={() => go({ key: 'plugin-page', id: item.id })} />
          )}
          {entry()
            ?.active()
            ?.commands?.map((cmd) => (
              <Button
                label={cmd.label}
                press={() =>
                  attempt(async () => {
                    await cmd.run()
                  })
                }
              />
            ))}
        </>
      )
    case 'remove': {
      const users = registry
        .entries()
        .filter((e) => e.plugin.dependencies?.includes(item.id))
        .map((e) => e.name)
      return (
        <>
          <Label text={'确定移除「' + item.name + '」？插件授权将被撤销。'} lines={0} />
          {!!users.length && <Label lines={0} text={'以下依赖方将暂停运行 · ' + users.join('、')} />}
          <View class="flex-row items-center">
            <Label text="保留插件数据" fill />
            <PopupSwitch id="keep-data" label="保留插件数据" checked={keep()} change={keep.set} />
          </View>
          <Button
            danger
            label="确认移除"
            disabled={!!busy()}
            press={() =>
              attempt(async () => {
                await remove(item, keep())
                m.close()
                toast('已移除插件')
              })
            }
          />
        </>
      )
    }
    case 'install':
      return (
        <>
          <Label
            text="请核对来源和权限。新插件安装后默认停用。更新已启用的插件会保留原授权，新增权限需重新确认。"
            lines={0}
          />
          {s.batch!.map((i) => (
            <View class="gap-1 py-2">
              <Label text={i.name + ' · v' + i.version + ' · ' + i.build} weight={600} />
              <Label text={i.id} lines={0} />
              <Label
                text={
                  (i.author || '作者未填写') +
                  ' · ' +
                  sourceName(i.source) +
                  (i.artifact ? ' · ' + new URL(i.artifact).hostname : '')
                }
                lines={0}
                color={c().secondary}
              />
              <Label
                lines={0}
                text={
                  i.signer
                    ? '作者自签 · 公钥指纹 ' + i.signer
                    : '未签名，无法验证作者身份。请确认文件来源可信。'
                }
                color={c().secondary}
              />
              <Label lines={0} size={12} text={'SHA-256 · ' + i.digest} color={c().secondary} />
              <Label
                lines={0}
                text={'申请权限 · ' + (i.requires.map((k) => permissions[k]).join('、') || '无')}
              />
              {!!i.changelog && <Label lines={0} text={i.changelog} />}
            </View>
          ))}
          {!!s.content && <Label text={s.content} lines={0} />}
          <View class="flex-row justify-end gap-2">
            <Button label="取消" press={m.close} />
            <Button
              id="confirm-install"
              primary
              label="确认安装"
              disabled={!!busy() || policy().safe}
              press={() =>
                attempt(async () => {
                  const batch = s.batch!
                  m.close()
                  const results: string[] = []
                  for (const i of batch) {
                    try {
                      await install(i)
                      results.push(i.name + ' · 安装成功')
                    } catch (e) {
                      results.push(i.name + ' · ' + messageOf(e))
                    }
                  }
                  m.details('安装结果', results.join('\n'))
                })
              }
            />
          </View>
        </>
      )
    default:
      return <Label text={s.content ?? ''} lines={0} />
  }
}
export function Dialogs(p: { manager: Manager }) {
  const m = p.manager
  function render(sheet: Sheet) {
    return (
      <Modal
        id={'plugin-dialog-' + sheet.kind}
        open
        close={m.close}
        width={Math.min(sheet.kind === 'settings' ? 640 : 540, windowSize().width - 32)}
        height={Math.min(sheet.kind === 'settings' ? 660 : 420, windowSize().height - 40)}
      >
        {() => (
          <View class="flex-1 py-5">
            <View class="mx-5 mb-3 flex-row items-center gap-2">
              <Label fill text={sheet.title} weight={650} size={18} />
              <IconButton icon="x" label="关闭" press={m.close} />
            </View>
            <Scroll
              class="flex-1"
              scrollbar={scrollTheme()}
              contentStyle={{ paddingHorizontal: 22, gap: 14, paddingBottom: 10 }}
            >
              <Content sheet={sheet} manager={m} />
            </Scroll>
          </View>
        )}
      </Modal>
    )
  }
  return <>{m.sheet() && render(m.sheet()!)}</>
}
