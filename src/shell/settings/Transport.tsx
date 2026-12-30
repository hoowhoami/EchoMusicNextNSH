import { signal, View } from 'nsh'
import { Input } from 'nsh/base'
import { engine, setEngine, dnsProviders, proxyModes } from '../enginePreferences'
import { PreferenceRow, Rule } from '../PreferenceRow'
import { Select } from '../../ui/Select'
import { Soft } from '../ShellPopup'
import { Label } from '../../ui/controls'
import { floatingPalette as c } from '../../ui/theme'
import { NumberRow } from '../ExtraPreferences'
const dnsNames = ['跟随系统', '关闭 DoH', 'Cloudflare', 'Google', 'Quad9', '阿里云 DNS', 'DNSPod', '自定义']
const proxyNames = ['直接连接', '跟随系统', '手动代理', '本机 HTTP 代理']
export function Transport() {
  const raw = engine()
  const dns = signal(raw.dns),
    endpoint = signal(raw.endpoint),
    mode = signal(raw.mode),
    rules = signal(raw.rules),
    bypass = signal(raw.bypass),
    error = signal(''),
    busy = signal(false)
  const changed = () =>
    dns() !== engine().dns ||
    mode() !== engine().mode ||
    endpoint() !== engine().endpoint ||
    rules() !== engine().rules ||
    bypass() !== engine().bypass
  async function apply() {
    if (busy()) return
    error.set('')
    if (
      dns() === 'custom' &&
      (!/^https:\/\/[^\s/]+\//i.test(endpoint().trim()) || endpoint().includes('@'))
    ) {
      error.set('请填写不含凭证的 HTTPS 地址')
      return
    }
    if (
      mode() === 'manual' &&
      (!/^(?:https?|socks5h?):\/\/[^\s/]+\/?$/i.test(rules().trim()) || rules().includes('@'))
    ) {
      error.set('请填写不含凭证的 HTTP、HTTPS 或 SOCKS5 代理地址')
      return
    }
    busy.set(true)
    if (mode() !== 'manual') {
      rules.set('')
      bypass.set('')
    }
    if (dns() !== 'custom') endpoint.set('')
    rules.set(rules().trim())
    bypass.set(bypass().trim())
    endpoint.set(endpoint().trim())
    await setEngine({
      dns: dns(),
      mode: mode(),
      endpoint: endpoint(),
      rules: rules(),
      bypass: bypass(),
      ...(mode() !== 'local' ? { port: 0 } : {}),
    })
    busy.set(false)
    if (changed()) error.set('网络设置未应用，请检查地址和端口')
  }
  function input(title: string, id: string, placeholder: string, value: typeof rules) {
    return (
      <PreferenceRow title={title} hint={placeholder}>
        <Input
          testID={id}
          accessibilityLabel={title}
          value={value()}
          maxLength={2048}
          placeholder={placeholder}
          onChange={(e) => value.set(e.value)}
          onSubmit={apply}
          style={{
            width: 210,
            height: 34,
            borderRadius: 6,
            backgroundColor: c().muted,
            color: c().text,
            fontSize: 12,
            paddingHorizontal: 10,
          }}
        />
      </PreferenceRow>
    )
  }
  return (
    <>
      <PreferenceRow
        title="安全 DNS（DoH）"
        hint={
          ['system', 'off'].includes(dns())
            ? '使用系统 DNS 解析域名'
            : '接口与音频直连使用所选服务商加密解析域名。使用代理时可能由代理解析。'
        }
      >
        <Select
          id="dns-provider"
          width={180}
          title="安全 DNS 服务商"
          choices={dnsProviders.map((id, i) => ({ id, label: dnsNames[i] }))}
          value={dns()}
          change={dns.set}
        />
      </PreferenceRow>
      <Rule />
      {dns() === 'custom' && (
        <>
          {input('自定义 DoH 地址', 'dns-url', 'https://dns.example/dns-query', endpoint)}
          <Rule />
        </>
      )}
      <PreferenceRow title="网络代理" hint="适用于新发起的曲库接口和音频请求">
        <Select
          id="proxy-mode"
          width={180}
          title="网络代理模式"
          choices={proxyModes.map((id, i) => ({ id, label: proxyNames[i] }))}
          value={mode()}
          change={mode.set}
        />
      </PreferenceRow>
      {mode() === 'manual' && (
        <>
          <Rule />
          {input('代理规则', 'proxy-rules', 'http://127.0.0.1:7890', rules)}
          <Rule />
          {input('不代理地址', 'proxy-bypass', '多个域名或 IP 用逗号分隔', bypass)}
        </>
      )}
      {changed() && (
        <View class="gap-2">
          <View class="flex-row justify-end gap-2">
            <Soft
              label="取消更改"
              disabled={busy()}
              press={() => {
                const v = engine()
                dns.set(v.dns)
                mode.set(v.mode)
                endpoint.set(v.endpoint)
                rules.set(v.rules)
                bypass.set(v.bypass)
                error.set('')
              }}
            />
            <Soft
              selected
              label="应用网络设置"
              id="network-apply"
              loading={busy()}
              disabled={busy()}
              press={apply}
            />
          </View>
          {!!error() && <Label size={12} lines={0} text={error()} />}
        </View>
      )}
      {mode() === 'local' && engine().mode === 'local' && (
        <>
          <Rule />
          <NumberRow
            name="port"
            title="本机 HTTP 代理端口"
            hint="连接 127.0.0.1，设为 0 时直连"
            min={0}
            max={65535}
            step={1}
            unit=""
          />
        </>
      )}
    </>
  )
}
