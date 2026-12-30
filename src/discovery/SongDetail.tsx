import { addSong } from '../playlists/add'
import { coverRange } from '../ui/coverSource'
import { PageHeader, stickyPage, type Page } from '../ui/Page'
import { DetailTitle, detailCoverSize } from '../ui/DetailTitle'
import { Tabs } from '../ui/Surface'
import type { Glyph } from '../icons'
import { computed, List, resource, Scroll, signal, View } from 'nsh'
import { Music, type SongComment } from 'noxus-native'
import { clock, type Track } from '../model'
import { playNow } from '../music'
import { go, revision } from '../state'
import { Button, Cover, IconButton, Label } from '../ui/controls'
import { Status } from '../ui/Library'
import { DetailArtwork } from '../ui/ImagePreview'
import { Like } from '../ui/SongRow'
import { TrackLink } from '../ui/SongTable'
import { copySong, songMenu } from '../ui/songMenu'
import { palette as c, metrics } from '../ui/theme'
import { continuation, More } from './paging'

export function Comment(p: { item: SongComment; active?: boolean }) {
  return (
    <View class="flex-row gap-3 py-4" style={{ borderBottomWidth: 1, borderColor: c().border }}>
      <Cover round size={36} active={p.active} url={p.item.avatar} />
      <View class="flex-1 gap-2">
        <View class="flex-row gap-3 items-center">
          <Label text={p.item.author || '听众'} weight={600} fill />
          <Label text={p.item.likes + ' 赞 · ' + p.item.replies + ' 回复'} size={12} color={c().secondary} />
        </View>
        <Label text={p.item.content} lines={0} size={14} />
        {p.item.images.length > 0 && (
          <View class="flex-row flex-wrap gap-2">
            {p.item.images.map((url) => (
              <DetailArtwork
                active={p.active}
                title="评论图片"
                source={url.replace(/^http:/, 'https:')}
                size={86}
              />
            ))}
          </View>
        )}
        <Label
          text={[p.item.createdAt, p.item.location].filter(Boolean).join(' · ')}
          size={11}
          color={c().secondary}
        />
      </View>
    </View>
  )
}

const orders: Record<string, string> = { 全部: 'all', 最热: 'liked', 最新: 'newest' }
export function Comments(p: { id: string; hash: string; read: typeof Music.songComments; page?: Page }) {
  const tab = signal('全部')
  const get = (page: number) => p.read(p.id, p.hash, page, orders[tab()])
  const first = resource(
    () => [p.id, p.hash, tab(), revision()],
    () => get(1),
  )
  const pages = continuation(
    () => (first.state() === 'ready' ? first() : undefined),
    get,
    (prev, next) => {
      const ids = new Set(prev.comments.map((row) => row.id))
      const fresh = next.comments.filter((row) => !row.id || !ids.has(row.id))
      return {
        ...next,
        total: next.total ?? prev.total,
        comments: [...prev.comments, ...fresh],
        more: next.more && fresh.length > 0,
      }
    },
  )
  const items = () => pages.result()?.comments ?? []
  const images = coverRange()
  const labels = p.hash ? Object.keys(orders) : ['全部']
  const width = signal(500)
  const sections = () => (
    <View
      class="pb-4"
      style={{ paddingTop: (p.page?.inset() ?? 0) + 10, paddingHorizontal: metrics.pageInset }}
    >
      <Tabs
        id="comment-sections"
        compact={width() - 2 * metrics.pageInset < 420}
        labels={labels}
        selected={labels.indexOf(tab())}
        choose={(i) => {
          p.page?.top()
          tab.set(labels[i])
        }}
      />
    </View>
  )
  return (
    <View class="flex-1" onLayout={(e) => width.set(e.bounds.size.width)}>
      <List
        testID="comment-list"
        ref={p.page?.bind}
        onLayout={p.page?.ready}
        scrollbar={false}
        class="flex-1"
        onViewableItemsChange={(e) => images.visible(e.viewableItems)}
        each={items()}
        keyExtractor={(row, i) => row.id + ':' + i}
        onScroll={(e) => {
          p.page?.scroll(e)
          pages.scroll(e)
        }}
        header={sections}
        empty={() => (
          <View class="h-40">
            {first.error() ? (
              <Status title={String(first.error())}>
                <Button label="重试" press={() => first.refetch()} />
              </Status>
            ) : first.loading() ? (
              <Status busy spinnerSize={18} title="正在加载评论…" />
            ) : (
              <Status title="暂无评论" />
            )}
          </View>
        )}
      >
        {(item, i) => (
          <View class="px-6">
            <Comment item={item()} active={images.active(i())} />
          </View>
        )}
      </List>
      {pages.result()?.more && <More pages={pages} count={items().length} total={pages.result()?.total} />}
    </View>
  )
}

export function SongDetail(p: { track: Track; comments: boolean }) {
  const id = computed(() =>
    p.track.path ? '' : p.track.versionId || (!p.track.cloud && p.track.id > 0 ? String(p.track.id) : ''),
  )
  const page = stickyPage(
    () => 176,
    () => 56,
    () => 0,
  )
  const { progress } = page
  const width = signal(920),
    actionsWidth = signal(0)
  const below = () => width() < 530
  const pinned = () => progress() >= 0.72
  const gap = () => 20 - progress() * 8
  const fade = () => Math.max(0, 1 - progress() * 3.5)
  const cover = () => detailCoverSize(width(), progress())
  const action = (label: string, icon: Glyph, press: () => void) =>
    pinned() || width() < 660 ? (
      <IconButton label={label} icon={icon} size={32} press={press} />
    ) : (
      <Button label={label} selected={icon === 'player-play'} icon={icon} press={press} />
    )
  return (
    <View testID="song-detail" class="flex-1 min-h-0" onLayout={(e) => width.set(e.bounds.size.width)}>
      {p.comments && id() ? (
        <Comments id={id()} hash={p.track.hash || ''} read={Music.songComments} page={page} />
      ) : (
        <Scroll
          class="flex-1"
          testID="song-scroll"
          ref={page.bind}
          onLayout={page.ready}
          scrollbar={false}
          onScroll={page.scroll}
          contentStyle={{
            gap: 18,
            paddingTop: page.inset() + 20,
            paddingHorizontal: metrics.pageInset,
            paddingBottom: 20,
          }}
        >
          <Label text="歌曲信息" size={17} weight={600} />
          {[
            ['歌手', p.track.artist],
            ['专辑', p.track.album],
            ['时长', clock(p.track.duration)],
            ['来源', p.track.path ? '本地音乐' : p.track.cloud ? '音乐云盘' : '在线音乐'],
            ['文件位置', p.track.path],
            ['歌曲 ID', id()],
            ['歌词片段', p.track.excerpt],
          ]
            .filter((row) => row[1])
            .map((row) => (
              <View class="flex-row gap-4">
                <View class="w-24">
                  <Label text={row[0] || ''} color={c().secondary} />
                </View>
                <Label fill lines={0} text={row[1] || ''} />
              </View>
            ))}
        </Scroll>
      )}
      <PageHeader page={page} id="song">
        <View
          class="flex-row items-start"
          style={{ height: page.height(), paddingTop: 10 + 2 * progress(), gap: gap() }}
          onContextMenu={(e) => songMenu(p.track, e.pagePosition)}
        >
          <DetailArtwork title="歌曲封面" size={cover()} source={p.track.artwork || p.track.cover} />
          <View class="flex-1 min-w-0 justify-center" style={{ height: 150 - 118 * progress() }}>
            <DetailTitle
              id="song"
              text={p.track.title}
              type={p.comments ? 'COMMENT' : 'SONG'}
              progress={progress()}
              below={below()}
              trailing={pinned() ? actionsWidth() + 12 : 0}
            />
            {!pinned() && (
              <View
                class="flex-1 min-h-0 justify-evenly"
                style={{ opacity: fade(), pointerEvents: progress() > 0.4 ? 'none' : 'auto' }}
              >
                <View class="flex-row gap-2 items-center">
                  <TrackLink track={p.track} artist />
                  <Label text="•" color={c().secondary} />
                  {p.track.album ? (
                    <TrackLink track={p.track} />
                  ) : (
                    <Label text="单曲" color={c().secondary} />
                  )}
                </View>
                <Label
                  text={[clock(p.track.duration), p.track.lossless ? '无损' : '', p.track.vip ? 'VIP' : '']
                    .filter(Boolean)
                    .join(' · ')}
                  size={11}
                  weight={600}
                  color={c().secondary}
                />
              </View>
            )}
            <View
              testID="song-actions"
              class="self-start flex-row gap-2 items-center"
              onLayout={(e) => actionsWidth.set(e.bounds.size.width)}
              style={
                pinned()
                  ? { position: 'absolute', right: 0 }
                  : {
                      marginLeft: below() ? -cover() - gap() : 0,
                      opacity: fade(),
                      pointerEvents: progress() > 0.4 ? 'none' : 'auto',
                    }
              }
            >
              {action('播放', 'player-play', () => playNow(p.track))}
              {action('添加到', 'list', () => addSong(p.track))}
              {!p.comments &&
                !!id() &&
                action('查看评论', 'message-circle', () =>
                  go({ key: 'song-comments', title: p.track.title, track: p.track }),
                )}
              {action('复制信息', 'copy', () => void copySong(p.track))}
              <Like track={p.track} />
            </View>
          </View>
        </View>
      </PageHeader>
    </View>
  )
}
