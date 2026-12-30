import { View, Image, signal } from 'nsh'
import { PopupSwitch } from '../shell/PopupControls'
import { palette as c } from '../ui/theme'
import { Icon, Label, Button, Field, Range } from '../ui/controls'
import { Frequency, validSpectrum } from './Frequency'
import type { FormBlock, Spectrum } from './echomod'
type Extended = FormBlock | { spectrum: Spectrum }
export const action = (v: unknown): v is string => typeof v === 'string' && /^[\w.-]{1,64}$/.test(v)
export const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 2048
const blockTypes = [
  'text',
  'button',
  'bars',
  'background',
  'spectrum',
  'banner',
  'actions',
  'fields',
  'heading',
  'image',
  'field',
  'toggle',
  'select',
  'slider',
]
export function singleBlock(b: object) {
  return !Array.isArray(b) && blockTypes.filter((key) => key in b).length === 1
}
export function validForm(b: Extended) {
  if ('spectrum' in b) return validSpectrum(b.spectrum)
  if ('banner' in b)
    return text(b.banner) && text(b.detail) && ['wave-sine', 'cloud', 'cast'].includes(b.icon)
  if ('actions' in b)
    return (
      Array.isArray(b.actions) &&
      b.actions.length <= 6 &&
      b.actions.every((a) => a && action(a.id) && text(a.label))
    )
  if ('fields' in b)
    return (
      Array.isArray(b.fields) &&
      b.fields.length <= 3 &&
      b.fields.every(
        (f) =>
          f &&
          typeof f === 'object' &&
          singleBlock(f) &&
          text(f.field) &&
          action(f.id) &&
          text(f.value) &&
          (f.placeholder === undefined || text(f.placeholder)),
      )
    )
  if ('heading' in b) return text(b.heading)
  if ('image' in b)
    return (
      typeof b.image === 'string' &&
      b.image.length <= 60000 &&
      /^data:image\/(png|jpeg|svg\+xml);base64,[\w+/=]+$/.test(b.image) &&
      (b.size === undefined || (Number.isFinite(b.size) && b.size >= 16 && b.size <= 400))
    )
  if (!action(b.id)) return false
  if ('field' in b)
    return text(b.field) && text(b.value) && (b.placeholder === undefined || text(b.placeholder))
  if ('toggle' in b) return text(b.toggle) && typeof b.value === 'boolean'
  if ('select' in b)
    return (
      text(b.select) &&
      text(b.value) &&
      Array.isArray(b.choices) &&
      b.choices.length <= 16 &&
      b.choices.every((c) => c && text(c.label) && action(c.id))
    )
  if ('slider' in b)
    return (
      text(b.slider) &&
      [b.min, b.max, b.value, b.step ?? 1].every(Number.isFinite) &&
      b.min < b.max &&
      b.min <= b.value &&
      b.value <= b.max &&
      (b.step ?? 1) > 0 &&
      (b.suffix === undefined || text(b.suffix))
    )
  return false
}
export function Form(p: {
  b: Extended
  prefix: string
  form: Record<string, string>
  lyric: boolean
  press: (id: string, value?: string | number | boolean) => void
}) {
  const b = p.b
  if ('spectrum' in b) return <Frequency config={b.spectrum} lyric={p.lyric} />
  if ('banner' in b)
    return (
      <View class="flex-row items-center p-4 gap-3 rounded-xl" style={{ backgroundColor: c().selected }}>
        <View
          class="w-12 h-12 rounded-full items-center justify-center"
          style={{ backgroundColor: c().panel }}
        >
          <Icon name={b.icon} size={26} color={c().accent} />
        </View>
        <View class="flex-1 gap-1">
          <Label size={17} weight={700} text={b.banner} />
          <Label lines={0} color={c().secondary} size={12} text={b.detail} />
        </View>
      </View>
    )
  if ('actions' in b)
    return (
      <View class="flex-row flex-wrap gap-2 justify-end">
        {b.actions.map((a) => (
          <Button id={p.prefix + a.id} label={a.label} primary={!!a.primary} press={() => p.press(a.id)} />
        ))}
      </View>
    )
  if ('fields' in b) {
    const wide = signal(false)
    return (
      <View
        class="gap-3"
        classList={{ 'flex-row': wide() }}
        onLayout={(e) => wide.set(e.bounds.size.width >= 460)}
      >
        {b.fields.map((f) => (
          <View classList={{ 'flex-1': wide() }}>
            <Form b={f} prefix={p.prefix} form={p.form} lyric={false} press={p.press} />
          </View>
        ))}
      </View>
    )
  }
  if ('heading' in b)
    return (
      <View class="mt-3">
        <Label weight={650} size={15} text={b.heading} />
      </View>
    )
  if ('image' in b)
    return (
      <View class="items-center">
        <Image src={b.image} style={{ width: b.size ?? 160, height: b.size ?? 160, objectFit: 'contain' }} />
      </View>
    )
  const id = p.prefix + b.id
  if ('toggle' in b)
    return (
      <View class="flex-row items-center gap-3">
        <Label fill text={b.toggle} />
        <PopupSwitch id={id} label={b.toggle} checked={b.value} change={(v) => p.press(b.id, v)} />
      </View>
    )
  if ('select' in b)
    return (
      <View class="gap-2">
        <Label text={b.select} />
        <View class="flex-row flex-wrap gap-1">
          {b.choices.map((c) => (
            <Button
              small
              id={id + '-' + c.id}
              label={c.label}
              selected={c.id === b.value}
              press={() => p.press(b.id, c.id)}
            />
          ))}
        </View>
      </View>
    )
  if ('slider' in b) {
    const preview = signal(b.value)
    return (
      <View class="gap-1">
        <View class="flex-row">
          <Label fill text={b.slider} />
          <Label text={String(+preview().toFixed(2)) + (b.suffix ?? '')} />
        </View>
        <Range
          label={b.slider}
          min={b.min}
          max={b.max}
          step={b.step ?? 1}
          value={b.value}
          set={(v) => p.press(b.id, v)}
          preview={preview.set}
        />
      </View>
    )
  }
  const value = signal(p.form[b.id] ?? b.value)
  return (
    <View class="gap-1">
      <Label text={b.field} />
      <Field
        id={id}
        masked={!!b.secret}
        value={value()}
        placeholder={b.placeholder ?? b.field}
        change={(v) => {
          p.form[b.id] = v.slice(0, 2048)
          value.set(p.form[b.id])
        }}
        submit={(v) => p.press(b.id, v)}
      />
    </View>
  )
}
