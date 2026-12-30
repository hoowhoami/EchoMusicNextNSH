import { mount, View, signal, windowSize, perfStats } from 'nsh'
import { Window } from 'nsh/desktop'
import { OfflineFixture } from 'noxus-native'
import { Sidebar } from '../src/shell/Sidebar'
import { TitleBar } from '../src/shell/TitleBar'
import { PlayerBar } from '../src/shell/PlayerBar'
import { Home } from '../src/discovery/Home'
import { CoverEvents } from '../src/ui/coverSource'
import { fetchFeed, parseFeed } from '../src/discovery/feed'
import { layout, toggleSidebar, updateViewport } from '../src/state'
import { applyControlTheme, metrics as m, palette as c } from '../src/ui/theme'

// toggleSidebar persists the wide-window preference. Require the isolated test DB.
OfflineFixture.reads()
applyControlTheme()
export function benchmark(live: boolean) {
  const loaded = new Set<string>()
  let loads = 0,
    failures = 0
  function observe(url: string, ok: boolean) {
    if (!url.startsWith('https://')) return
    if (ok) {
      loaded.add(url)
      loads++
    } else failures++
  }
  async function online(...args: Parameters<typeof fetchFeed>) {
    const data = await fetchFeed(...args)
    console.info('BENCH feed', args[0], data.songs.length)
    return data
  }
  layout.cards.set(['daily', 'style', 'new', '3014'])
  async function source(key: string) {
    return parseFeed({
      songs: Array.from({ length: 12 }, (_, i) => ({
        title: key + ' · 音乐样例 ' + i,
        id: String(i + 1),
        hash: '',
        album_id: '0',
        artists: [{ name: '歌手' }],
        metadata: { recommendation: { detail: '推荐理由 ' + i, curator: { name: '听众' + i } } },
      })),
      groups: [],
    })
  }
  const mode = signal('workspace')
  let previous = -1
  let samples: number[][] = []
  let start = 0
  function layoutStep(width: number) {
    if (width === previous) return
    previous = width
    if (start) samples.push([Math.round(performance.now() - start), width])
  }
  async function run() {
    const win = Window.get('main')!
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
    await wait(1200)
    if (live) {
      for (let i = 0; i < 15 && loads < 12; i++) await wait(150)
      console.info('BENCH covers', loaded.size, loads, failures)
      if (loaded.size < 6 || !perfStats()) {
        console.error('在线推荐或帧率监视器未就绪')
        mode.set('bench-done')
        return
      }
    }
    if (!perfStats()) {
      mode.set('bench-count')
      return
    }
    console.info('BENCH begin sidebar', windowSize().width, JSON.stringify(perfStats()))
    start = performance.now()
    for (let i = 0; i < 12; i++) {
      const t = performance.now()
      samples = []
      toggleSidebar()
      await wait(500)
      console.info('BENCH sidebar', i % 2 ? 'open' : 'close', Math.round(t - start), JSON.stringify(samples))
    }
    console.info('BENCH begin resize', windowSize().width, JSON.stringify(perfStats()))
    samples = []
    start = performance.now()
    let previousTick = 0
    // Time, callback gap, window width, workspace width, load and error callbacks.
    const stalls: number[][] = []
    await new Promise<void>((resolve) => {
      function step(now: number) {
        const elapsed = now - start
        const gap = elapsed - previousTick
        if (gap > 35)
          stalls.push([Math.round(elapsed), Math.round(gap), windowSize().width, previous, loads, failures])
        previousTick = elapsed
        if (elapsed >= (live ? 18000 : 6000)) {
          resolve()
          return
        }
        const x = (1 - Math.cos((Math.PI * elapsed) / 750)) / 2
        win.setBounds({ size: { width: 1150 - Math.round(x * 370), height: 750 - Math.round(x * 120) } })
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
    await wait(150)
    console.info('BENCH end resize', windowSize().width, JSON.stringify(perfStats()), samples.length)
    console.info('BENCH stalls', JSON.stringify(stalls))
    console.info('BENCH covers', loaded.size, loads, failures)
    mode.set('bench-done')
  }
  function Shell() {
    setTimeout(() => void run(), 500)
    return (
      <View
        class="flex-1 flex-row"
        onLayout={(e) => updateViewport(e.bounds.size.width)}
        style={{ backgroundColor: c().base }}
      >
        <Sidebar />
        <View testID={mode()} class="flex-1 min-w-0 gap-2" onLayout={(e) => layoutStep(e.bounds.size.width)}>
          <View class="flex-1 min-h-0">
            <TitleBar />
            <CoverEvents.Provider value={observe}>
              <Home source={live ? online : source} />
            </CoverEvents.Provider>
          </View>
          <PlayerBar />
        </View>
      </View>
    )
  }
  mount(() => (
    <Window
      id="main"
      title="Noxus window benchmark"
      defaultSize={m.window}
      minSize={m.minimum}
      titleBar={{ style: 'hidden' }}
    >
      {Shell}
    </Window>
  ))
}
