import { AddToDialog } from '../src/playlists/AddToDialog'
import { mount, signal, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { normalize } from '../src/model'
import { continuation, More } from '../src/discovery/paging'
import { mergeResults, type Result } from '../src/discovery/Catalog'
import { LibraryPage } from '../src/ui/LibraryPage'
import { Button } from '../src/ui/controls'
import { applyControlTheme } from '../src/ui/theme'

applyControlTheme()
function page(ids: number[], more = true): Result {
  return {
    tracks: ids.map((id) =>
      normalize({
        id: String(id),
        hash: '',
        title: '曲目' + id,
        album_id: '0',
        duration_ms: (8 - id) * 1000,
      }),
    ),
    total: 6,
    more,
  }
}
function Fixture() {
  const first = signal(page([1, 2]))
  let release: (() => void) | undefined
  let fail = true
  const pages = continuation(
    first,
    async (n) => {
      if (n === 2 && fail) {
        fail = false
        throw Error('第二页加载失败')
      }
      if (n === 2) return page([2, 3, 4])
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return page([5, 6], false)
    },
    mergeResults,
  )
  const items = () => pages.result()?.tracks ?? []
  return (
    <View class="flex-1">
      <View class="flex-row gap-2">
        <Button label="返回第三页" press={() => release?.()} />
        <Button label="切换专辑" press={() => first.set(page([7], false))} />
      </View>
      <LibraryPage
        pages={pages}
        detail={{
          title: '专辑测试',
          type: 'ALBUM',
          artwork: '',
          previewTitle: '专辑封面',
          items: items(),
          count: pages.result()?.total,
        }}
      />
      {pages.result()?.more && <More pages={pages} count={items().length} total={6} />}
    </View>
  )
}
mount(() => (
  <Window id="catalog" title="专辑">
    {Fixture}
    <AddToDialog />
  </Window>
))
