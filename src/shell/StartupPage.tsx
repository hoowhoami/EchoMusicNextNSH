import {
  cleanup,
  Clipboard,
  createAnimatedValue,
  effect,
  reduceMotion,
  Scroll,
  signal,
  View,
  windowSize,
} from 'nsh'
import { Application, windowState } from 'nsh/desktop'
import { TitleBar } from 'nsh/base'
import { Button, Icon, IconButton, Label } from '../ui/controls'
import { accent, dark, floatingPalette, metrics, palette as c, mix } from '../ui/theme'
import type { Startup } from './startup'

function Dot(p: { index: number; active: boolean }) {
  const y = createAnimatedValue(0)
  effect(() => {
    if (!p.active || reduceMotion()) return
    void y.keyframes([0, -8, 0], {
      duration: 800,
      delay: p.index * 150,
      easing: [0.45, 0.05, 0.55, 0.95],
      iterations: 'infinite',
    })
    return () => y.set(0)
  })
  return (
    <View
      testID={'startup-dot-' + p.index}
      class="w-2 h-2 rounded-full"
      style={{ backgroundColor: accent() + '99', transform: [{ translateY: y }] }}
    />
  )
}

function Recovery(p: { startup: Startup }) {
  const error = () => p.startup.failure()
  const heading = () => (error()?.hint ? '启动未完全就绪' : '启动失败')
  const copied = signal(false)
  let timeout: number | undefined,
    closed = false
  cleanup(() => {
    closed = true
    clearTimeout(timeout)
  })
  async function copy() {
    const details = [heading(), error()?.message, error()?.hint].filter(Boolean).join('\n')
    if ((await Clipboard.writeText(details)) === 'failed' || closed) return
    clearTimeout(timeout)
    copied.set(true)
    timeout = setTimeout(() => copied.set(false), 1600)
  }
  return (
    <View testID="startup-error" class="items-center gap-6">
      <View
        class="w-16 h-16 mb-2 items-center justify-center rounded-full"
        style={{ backgroundColor: '#ef44441a' }}
      >
        <Icon name="alert-triangle" size={32} color="#ef4444" />
      </View>
      <View class="gap-2 w-full max-w-96">
        <Label text={heading()} weight={700} color="#ef4444e6" center size={18} lineHeight={28} />
        <Label text={error()?.message ?? ''} center size={14} weight={500} lineHeight={24} lines={0} />
        {!!error()?.hint && (
          <Label text={error()!.hint} center color={c().secondary} size={12} lineHeight={20} lines={0} />
        )}
      </View>
      <View testID="startup-actions" class="mt-6 flex-row flex-wrap justify-center gap-4">
        {!!error()?.hint && <Button id="startup-force" label="仍然进入" primary press={p.startup.force} />}
        <Button id="startup-retry" label="重试启动" primary press={p.startup.retry} />
        {windowSize().width < 480 ? (
          <IconButton
            id="startup-copy"
            icon={copied() ? 'check' : 'copy'}
            glyph={14}
            label="复制详情"
            press={copy}
          />
        ) : (
          <Button id="startup-copy" icon={copied() ? 'check' : 'copy'} label="复制详情" press={copy} />
        )}
        <Button id="startup-exit" label="退出应用" press={() => Application.quit()} />
      </View>
    </View>
  )
}

export function StartupPage(p: { startup: Startup }) {
  const active = () => (windowState()?.visible ?? true) && p.startup.stage() !== 'closing'
  const failed = () => !!p.startup.failure()
  const content = () => (
    <View
      class="items-center justify-center"
      style={{ minHeight: windowSize().height, paddingVertical: failed() ? 46 : 0 }}
    >
      <View style={{ width: Math.min(480, Math.max(0, windowSize().width - 80)) }}>
        <View
          testID="startup-mark"
          class="self-center items-center justify-center w-30 h-30 mb-15"
          style={{
            borderRadius: 32,
            borderWidth: 1,
            borderColor: floatingPalette().subtleBorder,
            backgroundColor: c().panel,
            boxShadow: '0 1px 3px rgba(0,0,0,.1)',
          }}
        >
          <Label text="Echo" size={24} spacing={-1} weight={700} lineHeight={30} center />
          <Label text="MUSIC" size={16} spacing={2} weight={700} lineHeight={20} color={c().accent} center />
        </View>
        {failed() ? (
          <Recovery startup={p.startup} />
        ) : (
          <View class="gap-6">
            <View testID="startup-dots" class="self-center flex-row gap-1.5">
              {[0, 1, 2].map((index) => (
                <Dot index={index} active={active()} />
              ))}
            </View>
            <Label
              id="startup-status"
              text={p.startup.status()}
              center
              lines={0}
              spacing={0.5}
              lineHeight={19.5}
              weight={700}
              color={c().text + (dark() ? '66' : '99')}
            />
          </View>
        )}
      </View>
    </View>
  )
  return (
    <View
      testID="startup-page"
      class="absolute inset-0 overflow-hidden"
      style={{
        zIndex: 1000,
        backgroundColor: c().panel,
        backgroundImage:
          'linear-gradient(to bottom, ' + mix(c().panel, c().base, 0.5) + ', ' + c().panel + ')',
      }}
    >
      {active() && (
        <View
          testID="startup-glow"
          class="absolute"
          style={{
            width: 428,
            height: 428,
            right: -164,
            top: -164,
            pointerEvents: 'none',
            backgroundImage:
              'radial-gradient(circle, ' +
              accent() +
              (dark() ? '1a' : '0d') +
              ' 30%, ' +
              accent() +
              '00 70%)',
          }}
        />
      )}
      {failed() ? <Scroll class="flex-1">{content()}</Scroll> : content()}
      {!failed() && (
        <View class="absolute bottom-10 inset-x-0">
          <Label
            id="startup-footer"
            text="ECHOMUSIC • 音为你而生"
            center
            weight={700}
            size={12}
            spacing={1.5}
            lineHeight={18}
            color={c().text + '66'}
          />
        </View>
      )}
      <TitleBar testID="startup-title" class="absolute top-0 inset-x-0" style={{ height: metrics.title }} />
    </View>
  )
}
