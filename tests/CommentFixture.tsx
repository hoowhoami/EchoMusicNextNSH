import { mount } from 'nsh'
import { Window } from 'nsh/desktop'
import type { CommentPage, SongComment } from 'noxus-native'
import { Comments } from '../src/discovery/SongDetail'
import { applyControlTheme } from '../src/ui/theme'

applyControlTheme()
let attempt = 0
async function read(id: string, hash: string, page: number, order: string): Promise<CommentPage> {
  if (id !== '9007199254740993' || hash !== 'test') throw Error('版本标识错误')
  if (order === 'newest' && attempt++ === 0) throw Error('测试重试')
  function row(n: number): SongComment {
    return {
      id: String(n),
      author: '用户' + n,
      avatar: '',
      content: order + n,
      likes: n,
      replies: 0,
      createdAt: '今天',
      location: '',
      images: [],
    }
  }
  return { total: 3, more: page === 1, comments: page === 1 ? [row(1), row(2)] : [row(2), row(3)] }
}
mount(() => (
  <Window id="fixture" title="评论">
    {() => <Comments id="9007199254740993" hash="test" read={read} />}
  </Window>
))
