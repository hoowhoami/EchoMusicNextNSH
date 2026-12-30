import {PageMemory} from '../pageMemory'
import { songWriter } from '../ui/songDataset'
import { computed, resource, signal, View } from 'nsh'
import { Music, type RankOption } from 'noxus-native'
import { normalize, type RawTrack } from '../model'
import { close, current, popup, revision, toggle, type Route } from '../state'
import { LibraryPage } from '../ui/LibraryPage'
import { Button, Label, Scroller } from '../ui/controls'
import { Select } from '../ui/Select'
import { Dialog } from '../ui/Surface'
import { ThemedCover } from '../ui/ThemedCover'

// DiscoveryService::mergeRanks. The curated order wins. The complete
// directory supplies missing metadata and the freshest publication date.
export function rankGroups(top: RankOption[], catalog: RankOption[]) {
  const details = new Map(catalog.map((rank) => [rank.id, rank]))
  const seen = new Set<string>()
  const unique = (list: RankOption[]) =>
    list.filter((rank) => rank.id && !seen.has(rank.id) && seen.add(rank.id))
  const recommended = unique(top).map((rank) => {
    const full = details.get(rank.id)
    return full
      ? {
          ...rank,
          title: rank.title || full.title,
          description: rank.description || full.description,
          frequency: rank.frequency || full.frequency,
          coverUrl: rank.coverUrl || full.coverUrl,
          publishedAt: full.publishedAt || rank.publishedAt,
        }
      : rank
  })
  return [recommended, [...recommended, ...unique(catalog)]]
}

const remembered = new PageMemory<Route, string>()
export function Ranking(p: { service?: Pick<typeof Music, 'rankDirectory' | 'rankTracks'> }) {
  const api = p.service ?? Music
  const route = current()
  const id = signal(remembered.get(route) ?? route.id ?? '')
  const group = signal(0),
    extent = signal(48)
  const top = resource(revision, () => api.rankDirectory(true))
  const catalog = resource(revision, () => api.rankDirectory(false))
  const groups = computed(() => rankGroups(top() ?? [], catalog() ?? []))
  const all = () => groups()[1]
  const selected = computed(() => all().find((rank) => rank.id === id()) ?? all()[0])
  const waiting = () => top.loading() || catalog.loading()
  const request = computed(() => (waiting() || !selected() ? null : { id: selected()!.id, rev: revision() }))
  const writer = songWriter({ keepDuplicates: true })
  const data = resource(request, async ({ id }) => {
    const db = writer.start()
    const result = (await api.rankTracks(id)) as { songs: RawTrack[]; total?: number }
    const snapshot = await writer.put(
      db,
      result.songs.map((t) => normalize(t)),
    )
    return { id, snapshot, total: result.total ?? result.songs.length }
  })
  const snapshot = () =>
    data.state() === 'ready' && data()?.id === selected()?.id ? data()?.snapshot : undefined
  const loaded = () => snapshot()?.slots.length ?? 0
  const total = () => (data()?.id === selected()?.id ? (data()?.total ?? 0) : 0)
  const description = () =>
    selected()
      ?.description.split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !/^更新频率\s*[:：]/.test(line))
      .join(' · ') ?? ''
  const directory = () => (group() === 0 ? top : catalog)
  const message = () => {
    const cause = !all().length ? catalog.error() || top.error() : data.error()
    return cause instanceof Error ? cause.message : String(cause ?? '')
  }
  function retry() {
    if (!all().length) {
      top.refetch()
      catalog.refetch()
    } else data.refetch()
  }
  let resetList = () => {}
  function choose(rank: RankOption) {
    close()
    if (rank.id === selected()?.id) return
    resetList()
    remembered.set(route, rank.id)
    id.set(rank.id)
  }
  return (
    <View class="flex-1" testID="ranking-page">
      <LibraryPage
        snapshot={snapshot()}
        detail={{
          title: '排行榜',
          type: 'RANK',
          artwork: '',
          previewTitle: '排行榜',
          subtitle: description(),
          items: [],
          count: total(),
        }}
        route={{ key: 'rank', id: selected()?.id, title: selected()?.title || '排行榜' }}
        cover={(size) => <ThemedCover size={size} icon="trophy" />}
        intro={description() ? () => toggle('rank-intro') : undefined}
        metadata={[
          total() > loaded() ? '已加载 ' + loaded() + ' 首' : '',
          selected()?.frequency ? '更新频率：' + selected()!.frequency : '',
          selected()?.publishedAt ? selected()!.publishedAt + ' 更新' : '',
        ]}
        busy={waiting() || data.loading()}
        error={message() || (!waiting() && !all().length ? '暂时没有榜单' : '')}
        retry={retry}
        tool={(pinned, reset) => (
          <Button
            id="rank-picker"
            expanded={popup() === 'rank-options'}
            plain={pinned}
            label={pinned ? '榜单' : selected()?.title || '排行榜选择'}
            disabled={!all().length}
            press={() => {
              resetList = reset
              group.set(groups()[0].some((r) => r.id === selected()?.id) ? 0 : 1)
              toggle('rank-options')
            }}
          />
        )}
      />
      <Dialog
        open={popup() === 'rank-options'}
        id="rank-options"
        title="排行榜选择"
        width={520}
        close={close}
      >
        <View class="items-start mb-1">
          <Select
            id="rank-group"
            title="榜单分类"
            value={String(group())}
            choices={[
              { id: '0', label: '推荐' },
              { id: '1', label: '全部' },
            ]}
            change={(v) => group.set(Number(v))}
          />
        </View>
        <View class="shrink" style={{ height: Math.min(320, extent() + 12) }}>
          <Scroller id="rank-choices" content={{ paddingRight: 24, paddingBottom: 12 }}>
            <View
              class="flex-row flex-wrap gap-2"
              onLayout={(e) => extent.set(Math.max(48, e.bounds.size.height))}
            >
              {groups()[group()].map((rank) => (
                <Button
                  id={'rank-option-' + rank.id}
                  optionRole="radio"
                  label={rank.title}
                  selected={rank.id === selected()?.id}
                  press={() => choose(rank)}
                />
              ))}
            </View>
            {!!directory().error() ? (
              <View class="gap-2">
                <Label text={String(directory().error())} />
                <Button label="重试" press={() => directory().refetch()} />
              </View>
            ) : (
              !groups()[group()].length && <Label text={waiting() ? '正在加载榜单…' : '暂时没有榜单'} />
            )}
          </Scroller>
        </View>
      </Dialog>
      <Dialog
        open={popup() === 'rank-intro'}
        id="rank-intro"
        title={selected()?.title || '榜单介绍'}
        width={520}
        close={close}
      >
        <View class="mr-6">
          <Label text={description()} lines={0} />
        </View>
      </Dialog>
    </View>
  )
}
