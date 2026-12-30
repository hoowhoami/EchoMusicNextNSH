import { mount, signal, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { DetailPage } from '../src/details/DetailPage'
import type { DetailService } from '../src/details/model'
import { applyControlTheme } from '../src/ui/theme'
import { Button, Label } from '../src/ui/controls'
import { current, go, travel } from '../src/state'
import { account } from '../src/music'
applyControlTheme()
account.set({ id: '1', nickname: '测试账号', avatar_url: '' })
const receipt = signal('')
const album = {
  id: 8,
  title: '长夜',
  language: '华语',
  published_at: '2025-03-02T00:00:00',
  publisher: '云唱片',
  category: '录音室专辑',
  duration_ms: 402000,
  artists: [
    { id: 7, name: '雨声' },
    { id: 9, name: '山谷' },
  ],
  tags: ['华语', '民谣', '民谣'],
  description: '一张长夜的完整介绍',
  summary: '短介绍',
  rating: 8.55,
  rating_count: 120,
}
const playlist = {
  title: '远方歌单',
  global_id: 'collection_3_45_88_0',
  creator_id: '45',
  creator_list_id: '88',
  creator_name: '海风',
  published_at: '2025-01-01',
  description: '这个歌单记录从清晨到深夜的声音。'.repeat(10),
  tags: '旅行,摇滚',
  song_count: 48,
}
const artist = {
  id: 7,
  name: '雨声',
  description: '歌手简短介绍',
  birthday: '1995-09-08',
  fans: 125000,
  album_count: 24,
  mv_count: 9,
}
let own = {
  ...playlist,
  global_id: 'my_list',
  title: '自建歌单',
  kind: 'owned',
  creator_id: '1',
  cloud_list_id: '99',
  revision: '66',
  source_code: 1,
  sort_index: 1,
  editable: true,
}
let collected = false,
  following = false,
  blocked = false,
  failed = false
let resolveOld: (() => void) | undefined
function tracks(name: string, count = 48) {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i + 1),
    title: name + (i + 1),
    artists: [{ id: 7, name: '雨声' }],
    album_id: '8',
    album_title: '长夜',
    duration_ms: 150000 - i * 1000,
    hash: 'a'.repeat(32),
    file_id: String(51 + i),
    sort_index: i,
  }))
}
const service: DetailService = {
  async detailInfo(kind, id) {
    switch (kind) {
      case 'artist':
        return { ...artist, name: id === '9' ? '山谷' : '雨声' }
      case 'album':
        return { ...album, title: '有声长夜' }
      case 'playlist':
        return id === 'my_list' ? own : playlist
      case 'words':
        return {
          words: [
            { word: '雨', frequency: 45 },
            { word: '旅行', frequency: 32 },
            { word: '最后', frequency: 10 },
          ],
        }
      case 'profile':
        return { monthly: 123456, yearly: 345678, sections: [{ title: '经历', content: '出道经历与作品' }] }
      case 'author':
        return { nickname: '阿雨', collaborators: [{ id: 9, name: '山谷', songs: 3 }] }
      case 'memory':
        return {
          stats: { plays: 3, duration: 900, percent: 35, follow_days: 50, total: 9 },
          items: tracks('足迹', 9),
        }
      default:
        throw Error('未实现的请求 ' + kind)
    }
  },
  async detailPage(section, id, page, sort) {
    if (section === 'albums')
      return {
        items: Array.from({ length: 24 }, (_, i) => ({
          ...album,
          id: 8 + i,
          title: (sort === 'hot' ? '热专辑' : '新专辑') + i,
        })),
        total: 24,
      }
    if (section === 'artist') return { items: tracks(sort === 'hot' ? '热门' : '最新'), total: 48 }
    if (section === 'word') {
      if (sort === '最后') await new Promise<void>((resolve) => (resolveOld = resolve))
      return { items: tracks('热词' + sort), total: 48 }
    }
    if (section === 'playlist')
      return { items: tracks('歌单曲').map((t, i) => (i === 3 ? { ...t, hash: '' } : t)), total: 48 }
    if (section === 'cloud')
      return {
        page: {
          items: tracks('自建曲', 5)
            .reverse()
            .map((t) => ({
              ...t,
              title: t.sort_index === 1 ? '未知歌曲.mp3' : t.title,
              hash: t.sort_index === 1 ? '' : t.hash,
              cover_url: t.sort_index < 2 ? '' : 'https://covers.invalid/' + t.sort_index + '.png',
            })),
          total: 5,
        },
        revision: '66',
      }
    return {
      detail: section === 'album' ? album : undefined,
      page: { items: tracks(section === 'episodes' ? '节目曲' : '专辑曲'), total: 48 },
    }
  },
  async detailComments(id, isAlbum, page) {
    if (!failed && isAlbum) {
      failed = true
      throw Error('评论加载失败')
    }
    return {
      total: 2,
      more: page === 1,
      comments: [
        {
          id: String(page),
          author: '匿名',
          content: (isAlbum ? '专辑' : '歌单') + '评论' + page + '/' + id,
          createdAt: '昨天',
          likes: 8,
          replies: 2,
          avatar: '',
          location: '',
          images: [],
        },
      ],
    }
  },
  async detailLibrary() {
    return {
      owner: '1',
      total_revision: '33',
      items: [own, ...(collected ? [{ ...playlist, cloud_list_id: '100', kind: 'collected' }] : [])],
    }
  },
  async artistRelation() {
    return { owner: '1', following, blocked }
  },
  async changeArtist(owner, id, name, block, enable) {
    if (block) blocked = enable
    else following = enable
    return {}
  },
  async collectDetail(target) {
    collected = true
    receipt.set('收藏目标' + target.list)
    return {}
  },
  async changePlaylist(edit) {
    if (edit.command === 'uncollect') collected = false
    if (edit.command === 'edit') own = { ...own, title: edit.title }
    receipt.set([edit.command, edit.cloud, edit.revision, edit.files.join(',')].join('/'))
    return {}
  },
}
go({ key: 'special', id: playlist.global_id })
mount(() => (
  <Window id="details" title="详情">
    {() => (
      <View class="flex-1">
        <View class="flex-row items-center h-10 gap-2">
          <Button small label="返回" press={() => travel(-1)} />
          <Button small label="歌手页" press={() => go({ key: 'author', id: '7' })} />
          <Button small label="专辑页" press={() => go({ key: 'album', id: '8' })} />
          <Button small label="有声页" press={() => go({ key: 'album', id: '8', kind: 'audiobook' })} />
          <Button small label="自建页" press={() => go({ key: 'cloud-list', id: '99' })} />
          <Button small label="返回旧数据" press={() => resolveOld?.()} />
          <Label text={receipt()} />
        </View>
        {['special', 'cloud-list', 'album', 'author'].includes(current().key) ? (
          <DetailPage service={service} signedIn={() => true} />
        ) : (
          <Label text={current().key} />
        )}
      </View>
    )}
  </Window>
))
