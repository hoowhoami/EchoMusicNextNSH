import { signal, View, List, windowSize, type JSX } from 'nsh'
import { Input } from 'nsh/base'
import { Birthday } from './Birthday'
import { Frame, type Phase } from '../account/AccountDialogs'
import { scrollTheme } from '../ui/Page'
import { currentUser, details, patchProfile } from '../account/sessions'
import { toast } from '../state'
import { Field, Icon, IconButton, Label } from '../ui/controls'
import { Select } from '../ui/Select'
import { floatingPalette as c } from '../ui/theme'
import { Soft } from '../shell/ShellPopup'
import { panelNotice, Badge, Body, Footer, Failure, Note, Host } from './Surface'
import { api, localDate, requestState, timestamp, type Close } from './model'

function Item(p: { name: string; children: JSX.Element }) {
  return (
    <View class="gap-[7px]" style={{ flexGrow: 1, flexBasis: 'auto' }}>
      <Label weight={800} size={12} color={c().secondary} text={p.name} />
      {p.children}
    </View>
  )
}
export function Editor(p: Close & { phase: Phase }) {
  const base = {
    nickname: currentUser()?.nickname ?? '',
    gender: details().gender ?? 2,
    birthday: details().birthday || '',
    province: details().province || '',
    city: details().city || '',
    signature: details().biography || '',
  }
  const draft = signal(base),
    state = requestState()
  function set(change: Partial<typeof base>) {
    if (state.busy()) return
    draft.update((v) => ({ ...v, ...change }))
    state.error.set('')
  }
  const save = () => {
    if (state.busy()) return
    const data = {
      ...draft(),
      nickname: draft().nickname.trim(),
      province: draft().province.trim(),
      city: draft().city.trim(),
    }
    if (![0, 1, 2].includes(data.gender)) return state.error.set('性别无效')
    if (!data.nickname) return state.error.set('昵称不能为空')
    if (data.signature.length > 120) return state.error.set('个性签名最多 120 个字符')
    if ((!data.province && base.province) || (!data.city && base.city))
      return state.error.set('当前接口暂不支持清空所在地区')
    const b = data.birthday
    if (
      b &&
      b !== base.birthday &&
      (b < '1900-01-01' || b > localDate(new Date()) || localDate(new Date(b + 'T00:00:00')) !== b)
    )
      return state.error.set('请选择有效生日')
    const patch = Object.fromEntries(
      Object.entries(data).filter(([k, v]) => {
        const old = base[k as keyof typeof base]
        return (
          (typeof old === 'string' && ['nickname', 'province', 'city'].includes(k) ? old.trim() : old) !== v
        )
      }),
    )
    if (!Object.keys(patch).length) return state.error.set('资料没有变化')
    void state.run(
      () => api<{ updated: boolean }>('update', patch),
      (ack) => {
        if (!ack.updated) return state.error.set('保存失败，请重试')
        const { signature, ...fields } = patch
        patchProfile({ ...fields, ...(signature !== undefined ? { biography: String(signature) } : {}) })
        p.close()
        toast('资料已更新')
      },
    )
  }
  return (
    <Frame
      phase={p.phase}
      title="编辑个人资料"
      id="profileEditorDialog"
      locked={state.busy()}
      width={520}
      close={p.close}
    >
      <View class="mr-6">
        <Note text="修改后的资料会同步到当前酷狗账号。" size={14} />
      </View>
      <Body
        id="profileEditorScroll"
        margin={Math.min(240, Math.max(80, windowSize().height - 420))}
        limit={Infinity}
        reserve={state.error() ? 62 : 30}
      >
        <Item name="昵称">
          <Field
            clearable={false}
            height={36}
            id="profileEditNickname"
            disabled={state.busy()}
            value={draft().nickname}
            placeholder="请输入昵称"
            change={(nickname) => set({ nickname })}
            submit={save}
          />
        </Item>
        <View class="flex-row gap-3">
          <View class="flex-1">
            <Item name="性别">
              <Select
                title="性别"
                id="profileEditGender"
                disabled={state.busy()}
                width={(Math.min(windowSize().width - 32, 520) - 60) / 2}
                choices={['女', '男', '保密'].map((label, i) => ({ id: String(i), label }))}
                value={String(draft().gender)}
                change={(v) => set({ gender: Number(v) })}
              />
            </Item>
          </View>
          <View class="flex-1">
            <Item name="生日">
              <Birthday
                value={draft().birthday}
                disabled={state.busy()}
                change={(birthday) => set({ birthday })}
              />
            </Item>
          </View>
        </View>
        <View class="flex-row gap-3">
          {(['province', 'city'] as const).map((k, i) => (
            <View class="flex-1">
              <Item name={i ? '城市' : '省份'}>
                <Field
                  clearable={false}
                  disabled={state.busy()}
                  id={i ? 'profileEditCity' : 'profileEditProvince'}
                  height={36}
                  value={draft()[k]}
                  placeholder={i ? '例如：广州' : '例如：广东'}
                  change={(v) => set({ [k]: v })}
                  submit={save}
                />
              </Item>
            </View>
          ))}
        </View>
        <Item name="个性签名">
          <Input
            multiline
            testID="profileEditSignature"
            readonly={state.busy()}
            value={draft().signature}
            placeholder="写下一句想说的话"
            style={{
              height: 84,
              fontSize: 13,
              color: c().text,
              backgroundColor: c().muted,
              padding: 10,
              borderRadius: 6,
              outlineWidth: 0,
            }}
            onChange={(e) => set({ signature: e.value })}
          />
          <View class="flex-row">
            <Label fill size={11} color={c().secondary} text="留空保存可清除个性签名" />
            <Label
              size={11}
              text={draft().signature.length + ' / 120'}
              color={draft().signature.length > 120 ? '#ef4444' : c().secondary}
            />
          </View>
        </Item>
      </Body>
      {!!state.error() && (
        <View class="mr-6">
          <Failure text={state.error()} />
        </View>
      )}
      <Footer>
        <Soft height={36} tone="outline" label="取消" disabled={state.busy()} press={p.close} />
        <Soft
          selected
          strong
          height={36}
          label={state.busy() ? '正在保存…' : '保存修改'}
          id="profileSave"
          disabled={state.busy() || draft().signature.length > 120}
          press={save}
        />
      </Footer>
    </Frame>
  )
}

type Device = {
  id: string
  platform: string
  model: string
  current: boolean
  removable: boolean
  location: string
  active_at_seconds: number
  new_at_seconds: number
  login_type?: number
}
const methods = ['账号密码登录', '手机登录', '微信登录', 'QQ登录', '苹果登录', '微博登录', '扫码登录']
function title(d: Device, i: number) {
  return (
    d.model || (/安卓|android/i.test(d.platform) ? '酷狗Android客户端' : d.platform) || '登录设备 ' + (i + 1)
  )
}
export function Devices() {
  const notice = panelNotice(),
    rows = signal<Device[]>([]),
    state = requestState(),
    pending = signal<Device | null>(null),
    remove = requestState()
  let pendingName = ''
  const refresh = () =>
    state.run(
      () => api<Device[]>('devices'),
      (v) => rows.set(v),
    )
  void refresh()
  const close = () => {
    if (!remove.busy()) pending.set(null)
  }
  const confirm = () =>
    remove.run(
      () => api<{ removed: boolean }>('kick', pending()),
      (ack) => {
        if (!ack.removed) return remove.error.set('设备移除失败，请刷新后重试')
        pending.set(null)
        notice.show('登录设备已移除')
        void refresh()
      },
    )
  function deviceRow(d: Device, i: number) {
    return (
      <View
        class="min-h-[76px] py-2 flex-row items-center gap-3 px-3 rounded-[10px]"
        style={{ backgroundColor: c().muted, borderWidth: 1, borderColor: c().border }}
      >
        <View
          class="size-10 shrink-0 justify-center items-center rounded-md"
          style={{ backgroundColor: d.current ? c().selected : c().hover }}
        >
          <Icon name="device-mobile" size={18} color={d.current ? c().accent : c().text} />
        </View>
        <View class="flex-1 gap-0.5">
          <View class="flex-row items-center gap-2">
            <Label size={13} weight={900} text={title(d, i)} />
            {(d.current || (d.active_at_seconds > 0 && d.active_at_seconds === d.new_at_seconds)) && (
              <Badge text={d.current ? '本机' : '新设备'} color={d.current ? c().accent : '#10b981'} />
            )}
          </View>
          <Label
            size={11}
            weight={700}
            lineHeight={16.5}
            color={c().secondary}
            text={[
              d.login_type == null ? '未知登录方式' : methods[d.login_type] || '未知(' + d.login_type + ')',
              d.platform,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          <Label
            size={11}
            weight={700}
            lineHeight={16.5}
            color={c().secondary}
            text={[
              timestamp(d.active_at_seconds),
              d.location
                ?.split(/[\s,，/]+/)
                .filter(Boolean)
                .pop(),
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        </View>
        {!d.current && (
          <Soft
            id={'profileDeviceRemove-' + i}
            label="移除"
            tone="danger"
            height={36}
            disabled={!d.removable || state.busy() || remove.busy()}
            press={() => {
              remove.error.set('')
              pendingName = title(d, i)
              pending.set(d)
            }}
          />
        )}
      </View>
    )
  }
  return (
    <>
      <View class="mr-6 flex-row items-center gap-2">
        <Label
          fill
          weight={600}
          text={
            rows().length
              ? '当前账号已登录 ' + rows().length + ' 台设备'
              : state.busy()
                ? '正在同步登录设备'
                : state.error()
                  ? '获取登录设备失败'
                  : '暂无登录设备记录'
          }
        />
        <IconButton
          icon="refresh"
          label="刷新登录设备"
          size={32}
          glyph={15}
          id="profileDeviceRefresh"
          loading={state.busy()}
          disabled={state.busy() || remove.busy()}
          press={refresh}
        />
      </View>
      {!!state.error() && (
        <View class="mr-6">
          <Failure text={state.error()} />
        </View>
      )}
      {rows().length ? (
        <List
          testID="profileDeviceList"
          each={rows()}
          estimatedItemSize={84}
          scrollbar={scrollTheme()}
          contentStyle={{ paddingRight: 24, gap: 8 }}
          style={{
            height: Math.min(
              Math.min(720, windowSize().height - 140) - 128 - (state.error() ? 34 : 0),
              rows().length * 84 - 8,
            ),
          }}
        >
          {(device, index) => <>{deviceRow(device(), index())}</>}
        </List>
      ) : (
        <View testID="profileDeviceList" class="mr-6 h-[100px] justify-center">
          <Label
            center
            size={13}
            weight={700}
            color={c().secondary}
            text={state.busy() ? '正在获取登录设备' : '暂无登录设备记录'}
          />
        </View>
      )}
      {notice.render()}
      <Host
        id="profileDeviceConfirmation"
        locked={remove.busy()}
        title="移除登录设备"
        width={420}
        visible={!!pending()}
        close={close}
        body={() => {
          const name = pendingName
          return (
            <>
              <View class="mr-6">
                <Note text={'移除“' + name + '”后，该设备需要重新登录。'} />
                <Failure text={remove.error()} />
              </View>
              <Footer>
                <Soft label="取消" tone="outline" disabled={remove.busy()} press={close} />
                <Soft
                  tone="danger"
                  label="确认移除"
                  id="profileDeviceConfirmRemove"
                  loading={remove.busy()}
                  disabled={remove.busy()}
                  press={confirm}
                />
              </Footer>
            </>
          )
        }}
      />
    </>
  )
}
