import { coverViewport } from './coverSource'
import type { Page } from './Page'
import { computed, resource, Scroll, View } from 'nsh'
import { type PlayRecord, listenDuration, playDate } from '../history'
import { statsRevision, playContext } from '../music'
import { Library } from 'noxus-native'
import { Button, Cover, Icon, Label } from './controls'
import { palette as c, metrics } from './theme'

export function HistoryStats(p: { page: Page }) {
  type Totals = {
    count: number
    total: number
    listened: number
    replayed: number
    hours: number[]
    dates: Record<string, number>
    artists: { name: string; plays: number; songs: number }[]
    top: PlayRecord[]
  }
  const data = resource(statsRevision, async () => (await Library.stats()) as Totals)
  const stats = computed(() => {
    const sum = data() ?? {
      count: 0,
      total: 0,
      listened: 0,
      replayed: 0,
      hours: Array(24).fill(0),
      dates: {} as Record<string, number>,
      artists: [],
      top: [],
    }
    const today = new Date()
    const first = today.getDate() - ((today.getDay() + 6) % 7) - 28
    const days = Array.from({ length: 35 }, (_, i) => {
      const date = new Date(today.getFullYear(), today.getMonth(), first + i)
      const key = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-')
      return { date, count: sum.dates[key] ?? 0 }
    })
    return { ...sum, percent: sum.count ? Math.round((sum.replayed * 100) / sum.count) : 0, days }
  })
  const viewport = coverViewport(),
    hero = viewport.section(),
    replay = viewport.section()
  const favorite = () => stats().top[0]
  const peak = computed(() => Math.max(1, ...stats().hours))
  const dailyMax = computed(() => Math.max(1, ...stats().days.map((d) => d.count)))
  const cards = [
    { name: '听过的歌曲', icon: 'music', value: () => stats().count + ' 首' },
    { name: '已记录时长', icon: 'clock', value: () => listenDuration(stats().listened) },
    { name: '常听歌手', icon: 'microphone', value: () => stats().artists.length + ' 位' },
    { name: '复听歌曲占比', icon: 'repeat', value: () => stats().percent + '%' },
  ] as const
  return (
    <Scroll
      class="flex-1"
      testID="history-stats"
      ref={p.page.bind}
      onLayout={(e) => {
        p.page.ready()
        viewport.layout(e)
      }}
      onWheel={p.page.interrupt}
      onTouchStartCapture={p.page.interrupt}
      scrollbar={false}
      onScroll={(e) => {
        p.page.scroll(e)
        viewport.scroll(e)
      }}
      contentStyle={{
        paddingTop: p.page.inset() + 20,
        paddingBottom: 24,
        paddingHorizontal: metrics.pageInset,
        gap: 18,
      }}
    >
      <View class="flex-row items-center gap-3">
        <Label text={data.error() ? String(data.error()) : '音乐里的你'} size={22} weight={600} fill />
        <Label text={stats().total + ' 次播放'} color={c().secondary} />
      </View>
      <View class="flex-row gap-3">
        {cards.map((card) => (
          <View class="flex-1 rounded-xl gap-2 p-4" style={{ backgroundColor: c().panel }}>
            <View class="flex-row gap-2 items-center">
              <Icon name={card.icon} size={17} color={c().accent} />
              <Label text={card.name} color={c().secondary} />
            </View>
            <Label text={card.value()} size={21} weight={600} />
          </View>
        ))}
      </View>
      {!!favorite() && (
        <View
          onLayout={hero.layout}
          class="flex-row items-center p-5 gap-5 rounded-xl"
          style={{ backgroundColor: c().selected }}
        >
          <Cover active={hero.active()} size={92} url={favorite().track.artwork || favorite().track.cover} />
          <View class="flex-1 gap-2">
            <Label text="01 / 你的单曲循环" color={c().accent} weight={600} />
            <Label text={favorite().track.title} weight={600} size={19} />
            <Label
              text={(favorite().track.artist || '未知歌手') + ' · 已经重逢 ' + favorite().plays + ' 次'}
            />
          </View>
          <Button
            selected
            label="再听一次"
            icon="play"
            press={() => playContext([favorite().track])}
          />
        </View>
      )}
      <View class="flex-row gap-4">
        <View class="flex-1 gap-3 p-4 rounded-xl" style={{ backgroundColor: c().panel }}>
          <Label text="最近五周的足迹" weight={600} size={16} />
          {Array.from({ length: 5 }, (_, week) => (
            <View class="flex-row gap-1.5">
              {stats()
                .days.slice(week * 7, week * 7 + 7)
                .map((day) => (
                  <View
                    class="flex-1 h-7 items-center justify-center rounded-md"
                    accessibilityLabel={day.date.toLocaleDateString() + '，' + day.count + ' 首歌曲'}
                  >
                    <View
                      class="absolute inset-0 rounded-md"
                      style={{
                        backgroundColor: c().accent,
                        opacity: day.count ? 0.12 + (day.count / dailyMax()) * 0.34 : 0.04,
                      }}
                    />
                    <Label
                      text={String(day.date.getDate())}
                      size={11}
                      color={day.count ? c().text : c().secondary}
                    />
                  </View>
                ))}
            </View>
          ))}
        </View>
        <View class="flex-1 gap-3 p-4 rounded-xl" style={{ backgroundColor: c().panel }}>
          <Label text="你的音乐时钟" weight={600} size={16} />
          <Label text="24 小时 · 每首歌最后出现的时刻" size={12} color={c().secondary} />
          <View class="flex-1 flex-row gap-1 items-end">
            {stats().hours.map((count, hour) => (
              <View
                class="flex-1 rounded-md"
                accessibilityLabel={hour + ' 点，' + count + ' 首歌曲'}
                style={{
                  backgroundColor: count ? c().accent : c().muted,
                  height: 4 + (108 * count) / peak(),
                }}
              />
            ))}
          </View>
          <View class="flex-row justify-between">
            {['0', '6', '12', '18', '23'].map((t) => (
              <Label text={t} size={11} color={c().secondary} />
            ))}
          </View>
        </View>
      </View>
      <View onLayout={replay.layout} class="flex-row gap-4 items-start">
        <View class="flex-1 gap-3 p-4 rounded-xl" style={{ backgroundColor: c().panel }}>
          <Label text="偏爱的声音" size={16} weight={600} />
          {stats()
            .artists.slice(0, 12)
            .map((a) => (
              <View class="gap-1">
                <View class="flex-row gap-2">
                  <Label text={a.name} fill />
                  <Label text={a.songs + ' 首 · ' + a.plays + ' 次'} size={12} color={c().secondary} />
                </View>
                <View
                  class="h-1 rounded-full"
                  style={{
                    backgroundColor: c().accent,
                    width: `${(100 * a.plays) / stats().artists[0].plays}%`,
                  }}
                />
              </View>
            ))}
        </View>
        <View class="flex-1 gap-2 p-4 rounded-xl" style={{ backgroundColor: c().panel }}>
          <Label text="你的私人重播册" size={16} weight={600} />
          {stats().top.map((row) => (
            <View
              class="flex-row items-center h-12 gap-2 cursor-pointer rounded-md"
              role="button"
              hoverStyle={{ backgroundColor: c().hover }}
              onPress={() => playContext([row.track])}
            >
              <Cover active={replay.active()} size={38} url={row.track.artwork || row.track.cover} />
              <View class="flex-1 gap-1">
                <Label text={row.track.title} />
                <Label text={playDate(row.playedAt)} size={11} color={c().secondary} />
              </View>
              <Label text={row.plays + ' 次'} />
            </View>
          ))}
        </View>
      </View>
    </Scroll>
  )
}
