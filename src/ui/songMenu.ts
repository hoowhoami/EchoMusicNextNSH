import { addSong } from '../playlists/add'
import { Clipboard, type Point } from 'nsh'
import { Menu } from 'nsh/desktop'
import type { Track } from '../model'
import { playNow, scheduleSong, account } from '../music'
import { go, toast } from '../state'

// Next SongShareText and ShareTarget put a fully encoded app URL into
// the web target only when an album or song id needs to be disambiguated.
export function shareHash(t?: Track) {
  const hash = t?.hash?.trim().toLowerCase()
  return hash && /^[a-f0-9]{32}$/.test(hash) ? hash : ''
}
export async function shareSong(t: Track) {
  const hash = shareHash(t)
  if (!hash) return
  const params = []
  if (t.id > 0) params.push('albumAudioId=' + t.id)
  if (t.albumId > 0) params.push('albumId=' + t.albumId)
  const query = params.length
    ? 'target=' + encodeURIComponent('echomusicnext://song/' + hash + '?' + params.join('&'))
    : 'id=' + hash + '&type=song'
  const prefix = (account()?.nickname.trim() || 'EchoMusic') + ' 给你分享了歌曲'
  const text =
    prefix +
    (t.title.trim() ? '「' + t.title.trim() + '」' : '') +
    '，快去看看吧\nhttps://hoowhoami.github.io/EchoMusicNext/share/?' +
    query
  try {
    const result = await Clipboard.writeText(text)
    toast(result === 'failed' ? '复制失败' : '分享链接已复制')
  } catch {
    toast('复制失败')
  }
}

export async function copySong(t: Track) {
  const text = [t.title.trim(), t.artist.trim()].filter(Boolean).join(' - ')
  if (!text) return
  try {
    const result = await Clipboard.writeText(text)
    toast(result === 'failed' ? '复制失败' : '歌曲信息已复制')
  } catch {
    toast('复制失败')
  }
}

export async function songMenu(
  t: Track,
  at: Point,
  removal?: { label: string; run: (t: Track) => void },
  immediate: (t: Track) => void = playNow,
) {
  // Bind the track at secondary click. Its virtual row may be reused before selection.
  return Menu.popup(
    [
      { label: '立即播放', onSelect: () => immediate(t) },
      { label: '下一首播放', onSelect: () => scheduleSong(t, true) },
      { label: '排队候播', onSelect: () => scheduleSong(t, false) },
      { type: 'separator' },
      { label: '添加到', onSelect: () => addSong(t) },
      { label: '歌曲详情', onSelect: () => go({ key: 'song', title: t.title, track: t }) },
      { label: '评论', onSelect: () => go({ key: 'song-comments', title: t.title, track: t }) },
      !!removal && { type: 'separator' },
      removal && { label: removal.label, onSelect: () => removal.run(t) },
      { type: 'separator' },
      { label: '复制信息', onSelect: () => void copySong(t) },
    ],
    at,
  )
}
