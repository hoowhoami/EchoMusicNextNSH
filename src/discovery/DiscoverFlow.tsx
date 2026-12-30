import { cleanup, computed, keymap, linkedSignal, resource, signal, untracked, View } from 'nsh'
import {
  activeQueue,
  flowAppending,
  like,
  likeState,
  loading,
  playing,
  playFlow,
  playPause,
  skip,
  song,
} from '../music'
import { playbackPage, popup, revision } from '../state'
import { CoverPicture, coverRequest } from '../ui/coverSource'
import { Button, IconButton, Label, Tag } from '../ui/controls'
import { Select } from '../ui/Select'
import { OptionPicker } from '../ui/OptionPicker'
import { palette as c } from '../ui/theme'
import { Spinner } from '../ui/Spinner'
import { Status } from '../ui/Library'
import {
  flowKey,
  flowChoice,
  flowModes,
  flowTitle,
  nextBatch,
  scenes,
  chooseFlow,
  type FlowChoice,
} from './flowSource'

// Only a preview batch lives here. Once selected, navigation follows the
// shared SQLite queue, including transport changes made outside this page.
export function DiscoverFlow() {
  const size = signal({ width: 920, height: 602 })
  const narrow = () => size().width <= 600
  const short = () => size().height <= 420
  const inset = () => (narrow() ? 18 : 24)
  const active = () => activeQueue().source.key === flowKey && !!song()
  const initial = untracked(revision)
  const request = linkedSignal(() => ({
    version: revision(),
    choice: untracked(flowChoice),
    follow: revision() === initial && untracked(active),
    replace: false,
  }))
  const directory = resource(() => (request().choice.mode === 'standard' ? request().version : null), scenes)
  const options = () => [
    { id: '', label: '默认' },
    ...(directory() ?? []).map((s) => ({ id: s.id, label: s.name })),
  ]
  const label = () => options().find((s) => s.id === request().choice.scene)?.label || '默认'
  const follow = () => request().follow && active()
  let alive = true
  cleanup(() => {
    alive = false
  })
  const preview = resource(
    () => {
      const target = request()
      if (follow()) return null
      if (target.choice.mode === 'standard' && target.choice.scene && directory.loading()) return null
      return { target, tag: directory()?.find((s) => s.id === target.choice.scene)?.tagid }
    },
    async ({ target, tag }, { signal: abort }) => {
      const before = untracked(activeQueue)
      const batch = await nextBatch({
        choice: target.choice,
        page: 1,
        hashes: [],
        tag: tag && tag > 0 ? tag : undefined,
      })
      if (!batch.tracks.length) throw Error('暂时没有推荐歌曲')
      if (
        alive &&
        !abort.aborted &&
        target === request() &&
        target.replace &&
        active() &&
        before === activeQueue()
      ) {
        await playFlow(batch.tracks, 0, batch.cursor)
        if (alive && request() === target) request.set({ ...target, follow: true, replace: false })
      }
      return { target, ...batch }
    },
  )
  const batch = () => (preview()?.target === request() ? preview() : undefined)
  const index = () => (follow() ? activeQueue().index : 0)
  const count = () => (follow() ? activeQueue().count : (batch()?.tracks.length ?? 0))
  const track = computed(() => (follow() ? song() : batch()?.tracks[0]))
  const isCurrent = () => active() && track()?.key === song()?.key
  const live = () => isCurrent() && playing()
  const favorite = likeState(track)
  const artwork = coverRequest(
    () => track()?.artwork || track()?.cover,
    () => size().width,
    () => size().height,
  )
  function select(choice: FlowChoice) {
    if (choice.mode === request().choice.mode && choice.scene === request().choice.scene) return
    chooseFlow(choice)
    request.set({ choice, version: revision(), follow: false, replace: active() })
  }
  async function start(i: number) {
    const list = batch()
    if (!list || !list.tracks[i]) return
    await playFlow(list.tracks, i, list.cursor)
    if (alive && request() === list.target && active())
      request.set({ ...list.target, follow: true, replace: false })
  }
  function move(step: number) {
    if (flowAppending() || (step < 0 && index() <= 0)) return
    if (follow()) void skip(step)
    else if (count() > 1) void start(1)
    else if (count())
      void start(0).then(() => {
        if (alive && follow()) void skip(1)
      })
    else if (preview.error()) preview.refetch()
  }
  const key = (delta: number) => () => {
    if (!popup() && !playbackPage()) move(delta)
  }
  keymap.bind({ up: key(-1), down: key(1), pageup: key(-1), pagedown: key(1) }, { when: 'notEditing' })
  let last = -Infinity
  const font = () => (narrow() || short() ? 24 : 32)
  return (
    <View
      testID="flow-page"
      class="flex-1 min-h-0 overflow-hidden"
      onLayout={(e) => size.set(e.bounds.size)}
      onWheel={(e) => {
        const dy = e.delta.y
        if (popup() || Math.abs(dy) < (e.deltaMode === 'lines' ? 1 : 24) || Date.now() - last < 420) return
        last = Date.now()
        move(dy > 0 ? 1 : -1)
      }}
      style={{ backgroundColor: c().panel }}
    >
      <CoverPicture request={artwork} id="flow-artwork" position="center 35%" />
      {!!track() && (
        <View
          class="absolute bottom-0 inset-x-0"
          style={{
            height: Math.min(300, size().height),
            pointerEvents: 'none',
            backgroundImage:
              'linear-gradient(to bottom, ' + c().panel + '00, ' + c().panel + '73 60%, ' + c().panel + 'c7)',
          }}
        />
      )}
      <View
        class="absolute inset-x-0 h-9 flex-row items-center gap-3"
        style={{ top: narrow() ? 16 : 20, paddingHorizontal: inset() }}
      >
        <Label text={flowTitle} size={18} weight={700} lineHeight={25.2} fill />
        {request().choice.mode === 'standard' && (
          <OptionPicker
            id="flow-scene"
            title="选择场景"
            label={label()}
            choices={[{ items: options() }]}
            value={request().choice.scene}
            change={(scene) => select({ ...request().choice, scene })}
          />
        )}
        <Select
          id="flow-mode"
          width={128}
          title="听歌模式"
          value={request().choice.mode}
          choices={flowModes}
          change={(mode) => select({ ...request().choice, mode })}
        />
      </View>
      <View
        class="absolute inset-x-0 flex-row items-end"
        style={{
          paddingHorizontal: inset(),
          top: short() ? 68 : narrow() ? 76 : 88,
          bottom: short() ? 28 : narrow() ? 32 : 40,
          gap: narrow() ? 20 : 32,
        }}
      >
        {track() ? (
          <>
            <View class="flex-1 min-w-0">
              <View class="gap-2.5" style={{ maxWidth: 680 }}>
                <View class="flex-row gap-2 items-center mb-1">
                  <Label
                    id="flow-progress"
                    text={index() + 1 + ' / ' + count()}
                    lineHeight={19.5}
                    color={c().secondary}
                  />
                  {track()?.vip && <Tag text="VIP" color={c().accent} />}
                  {track()?.lossless && <Tag text="SQ" color={c().secondary} />}
                </View>
                <Label
                  id="flow-title"
                  text={track()?.title ?? ''}
                  lines={2}
                  size={font()}
                  lineHeight={font() * 1.3}
                  weight={700}
                />
                <Label text={track()?.artist ?? ''} size={narrow() ? 14 : 16} color={c().secondary} />
                {!!track()?.album && (
                  <Label text={track()?.album ?? ''} lineHeight={19.5} color={c().secondary} />
                )}
              </View>
            </View>
            <View testID="flow-actions" class="w-13 items-center" style={{ gap: short() ? 6 : 12 }}>
              <IconButton
                id="flow-prev"
                icon="chevron-up"
                size={36}
                glyph={22}
                label="上一首"
                disabled={index() <= 0}
                press={() => move(-1)}
              />
              <IconButton
                id="flow-like"
                icon={favorite() ? 'heart-filled' : 'heart'}
                size={36}
                glyph={22}
                color={favorite() ? '#ef4444' : undefined}
                label={favorite() ? '取消收藏' : '收藏'}
                press={() => track() && like(track()!)}
              />
              <IconButton
                id="flow-play"
                round
                icon={live() ? 'pause' : 'play'}
                size={52}
                glyph={26}
                color={c().text}
                loading={isCurrent() && loading()}
                label={live() ? '暂停' : '播放'}
                disabled={isCurrent() && loading()}
                press={() => (isCurrent() ? playPause() : start(0))}
              />
              <IconButton
                id="flow-next"
                icon="chevron-down"
                size={36}
                glyph={22}
                label="下一首"
                disabled={flowAppending()}
                press={() => move(1)}
              />
              {flowAppending() && (
                <View class="absolute -bottom-6">
                  <Spinner id="flow-more-spinner" kind="playback" diameter={16} tint={c().icon} />
                </View>
              )}
            </View>
          </>
        ) : (
          <View class="flex-1 h-full">
            {preview.error() ? (
              <Status title="暂时无法加载推荐歌曲">
                <Label text="内容还没能加载出来，请稍后重试。" size={12} color={c().secondary} />
                <Button label="重新加载" icon="refresh" press={() => preview.refetch()} />
              </Status>
            ) : (
              <View class="flex-1 flex-row items-center justify-center gap-3">
                <Spinner id="flow-spinner" kind="playback" diameter={24} tint={c().accent} />
                <Label text="正在获取推荐" size={14} color={c().secondary} />
              </View>
            )}
          </View>
        )}
      </View>
    </View>
  )
}
