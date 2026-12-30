import { mount, View, signal, effect, Scroll } from 'nsh'
import { Window } from 'nsh/desktop'
import { PluginStore } from 'noxus-native'
import {
  bootPlugins,
  inspectFile,
  install,
  configure,
  registry,
  issues,
  setTheme,
  installed,
  safeMode,
  policy,
} from '../../src/plugins/runtime'
import { watchGuests } from '../../src/plugins/Guest'
import { Surfaces, registered, Boundary, currentTheme } from '../../src/plugins/Surfaces'
import { providers } from '../../src/plugins/services'
import { ThemeBackground } from '../../src/shell/ThemeCenter'
import { applyControlTheme, liquid } from '../../src/ui/theme'
import { Label, Button } from '../../src/ui/controls'
import { subscribers } from '../../src/plugins/spectrum'
const visual = signal(false)
const result = signal('初始化'),
  panel = signal('org.noxus.spectrum-visualizer')
async function setup() {
  const dir = await PluginStore.directory()
  if (!dir.includes('open-ports-test-')) throw Error('requires dedicated test root')
  const port = /open-ports-test-(\d+)-/.exec(dir)![1]
  await PluginStore.put(
    'dav-test',
    JSON.stringify({ url: 'http://127.0.0.1:' + port + '/', enabled: true, directory: 'Noxus' }),
  )
  visual.set(dir.includes('-visual-'))
  await bootPlugins()
  for (const file of await PluginStore.packages(false)) {
    const pkg = await inspectFile(file)
    await install(pkg)
    if (pkg.requires.includes('assets')) {
      const file = await PluginStore.archiveData(pkg.digest)
      await PluginStore.stageArchive(pkg.id, pkg.digest, file)
    }
    if (pkg.requires.includes('backups')) {
      const settings = await PluginStore.get('dav-test')
      if (settings) await PluginStore.dataWrite(installed(pkg.id)!.owner, 'state', settings)
    }
    await configure(pkg.id, true, pkg.requires)
    if (!registry.find(pkg.id)?.active()) throw Error(String(issues().get(pkg.id)))
  }
  result.set('就绪 ' + registry.entries().length + ' / ' + registered().length)
}
async function dav() {
  const provider = providers()[0]
  if (!provider) throw Error('未注册')
  const id = 'test.noxus-backup',
    data = 'x'.repeat(400000)
  for (const action of ['save', 'list', 'load', 'remove'] as const) {
    const r = await provider.run({ action, id, data: action === 'save' ? data : undefined })
    if (r.error) throw Error(action + r.error)
    if (action === 'load' && r.data !== data) throw Error('下载不匹配')
    if (action === 'list' && r.entries?.[0]?.id !== id) throw Error('列表不匹配')
  }
  result.set('备份验证通过')
}
applyControlTheme()
mount(() => {
  effect(watchGuests)
  const active = () => registry.find(panel())?.active()?.Settings
  return (
    <Window id="main" title="插件集成" defaultSize={{ width: 1060, height: 850 }}>
      <View class="flex-1">
        <ThemeBackground />
        <View class="h-24">
          <Surfaces slot="lyrics.aboveControls" />
        </View>
        <Label text={result()} />
        {visual() && <Label text="visual" />}
        <Label
          text={
            '订阅 ' + subscribers() + ' · ' + (currentTheme()?.name || '默认') + (liquid() ? ' 折射' : '')
          }
        />
        <View class="flex-row flex-wrap">
          {registered().map((t) => (
            <Button label={t.name} press={() => void setTheme(t.key)} />
          ))}
          <Button label="验证备份" press={() => void dav().catch((e) => result.set(String(e)))} />
          <Button label="安全模式" press={() => void safeMode(!policy().safe)} />
        </View>
        <View class="flex-row">
          {registry.entries().map((e) => (
            <Button label={e.id} press={() => panel.set(e.id)} />
          ))}
        </View>
        <Scroll class="flex-1">{active() && <Boundary id={panel()} component={active()!} />}</Scroll>
      </View>
    </Window>
  )
})
void setup().catch((e) => result.set(String(e)))
