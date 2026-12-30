import type { Glyph } from './icons'
export type Entry = { label: string; icon: Glyph }
export type Catalog = Record<string, Entry>
export const cards: Catalog = {
  fm: { label: '私人 FM', icon: 'radio' },
  daily: { label: '每日推荐', icon: 'calendar' },
  '3001': { label: '私人专属好歌', icon: 'headphones' },
  style: { label: '风格推荐', icon: 'adjustments' },
  new: { label: '新歌速递', icon: 'vinyl' },
  '3014': { label: '喜欢这首歌的 TA 也喜欢', icon: 'heart' },
  '3005': { label: '潮流尝鲜', icon: 'sparkles' },
  '3004': { label: '小众宝藏佳作', icon: 'diamond' },
  '3006': { label: 'VIP 专属推荐', icon: 'gift' },
  '3103': { label: '曲风盲盒·随机心动', icon: 'arrows-shuffle' },
  '3102': { label: '喜欢「…」的 TA 也喜欢', icon: 'music-share' },
  '3107': { label: '概念免费听', icon: 'music-discount' },
  '3101': { label: '概念 er 新推', icon: 'star' },
}
export const shortcuts: Catalog = {
  home: { label: '歌曲推荐', icon: 'sparkles' },
  explore: { label: '推荐歌单', icon: 'compass' },
  'playlist-categories': { label: '分类歌单', icon: 'list' },
  '3107': { label: '概念免费听', icon: 'gift' },
  new: cards.new,
  fm: cards.fm,
  daily: cards.daily,
  ranking: { label: '排行榜', icon: 'trophy' },
  artists: { label: '歌手推荐', icon: 'users' },
  purchased: { label: '已购音乐', icon: 'shopping-bag' },
}
export const library: Catalog = {
  favorites: { label: '我最喜爱', icon: 'heart' },
  cloud: { label: '音乐云盘', icon: 'cloud' },
  history: { label: '播放历史', icon: 'clock' },
}
export const groups: Catalog = {
  shortcuts: { label: '常用功能', icon: 'sparkles' },
  library: { label: '我的音乐', icon: 'music' },
  owned: { label: '自建歌单', icon: 'playlist-add' },
  collected: { label: '收藏歌单', icon: 'heart' },
}
export const editors = {
  cards: {
    title: '管理推荐',
    noun: '推荐',
    catalog: cards,
    choices: [
      'fm',
      'daily',
      '3001',
      'style',
      'new',
      '3014',
      '3005',
      '3004',
      '3006',
      '3103',
      '3102',
      '3107',
      '3101',
    ],
    defaults: ['fm', 'daily', '3001', 'style', 'new'],
  },
  shortcuts: {
    title: '常用功能',
    noun: '功能',
    catalog: shortcuts,
    choices: Object.keys(shortcuts),
    defaults: ['home', 'explore'],
  },
  groups: {
    title: '分组布局',
    noun: '分组',
    catalog: groups,
    choices: Object.keys(groups),
    defaults: Object.keys(groups),
  },
  library: {
    title: '我的音乐',
    noun: '入口',
    catalog: library,
    choices: Object.keys(library),
    defaults: Object.keys(library),
  },
}
export type Editor = keyof typeof editors
export function validOrder(editor: Editor, keys: unknown) {
  const { defaults, catalog } = editors[editor]
  const result = Array.isArray(keys)
    ? [...new Set<string>(keys.filter((k) => typeof k === 'string' && Object.hasOwn(catalog, k)))]
    : []
  return result.length ? result : defaults
}
export function move<T>(order: T[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= order.length || to >= order.length || from === to) return order
  const copy = order.slice()
  copy.splice(to, 0, copy.splice(from, 1)[0])
  return copy
}

// Keep the mounted buttons (and their anchors) when only the available space changes.
export function sameKeys(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((key, i) => key === b[i])
}
