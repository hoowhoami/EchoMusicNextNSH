import { computed, resource, Scroll, signal, View, type ViewRef } from 'nsh'
import { cards } from '../layout'
import { Button, Icon, IconButton, Label, PageHeading } from '../ui/controls'
import { SongRow } from '../ui/SongRow'
import { OrderEditor } from '../ui/OrderEditor'
import { metrics as m, palette as c, dark } from '../ui/theme'
import { layout, go, toggle, popup, revision } from '../state'
import { account, start } from '../music'
import { fetchFeed, type Feed } from './feed'

// Retain the previews for the lifetime of this page. Editing the order
// rebuilds rows, but does not discard the songs behind the editor.
type Previews = Map<string, { revision: number; result: Promise<Feed> }>
function Section(p: { name: string; bottom: () => number; previews: Previews }) {
  const title = cards[p.name].label
  const top = signal(Infinity)
  const guest = () => p.name === 'fm' && !account()
  const demand = computed(() => top() < p.bottom())
  const open = () => go(p.name)
  const feed = resource(
    () => (demand() && !guest() ? revision() : null),
    (generation) => {
      const cached = p.previews.get(p.name)
      if (cached && cached.revision === generation) return cached.result
      const result = fetchFeed(p.name)
      p.previews.set(p.name, { revision: generation, result })
      result.catch(() => {
        if (p.previews.get(p.name)?.result === result) p.previews.delete(p.name)
      })
      return result
    },
  )
  const error = () => {
    const cause = feed.error()
    return cause instanceof Error ? cause.message : String(cause ?? '')
  }
  function previewsRetry() {
    p.previews.delete(p.name)
    feed.refetch()
  }
  const songs = () => feed()?.songs ?? []
  return (
    <View
      testID={'card-' + p.name}
      onLayout={(e) => top.set(e.bounds.origin.y)}
      class="p-4 gap-4"
      style={{ backgroundColor: dark() ? '#ffffff0f' : '#00000009', borderRadius: m.card }}
    >
      <View class="h-7 flex-row items-center gap-1">
        <Label text={title} size={15} weight={600} />
        {songs().length > 0 && (
          <View
            class="px-1"
            style={{ backgroundColor: c().muted, borderColor: c().border, borderWidth: 1, borderRadius: 4 }}
          >
            <Label text={(feed()?.total || 0) > 99 ? '99+' : String(feed()?.total)} weight={600} size={10} />
          </View>
        )}
        {songs().length > 0 && (
          <IconButton
            icon="player-play"
            label={'播放' + title}
            round
            selected
            size={28}
            glyph={16}
            press={() => start(songs())}
          />
        )}
        {!!feed()?.subtitle && (
          <Icon name={p.name === 'daily' ? 'calendar' : 'headphones'} size={13} color={c().secondary} />
        )}
        <Label fill text={feed()?.subtitle || ''} size={12} color={c().secondary} />
        <View
          onPress={open}
          class="flex-row items-center h-7 gap-[5px] px-1 cursor-pointer"
          style={{ borderRadius: 6 }}
          hoverStyle={{ backgroundColor: c().hover }}
        >
          <Label text="更多" weight={600} size={12} />
          <Icon name="chevron-right" size={13} />
        </View>
      </View>
      {guest() ? (
        <View class="h-24 items-center justify-center gap-5.5">
          <Label text="登录后，开启你的私人 FM" color={c().secondary} />
          <Button label="前往私人 FM" press={open} />
        </View>
      ) : songs().length > 0 ? (
        <View class="flex-row flex-wrap -mr-3">
          {songs()
            .slice(0, 6)
            .map((track, i) => (
              <View class="w-1/2 pr-3 h-21">
                <SongRow track={track} preview play={() => start(songs(), i)} />
              </View>
            ))}
        </View>
      ) : error() || feed() ? (
        <View class="h-24 items-center justify-center gap-3">
          <Label text={error() || '暂无推荐内容'} color={c().secondary} />
          <Button
            label={error().includes('登录') ? '登录' : '重试'}
            press={() => (error().includes('登录') ? go('login') : previewsRetry())}
          />
        </View>
      ) : (
        <View class="flex-row flex-wrap -mr-3">
          {[0, 1, 2, 3, 4, 5].map(() => (
            <View class="w-1/2 h-21 p-1.5 pr-4.5 pb-2 flex-row items-center gap-2.5">
              <View class="w-13.5 h-13.5" style={{ borderRadius: 6, backgroundColor: c().muted }} />
              <View class="gap-2 flex-1">
                <View class="h-3" style={{ width: '62%', backgroundColor: c().muted, borderRadius: 4 }} />
                <View class="h-2.5" style={{ width: '34%', backgroundColor: c().muted, borderRadius: 4 }} />
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  )
}
export function Home() {
  const previews: Previews = new Map()
  let anchor!: ViewRef
  const viewport = signal(600),
    offset = signal(0)
  const hour = new Date().getHours()
  const greeting =
    hour < 6 ? '凌晨好' : hour < 12 ? '上午好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'
  return (
    <Scroll
      testID="home"
      class="flex-1"
      contentStyle={{ paddingBottom: 24 }}
      onLayout={(e) => viewport.set(e.bounds.size.height)}
      onScroll={(e) => offset.set(e.offset.y)}
    >
      <PageHeading title="歌曲推荐" subtitle={greeting + '，发现下一首心动好歌'}>
        <IconButton
          icon="plus"
          dashed
          label="管理推荐"
          id="manage"
          size={36}
          glyph={25}
          anchor={(v) => (anchor = v)}
          press={() => toggle('cards')}
        />
        {popup() === 'cards' && <OrderEditor name="cards" anchor={anchor} />}
      </PageHeading>
      <View class="gap-8" style={{ paddingHorizontal: m.pageInset }}>
        {layout.cards().map((name) => (
          <Section name={name} previews={previews} bottom={() => viewport() + offset() - 108} />
        ))}
      </View>
    </Scroll>
  )
}
