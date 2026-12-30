import { signal, View } from 'nsh'
import { Input } from 'nsh/base'
import { Player } from 'noxus-native'
import { impulses, updateEffects, applyEffect, type Effect } from '../effects'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { Soft } from '../ShellPopup'
import { Host, Body, Footer, Failure, Note } from '../../profile/Surface'
import { requestState } from '../../profile/model'
import { Label, Range } from '../../ui/controls'
import { floatingPalette as c } from '../../ui/theme'
import { PopupSwitch } from '../PopupControls'
const groups = [
  ['local', '本地导入'],
  ['artist', '歌手音效'],
  ['headphone', '耳机音效'],
  ['market', '音效市场'],
]
export function Effects() {
  const show = signal(false),
    category = signal('local'),
    edit = signal(''),
    name = signal(''),
    remove = signal<Effect | null>(null),
    state = requestState(),
    preview = signal<number | null>(null)
  const files = () => impulses().items.filter((item) => item.source === category())
  const active = () => impulses().items.find((item) => item.id === impulses().active)
  function close() {
    if (!state.busy()) {
      edit.set('')
      show.set(false)
      state.error.set('')
      category.set('local')
    }
  }
  function pick() {
    void state.run(
      async () => {
        const item = (await Player.importEffect()) as Effect | null
        if (item) await updateEffects({ items: [...impulses().items, item] })
      },
      () => edit.set(''),
    )
  }
  function erase(item: Effect) {
    void state.run(
      async () => {
        if (impulses().active === item.id) await applyEffect('')
        await Player.removeEffect(item.id)
        await updateEffects({ items: impulses().items.filter((v) => v.id !== item.id) })
      },
      () => remove.set(null),
    )
  }
  function rename() {
    if (!name().trim()) return
    void updateEffects({
      items: impulses().items.map((v) => (v.id === edit() ? { ...v, name: name().trim() } : v)),
    })
    edit.set('')
  }
  const apply = (id: string, mix?: number, reverb?: boolean) =>
    state.run(
      () => applyEffect(id, mix, reverb),
      () => {},
    )
  return (
    <>
      <PreferenceRow
        title="音效文件"
        hint={impulses().items.length + ' 个文件，按本地导入、歌手音效、耳机音效和音效市场分类管理'}
      >
        <Soft id="effect-files" label="管理文件" press={() => show.set(true)} />
      </PreferenceRow>
      {active() && (
        <>
          <Rule />
          <PreferenceRow title={active()!.name} hint="调整音效与原声的混合比例">
            <View class="flex-row items-center gap-2" style={{ width: 180 }}>
              <Range
                label="音效混合比例"
                max={100}
                step={1}
                value={impulses().mix}
                preview={preview.set}
                set={(v) => {
                  preview.set(null)
                  void apply(impulses().active, v)
                }}
              />
              <Label text={(preview() ?? impulses().mix) + '%'} size={12} />
            </View>
          </PreferenceRow>
          <Rule />
          <PreferenceRow title="混响模式">
            <PopupSwitch
              id="ir-reverb"
              label="混响模式"
              disabled={state.busy()}
              checked={impulses().reverb}
              change={(v) => void apply(impulses().active, undefined, v)}
            />
          </PreferenceRow>
        </>
      )}
      {!show() && <Failure text={state.error()} />}
      <Host
        visible={show()}
        id="effect-manager"
        title="音效文件"
        width={620}
        locked={state.busy()}
        close={close}
        body={() => (
          <>
            <Body id="effect-list">
              <View class="flex-row flex-wrap gap-2">
                {groups.map(([id, title]) => (
                  <Soft
                    id={'effect-' + id}
                    label={title + ' ' + impulses().items.filter((i) => i.source === id).length}
                    selected={category() === id}
                    press={() => {
                      category.set(id)
                      edit.set('')
                    }}
                  />
                ))}
              </View>
              <Rule />
              {!files().length && (
                <Note text={category() === 'local' ? '暂无本地导入音效' : '此分类暂无已下载音效'} />
              )}
              {files().map((item) => (
                <View class="gap-2">
                  {edit() === item.id ? (
                    <View class="gap-2">
                      <Input
                        testID="effect-name"
                        maxLength={96}
                        value={name()}
                        onChange={(e) => name.set(e.value)}
                        onSubmit={rename}
                        style={{
                          height: 34,
                          color: c().text,
                          fontSize: 13,
                          backgroundColor: c().muted,
                          paddingLeft: 10,
                          borderRadius: 5,
                        }}
                      />
                      <View class="flex-row flex-wrap justify-end gap-2">
                        <Soft label="取消" press={() => edit.set('')} />
                        <Soft
                          id="save-effect-name"
                          selected
                          label="保存名称"
                          disabled={!name().trim()}
                          press={rename}
                        />
                      </View>
                    </View>
                  ) : (
                    <PreferenceRow title={item.name} hint={(item.bytes / 1024).toFixed(1) + ' KB'}>
                      <Soft
                        id={'apply-' + item.id}
                        selected={item.id === impulses().active}
                        label={item.id === impulses().active ? '停用' : '使用'}
                        disabled={state.busy()}
                        press={() => apply(item.id === impulses().active ? '' : item.id)}
                      />
                      <Soft
                        label="重命名"
                        disabled={state.busy()}
                        press={() => {
                          edit.set(item.id)
                          name.set(item.name)
                        }}
                      />
                      <Soft
                        label="移除"
                        tone="danger"
                        disabled={state.busy()}
                        press={() => remove.set(item)}
                      />
                    </PreferenceRow>
                  )}
                  <Rule />
                </View>
              ))}
              {!remove() && <Failure text={state.error()} />}
            </Body>
            <Footer>
              {category() === 'local' && (
                <Soft id="import-effect" label="导入本地文件" disabled={state.busy()} selected press={pick} />
              )}
              <Soft label="关闭" disabled={state.busy()} press={close} />
            </Footer>
          </>
        )}
      />
      <Host
        visible={!!remove()}
        id="remove-effect"
        title="移除音效文件"
        width={400}
        locked={state.busy()}
        close={() => remove.set(null)}
        body={() => (
          <>
            <Body id="remove-body">
              <Note text={'移除“' + remove()?.name + '”在应用内的副本？原文件会保留。'} />
              <Failure text={state.error()} />
            </Body>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={() => remove.set(null)} />
              <Soft
                id="remove-confirm"
                tone="danger"
                label="确认移除"
                disabled={state.busy()}
                press={() => erase(remove()!)}
              />
            </Footer>
          </>
        )}
      />
    </>
  )
}
