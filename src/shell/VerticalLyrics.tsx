import { Player } from 'noxus-native'
import { Text, View, computed, reduceMotion, effect, signal } from 'nsh'
import type { Line } from '../model'
import { lyricReset } from '../music'
import { TimedLine, measureFont, lyricInk, revealDistance } from './TimedLine'
import { fontFamily } from '../ui/theme'
import { floatingStyle as prefs } from './coverStyle'

export function verticalCells(line: Line, em: number, height: number, measure: (s: string) => number) {
  const pieces = JSON.parse(Player.verticalUnits(line.text)) as [string, boolean][]
  const words = line.words ?? []
  const timed = words.some((w) => w.duration > 0)
  let start = 0,
    wordStart = 0,
    index = 0,
    column = 0,
    y = 0,
    used = 0
  const width = em * 1.25
  const cells = pieces.map(([text, sideways]) => {
    const end = start + text.length
    while (index < words.length && wordStart + words[index].text.length <= start)
      wordStart += words[index++].text.length
    const belongs = index < words.length && end <= wordStart + words[index].text.length
    const source = belongs ? words[index] : line
    const offset = belongs ? wordStart : 0
    const from = (start - offset) / source.text.length,
      to = (end - offset) / source.text.length
    const duration = source.duration ?? 0,
      time = source.time
    const advance = measure(text)
    const extent = sideways ? Math.max(em, advance) : em * 1.2
    if (y > 0 && y + extent > height) {
      column++
      y = 0
    }
    const item = { time, duration, text, words: timed ? [{ text, time, duration }] : [] }
    const cell = {
      item,
      sideways,
      extent,
      advance,
      width,
      right: column * (width + 2),
      y,
      from,
      to,
      onset: time + duration * from,
    }
    y += extent
    used = Math.max(used, y)
    y += 2
    start = end
    return cell
  })
  return { cells, timed, width: column * (width + 2) + width, height: used }
}
export function VerticalLyrics(p: {
  item: Line
  em: number
  width: number
  height: number
  align: number
  clock: () => number
  played: string
  unplayed: string
  amount: number
  primary?: boolean
}) {
  const face = computed(() => ({
    family: prefs().desktopFamily || fontFamily(),
    weight: prefs().bold ? 700 : 400,
  }))
  const layout = computed(() => verticalCells(p.item, p.em, p.height, measureFont(p.em, face())))
  type Cell = ReturnType<typeof verticalCells>['cells'][number]
  const focus = computed(() => {
    if (!p.primary) return -1
    const cells = layout().cells,
      t = p.clock()
    for (let i = cells.length - 1; i >= 0; --i) if (cells[i].onset <= t) return i
    return -1
  })
  const cellTime = (cell: Cell) =>
    cell.item.time + (p.clock() - cell.onset) / Math.max(0.0001, cell.to - cell.from)
  const follow = signal({ shift: 0, smooth: false })
  let previous: ReturnType<typeof layout> | undefined,
    last = -1,
    shift = 0,
    reset = -1
  effect(() => {
    const data = layout(),
      i = focus(),
      cell = data.cells[i]
    const same = data === previous && reset === lyricReset()
    if (!same || !cell) shift = 0
    if (cell)
      shift = Math.min(
        Math.max(0, data.width - p.width),
        Math.max(0, cell.right + cell.width - p.width, Math.min(shift, cell.right)),
      )
    const target = { shift, smooth: same && last >= 0 && Math.abs(i - last) <= 1 && !reduceMotion() }
    previous = data
    last = i
    reset = lyricReset()
    let live = true
    queueMicrotask(() => {
      if (live) follow.set(target)
    })
    return () => {
      live = false
    }
  })
  const top = computed(() => {
    const data = layout(),
      cell = data.cells[focus()]
    if (cell && cell.extent > p.height) {
      const sweep = revealDistance(cell.item.words, [cell.advance], p.em * 0.6, cellTime(cell))
      return -Math.max(0, Math.min(data.height - p.height, cell.y + sweep - p.height * 0.6))
    }
    return (Math.max(0, p.height - data.height) * p.align) / 2
  })
  return (
    <View
      class="overflow-hidden"
      style={{ width: p.width, height: p.height }}
      testID={p.primary ? 'vertical-main' : 'vertical-secondary'}
    >
      <View
        class="absolute right-0"
        style={{
          top: top(),
          width: layout().width,
          height: layout().height,
          transform: [{ translateX: follow().shift }],
          transitionProperty: 'transform',
          transitionDuration: follow().smooth ? 180 : 0,
          transitionTimingFunction: 'cubic-bezier(.333333,1,.666667,1)',
        }}
      >
        {layout().cells.map((cell, i) => {
          const lineWidth = cell.sideways ? cell.extent : cell.width
          return (
            <View
              class="absolute"
              testID={(p.primary ? 'vertical-cell-' : 'vertical-sub-') + i}
              style={{
                right: cell.right + (cell.width - lineWidth) / 2,
                top: cell.y + (cell.extent - p.em * 1.2) / 2,
                width: lineWidth,
                height: p.em * 1.2,
                transform: cell.sideways ? [{ rotate: '90deg' }] : undefined,
              }}
            >
              {p.primary && layout().timed && cell.item.duration > 0 ? (
                <TimedLine
                  item={cell.item}
                  face={face()}
                  center
                  clock={() => cellTime(cell)}
                  size={p.em}
                  amount={p.amount}
                  colors={{ played: p.played, unplayed: p.unplayed }}
                />
              ) : (
                <Text
                  style={{
                    fontSize: p.em,
                    lineHeight: p.em * 1.2,
                    fontWeight: face().weight,
                    fontFamily: face().family || undefined,
                    numberOfLines: 1,
                    textAlign: 'center',
                    color: lyricInk(p.played, p.unplayed, p.amount).light,
                  }}
                >
                  {cell.item.text}
                </Text>
              )}
            </View>
          )
        })}
      </View>
    </View>
  )
}
