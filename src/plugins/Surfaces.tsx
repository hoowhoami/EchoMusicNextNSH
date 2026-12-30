import { cleanup, signal, ErrorBoundary, View, lifecycle, computed, type Component } from 'nsh'
import { Label, Button, IconButton } from '../ui/controls'
import { current, toast } from '../state'
import { registry, policy, setTheme, report, messageOf } from './runtime'
import type { Slot } from './sdk'
export function Boundary(p: { id: string; component: Component; quiet?: boolean }) {
  function Content() {
    const Render = p.component
    return <Render />
  }
  return (
    <ErrorBoundary
      fallback={(error, reset) => {
        report(p.id, error)
        return p.quiet ? null : (
          <View class="gap-2">
            <Label text={'扩展加载失败 · ' + messageOf(error)} lines={0} />
            <Button label="重试" press={reset} />
          </View>
        )
      }}
    >
      <Content />
    </ErrorBoundary>
  )
}
export function Surfaces(p: { slot: Slot }) {
  const list = computed(() =>
    lifecycle() === 'background'
      ? []
      : registry.entries().flatMap((e) => {
          const component = e.active()?.surfaces?.[p.slot]
          return component ? [{ id: e.id, component }] : []
        }),
  )
  return (
    <>
      {list().map((item) => (
        <View
          classList={{ 'absolute inset-0 overflow-hidden': p.slot !== 'titlebar' }}
          style={{ pointerEvents: p.slot === 'titlebar' ? 'auto' : 'none' }}
        >
          <Boundary id={item.id} component={item.component} quiet />
        </View>
      ))}
    </>
  )
}
export function PluginPage() {
  const entry = () => registry.find(current().id ?? '')
  return (
    <View class="flex-1 mx-6">
      {entry()?.active()?.Page ? (
        <Boundary id={entry()!.id} component={entry()!.active()!.Page!} />
      ) : (
        <Label text="插件已停用或页面不可用" />
      )}
    </View>
  )
}
export const preview = signal('')
export const registered = computed(() => registry.entries().flatMap((e) => e.active()?.themes ?? []))
export const selectedTheme = computed(() => registered().find((t) => t.key === (preview() || policy().theme)))
export const currentTheme = computed(() => selectedTheme() ?? registry.find(policy().theme)?.active()?.theme)
export function ThemeSurface() {
  return (
    <>
      {currentTheme() && lifecycle() !== 'background' && (
        <Boundary
          quiet
          id={selectedTheme()?.owner ?? policy().theme}
          component={currentTheme()!.Background}
        />
      )}
    </>
  )
}
export function PluginThemes(p: { width: number; edit: (key: string) => void }) {
  cleanup(() => preview.set(''))
  function apply(key: string) {
    preview.set('')
    void setTheme(key).catch((e) => toast(messageOf(e)))
  }
  const themes = computed(() => registry.entries().filter((e) => e.active()?.theme))
  return (
    <>
      {!!registered().length && (
        <View class="mt-5 gap-3">
          <Label text="插件主题" weight={650} />
          <View class="flex-row flex-wrap gap-4">
            {registered().map((t) => (
              <View class="rounded-xl p-2.5 gap-2" style={{ width: p.width, backgroundColor: '#80808016' }}>
                <View
                  class="rounded-lg overflow-hidden"
                  style={{ height: p.width * 0.52 }}
                  onPress={() => apply(t.key)}
                >
                  <Boundary id={t.owner} component={t.Preview} />
                </View>
                <View class="flex-row items-center gap-1">
                  <Label fill weight={600} text={t.name} />
                  <IconButton
                    icon="eye"
                    label={preview() === t.key ? '结束预览' : '预览'}
                    press={() => preview.set(preview() === t.key ? '' : t.key)}
                  />
                  <IconButton icon="settings" label="设置" press={() => p.edit(t.key)} />
                </View>
                <Label text={t.description} size={12} lines={2} />
                <Button
                  label={policy().theme === t.key ? '已应用' : '应用'}
                  selected={policy().theme === t.key}
                  press={() => apply(t.key)}
                />
              </View>
            ))}
          </View>
        </View>
      )}
      {!!themes().length && (
        <View class="mt-5 gap-3">
          <Label text="插件主题" weight={600} />
          <View class="flex-row flex-wrap gap-2">
            {themes().map((e) => (
              <Button
                label={e.active()!.theme!.name}
                selected={policy().theme === e.id}
                press={() => void setTheme(e.id).catch((err) => toast(messageOf(err)))}
              />
            ))}
          </View>
        </View>
      )}
    </>
  )
}
