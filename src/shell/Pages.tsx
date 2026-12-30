import { job } from '../playlists/importer'
import { ImportTask } from '../playlists/Import'
import { busy as pluginBusy, tasks as pluginTasks } from '../plugins/runtime'
import { PluginTasks, PluginManagement } from '../plugins/Management'
import { PluginPage } from '../plugins/Surfaces'
import { Purchased } from '../discovery/Purchased'
import { DiscoverFlow } from '../discovery/DiscoverFlow'
import { FmPage } from '../discovery/FmPage'
import { Ranking } from '../discovery/Ranking'
import { Explore } from '../discovery/Explore'
import { Directory } from '../discovery/Directory'
import { ThemeCenter } from './ThemeCenter'
import { SongDetail } from '../discovery/SongDetail'
import { Equalizer } from './Equalizer'
import { LibraryPage } from '../ui/LibraryPage'
import { Daily } from '../discovery/Daily'
import { createAnimatedValue, reduceMotion, effect, View } from 'nsh'
import { ProfilePage } from '../profile/ProfilePage'
import { PageHeading, Scroller } from '../ui/controls'
import { Status } from '../ui/Library'
import { palette as c, metrics as m } from '../ui/theme'
import { current } from '../state'
import { Home } from '../discovery/Home'
import { DetailPage } from '../details/DetailPage'
import { Catalog } from '../discovery/Catalog'

function render(key: string) {
  switch (key) {
    case 'plugin-management':
      return <PluginManagement />
    case 'plugin-page':
      return <PluginPage />
    case 'explore':
      return <Explore />
    case 'purchased':
      return <Purchased />
    case 'artists':
      return <Directory artists />
    case 'playlist-categories':
      return <Directory artists={false} />
    case 'home':
      return <Home />
    case 'local':
      return <LibraryPage files />
    case 'history':
    case 'favorites':
      return <LibraryPage history={key === 'history'} />
    case 'author':
    case 'album':
    case 'cloud-list':
    case 'special':
      return <DetailPage />
    case 'song':
    case 'song-comments':
      return <SongDetail track={current().track!} comments={key === 'song-comments'} />
    case 'rank':
    case 'ranking':
      return <Ranking />
    case '3107':
      return <DiscoverFlow />
    case 'fm':
      return <FmPage />
    case 'daily':
      return <Daily />
    case 'account':
      return <ProfilePage />
    case 'tasks':
      if (pluginBusy() || pluginTasks().length)
        return <PluginTasks>{!!job() && <ImportTask />}</PluginTasks>
      if (job()) return <Scroller><PageHeading title="任务中心" /><View class="mx-6"><ImportTask /></View></Scroller>
      return <Status title="暂无进行中的任务" icon="clipboard-list" />
    case 'themes':
      return <ThemeCenter />
    case 'effects':
      return (
        <Scroller>
          <PageHeading title="音效" />
          <View class="pb-6" style={{ paddingHorizontal: m.pageInset }}>
            <View class="h-[420px] w-[452px] p-4 rounded-xl" style={{ backgroundColor: c().panel }}>
              <Equalizer />
            </View>
          </View>
        </Scroller>
      )
    default:
      return <Catalog />
  }
}
export function Pages(p: { onReady?: () => void }) {
  // Default RouteHost disposes the outgoing route immediately. Only the
  // incoming content fades, without blocking input or the startup handoff.
  const opacity = createAnimatedValue(1)
  let previous = current()
  effect(() => {
    const route = current()
    if (reduceMotion() || route === previous) opacity.set(1)
    else {
      opacity.set(0)
      void opacity.timing(1, { duration: 220, easing: [0.2, 0, 0, 1] })
    }
    previous = route
  })
  return (
    <View
      testID="route-content"
      class="flex-1 min-h-0"
      style={{ opacity }}
      onLayout={(e) => {
        if (e.bounds.size.width > 0 && e.bounds.size.height > 0) p.onReady?.()
      }}
    >
      {render(current().key)}
    </View>
  )
}
