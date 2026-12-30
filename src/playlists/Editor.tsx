import { cleanup, computed, effect, Image, reduceMotion, signal, View, windowSize, type InputRef } from 'nsh'
import { Input } from 'nsh/base'
import { FileDialog } from 'nsh/desktop'
import { Music } from 'noxus-native'
import { account } from '../music'
import { toast } from '../state'
import { CoverPicture, coverRequest } from '../ui/coverSource'
import { Icon, Label } from '../ui/controls'
import { floatingPalette as c, mix } from '../ui/theme'
import { Body, Footer, Host, Note } from '../profile/Surface'
import { Soft } from '../shell/ShellPopup'
import { playlistArtwork } from './covers'
import { editSnapshot, message, refresh, writing, type EditorApi } from './model'

type Props = { api: EditorApi; visible: boolean; cloud: string; close: () => void }
type Snapshot = Awaited<ReturnType<typeof editSnapshot>>
const split = (s: string) => [
  ...new Set(
    s
      .split(/[,，\r\n]+/)
      .map((v) => v.trim())
      .filter(Boolean),
  ),
]
const surface = () => ({
  borderRadius: 6,
  backgroundColor: c().muted,
  transitionProperty: 'background-color' as const,
  transitionDuration: reduceMotion() ? 0 : 120,
  transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)' as const,
})
const focus = () => ({ backgroundColor: c().text + '12' })
const input = () => ({
  color: c().text,
  placeholderColor: c().secondary,
  fontSize: 13,
  fontWeight: 500 as const,
  backgroundColor: 'transparent',
  borderWidth: 0,
  outlineWidth: 0,
  paddingVertical: 0,
  paddingHorizontal: 0,
})

function tagsField() {
  const tags = signal<string[]>([]),
    draft = signal('')
  const value = computed(() => split([...tags(), draft()].join(',')).join(','))
  let editor: InputRef | undefined,
    composing = false
  function reset(s: string) {
    composing = false
    tags.set(split(s))
    draft.set('')
  }
  function commit() {
    if (!composing && draft()) reset(value())
  }
  function remove(i: number) {
    if (writing()) return
    tags.update((list) => list.filter((_, at) => i !== at))
    editor?.focus()
  }
  // Native inputs can send several edits with the same prefix in one frame.
  // Let the controlled value reach the input before clearing the committed text.
  let frame = 0
  cleanup(() => {
    if (frame) cancelAnimationFrame(frame)
  })
  function delimit() {
    if (composing || frame || !/[,，\r\n]/.test(draft())) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (/[,，\r\n]/.test(draft())) commit()
    })
  }
  function Tags() {
    return (
      <View class="gap-[5px]">
        <View
          testID="playlistEditTags"
          class="flex-row flex-wrap items-center gap-[5px] px-2 py-[5px] min-h-[36px]"
          style={surface()}
          focusWithinStyle={focus()}
        >
          {tags().map((tag, i) => (
            <View
              class="flex-row items-center h-6 rounded-md gap-1 pl-2 pr-1"
              style={{ backgroundColor: c().hover, maxWidth: '100%' }}
            >
              <View class="shrink">
                <Label size={12} text={tag} />
              </View>
              <View
                role="button"
                focusable={!writing()}
                testID={'playlistEditTagRemove-' + i}
                accessibilityLabel={'删除标签 ' + tag}
                class="w-3 h-3 items-center justify-center cursor-pointer"
                onPress={() => remove(i)}
              >
                <Icon name="x" size={12} color={c().text} />
              </View>
            </View>
          ))}
          <Input
            testID="playlistEditTagsInput"
            accessibilityLabel="标签"
            placeholder="输入标签，按回车添加"
            value={draft()}
            ref={(v) => (editor = v)}
            readonly={writing()}
            submitBehavior="submit"
            onChange={(e) => {
              draft.set(e.value)
              delimit()
            }}
            onSubmit={commit}
            onFocusOut={commit}
            onCompositionChange={(e) => {
              composing = e.composing
              if (!composing) delimit()
            }}
            onKeyPress={(e) => {
              if (e.key === 'Backspace' && !composing && !draft() && tags().length) remove(tags().length - 1)
            }}
            style={{ ...input(), minWidth: 100, flexBasis: 100, flexGrow: 1, height: 24 }}
          />
        </View>
        <Label
          size={12}
          lineHeight={17}
          lines={0}
          color={c().secondary}
          text="回车或逗号添加，可粘贴多个标签"
        />
      </View>
    )
  }
  return { Tags, reset, value }
}

export function PlaylistEditor(p: Props) {
  const close = () => {
    if (!writing()) p.close()
  }
  return (
    <Host
      id="playlistEditDialog"
      title="编辑歌单"
      exitDuration={140}
      width={Math.min(480, windowSize().width - 48)}
      visible={p.visible}
      close={close}
      locked={writing()}
      body={() => <Editor api={p.api} visible={p.visible} cloud={p.cloud} close={close} />}
    />
  )
}
function Editor(p: Props) {
  const owner = account()
  const base = signal<Snapshot | undefined>(undefined),
    title = signal(''),
    description = signal('')
  const { Tags, reset, value } = tagsField()
  const error = signal(''),
    loading = signal(true),
    reading = signal(false)
  const preview = signal(''),
    filename = signal('')
  const original = coverRequest(
    playlistArtwork(() => base()?.row),
    () => 96,
    () => 96,
    () => !preview(),
  )
  let generation = 0,
    alive = true
  const active = (id: number) => alive && generation === id && p.visible && owner === account()
  cleanup(() => {
    alive = false
  })
  effect(() => {
    const visible = p.visible,
      cloud = p.cloud,
      current = account()
    if (visible)
      void Promise.resolve().then(() => {
        if (!alive || !p.visible) return
        if (!owner || current !== owner) p.close()
        else void load(cloud)
      })
    return () => {
      generation++
    }
  })
  async function load(cloud: string) {
    if (writing()) return
    const id = ++generation
    loading.set(true)
    base.set(undefined)
    reading.set(false)
    preview.set('')
    filename.set('')
    error.set('')
    try {
      const snapshot = await editSnapshot(cloud, p.api)
      if (!active(id)) return
      title.set(snapshot.title)
      description.set(snapshot.description)
      reset(snapshot.tags)
      base.set(snapshot)
    } catch (e) {
      if (active(id)) error.set(message(e))
    } finally {
      if (active(id)) loading.set(false)
    }
  }
  async function pick() {
    const id = generation
    if (!active(id) || !owner || reading() || writing()) return
    reading.set(true)
    try {
      const path = await FileDialog.openFile({
        title: '选择歌单封面',
        filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
      })
      if (!path || !active(id)) return
      error.set('')
      const uri = await Music.playlistAction(owner.id, { action: 'cover', path })
      if (!active(id)) return
      if (typeof uri !== 'string' || !uri.startsWith('data:image/png;base64,')) throw Error('图片转换失败')
      preview.set(uri)
      filename.set(path.split(/[/\\]/).pop() || '')
    } catch (e) {
      if (active(id)) error.set(message(e))
    } finally {
      if (active(id)) reading.set(false)
    }
  }
  const dirty = computed(() => {
    const s = base()
    return (
      !!s &&
      (!!preview() ||
        title().trim() !== s.title ||
        description() !== s.description ||
        value() !== split(s.tags).join(','))
    )
  })
  const disabled = () => !dirty() || loading() || reading() || writing()
  async function save() {
    const s = base(),
      id = generation
    if (!s || !active(id) || disabled()) return
    if (!title().trim()) return error.set('歌单名称不能为空')
    writing.set(true)
    error.set('')
    const now = new Date()
    try {
      await p.api.changePlaylist({
        owner: s.owner,
        command: 'edit',
        cloud: p.cloud,
        revision: s.revision,
        position: s.position,
        title: title().trim(),
        description: description(),
        tags: value(),
        files: [],
        cover: preview(),
        date: now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate(),
      })
    } catch (e) {
      if (active(id)) error.set(message(e))
      return
    } finally {
      if (owner === account()) writing.set(false)
    }
    if (owner !== account()) return
    if (active(id)) p.close()
    refresh()
    toast('歌单已更新')
  }
  return (
    <>
      <Body id="playlistEditBody" gap={14} flush>
        {loading() && <Note text="正在加载歌单…" />}
        {!!base() && (
          <>
            <View class="flex-row items-center gap-[14px]">
              <View
                testID="playlistEditCover"
                class="w-24 h-24 overflow-hidden rounded-md items-center justify-center"
                style={{ backgroundColor: c().hover }}
              >
                {preview() ? (
                  <Image
                    testID="playlistEditPreview"
                    src={preview()}
                    fadeDuration={reduceMotion() ? 0 : 180}
                    style={{ width: 96, height: 96 }}
                  />
                ) : (
                  <>
                    {!original.loaded() && <Icon name="music" size={48} color={c().text + '4d'} />}
                    <CoverPicture request={original} />
                  </>
                )}
              </View>
              <View class="flex-1 gap-2.5">
                <Label
                  size={12}
                  lineHeight={17}
                  lines={0}
                  color={c().secondary}
                  text="支持 JPG、PNG、WebP，最大 8 MB"
                />
                <Label
                  size={12}
                  lineHeight={17}
                  lines={0}
                  color="#f59e0b"
                  text="保存后仅可更换，无法恢复自动封面"
                />
                <View class="flex-row">
                  <Soft
                    id="playlistEditPickCover"
                    strong
                    height={36}
                    disabled={reading() || writing()}
                    label={reading() ? '正在读取…' : '更换封面'}
                    press={() => void pick()}
                  />
                </View>
                {!!filename() && <Label id="playlistEditCoverName" size={12} text={filename()} />}
              </View>
            </View>
            <View class="gap-[7px]">
              <Label size={12} lineHeight={17} lines={0} color={c().secondary} text="名称" />
              <View style={surface()} focusWithinStyle={focus()}>
                <Input
                  testID="playlistEditTitle"
                  accessibilityLabel="歌单名称"
                  value={title()}
                  readonly={writing()}
                  onChange={(e) => title.set(e.value)}
                  style={{ ...input(), height: 36, paddingHorizontal: 12 }}
                />
              </View>
            </View>
            <View class="gap-[7px]">
              <Label size={12} lineHeight={17} lines={0} color={c().secondary} text="标签" />
              <Tags />
            </View>
            <View class="gap-[7px]">
              <Label size={12} lineHeight={17} lines={0} color={c().secondary} text="简介" />
              <View testID="playlistEditDescriptionScroll" style={surface()} focusWithinStyle={focus()}>
                <Input
                  multiline
                  testID="playlistEditDescription"
                  accessibilityLabel="歌单简介"
                  placeholder="写一点关于这个歌单的介绍"
                  value={description()}
                  readonly={writing()}
                  onChange={(e) => description.set(e.value)}
                  style={{ ...input(), height: 88, paddingHorizontal: 12, paddingVertical: 10 }}
                />
              </View>
            </View>
          </>
        )}
        {!!error() && <Label text={error()} lines={0} color={mix('#ef4444', c().text, 0.24)} size={12} />}
      </Body>
      <Footer>
        {!!error() && (
          <Soft
            id="playlistEditReload"
            height={36}
            label="重新加载"
            strong
            disabled={writing() || loading()}
            press={() => void load(p.cloud)}
          />
        )}
        <View class="flex-1" />
        <Soft id="playlistEditCancel" height={36} label="取消" strong disabled={writing()} press={p.close} />
        <Soft
          id="playlistEditSave"
          height={36}
          label={writing() ? '正在保存…' : '保存'}
          strong
          selected
          disabled={disabled()}
          press={() => void save()}
        />
      </Footer>
    </>
  )
}
