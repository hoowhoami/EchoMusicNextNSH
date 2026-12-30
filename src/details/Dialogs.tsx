import { Clipboard, cleanup, computed, List, resource, signal, View } from 'nsh'
import { PlaylistEditor } from '../playlists/Editor'
import type { ListEdit } from 'noxus-native'
import { account, playSource, playSingle, singleSelection } from '../music'
import { songWriter, sessionSource, type Snapshot } from '../ui/songDataset'
import { dataWindow, listSlots } from '../ui/dataWindow'
import { clock, normalize, type Track, type RawTrack } from '../model'
import { artistBlockRevision, close, current, go, playlistRevision, popup, toggle, toast, travel } from '../state'
import { trackActions, TrackDialogs } from './TrackActions'
import { Button, Cover, Icon, Label, Scroller } from '../ui/controls'
import { scrollTheme } from '../ui/Page'
import { palette as c } from '../ui/theme'
import { songMenu } from '../ui/songMenu'
import { Status } from '../ui/Library'
import { Dialog } from '../ui/Surface'
import { continuation, More } from '../discovery/paging'
import type { Detail } from './data'
import { message, shareText, type Credit } from './model'

export function commands(d: Detail) {
  const busy = signal(false),
    error = signal('')
  const collected = () => d.entry()?.kind === 'collected'
  let alive = true
  cleanup(() => {
    alive = false
  })
  function signed() {
    if (d.signedIn()) return true
    go('login')
    return false
  }
  async function run(task: () => Promise<unknown>, done: () => void) {
    if (busy() || !signed()) return
    busy.set(true)
    error.set('')
    const source = popup()
    try {
      await task()
      if (!alive || current() !== d.route) return
      if (source && popup() === source) close()
      done()
    } catch (e) {
      if (alive) {
        error.set(message(e))
        toast(message(e))
      }
    } finally {
      if (alive) busy.set(false)
    }
  }
  function artist(block: boolean) {
    if (!signed()) return
    const status = d.relation()
    if (!status) {
      d.relation.refetch()
      toast('正在同步歌手状态')
      return
    }
    void run(
      async () => {
        await d.api.changeArtist(status.owner, d.id, d.title(), block, block ? !status.blocked : !status.following)
        if (block) artistBlockRevision.update((n) => n + 1)
      },
      () => {
        if (!block) d.relation.refetch()
      },
    )
  }
  function changed() {
    playlistRevision.update((n) => n + 1)
    d.reload()
  }
  function edit(command: string, fields: Partial<ListEdit> = {}) {
    const row = d.entry(),
      library = d.library()
    if (!row || !library) return
    const input: ListEdit = {
      title: '',
      tags: '',
      description: '',
      files: [],
      cover: '',
      position: 0,
      date: 0,
      ...fields,
      owner: library.owner,
      command,
      cloud: row.cloud_list_id,
      revision: library.total_revision,
    }
    void run(
      () => d.api.changePlaylist(input),
      () => {
        if (command === 'uncollect' && d.cloud) {
          playlistRevision.update((n) => n + 1)
          travel(-1)
        } else changed()
      },
    )
  }
  function collect() {
    if (!signed()) return
    const library = d.library()
    if (!library) {
      d.library.refetch()
      toast('正在同步收藏状态')
      return
    }
    if (collected()) {
      edit('uncollect')
      return
    }
    const info = d.info()
    const creator = d.album ? info.artists?.[0]?.id : info.creator_id
    if (!d.album && (!info.creator_list_id || !creator)) {
      toast('缺少歌单创建者信息')
      return
    }
    void run(
      () =>
        d.api.collectDetail({
          owner: library.owner,
          title: d.title(),
          album: d.album,
          creator: String(creator || ''),
          list: d.album ? d.id : info.creator_list_id!,
          global: d.album ? '' : info.creator_global_id || info.global_id || d.id,
        }),
      changed,
    )
  }
  function share() {
    const text = shareText(d.route, d.info(), d.title(), account()?.nickname ?? '')
    if (!text) return toast('暂无可分享的链接')
    void Clipboard.writeText(text).then(
      (v) => toast(v === 'failed' ? '复制失败' : '分享链接已复制'),
      () => toast('复制失败'),
    )
  }
  return {
    collect,
    collected,
    share,
    edit,
    artist,
    ...trackActions(d, busy),
    error,
    memory: () => {
      if (signed()) toggle('artist-memory-dialog')
    },
  }
}
export type Actions = ReturnType<typeof commands>
type Props = { d: Detail; actions: Actions }
function Facts(p: { rows: (string | number | undefined)[][] }) {
  return (
    <View class="gap-2">
      {p.rows
        .filter((row) => row[1] != null && row[1] !== '')
        .map(([label, value]) => (
          <View class="flex-row items-center gap-3">
            <View class="w-20">
              <Label text={String(label)} size={12} color={c().secondary} />
            </View>
            <Label text={String(value)} fill weight={500} />
          </View>
        ))}
    </View>
  )
}
function Album(p: { d: Detail }) {
  const d = p.d
  const v = d.info(),
    rating = Number(v.rating)
  return (
    <View class="gap-4">
      {!d.book && (
        <>
          <View class="flex-row items-center gap-3">
            <Cover size={64} url={d.artwork()} />
            <View class="flex-1 gap-1">
              <Label text={d.title()} size={16} weight={700} />
              <Label text={v.artists?.map((a) => a.name).join(' / ') || ''} color={c().secondary} />
            </View>
          </View>
          <Facts
            rows={[
              ['语言', v.language],
              ['发行时间', v.published_at?.split(/[ T]/)[0]],
              ['专辑类型', v.category],
              ['唱片公司', v.publisher],
              ['歌曲数量', d.total() + ' 首'],
              ['专辑时长', v.duration_ms ? clock(v.duration_ms / 1000) : ''],
              [
                '专辑评分',
                rating > 0
                  ? rating.toFixed(1) + ' 分' + (v.rating_count ? '（' + v.rating_count + ' 人评分）' : '')
                  : '',
              ],
              ['流派', v.style],
            ]}
          />
          {Array.isArray(v.tags) && <Label text={v.tags.join('　·　')} color={c().secondary} />}
          {!!v.summary && (
            <>
              <Label text="简短介绍" weight={600} />
              <Label text={v.summary} lines={0} />
            </>
          )}
        </>
      )}
      {!!v.description && (d.book || v.description.trim() !== v.summary?.trim()) && (
        <>
          {!d.book && <Label text="完整介绍" weight={600} />}
          <Label text={v.description} lines={0} />
        </>
      )}
    </View>
  )
}
type Bio = {
  sections?: { title: string; content: string }[]
  monthly?: number
  yearly?: number
  nickname?: string
  summary?: string
  debut?: string
  constellation?: string
  collaborators?: (Credit & { songs?: number })[]
}
function Profile(p: { d: Detail }) {
  const d = p.d
  const get = async (k: string) => (await d.api.detailInfo(k, d.id)) as Bio
  const intro = resource(
    () => d.id,
    () => get('profile'),
  )
  const author = resource(
    () => d.id,
    () => get('author'),
  )
  return (
    <View class="gap-3">
      <View class="flex-row gap-3 items-center">
        <Cover size={60} round url={d.artwork()} />
        <View class="flex-1 gap-1">
          <Label text={d.title()} size={17} weight={700} />
          <Label
            text={[author()?.nickname, d.info().birthday, author()?.constellation, author()?.debut]
              .filter(Boolean)
              .join(' · ')}
            color={c().secondary}
          />
        </View>
      </View>
      <Facts
        rows={[
          ['月听众', intro()?.monthly],
          ['年听众', intro()?.yearly],
        ]}
      />
      {(intro()?.sections?.length
        ? intro()!.sections!
        : [{ title: '简介', content: d.info().description || author()?.summary || '暂无歌手资料' }]
      ).map((row) => (
        <View class="gap-1.5">
          <Label text={row.title} weight={600} size={15} />
          <Label text={row.content} lines={0} lineHeight={22} />
        </View>
      ))}
      {!!author()?.collaborators?.length && <Label text="合作歌手" weight={600} size={15} />}
      {author()?.collaborators?.map((item) => (
        <View
          class="flex-row gap-2 items-center cursor-pointer"
          onPress={() => {
            if (item.id)
              go({ key: 'author', id: String(item.id), title: item.name, artwork: item.avatar_url })
          }}
        >
          <Cover round size={42} url={item.avatar_url} />
          <Label fill text={item.name} />
          {item.songs != null && <Label text={'合作 ' + item.songs + ' 首'} color={c().secondary} />}
        </View>
      ))}
      {!!(intro.error() || author.error()) && (
        <Button
          label="重新加载"
          press={() => {
            intro.refetch()
            author.refetch()
          }}
        />
      )}
    </View>
  )
}
type MemoryData = {
  items: (RawTrack & { metadata?: { artist_listened?: boolean } })[]
  stats?: { plays?: number; total?: number; duration?: number; follow_days?: number; percent?: number }
}
function Memory(p: { d: Detail }) {
  const d = p.d
  const width = signal(792)
  const writer = songWriter({ keepDuplicates: true })
  const read = async (n: number, prev?: { snapshot: Snapshot }) => {
    const db = prev?.snapshot.db ?? writer.start()
    const { items, stats } = (
      n === 1 ? await d.api.detailInfo('memory', d.id) : await d.api.detailPage('listened', d.id, n, '')
    ) as MemoryData
    const snapshot = await writer.put(
      db,
      items.map((t) => ({ ...normalize(t), listened: !!t.metadata?.artist_listened })),
      prev?.snapshot,
    )
    return {
      stats,
      snapshot,
      more: items.length >= 50 && (!stats?.total || snapshot.slots.length < stats.total),
    }
  }
  const first = resource(
    () => d.id,
    () => read(1),
  )
  const pages = continuation(
    () => (first.state() === 'ready' ? first() : undefined),
    (n, prev) => read(n, prev),
    (prev, next) => ({
      ...prev,
      snapshot: next.snapshot,
      more: next.more && (!prev.stats?.total || next.snapshot.slots.length < prev.stats.total),
    }),
  )
  const stats = () => first()?.stats
  const columns = () => Math.max(1, Math.floor(width() / 150))
  const source = computed(() => {
    const snap = pages.result()?.snapshot
    if (snap) return { ...sessionSource(snap, snap.slots), series: snap.db }
  })
  const window = dataWindow(source, { columns, span: 35 })
  const slots = computed(() => listSlots(source()?.length ?? 0))
  function play(track: Track, i: number) {
    const route = { key: 'artist-memory', id: d.id, title: '足迹' }
    if (singleSelection()) return playSingle(track, route)
    const view = source()
    if (view) return playSource(view, i, route)
  }
  return (
    <View class="mr-6 gap-3" style={{ height: 420 }} onLayout={(e) => width.set(e.bounds.size.width)}>
      {first.error() ? (
        <Status title={message(first.error())}>
          <Button label="重试" press={() => first.refetch()} />
        </Status>
      ) : first.loading() ? (
        <Status busy title="正在加载…" />
      ) : (
        <>
          <Label text={(account()?.nickname || '我') + ' 与 ' + d.title()} weight={700} size={18} />
          <View class="flex-row gap-3">
            {['听过的歌曲', '听歌时长', '关注时长', '歌曲收听占比'].map((label, i) => (
              <View class="flex-1 gap-2 p-3 rounded-[8px]" style={{ backgroundColor: c().muted }}>
                <Label text={label} color={c().secondary} size={12} />
                <Label
                  weight={700}
                  size={16}
                  text={
                    [
                      stats()?.plays != null ? stats()!.plays + ' 首' : '—',
                      stats()?.duration != null ? Math.floor(stats()!.duration! / 60) + ' 分钟' : '—',
                      stats()?.follow_days != null ? stats()!.follow_days + ' 天' : '—',
                      stats()?.percent != null ? stats()!.percent + '%' : '—',
                    ][i]
                  }
                />
              </View>
            ))}
          </View>
          <List
            class="flex-1"
            each={slots()}
            keyExtractor={(s) => String(s.index)}
            onViewableItemsChange={(e) => window.visible(e.viewableItems)}
            numColumns={columns()}
            estimatedItemSize={36}
            scrollbar={scrollTheme()}
            onScroll={pages.scroll}
          >
            {(slot) => {
              const item = computed(
                () => window.row(slot().index)?.track as (Track & { listened: boolean }) | undefined,
              )
              return (
                <View style={{ width: width() / columns(), height: 36 }} class="pr-1.5 pb-1.5">
                  <View
                    testID={item() ? 'memory-song-' + slot().index : undefined}
                    class="flex-1 px-2 justify-center rounded-[6px] cursor-pointer"
                    style={{ backgroundColor: item()?.listened ? c().selected : 'transparent' }}
                    hoverStyle={{ backgroundColor: c().hover }}
                    onContextMenu={(e) => {
                      const t = item()
                      if (t) songMenu(t, e.pagePosition)
                    }}
                    onPress={() => {
                      const t = item()
                      if (t) void play(t, slot().index)
                    }}
                  >
                    <Label text={item()?.title ?? ''} color={item()?.listened ? c().accent : c().text} />
                  </View>
                </View>
              )
            }}
          </List>
          {pages.result()?.more && <More pages={pages} count={slots().length} total={stats()?.total} />}
        </>
      )}
    </View>
  )
}
export function DetailDialogs(p: Props) {
  const d = p.d,
    a = p.actions
  const introHeight = signal(180)
  return (
    <>
      {popup() === 'detail-intro-dialog' && (
        <Dialog
          open
          id="detail-intro-dialog"
          title={d.artist ? '歌手介绍' : d.book ? '有声介绍' : d.album ? '专辑介绍' : '歌单介绍'}
          width={d.artist ? 740 : d.album && !d.book ? 700 : 520}
          close={close}
        >
          <View class="shrink min-h-0" style={{ height: Math.min(500, introHeight() + 24) }}>
            <Scroller id="detail-intro-content" content={{ paddingRight: 24, paddingVertical: 12 }}>
              <View onLayout={(e) => introHeight.set(e.bounds.size.height)}>
                {d.artist ? (
                  <Profile d={d} />
                ) : d.album ? (
                  <Album d={d} />
                ) : (
                  <Label text={d.info().description || ''} lines={0} lineHeight={22} />
                )}
              </View>
            </Scroller>
          </View>
        </Dialog>
      )}
      {popup() === 'artist-memory-dialog' && (
        <Dialog open id="artist-memory-dialog" title="听歌足迹" width={840} close={close}>
          <Memory d={d} />
        </Dialog>
      )}
      {d.playlist && (
        <PlaylistEditor api={d.api} cloud={d.entry()?.cloud_list_id ?? d.id} visible={popup() === 'playlist-edit-dialog'} close={close} />
      )}
      {d.playlist && <TrackDialogs d={d} actions={a} />}
      {popup() === 'detail-invalid-info' && (
        <Dialog open id="detail-invalid-info" title="无效歌曲过滤说明" width={420} close={close}>
          <Label
            text={
              '当前列表已过滤 ' + (d.projection()?.invalid ?? 0) + ' 首无效歌曲，通常是因为歌曲信息缺失无法参与播放。'
            }
            lines={0}
          />
        </Dialog>
      )}
    </>
  )
}
