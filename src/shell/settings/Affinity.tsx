import { signal, openUrl, platform, View } from 'nsh'
import { Player } from 'noxus-native'
import { PopupSwitch } from '../PopupControls'
import { PreferenceRow } from '../PreferenceRow'
import { engine, setEngine } from '../enginePreferences'
import { Soft } from '../ShellPopup'
import { Host, Body, Footer, Failure, Note } from '../../profile/Surface'
import { requestState } from '../../profile/model'
import { Select } from '../../ui/Select'
import { Label } from '../../ui/controls'
type Group = { name: string; rows: { domain: string; score: number; failures: number }[] }
type Scores = { current: string; groups: Group[] }
export function Affinity() {
  const state = requestState(),
    data = signal<Scores>({ groups: [], current: '' }),
    selected = signal(''),
    show = signal(false),
    help = signal(false),
    confirm = signal(false)
  const rows = () => data().groups.find((g) => g.name === selected())?.rows ?? []
  const empty = () => platform.os === 'macos' && !data().current
  function refresh(reset = false) {
    return state.run(
      () => Player.domainScores(reset) as Promise<Scores>,
      (value) => {
        data.set(value)
        selected.set(value.current || value.groups[0]?.name || '')
        confirm.set(false)
        if (value.current) help.set(false)
      },
    )
  }
  function guide() {
    state.error.set('')
    help.set(true)
  }
  return (
    <>
      <PreferenceRow
        title="域名亲和性"
        hint="优先使用当前网络下更稳定的曲库和云盘域名。总分超过 20 分后开始排序，关闭排序仍会在本机计分。"
      >
        <Soft
          id="domain-view"
          label="查看分数"
          press={() => {
            show.set(true)
            void refresh()
          }}
        />
        <PopupSwitch
          id="domain-enabled"
          label="域名亲和性"
          checked={engine().affinity}
          change={async (affinity) => {
            await setEngine({ affinity })
            if (affinity && platform.os === 'macos') {
              await refresh()
              if (empty()) guide()
            }
          }}
        />
      </PreferenceRow>
      <Host
        visible={show()}
        id="domain-scores"
        title="域名亲和性分数"
        width={510}
        close={() => show.set(false)}
        body={() => (
          <>
            <Body id="score-list">
              {!!data().groups.length && (
                <PreferenceRow
                  title={selected() === data().current ? '已连接' : '选择网络'}
                  hint={rows().length + ' 个域名 · 共 ' + rows().reduce((a, v) => a + v.score, 0) + ' 分'}
                >
                  <Select
                    id="score-network"
                    width={180}
                    title="选择网络"
                    value={selected()}
                    change={selected.set}
                    choices={data().groups.map((v) => ({
                      id: v.name,
                      label: v.name + (v.name === data().current ? '（已连接）' : ''),
                    }))}
                  />
                </PreferenceRow>
              )}
              {state.busy() ? (
                <Note text="正在读取记录…" />
              ) : (
                !rows().length && (
                  <Note
                    text={
                      data().current
                        ? '此网络暂无分数，播放音乐后会自动计分。'
                        : '未识别网络，识别到网络并播放音乐后会在这里显示记录。'
                    }
                  />
                )
              )}
              {empty() && (
                <View class="items-start">
                  <Soft id="domain-guide" label="查看开启指引" press={guide} />
                </View>
              )}
              {rows().map((row) => (
                <PreferenceRow
                  title={row.domain}
                  hint={row.failures ? '连续播放失败 ' + row.failures + ' 次' : ''}
                >
                  <Label text={row.score + ' 分'} />
                </PreferenceRow>
              ))}
              <Note text="各网络独立计分。播放成功加 1 分，首次失败不扣分。连续失败时，从第二次起每次扣 1 分，最低 0 分。" />
              {!confirm() && !help() && <Failure text={state.error()} />}
            </Body>
            <Footer>
              <Soft
                id="domain-reset"
                label="重置全部分数"
                disabled={state.busy() || !data().groups.some((g) => g.rows.length)}
                press={() => confirm.set(true)}
              />
              <Soft label="关闭" press={() => show.set(false)} />
            </Footer>
          </>
        )}
      />
      <Host
        visible={confirm()}
        locked={state.busy()}
        id="reset-domains"
        title="重置全部分数"
        width={430}
        close={() => confirm.set(false)}
        body={() => (
          <>
            <Body id="reset-score-body">
              <Note text="将清空本机保存的网络名称、域名分数和连续失败记录。此操作无法撤销，之后仍会正常计分。" />
              <Failure text={state.error()} />
            </Body>
            <Footer>
              <Soft label="取消" disabled={state.busy()} press={() => confirm.set(false)} />
              <Soft
                id="domain-confirm"
                tone="danger"
                label="确认重置"
                disabled={state.busy()}
                press={() => refresh(true)}
              />
            </Footer>
          </>
        )}
      />
      <Host
        visible={help()}
        id="domain-help"
        title="开启域名亲和性需要定位权限"
        width={490}
        close={() => help.set(false)}
        body={() => (
          <>
            <Body id="domain-permission">
              <Note text="macOS 需要定位权限才能读取当前 Wi-Fi 名称。网络名称和分数仅保存在本机，不读取地理坐标。请连接 Wi-Fi，并在系统设置的「隐私与安全性 → 定位服务」中检查 Noxus 的权限。" />
              <Failure text={state.error()} />
              <View class="items-start">
                <Soft
                  label="打开系统设置"
                  press={() =>
                    openUrl(
                      'x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices',
                    ).catch(() => state.error.set('请手动打开系统设置中的定位服务'))
                  }
                />
              </View>
            </Body>
            <Footer>
              <Soft label="取消" press={() => help.set(false)} />
              <Soft
                label="重新检查"
                selected
                disabled={state.busy()}
                press={async () => {
                  await refresh()
                  if (empty()) state.error.set('仍未识别到 Wi-Fi，请检查连接和定位权限。')
                }}
              />
            </Footer>
          </>
        )}
      />
    </>
  )
}
