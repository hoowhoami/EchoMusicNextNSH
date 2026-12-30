import { computed, linkedSignal, View } from 'nsh'
import { current } from '../state'
import { account, locateResume, song } from '../music'
import { records, suggestion, resumePosition } from '../resume'
import { sourceFor } from '../queue'
import { clock } from '../model'
import { Label, IconButton, Button } from '../ui/controls'
import { palette as c } from '../ui/theme'
import { engine } from './enginePreferences'
export function ResumeCard() {
  const hidden = linkedSignal(() => {
    current()
    account()
    return false
  })
  const card = computed(() => {
    const config = engine(),
      route = current(),
      owner = account()?.id ?? ''
    if (!config.remember || hidden()) return
    const history = route.key === 'history'
    if (!history && !config.resumeCards) return
    const candidate = suggestion()
    if (
      !history &&
      config.resumeList &&
      candidate &&
      candidate.owner === owner &&
      song()?.key === candidate.track.key
    )
      return candidate
    const key = sourceFor(route).key
    const term = route.title?.trim().toLowerCase()
    return records().find(
      (v) =>
        v.owner === owner &&
        resumePosition(v.position, v.duration) > 0 &&
        (history ||
          (config.resumeDetail && v.key === key) ||
          (config.resumeSearch &&
            route.key === 'search' &&
            term &&
            [v.track.title, v.track.artist, v.track.album, v.source.title].some((s) =>
              s?.toLowerCase().includes(term),
            ))),
    )
  })
  function dismiss() {
    suggestion.set(null)
    hidden.set(true)
  }
  return (
    <>
      {card() && (
        <View
          testID="resume-card"
          class="mx-5 my-1 px-3 py-2 flex-row items-center gap-2 rounded-lg"
          style={{ backgroundColor: c().muted }}
        >
          <View class="flex-1 min-w-0 gap-1">
            <Label text={card()!.track.title} weight={600} size={13} />
            <Label
              size={12}
              color={c().secondary}
              text={card()!.source.title + ' · 上次听到 ' + clock(card()!.position)}
            />
          </View>
          <Button
            small
            label={engine().resumeAuto ? '继续播放' : '定位到歌曲'}
            press={() => {
              const row = card()
              dismiss()
              if (row) void locateResume(row)
            }}
          />
          <IconButton label="关闭续播卡" icon="x" size={28} glyph={14} press={dismiss} />
        </View>
      )}
    </>
  )
}
