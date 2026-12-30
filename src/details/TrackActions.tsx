import { untracked, cleanup, linkedSignal, signal, windowSize, type Signal } from 'nsh'
import type { ListEdit } from 'noxus-native'
import type { Detail } from './data'
import { message } from './model'
import { account } from '../music'
import type { Track } from '../model'
import type { PlaylistRemoval } from '../ui/BatchDrawer'
import { close, current, playlistRevision, popup, toast, toggle, travel } from '../state'
import { Host } from '../profile/Surface'
import { Order, type TrackEditor } from '../playlists/Order'
import { Removal } from '../playlists/Removal'

type Change = Pick<ListEdit, 'owner' | 'cloud' | 'revision'>
type Pending = Change & { count: number; files: string[] }
export function trackActions(d: Detail, busy: Signal<boolean>) {
  const pending = linkedSignal<Pending | null>(() => {
    popup()
    return null
  })
  const failure = linkedSignal(() => {
    popup()
    return ''
  })
  let live = true
  cleanup(() => {
    live = false
  })
  function context(): Change {
    const row = d.entry(),
      data = d.library()
    if (!live || current() !== d.route || !d.owned() || !data || !row) throw Error('歌单已变更，请刷新')
    return { owner: data.owner, cloud: row.cloud_list_id, revision: data.total_revision }
  }
  async function change(target: Change, command: 'sort' | 'remove' | 'delete', files: string[]) {
    if (target.owner !== account()?.id) throw Error('账号已切换')
    await d.api.changePlaylist({
      owner: target.owner,
      cloud: target.cloud,
      revision: target.revision,
      command,
      files,
      title: '',
      tags: '',
      cover: '',
      description: '',
      position: 0,
      date: 0,
    })
    if (target.owner !== account()?.id) throw Error('账号已切换')
  }
  function sort() {
    if (!busy() && d.owned()) toggle('playlist-order')
  }
  function editor(): TrackEditor {
    const target = context()
    const active = () =>
      live &&
      popup() === 'playlist-order' &&
      current() === d.route &&
      account()?.id === target.owner &&
      d.entry()?.cloud_list_id === target.cloud
    return {
      title: d.title(),
      cloud: target.cloud,
      api: d.api,
      active,
      busy,
      close,
      async save(revision, files) {
        if (!active() || !d.owned()) throw Error('歌单已变更，请刷新')
        await change({ ...target, revision }, 'sort', files)
        if (active()) {
          close()
          d.table.sort.set(0)
          d.table.filter('')
          d.reload()
          toast('顺序已保存到酷狗')
        }
        playlistRevision.update((n) => n + 1)
      },
    }
  }
  function selection(keys: string[], count: number): Pending {
    const page = d.projection()
    if (!page || !d.canRemove() || !count || keys.length !== count) throw Error('歌单已变更，请刷新')
    const wanted = new Set(keys),
      files = new Set<string>()
    for (const { key, file_id } of page.ordered) {
      if (!wanted.has(key)) continue
      if (!file_id || !/^[1-9]\d*$/.test(file_id)) throw Error('缺少歌曲文件编号，无法移除')
      files.add(file_id)
    }
    if (keys.some((key) => !page.files.has(key)) || files.size < count)
      throw Error('缺少歌曲文件编号，无法移除')
    return { ...context(), count, files: [...files] }
  }
  async function commit(request: Pending) {
    if (busy()) return
    const owner = account()
    busy.set(true)
    let done = 0
    try {
      const target = context()
      if (target.owner !== request.owner || target.cloud !== request.cloud || !d.canRemove())
        throw Error('歌单已变更，请刷新')
      if (pending()) close()
      for (; done < request.files.length;) {
        if (owner !== account()) return
        const batch = request.files.slice(done, done + 300)
        await change(request, 'remove', batch)
        if (owner !== account()) return
        if (live) d.acknowledge(batch)
        done += batch.length
      }
      toast('已从歌单移除')
    } catch (e) {
      if (owner === account()) toast((done ? '已移除 ' + done + ' 首，' : '') + message(e))
    } finally {
      if (done && owner === account()) playlistRevision.update((n) => n + 1)
      if (live) busy.set(false)
    }
  }
  const removal: PlaylistRemoval = {
    busy,
    confirming: () => !!pending(),
    request(source, choice, count) {
      if (busy() || pending()) return
      try {
        const db = d.projection()?.snapshot.db
        if (!db || !source.selectedKeys) throw Error('歌单已变更，请刷新')
        pending.set(selection(source.selectedKeys(db, choice), count))
      } catch (e) {
        toast(message(e))
      }
    },
  }
  function remove(t: Track) {
    try {
      void commit(selection([t.key], 1))
    } catch (e) {
      toast(message(e))
    }
  }
  async function deleteList() {
    if (busy() || popup() !== 'playlist-delete-dialog') return
    busy.set(true)
    failure.set('')
    try {
      if (!d.editable()) throw Error('歌单已变更，请刷新')
      await change(context(), 'delete', [])
      if (live && current() === d.route) travel(-1)
      playlistRevision.update((n) => n + 1)
      toast('已删除')
    } catch (e) {
      if (live) failure.set(message(e))
    } finally {
      if (live) busy.set(false)
    }
  }
  return {
    busy,
    sort,
    editor,
    remove,
    removal,
    pending,
    deleteList,
    failure,
    confirm: () => {
      const request = pending()
      if (request) void commit(request)
    },
  }
}
export function TrackDialogs(p: { d: Detail; actions: ReturnType<typeof trackActions> }) {
  const a = p.actions
  const cancel = () => a.pending.set(null)
  return (
    <>
      <Host
        id="playlistOrderDialog"
        title="调整歌曲顺序"
        width={540}
        height={Math.min(480, Math.max(120, windowSize().height - 96))}
        exitDuration={140}
        visible={popup() === 'playlist-order'}
        close={close}
        locked={a.busy()}
        body={() => <Order tracks={a.editor()} />}
      />
      <Host
        id="playlistRemoveDialog"
        title="删除歌单"
        width={420}
        exitDuration={140}
        visible={popup() === 'playlist-delete-dialog'}
        locked={a.busy()}
        close={close}
        body={() => (
          <Removal
            id="playlistRemoveConfirm"
            description={'确定要删除「' + p.d.title() + '」吗？'}
            label="删除"
            cancel={close}
            submit={() => void a.deleteList()}
            busy={a.busy()}
            error={a.failure()}
          />
        )}
      />
      <Host
        id="batchRemoveConfirm"
        title="从歌单移除"
        width={420}
        exitDuration={140}
        visible={!!a.pending()}
        locked={a.busy()}
        close={cancel}
        body={() => {
          const request = untracked(a.pending)!
          return (
            <Removal
              batch
              id="batchRemoveConfirmAction"
              description={'确认从当前歌单移除选中的 ' + request.count + ' 首歌曲？此操作无法撤销。'}
              label="确认移除"
              cancel={cancel}
              busy={a.busy()}
              submit={a.confirm}
            />
          )
        }}
      />
    </>
  )
}
