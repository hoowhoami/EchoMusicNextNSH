import { AppData } from 'noxus-native'
import { appInfo, signal, openUrl, View } from 'nsh'
import { save, type SettingsReader, toast } from '../../state'
import { Label } from '../../ui/controls'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { Host, Body, Footer, Failure, Note } from '../../profile/Surface'
import { Soft } from '../ShellPopup'
import { PopupSwitch } from '../PopupControls'
import { floatingPalette as c } from '../../ui/theme'
const project = 'https://github.com/hoowhoami/Noxus'
const version = appInfo().version ?? '0.1.0'
const options = signal({ auto: false, preview: false })
type Release = { tag_name: string; body?: string; prerelease: boolean; draft: boolean }
const releases = signal<Release[]>([]),
  checking = signal(false),
  failure = signal(''),
  checked = signal(false)
const notes = [
  ['项目定位', 'Noxus 是独立的第三方音乐客户端，用于学习和研究。'],
  ['数据来源', '音乐数据来自对应平台，作品版权归原作者及权利人所有。'],
  ['使用限制', '请遵守所在地法律和内容平台的使用条款，只访问已获授权的内容。'],
  ['责任声明', '请妥善保管登录信息。第三方服务可能调整接口或停止服务，建议定期备份本机设置。'],
  ['版权尊重', '如发现侵权内容，请通过项目反馈渠道说明作品、权属和相关链接。'],
  ['开源协议', '项目采用 GNU GPL v3。第三方组件遵循各自的许可协议。'],
  ['争议解决', '如遇争议，请先通过项目反馈渠道联系维护者。'],
]
export async function restoreUpdates(read: SettingsReader) {
  const raw = await read('update-options', options())
  options.set({ auto: raw?.auto === true, preview: raw?.preview === true })
}
function set(p: Partial<ReturnType<typeof options>>) {
  options.set({ ...options(), ...p })
  void save('update-options', options())
}
export function compareReleases(a: string, b: string) {
  const parts = (tag: string) => tag.replace(/^v/, '').split(/-(.*)/)
  const [va, pa] = parts(a),
    [vb, pb] = parts(b)
  const x = va.split('.').map(Number),
    y = vb.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  if (!pa || !pb) return Number(!pa) - Number(!pb)
  const left = pa.split('.'),
    right = pb.split('.')
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const l = left[i],
      r = right[i]
    if (l === r) continue
    const nl = /^\d+$/.test(l),
      nr = /^\d+$/.test(r)
    if (nl && nr) return Number(l) - Number(r)
    if (nl !== nr) return nl ? -1 : 1
    return l < r ? -1 : 1
  }
  return left.length - right.length
}
const visible = () => releases().filter((r) => options().preview || !r.prerelease)
const newest = () =>
  !checking() && !failure() ? visible().find((r) => compareReleases(r.tag_name, version) > 0) : undefined
async function check() {
  if (checking()) return
  checked.set(false)
  checking.set(true)
  failure.set('')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch('https://api.github.com/repos/hoowhoami/Noxus/releases?per_page=40', {
      signal: controller.signal,
    })
    if (!res.ok) throw Error('更新服务返回 ' + res.status)
    const rows = (await res.json()) as Release[]
    releases.set(
      rows
        .filter((r) => !r.draft && /^v?\d+\.\d+\.\d+(-[\w.-]+)?$/.test(r.tag_name))
        .sort((a, b) => compareReleases(b.tag_name, a.tag_name)),
    )
    checked.set(true)
  } catch (e) {
    failure.set('暂时无法读取发布记录，请检查网络后重试。')
  } finally {
    clearTimeout(timer)
    checking.set(false)
  }
}
let started = false
export function checkAtStartup() {
  if (started || !options().auto || AppData.isolatedHost()) return
  started = true
  void check().then(() => {
    if (newest()) toast('发现新版本 ' + newest()!.tag_name + '，可前往设置的关于页面查看')
  })
}
function open(url: string) {
  void openUrl(url).catch(() => failure.set('无法打开链接'))
}
export function About() {
  const dialog = signal(''),
    close = () => dialog.set('')
  function show(name: string) {
    dialog.set(name)
    if (name === 'update' || !checked()) void check()
  }
  const title = () =>
    checking()
      ? '正在检查更新'
      : failure()
        ? '检查更新失败'
        : newest()
          ? '发现新版本 ' + newest()!.tag_name
          : visible().length
            ? '已是最新版本'
            : '暂无可用更新'
  function content(log: boolean) {
    return (
      <>
        <Body id={log ? 'change-list' : 'release-content'} limit={590}>
          {checking() ? (
            <Note text="检查中..." />
          ) : failure() ? (
            <Failure text={failure()} retry={check} />
          ) : (
            <>
              {!log && <Label text={'当前版本 v' + version} weight={600} />}
              {(log ? visible() : newest() ? [newest()!] : []).map((r) => (
                <View class="gap-2">
                  <Label weight={700} text={r.tag_name} />
                  <Note text={r.body?.trim() || '暂无更新日志。'} />
                </View>
              ))}
              {!visible().length && <Note text="暂无更新日志。" />}
            </>
          )}
        </Body>
        <Footer>
          <Soft label={newest() && !log ? '稍后' : '关闭'} tone="outline" press={close} />
          {!!newest() && !log && !failure() && (
            <Soft
              selected
              label="发布说明"
              press={() => open(project + '/releases/tag/' + encodeURIComponent(newest()!.tag_name))}
            />
          )}
        </Footer>
      </>
    )
  }
  return (
    <>
      <PreferenceRow title="自动检查更新" hint="启动时自动检查是否有新版本">
        <PopupSwitch
          id="update-auto"
          label="自动检查更新"
          checked={options().auto}
          change={(auto) => set({ auto })}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="检查预发布版本" hint="在更新检查和更新日志中包含预发布版本">
        <PopupSwitch
          id="update-preview"
          label="检查预发布版本"
          checked={options().preview}
          change={(preview) => set({ preview })}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="当前版本" hint={'Noxus v' + version}>
        <Soft id="changelog-open" label="更新日志" press={() => show('log')} />
        <Soft
          id="update-open"
          selected
          label={checking() ? '检查中...' : '检查更新'}
          disabled={checking()}
          press={() => show('update')}
        />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="项目源码" hint="开源共享于 GitHub">
        <Soft label="查看源码" press={() => open(project)} />
      </PreferenceRow>
      <Rule />
      <PreferenceRow title="免责声明" hint="查看法律条款与免责声明">
        <Soft id="disclaimer-open" label="查看声明" press={() => dialog.set('legal')} />
      </PreferenceRow>
      <Host
        id="settings-update"
        title={title()}
        visible={dialog() === 'update'}
        width={520}
        close={close}
        body={() => content(false)}
      />
      <Host
        id="settings-changelog"
        title="更新日志"
        visible={dialog() === 'log'}
        width={600}
        close={close}
        body={() => content(true)}
      />
      <Host
        id="settings-disclaimer"
        title="免责声明"
        visible={dialog() === 'legal'}
        width={560}
        close={close}
        body={() => (
          <>
            <Body id="legal-text">
              {notes.map(([heading, text]) => (
                <View class="gap-2">
                  <Label text={heading} weight={700} color={c().accent} />
                  <Note text={text} />
                </View>
              ))}
            </Body>
            <Footer>
              <Soft selected label="我知道了" press={close} />
            </Footer>
          </>
        )}
      />
    </>
  )
}
