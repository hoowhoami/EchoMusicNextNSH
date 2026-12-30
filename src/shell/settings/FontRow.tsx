import { signal } from 'nsh'
import { AppData } from 'noxus-native'
import { Select } from '../../ui/Select'
import { Soft } from '../ShellPopup'
import { PreferenceRow } from '../PreferenceRow'
const installed = signal<string[]>([])
let loading = false
function load() {
  if (loading || installed().length) return
  loading = true
  void AppData.fontFamilies()
    .then((list) => installed.set(list))
    .catch(() => {})
    .finally(() => (loading = false))
}
export function FontRow(p: {
  id: string
  title: string
  hint: string
  global?: boolean
  value: string
  change: (name: string) => void
}) {
  const items = () => {
    const defaults = p.global
      ? [{ id: '', label: '系统默认' }]
      : [
          { id: '', label: '跟随全局' },
          { id: 'system-ui', label: '系统默认' },
        ]
    const names = installed().length
      ? installed()
      : [
          'PingFang SC',
          'Hiragino Sans GB',
          'Songti SC',
          'Microsoft YaHei',
          'Arial',
          'Helvetica Neue',
          'Menlo',
        ]
    return [...defaults, ...names.map((name) => ({ id: name, label: name }))]
  }
  return (
    <PreferenceRow title={p.title} hint={p.hint}>
      {!!p.value && <Soft id={p.id + '-reset'} label="重置" press={() => p.change('')} />}
      <Select
        id={p.id}
        title={p.title}
        filterable
        width={180}
        value={p.value}
        choices={items()}
        label={items().find((v) => v.id === p.value)?.label || p.value}
        opened={load}
        change={p.change}
      />
    </PreferenceRow>
  )
}
