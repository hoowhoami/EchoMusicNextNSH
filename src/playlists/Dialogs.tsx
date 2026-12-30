import { Removal } from './Removal'
import { View, signal, windowSize, type ViewRef } from 'nsh'
import { PlaylistEditor } from './Editor'
import { Music } from 'noxus-native'
import { account } from '../music'
import { popup, toggle, toast, rail, go, current } from '../state'
import { Field, Icon, IconButton, Label } from '../ui/controls'
import { roundedArea } from '../ui/hit'
import { floatingPalette as c, metrics } from '../ui/theme'
import { PopupSwitch } from '../shell/PopupControls'
import { ShellPopup, Soft } from '../shell/ShellPopup'
import { Body, Failure, Footer, Host, Note } from '../profile/Surface'
import { dismiss, modal, writing, selection, show, sortName, refresh, message, type Kind } from './model'
import { Order } from './Order'
import { ImportDialog } from './Import'

function AddAction(p: { create: boolean }) {
  const area = roundedArea(metrics.card)
  const hover = area.hover
  const title = p.create ? '新建空歌单' : '导入外部歌单'
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={title}
      testID={p.create ? 'sidebarPlaylistNew' : 'sidebarPlaylistImport'}
      class="flex-row items-center h-12 p-2 gap-3 rounded-[10px] cursor-pointer transition-colors duration-120"
      style={{ backgroundColor: hover() ? c().accent + '1a' : 'transparent' }}
      {...area.events}
      onPress={area.press(() => show(p.create ? 'create' : 'import'))}
    >
      <View
        class="w-8 h-8 items-center justify-center rounded-[10px] transition-colors duration-120"
        style={{ backgroundColor: c().accent + (hover() ? '33' : '1f') }}
      >
        <Icon name={p.create ? 'playlist-add' : 'external-link'} size={16} color={c().accent} />
      </View>
      <View class="flex-1 gap-0.5">
        <Label text={title} size={13} weight={500} lineHeight={16.25} />
        <Label
          text={p.create ? '自定义名称从零开始' : '链接 / 截图'}
          size={11}
          lineHeight={13.75}
          color={c().secondary}
        />
      </View>
    </View>
  )
}
export function PlaylistHeader(p: { kind: Kind; anchor: () => ViewRef | undefined }) {
  const owned = p.kind === 'owned'
  const prefix = owned ? 'sidebarPlaylist' : 'sidebarCollectedPlaylist'
  const disabled = () => !account() || writing() || rail()
  return (
    <View testID={prefix + 'Header'} class="flex-row gap-0.5">
      <IconButton
        id={prefix + 'Order'}
        label="调整歌单顺序"
        icon="arrows-sort"
        size={24}
        glyph={12}
        disabled={disabled()}
        press={() => show(p.kind)}
      />
      <IconButton
        id={prefix + 'Refresh'}
        label="刷新歌单"
        icon="refresh"
        size={24}
        glyph={12}
        disabled={disabled()}
        press={refresh}
      />
      {owned && (
        <>
          <IconButton
            id="sidebarPlaylistAdd"
            label="添加歌单"
            hint={popup() === 'playlist-add' ? '' : undefined}
            icon="plus"
            size={24}
            glyph={12}
            disabled={disabled()}
            press={() => toggle('playlist-add')}
          />
          <ShellPopup
            id="sidebarPlaylistAddMenu"
            open={!disabled() && popup() === 'playlist-add'}
            anchor={p.anchor}
            width={248}
            below
            align="start"
            offset={6}
            inset={{ padding: 8, gap: 2 }}
            body={() => (
              <>
                <View class="ml-2.5 mt-1 mb-1.5">
                  <Label text="添加歌单" size={11} weight={600} spacing={0.55} color={c().secondary} />
                </View>
                <AddAction create />
                <AddAction create={false} />
              </>
            )}
          />
        </>
      )}
    </View>
  )
}

function Form(p: { mode: 'create' | 'remove' }) {
  const owner = account(),
    selected = selection(),
    item = selected?.item
  const create = p.mode === 'create',
    remove = p.mode === 'remove',
    owned = item?.kind === 'owned'
  const action = owned ? '删除' : '取消收藏'
  const title = signal(''),
    privacy = signal(false),
    error = signal('')
  async function submit() {
    if (!owner || owner !== account() || modal() !== p.mode || writing()) return
    if (!remove && !title().trim()) return error.set('请输入歌单名称')
    writing.set(true)
    error.set('')
    try {
      if (create)
        await Music.playlistAction(owner.id, { action: 'create', title: title().trim(), private: privacy() })
      else if (selected && item)
        await Music.changePlaylist({
          owner: owner.id,
          cloud: item.cloud_list_id,
          revision: selected.revision,
          command: owned ? 'delete' : 'uncollect',
          title: '',
          description: '',
          tags: '',
          cover: '',
          position: 0,
          date: 0,
          files: [],
        })
      else throw Error('歌单已变化，请刷新')
      if (account() !== owner) return
      modal.set('')
      refresh()
      if (remove && current().key === 'cloud-list' && current().id === item?.cloud_list_id) go('home')
      toast(create ? '歌单创建成功' : '已' + action)
    } catch (e) {
      if (account() === owner) error.set(message(e))
    } finally {
      if (account() === owner) writing.set(false)
    }
  }
  if (remove)
    return (
      <Removal
        id="playlistSubmit"
        description={'确定要' + action + '「' + item?.title + '」吗？'}
        label={action}
        busy={writing()}
        error={error()}
        cancel={dismiss}
        submit={() => void submit()}
      />
    )
  return (
    <>
      <Body id="playlist-create-body">
        <Note text="输入歌单名称，可选设为隐私歌单。" size={14} />
        <Field
          id="playlistTitle"
          placeholder="请输入歌单名称"
          value={title()}
          height={36}
          disabled={writing()}
          change={title.set}
          submit={(v) => {
            title.set(v)
            void submit()
          }}
        />
        <View
          testID="playlistPrivacyCard"
          class="flex-row items-center h-[66px] rounded-[10px] p-3"
          style={{ backgroundColor: c().muted }}
        >
          <View class="flex-1 gap-1">
            <Label text="设为隐私歌单" size={14} weight={500} />
            <Note text="仅自己可见" size={12} />
          </View>
          <PopupSwitch
            id="playlistPrivateSwitch"
            label="设为隐私歌单"
            checked={privacy()}
            disabled={writing()}
            change={privacy.set}
          />
        </View>
        <Failure text={error()} />
      </Body>
      <Footer>
        <Soft label="取消" height={36} disabled={writing()} press={dismiss} />
        <Soft
          id="playlistSubmit"
          height={36}
          strong
          selected
          label={writing() ? '创建中…' : '创建'}
          disabled={writing()}
          press={() => void submit()}
        />
      </Footer>
    </>
  )
}
export function PlaylistDialogs() {
  return (
    <>
      <Host
        id="playlistCreateDialog"
        title="新建歌单"
        width={420}
        visible={modal() === 'create'}
        close={dismiss}
        locked={writing()}
        body={() => <Form mode="create" />}
      />
      <PlaylistEditor
        api={Music}
        visible={modal() === 'edit'}
        cloud={selection()?.item.cloud_list_id ?? ''}
        close={dismiss}
      />
      <Host
        id="playlistRemoveDialog"
        exitDuration={140}
        title={selection()?.item.kind === 'owned' ? '删除歌单' : '取消收藏'}
        width={420}
        visible={modal() === 'remove'}
        close={dismiss}
        locked={writing()}
        body={() => <Form mode="remove" />}
      />
      {(['owned', 'collected'] as const).map((kind) => (
        <Host
          id="playlistOrderDialog"
          title={sortName(kind)}
          width={540}
          height={Math.min(480, Math.max(120, windowSize().height - 96))}
          exitDuration={140}
          visible={modal() === kind}
          close={dismiss}
          locked={writing()}
          body={() => <Order kind={kind} />}
        />
      ))}
      <ImportDialog />
    </>
  )
}
