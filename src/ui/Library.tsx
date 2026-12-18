import { View, List, type JSX } from 'nsh'
import { type Track } from '../model'
import { Button, Label, Icon } from './controls'
import { SongRow } from './SongRow'
import { palette as c, metrics as m } from './theme'
import { start } from '../music'
import type { Glyph } from '../icons'
export function Status(p: { title: string; icon?: Glyph; children?: JSX.Element }) {
  return (
    <View class="flex-1 justify-center items-center gap-4 p-6">
      <Icon name={p.icon ?? 'music'} color={c().secondary} size={36} />
      <Label text={p.title} color={c().secondary} lines={3} />
      {p.children}
    </View>
  )
}
export function Songs(p: {
  items: Track[]
  remove?: (i: number) => void
  compact?: boolean
  play?: (t: Track) => void
}) {
  return (
    <View class="flex-1" style={{ paddingHorizontal: p.compact ? 0 : m.pageInset }}>
      {!p.compact && (
        <View class="flex-row items-center gap-3.5 mb-2.5">
          <Button label="播放全部" icon="player-play" selected press={() => start(p.items)} />
          <Label text={p.items.length + ' 首歌曲'} color={c().secondary} size={12} />
        </View>
      )}
      <List each={p.items} class="flex-1" keyExtractor={(item, i) => item.key + ':' + i}>
        {(item, i) => (
          <SongRow
            track={item()}
            play={() => (p.play ? p.play(item()) : start(p.items, i()))}
            remove={p.remove ? () => p.remove?.(i()) : undefined}
          />
        )}
      </List>
    </View>
  )
}
export function Options(p: { labels: string[]; value: string; change: (v: string) => void }) {
  return (
    <View class="flex-row items-center gap-1">
      {p.labels.map((label) => (
        <Button
          small
          label={label}
          selected={p.value === label}
          plain={p.value !== label}
          press={() => p.change(label)}
        />
      ))}
    </View>
  )
}
