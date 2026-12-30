import { CoverPicture, coverRequest, coverUrl } from './coverSource'
import { Spinner } from './Spinner'
import { rounded } from './hit'
import {
  computed,
  Video,
  Image,
  keymap,
  linkedSignal,
  Overlay,
  signal,
  View,
  type Point,
  type ViewRef,
} from 'nsh'
import { Icon, IconButton, Label } from './controls'
import { palette as c } from './theme'
import { outsidePress } from './overlay'

const rest = { steps: 0, x: 0, y: 0 }
const clamp = (x: number, limit: number) => Math.max(-limit, Math.min(limit, x))
const scale = (steps: number) => 1.2 ** steps

// Keep the pixel under the focal point fixed until an edge reaches the stage.
function zoomAt(from: typeof rest, by: number, at: Point) {
  const steps = Math.max(-4, Math.min(10, from.steps + by))
  const ratio = scale(steps - from.steps)
  return {
    steps: Math.abs(steps) < 1e-6 ? 0 : steps,
    x: at.x + (from.x - at.x) * ratio,
    y: at.y + (from.y - at.y) * ratio,
  }
}
function ImagePreview(p: { source: string; fallback: string; title: string; close: () => void }) {
  const stage = signal({ width: 1, height: 1 })
  const image = signal({ width: 1, height: 1 })
  const src = signal(p.source)
  const state = signal<'loading' | 'ready' | 'failed'>('loading')
  const pose = signal(rest)
  const fit = () => Math.min(stage().width / image().width, stage().height / image().height)
  function frame(at: typeof rest) {
    const width = image().width * fit() * scale(at.steps)
    const height = image().height * fit() * scale(at.steps)
    return {
      width,
      height,
      steps: at.steps,
      x: clamp(at.x, Math.max(0, (width - stage().width) / 2)),
      y: clamp(at.y, Math.max(0, (height - stage().height) / 2)),
    }
  }
  const picture = computed(() => frame(pose()))
  const center = () => ({ x: stage().width / 2, y: stage().height / 2 })
  function zoom(by: number, point = center()) {
    const { x, y } = center()
    pose.set(frame(zoomAt(picture(), by, { x: point.x - x, y: point.y - y })))
  }
  // Component-scoped bindings also work after focusing a toolbar button.
  keymap.bind({
    plus: () => zoom(1),
    'shift+plus': () => zoom(1),
    minus: () => zoom(-1),
    'shift+minus': () => zoom(-1),
    '0': () => pose.set(rest),
  })
  let focus!: ViewRef
  let origin: Point | undefined
  function pan(by: Point) {
    const at = picture()
    pose.set(frame({ ...at, x: at.x + by.x, y: at.y + by.y }))
  }
  const onOutside = outsidePress(p.close)
  return (
    <Overlay
      class="absolute inset-0 items-center justify-center"
      style={{ backgroundColor: '#00000073', padding: 40 }}
      onPressOutside={onOutside}
      onCancel={p.close}
    >
      <View class="absolute inset-0" onPress={p.close} />
      <View
        class="w-full h-full rounded-xl p-4 gap-3"
        testID="image-preview"
        style={{ maxWidth: 860, maxHeight: 712, backgroundColor: c().panel }}
      >
        <View class="flex-row items-center gap-2">
          <Label text={p.title} size={17} weight={600} fill />
          <Label text={Math.round(scale(pose().steps) * 100) + '%'} size={12} color={c().secondary} />
          <IconButton icon="minus" label="缩小" size={28} glyph={16} press={() => zoom(-1)} />
          <IconButton icon="plus" label="放大" size={28} glyph={16} press={() => zoom(1)} />
          <IconButton icon="refresh" label="还原" size={28} glyph={16} press={() => pose.set(rest)} />
          <IconButton icon="x" label="关闭" size={28} glyph={16} press={p.close} />
        </View>
        <View
          class="flex-1 overflow-hidden rounded-md items-center justify-center"
          testID="preview-stage"
          focusable
          ref={(v) => (focus = v)}
          style={{ cursor: pose().steps > 0 ? 'grab' : 'default', backgroundColor: c().muted }}
          onLayout={(e) => {
            stage.set(e.bounds.size)
            focus.focus()
          }}
          onWheel={(e) => {
            if (e.deltaMode === 'lines' || e.modifiers.control)
              zoom(clamp(-e.delta.y / (e.deltaMode === 'lines' ? 3 : 100), 3), e.position)
            else pan({ x: -e.delta.x, y: -e.delta.y })
          }}
          onPinch={(e) => {
            if (e.delta > -1) zoom(Math.log(1 + e.delta) / Math.log(1.2), e.position)
          }}
          onTouchStart={(e) => {
            origin = { x: e.pageX, y: e.pageY }
          }}
          onTouchMove={(e) => {
            if (origin && pose().steps > 0) pan({ x: e.pageX - origin.x, y: e.pageY - origin.y })
            origin = { x: e.pageX, y: e.pageY }
          }}
          onTouchEnd={() => {
            origin = undefined
          }}
          onTouchCancel={() => {
            origin = undefined
          }}
          onPress={(e) => {
            if (e.clickCount === 2) pose.set(rest)
          }}
        >
          {state() === 'failed' ? (
            <Label text="图片加载失败" />
          ) : (
            <Image
              testID="preview-image"
              src={src()}
              style={{
                position: 'absolute',
                pointerEvents: 'none',
                objectFit: 'contain',
                width: picture().width,
                height: picture().height,
                left: (stage().width - picture().width) / 2 + picture().x,
                top: (stage().height - picture().height) / 2 + picture().y,
              }}
              onLoad={(e) => {
                if (e.size.width && e.size.height) image.set(e.size)
                state.set('ready')
              }}
              onError={() => {
                if (src() !== p.fallback) src.set(p.fallback)
                else state.set('failed')
              }}
            />
          )}
          {state() === 'loading' && <Spinner id="preview-spinner" tint={c().accent} />}
        </View>
      </View>
    </Overlay>
  )
}

export function DetailArtwork(p: {
  album?: boolean
  video?: string[]
  source: string
  active?: boolean
  title: string
  size: number
  round?: boolean
  radius?: number
}) {
  const index = linkedSignal(() => {
    p.video
    return 0
  })
  const request = coverRequest(
    () => p.source,
    () => p.size,
    () => p.size,
    () => p.active !== false,
  )
  return (
    <View
      class="items-center justify-center overflow-hidden"
      style={{
        width: p.size,
        height: p.size,
        backgroundColor: c().muted,
        borderRadius: p.round ? p.size / 2 : (p.radius ?? 10),
      }}
    >
      {!request.loaded() && (
        <Icon name={p.round ? 'user' : p.album ? 'vinyl' : 'music'} size={p.size / 2} color={c().secondary} />
      )}
      <CoverPicture request={request} />
      {!!p.video?.[index()] && (
        <Video
          class="absolute inset-0 w-full h-full"
          style={{ objectFit: 'cover', pointerEvents: 'none' }}
          muted
          paused={false}
          controls={false}
          repeat
          src={p.video?.[index()]}
          poster={request.src()}
          onError={() => index.update((i) => i + 1)}
        />
      )}
      {request.loaded() && (
        <CoverPreviewButton
          radius={p.radius}
          round={p.round}
          source={p.source}
          title={p.title}
          size={p.size}
        />
      )}
    </View>
  )
}

// The parent owns image readiness. Only mount the viewer on demand.
export function CoverPreviewButton(p: {
  source: string
  title: string
  size: number
  round?: boolean
  radius?: number
}) {
  const inside = signal(false)
  const radius = () => Math.min(p.size / 2, p.round ? p.size / 2 : (p.radius ?? 10))
  const contains = (point: Point) => rounded(point, p.size, p.size, radius())
  const opened = linkedSignal(() => {
    p.source
    return false
  })
  return (
    <>
      <View
        testID="cover-preview-button"
        role="button"
        accessibilityLabel={'预览' + p.title}
        class="absolute inset-0 items-center justify-center transition-opacity duration-120"
        classList={{ 'cursor-pointer': inside() }}
        style={{ backgroundColor: '#44000000', opacity: inside() ? 1 : 0, borderRadius: radius() }}
        activeStyle={{ backgroundColor: '#66000000' }}
        onMouseEnter={(e) => inside.set(contains(e.position))}
        onMouseMove={(e) => inside.set(contains(e.position))}
        onMouseLeave={() => inside.set(false)}
        focusVisibleStyle={{ opacity: 1 }}
        onPress={(e) => {
          if (e.clickCount === 0 || contains(e.position)) opened.set(true)
        }}
      >
        <Icon name="arrows-maximize" size={Math.min(32, p.size / 2)} color="#ffffff" />
      </View>
      {opened() && (
        <ImagePreview
          title={p.title}
          source={coverUrl(p.source, 1600)}
          fallback={p.source.replace('{size}', '480')}
          close={() => opened.set(false)}
        />
      )}
    </>
  )
}
