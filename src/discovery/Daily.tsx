import {PageMemory} from '../pageMemory'
import { songWriter, type Snapshot } from '../ui/songDataset'
import { cleanup, computed, linkedSignal, resource, signal, View } from 'nsh'
import { normalize, type RawTrack } from '../model'
import { query } from '../music'
import { current, type Route, revision, toast } from '../state'
import { Button } from '../ui/controls'
import { LibraryPage } from '../ui/LibraryPage'
import { ThemedCover } from '../ui/ThemedCover'
import { Select } from '../ui/Select'
import { additions, dailyDate, historyDays, type HistoryDay } from './dailyModel'

type Day = HistoryDay & { iso: string }
type Response = { date?: string; subtitle?: string; songs: RawTrack[] }
const tracks = (data: Response) => data.songs.map((row) => normalize(row))
const historySelection = new PageMemory<Route, Day>()
export function Daily(p: { source?: typeof query }) {
  const fetch = p.source ?? query
  const opened = signal(false)
  const directory = resource(
    () => (opened() ? revision() : null),
    async () => (await fetch<{ days: HistoryDay[] }>('everyday_history', { mode: 'list' })).days,
  )
  const currentSongs = songWriter({ keepDuplicates: true })
  const pastSongs = songWriter({ keepDuplicates: true })
  const today = resource(revision, async () => {
    const db = currentSongs.start()
    const result = await fetch<Response>('everyday_recommend')
    const songs = tracks(result)
    const snapshot = await currentSongs.put(db, songs)
    return { snapshot, ids: songs.map((t) => t.id), date: dailyDate(result.date), subtitle: result.subtitle }
  })
  const route = current()
  const selected = signal<Day | null>(historySelection.get(route) ?? null)
  cleanup(() => {
    const day = selected()
    if (day) historySelection.set(route, day)
    else historySelection.delete(route)
  })
  const past = resource(
    () => (selected() ? { day: selected()!, revision: revision() } : null),
    async ({ day }) =>
      pastSongs.put(
        pastSongs.start(),
        tracks(
          await fetch<Response>('everyday_history', {
            mode: 'song',
            date: day.date,
            history_name: day.history_name,
          }),
        ),
      ),
  )
  const extra = linkedSignal<Snapshot | null>(() => {
    today()
    return null
  })
  const adding = signal(false)
  let alive = true
  cleanup(() => {
    alive = false
  })
  async function more() {
    const base = today(),
      version = revision()
    if (!base || adding() || extra() || selected()) return
    adding.set(true)
    try {
      const batch = tracks(await fetch<Response>('everyday_more'))
      if (!alive || today() !== base || revision() !== version || selected()) return
      const fresh = additions(base.ids, batch)
      const combined = await currentSongs.put(base.snapshot.db, fresh, base.snapshot)
      if (!alive || today() !== base || revision() !== version || selected()) return
      extra.set(combined)
      toast(
        fresh.length
          ? '已追加 ' + fresh.length + ' 首 VIP 推荐'
          : batch.length
            ? '推荐歌曲已在列表中'
            : '今天暂无更多 VIP 推荐',
      )
    } catch (e) {
      if (alive && today() === base && revision() === version && !selected()) toast(String(e))
    } finally {
      if (alive) adding.set(false)
    }
  }
  const source = () => (selected() ? past : today)
  const snapshot = () =>
    source().state() !== 'ready' ? undefined : selected() ? past() : (extra() ?? today()?.snapshot)
  const days = computed(() => historyDays(directory() ?? [], today()?.date ?? ''))
  const date = () => selected()?.iso || today()?.date || ''
  return (
    <View class="flex-1" testID="daily-page">
      <LibraryPage
        snapshot={snapshot()}
        detail={{
          type: 'RECOMMEND',
          title: '每日推荐',
          subtitle: selected() ? '历史推荐' : today()?.subtitle || '为你量身定制的每日歌单',
          items: [],
          artwork: '',
          previewTitle: '每日推荐',
        }}
        metadata={date() ? [date() + ' 推荐'] : []}
        route={{ key: 'daily', id: selected()?.iso, title: selected() ? '历史推荐 ' + date() : '每日推荐' }}
        cover={(size) => (
          <ThemedCover size={size} day={String(Number(date().slice(-2)) || new Date().getDate())} />
        )}
        busy={source().loading()}
        error={String(source().error() ?? '')}
        retry={() => source().refetch()}
        actions={(pinned, reset) => (
          <Select
            id="daily-history"
            popupId="daily-dates"
            width={140}
            plain={pinned}
            title="历史推荐"
            opened={() => opened.set(true)}
            label={selected()?.iso || '历史推荐'}
            value={selected()?.iso || ''}
            choices={[{ id: '', label: '今天' }, ...days().map((day) => ({ id: day.iso, label: day.iso }))]}
            change={(iso) => {
              reset()
              selected.set(days().find((day) => day.iso === iso) ?? null)
            }}
            message={
              directory.loading()
                ? '正在加载…'
                : directory.error()
                  ? '加载失败，点击重试'
                  : days().length
                    ? ''
                    : '暂无历史推荐'
            }
            retry={directory.error() ? () => directory.refetch() : undefined}
          />
        )}
        tool={(pinned) =>
          !selected() &&
          today.state() === 'ready' && (
            <Button
              id="daily-more"
              label={extra() ? '已追加' : adding() ? '正在追加…' : 'VIP +30'}
              selected
              small={pinned}
              disabled={!!extra() || adding()}
              press={more}
            />
          )
        }
      />
    </View>
  )
}
