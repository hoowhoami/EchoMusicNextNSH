import { computed, linkedSignal } from 'nsh'
import { Music } from 'noxus-native'
import { account } from '../music'
import { toast } from '../state'
import { message, modal, refresh, snapshot } from './model'

type Miss = { title: string; artist: string; reason: string }
type Task = {
  task_id?: string
  cloud_list_id?: string
  status?: number
  title?: string
  total?: number
  missed?: number
  imported?: number
  message?: string
}
type Job = {
  run: number
  task: string
  target: string
  title: string
  label: string
  duplicate: string
  busy: boolean
  total: number
  missed: number
  imported: number
  error: string
  rows: Miss[]
}
type Draft = { link: string } | { paths: string[]; target: string; name: string }
export const job = linkedSignal<Job | undefined>(() => {
  account()
  return undefined
})
// Preparation stays on the input step, so validation and duplicate-name
// cancellation leave the link, selected images and target intact.
export const progress = computed(() => !!(job()?.target || job()?.task || job()?.error))
export const inputError = linkedSignal(() => {
  account()
  return ''
})
let sequence = 0

export async function targets() {
  const data = await snapshot()
  return data.items.filter(
    (v) => v.kind === 'owned' && v.source_code === 1 && v.creator_id === data.owner && v.cloud_list_id,
  )
}

export function stop() {
  pendingDraft.set(undefined)
  const cloud = !!job()?.task
  job.set(undefined)
  if (cloud && modal() === 'import') {
    refresh()
    toast('已停止查看进度，导入任务仍会继续处理')
  }
}
export function confirmName(name: string) {
  if (job()?.duplicate && name.trim()) void start({ ...pendingDraft()!, name: name.trim() }, true)
}
// Only retain the file selection during the duplicate-name confirmation.
const pendingDraft = linkedSignal<Extract<Draft, { paths: string[] }> | undefined>(() => {
  account()
  return undefined
})
export async function start(draft: Draft, confirmed = false) {
  const owner = account()
  if (!owner || (job() && !confirmed)) return
  pendingDraft.set(undefined)
  const run = ++sequence
  const current = () => job()?.run === run && owner === account()
  function update(patch: Partial<Job>) {
    if (current()) job.set({ ...job()!, ...patch })
  }
  function check() {
    if (!current()) throw Error('已停止导入')
  }
  async function request<T>(action: string, params: object) {
    check()
    const response = await Music.playlistAction(owner!.id, { action, ...params })
    check()
    return response as T
  }
  inputError.set('')
  job.set({
    run,
    task: '',
    target: '',
    title: '歌单导入',
    label: '正在准备导入',
    duplicate: '',
    busy: true,
    total: 0,
    missed: 0,
    imported: 0,
    error: '',
    rows: [],
  })
  try {
    let result: Task
    if ('link' in draft) {
      if (!draft.link.includes('https://')) throw Error('请输入歌单分享链接')
      result = await request<Task>('link', { url: draft.link.trim() })
    } else {
      const { paths } = draft
      const serial = owner.id + Date.now()
      const stamps = await request<string[]>('inspect', { paths })
      const lists = await targets()
      check()
      let cloud = draft.target,
        title = draft.name.trim()
      if (cloud) {
        const row = lists.find((v) => v.cloud_list_id === cloud)
        if (!row) throw Error('目标歌单已变化，请重新选择')
        title = row.title
      } else {
        if (!title) throw Error('请选择或创建目标歌单')
        if (!confirmed && lists.some((v) => v.title.trim().toLowerCase() === title.toLowerCase())) {
          pendingDraft.set(draft)
          update({ duplicate: title })
          return
        }
        update({ label: '正在创建歌单' })
        const created = await request<Task>('create', { title, private: false })
        refresh()
        cloud = created.cloud_list_id ?? ''
        if (!cloud || cloud === '0') throw Error('歌单已创建，但未返回歌单编号，请刷新后选择')
      }
      update({ title, target: cloud })
      for (let i = 0; i < paths.length; i++) {
        update({ label: '正在上传截图 ' + (i + 1) + ' / ' + paths.length })
        await request('upload', { serial, path: paths[i], stamp: stamps[i] })
      }
      update({ label: '正在提交导入任务' })
      result = await request<Task>('screenshot', { serial, cloud, title })
    }
    const task = result.task_id
    if (!task || task === '0') throw Error('导入任务已提交，但服务未返回任务编号，无法查看进度')
    update({ task, label: '已提交，正在读取歌单信息' })
    for (;;) {
      const values = await request<Task[]>('status', { task })
      const value = values.find((v) => v.task_id === task || !v.task_id)
      if (!value) throw Error('未查询到导入任务')
      const prev = job()!
      const total = value.total ?? prev.total,
        imported = value.imported ?? prev.imported
      update({
        target: value.cloud_list_id && value.cloud_list_id !== '0' ? value.cloud_list_id : prev.target,
        title: value.title || prev.title,
        total,
        imported,
        missed: value.missed ?? prev.missed,
        label: total ? '已导入 ' + imported + ' / ' + total : '正在读取歌单信息',
      })
      if ((value.status ?? 0) >= 10) throw Error(value.message || '导入任务失败（状态 ' + value.status + '）')
      if (value.status === 3) break
      await new Promise<void>((resolve) => setTimeout(resolve, 1500))
    }
    refresh()
    const { target, missed } = job()!
    const rows: Miss[] = []
    for (let page = 1; target && rows.length < missed; page++) {
      const data = await request<{ missed_tracks: Miss[] }>('result', { cloud: target, page })
      rows.push(...data.missed_tracks)
      if (data.missed_tracks.length < 100) break
    }
    update({ busy: false, rows, label: '导入完成' })
    if (modal() !== 'import') toast('歌单导入完成')
  } catch (e) {
    if (!current()) return
    if (!progress() && modal() === 'import') {
      inputError.set(message(e))
      stop()
    } else {
      update({ busy: false, error: message(e), label: '导入失败' })
      if (modal() !== 'import') toast('歌单导入失败')
    }
  }
}
