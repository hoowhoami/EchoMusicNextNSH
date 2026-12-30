import { cleanup, mount, resource, signal, View } from 'nsh'
import { Window } from 'nsh/desktop'
import { songWriter } from '../src/ui/songDataset'
import { SongTable, songTable } from '../src/ui/SongTable'
import { stickyPage } from '../src/ui/Page'
import { Button, Label } from '../src/ui/controls'
import { normalize } from '../src/model'

function Fixture() {
  const writer = songWriter()
  const data = resource(
    () => true,
    async () => {
      const db = writer.start()
      let snapshot
      for (let page = 0; page < 10; page++) {
        const rows = Array.from({ length: 200 }, (_, i) => {
          const id = page * 200 + i + 1
          return normalize({
            id: String(id),
            hash: 'test' + id,
            title: '测试歌曲' + id,
            cover_url: 'https://example.invalid/{size}/song-' + id + '.jpg',
            album_id: '0',
            artists: [{ name: id % 2 ? '单数' : '双数' }],
            duration_ms: id * 1000,
          })
        })
        snapshot = await writer.put(db, rows, snapshot)
      }
      return snapshot
    },
  )
  const table = songTable(
    () => [],
    false,
    undefined,
    () => data(),
  )
  const page = stickyPage(
    () => 0,
    () => 0,
    () => 0,
  )
  const maximum = signal(0)
  // Drive the list from inside the app. Neither the driver nor the test
  // waits for SQLite between consecutive display frames.
  let pending: number | undefined
  cleanup(() => cancelAnimationFrame(pending))
  function stream() {
    let frame = 0
    const move = () => {
      frame++
      const row = frame <= 60 ? frame * 4 : 240 - (frame - 60) * 3
      page.target()?.scrollTo({ y: row * 60, animated: false })
      if (frame < 100) pending = requestAnimationFrame(move)
    }
    pending = requestAnimationFrame(move)
  }
  return (
    <View class="flex-1">
      <View class="flex-row h-12 items-center gap-3">
        <Label text={'总行数' + table.count()} />
        <Label text={'缓冲峰值' + maximum()} />
        <Button label="筛选双数" press={() => table.filter('双数')} />
        <Button label="时长降序" press={() => table.sort.set(-5)} />
        <Button label="连续滚动" press={stream} />
        <Label text={'首行' + Math.round(page.offset() / 60)} />
        <Button label="回到起点" press={() => page.top()} />
      </View>
      {table.count() > 0 && (
        <SongTable page={page} table={table} onWindow={(n) => maximum.update((v) => Math.max(n, v))} />
      )}
    </View>
  )
}
mount(() => (
  <Window id="window" title="长列表">
    {Fixture}
  </Window>
))
