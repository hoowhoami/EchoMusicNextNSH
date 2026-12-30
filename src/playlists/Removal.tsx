import { View } from 'nsh'
import { Body, Failure, Note } from '../profile/Surface'
import { Soft } from '../shell/ShellPopup'

export function Removal(p: {
  id: string
  description: string
  label: string
  error?: string
  busy: boolean
  batch?: boolean
  cancel: () => void
  submit: () => void
}) {
  return (
    <>
      <Body id={p.id + 'Body'}>
        <Note text={p.description} size={14} />
        <Failure text={p.error ?? ''} />
      </Body>
      <View class="flex-row items-center justify-end mr-6 mt-2" style={{ gap: p.batch ? 8 : 5 }}>
        <Soft strong id={p.id + 'Cancel'} label="取消" height={36} disabled={p.busy} press={p.cancel} />
        <Soft
          strong
          id={p.id}
          height={36}
          tone="danger"
          label={p.busy && !p.batch ? '处理中…' : p.label}
          loading={p.batch && p.busy}
          disabled={p.busy}
          press={p.submit}
        />
      </View>
    </>
  )
}
