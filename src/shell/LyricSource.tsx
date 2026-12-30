import {
  Clipboard,
  List,
  Scroll,
  signal,
  View,
  computed,
  linkedSignal,
  cleanup,
  untracked,
  effect,
  windowSize,
  reduceMotion,
  type ListRef,
  type JSX,
} from 'nsh'
import { clock, lyricIndex, parseLyrics, type Line } from '../model'
import { query, applyLyrics, song, lines, line, lyricClock } from '../music'
import { close, popup, toast } from '../state'
import { Button, Label, Field, IconButton, Icon } from '../ui/controls'
import { Modal } from '../ui/Surface'
import { scrollTheme } from '../ui/Page'
import { floatingPalette as c } from '../ui/theme'
import { secondaryLines } from './coverStyle'

type Candidate = {
  source_id: string
  access_key: string
  artist: string
  title: string
  duration_ms?: number
  source_label: string
  language: string
  word_timed?: boolean
}

function Content(p: { title: string; children: JSX.Element }) {
  return (
    <View class="flex-1 p-6 gap-2">
      <View class="flex-row items-center h-8 gap-3">
        <Label fill size={18} lineHeight={28} weight={700} text={p.title} />
        <IconButton icon="x" label="关闭" size={32} glyph={14} press={close} />
      </View>
      {p.children}
    </View>
  )
}
function Preview(p: { items: Line[] }) {
  let list: ListRef | undefined
  const current = computed(() => Math.max(0, lyricIndex(p.items, lyricClock())))
  effect(() => {
    if (p.items.length)
      list?.scrollToIndex({ index: current(), viewPosition: 0.5, animated: !reduceMotion() })
  })
  return (
    <List
      testID="lyric-preview"
      class="flex-1"
      ref={(v) => (list = v)}
      scrollbar={scrollTheme()}
      each={p.items}
      estimatedItemSize={38}
    >
      {(item, i) => (
        <View class="px-3 py-2 min-h-[38px] justify-center">
          <Label
            text={item().text}
            lines={0}
            weight={current() === i() ? 600 : 400}
            color={current() === i() ? c().accent : c().secondary}
          />
        </View>
      )}
    </List>
  )
}
function LyricSource(p: { width: number; hasItems: (v: boolean) => void }) {
  const track = untracked(song)!
  const title = signal(track.title),
    artist = signal(track.artist)
  const results = signal<Candidate[]>([]),
    status = signal(''),
    busy = signal(false),
    loading = signal(false)
  const selected = signal(-1),
    preview = signal<Line[]>([]),
    failure = signal('')
  const keywords = () => [title().trim(), artist().trim()].filter(Boolean).join(' ')
  const single = () => p.width <= 680,
    narrow = () => p.width <= 480
  let request = 0
  cleanup(() => {
    request++
  })
  effect(() => {
    if (song() !== track && popup() === 'lyric-source') close()
  })
  function valid(n: number) {
    return request === n && popup() === 'lyric-source' && track === song()
  }
  async function search(byId = false) {
    if (busy() || (!byId && !keywords())) return
    const version = ++request
    busy.set(true)
    preview.set([])
    selected.set(-1)
    results.set([])
    loading.set(false)
    status.set('正在搜索歌词')
    try {
      const rows = await query<Candidate[]>('lyric_candidates', {
        ...(byId && track.hash ? { hash: track.hash, song_id: track.id } : { keywords: keywords() }),
        duration_ms: Math.round(track.duration * 1000),
        all_candidates: true,
      })
      if (!valid(version)) return
      results.set(rows)
      p.hasItems(!!rows.length)
      status.set(rows.length ? '' : '没有找到匹配的歌词')
      if (rows.length) void choose(0)
    } catch {
      if (valid(version)) {
        status.set('歌词搜索失败')
        p.hasItems(false)
      }
    } finally {
      busy.set(false)
    }
  }
  async function choose(i: number) {
    const row = results()[i]
    if (!row || (selected() === i && (preview().length || loading()))) return
    const n = ++request
    selected.set(i)
    preview.set([])
    failure.set('')
    loading.set(true)
    try {
      const raw = await query<string>('lyric_document', {
        source_id: row.source_id,
        access_key: row.access_key,
      })
      if (valid(n)) preview.set(parseLyrics(raw))
    } catch {
      if (valid(n)) failure.set('歌词加载失败，点击候选重试')
    } finally {
      if (valid(n)) loading.set(false)
    }
  }
  if (track.hash) void search(true)
  function apply() {
    if (applyLyrics(track, preview())) {
      close()
      toast('已切换歌词')
    }
  }
  const panes = () => (
    <View
      class="gap-4"
      classList={{ 'flex-row': !single() }}
      style={{ height: single() ? 396 : undefined, flexGrow: 1 }}
    >
      <View class="flex-1 gap-2.5 min-h-0">
        <View class="flex-row items-center gap-2">
          <Label text="歌词来源" weight={600} fill />
          <Label color={c().secondary} text={results().length + ' 个'} />
        </View>
        <List class="flex-1" scrollbar={scrollTheme()} each={results()} estimatedItemSize={76}>
          {(item, i) => (
            <View
              class="min-h-[68px] justify-center rounded-md p-[11px] gap-1 mb-2 cursor-pointer"
              role="button"
              focusable
              testID={'lyric-source-' + i()}
              onPress={() => choose(i())}
              hoverStyle={{ backgroundColor: c().hover }}
              style={{ backgroundColor: selected() === i() ? c().selected : c().muted }}
            >
              <Label
                text={[item().title || track.title, item().artist].filter(Boolean).join(' - ')}
                weight={600}
              />
              <Label
                color={c().secondary}
                size={12}
                text={[
                  item().source_label,
                  item().language,
                  item().word_timed ? '逐字' : '带时间轴',
                  item().duration_ms ? clock((item().duration_ms ?? 0) / 1000) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </View>
          )}
        </List>
      </View>
      <View class="flex-1 gap-2.5 min-h-0">
        <View class="flex-row items-center gap-2">
          <Label text="歌词预览" weight={600} fill />
          <Label color={c().secondary} text={preview().length + ' 行'} />
        </View>
        <View class="flex-1 rounded-md justify-center" style={{ backgroundColor: c().muted }}>
          {preview().length ? (
            <Preview items={preview()} />
          ) : (
            <Label
              center
              color={c().secondary}
              text={loading() ? '正在加载预览…' : failure() || '暂无歌词预览'}
            />
          )}
        </View>
      </View>
    </View>
  )
  return (
    <Content title="选择歌词">
      <View class="flex-1 gap-5">
        <View class="gap-3" classList={{ 'flex-row items-end': !narrow() }}>
          <View class="flex-row gap-3" classList={{ 'flex-1': !narrow() }}>
            <View class="flex-1 gap-1.5">
              <Label text="歌名" size={13} />
              <Field
                id="lyric-query"
                value={title()}
                change={title.set}
                submit={() => search()}
                placeholder="输入歌名"
              />
            </View>
            <View class="flex-1 gap-1.5">
              <Label text="歌手" size={13} />
              <Field
                id="lyric-artist"
                value={artist()}
                change={artist.set}
                submit={() => search()}
                placeholder="输入歌手"
              />
            </View>
          </View>
          <Button
            label="搜索"
            icon="search"
            id="搜索歌词"
            disabled={!keywords() || busy()}
            press={() => search()}
          />
        </View>
        {results().length ? (
          single() ? (
            <Scroll class="flex-1" scrollbar={scrollTheme()}>
              {panes()}
            </Scroll>
          ) : (
            panes()
          )
        ) : (
          <View class="flex-1 items-center justify-center gap-2">
            <Label text={status() || '没有找到匹配的歌词'} weight={600} />
            {!busy() && <Label text="试试修改歌名或歌手后重新搜索" color={c().secondary} />}
          </View>
        )}
      </View>
      <View class="flex-row gap-3 items-center pt-2">
        <Button
          small={narrow()}
          label="重新匹配"
          disabled={busy()}
          press={() => {
            title.set(track.title)
            artist.set(track.artist)
            void search(true)
          }}
        />
        <View class="flex-1" />
        <Button small={narrow()} primary label="应用" disabled={!preview().length} press={apply} />
      </View>
    </Content>
  )
}
function Mark(p: { active: boolean; partial?: boolean }) {
  return (
    <View
      class="items-center justify-center w-[22px] h-[22px] rounded"
      style={{
        backgroundColor: p.active ? c().accent : c().panel,
        borderWidth: 1,
        borderColor: p.active ? c().accent : c().outline,
      }}
    >
      {p.active && <Icon name={p.partial ? 'minus' : 'check'} size={14} color="#ffffff" />}
    </View>
  )
}
function CopyLyrics(p: { width: number }) {
  let list: ListRef | undefined,
    last = -1
  const initial = () => Math.max(0, line())
  const selected = linkedSignal(() => (lines().length ? new Set([untracked(initial)]) : new Set<number>()))
  const modes = signal(untracked(secondaryLines))
  const all = () => selected().size === lines().length
  const compact = () => p.width < 400
  function select(i: number, shift: boolean) {
    if (last < 0 || !shift) last = i
    const next = new Set(selected()),
      remove = next.has(i)
    for (let j = Math.min(i, last); j <= Math.max(i, last); j++)
      if (remove) next.delete(j)
      else next.add(j)
    selected.set(next)
  }
  function parts(v: Line) {
    return [v.text, modes().romanization && v.romanization, modes().translation && v.translation]
      .filter(Boolean)
      .join('\n')
  }
  async function copy(every = false) {
    const text = lines()
      .filter((_, i) => every || selected().has(i))
      .map(parts)
      .join('\n')
    if (!text) return
    try {
      if ((await Clipboard.writeText(text)) === 'failed') return toast('复制失败')
      if (popup() === 'copy-lyrics') close()
      toast('已复制歌词')
    } catch {
      toast('复制失败')
    }
  }
  return (
    <Content title="复制歌词">
      <View class="flex-1 gap-[14px]">
        <View class="flex-row items-center gap-1.5">
          <View
            testID="copy-select-all"
            class="flex-row items-center gap-3 px-2 py-0.5 cursor-pointer"
            role="checkbox"
            focusable
            accessibilityLabel="全选歌词"
            accessibilityState={{ checked: all() }}
            onPress={() => {
              last = -1
              selected.set(new Set(all() ? [] : lines().map((_, i) => i)))
            }}
          >
            <Mark active={!!selected().size} partial={!all()} />
            <Label text={selected().size + '/' + lines().length} size={18} weight={700} />
          </View>
          <View class="flex-1" />
          {(['translation', 'romanization'] as const).map(
            (k, i) =>
              lines().some((v) => v[k]) && (
                <Button
                  small
                  id={'copy-' + k}
                  label={i ? '音' : '译'}
                  selected={modes()[k]}
                  press={() => modes.set({ ...modes(), [k]: !modes()[k] })}
                />
              ),
          )}
          <IconButton
            label="回到当前行"
            icon="current-location"
            size={32}
            glyph={14}
            press={() =>
              list?.scrollToIndex({ index: initial(), viewPosition: 0.5, animated: !reduceMotion() })
            }
          />
        </View>
        <View class="h-px" style={{ backgroundColor: c().border }} />
        <List
          ref={(v) => (list = v)}
          scrollbar={scrollTheme()}
          class="flex-1"
          each={lines()}
          initialScrollIndex={untracked(initial)}
          estimatedItemSize={46}
        >
          {(item, i) => (
            <View
              testID={'copy-row-' + i()}
              class="min-h-11 rounded-md flex-row items-center gap-3 px-2 py-2 mb-0.5 cursor-pointer"
              role="checkbox"
              focusable
              accessibilityState={{ checked: selected().has(i()) }}
              onPress={(e) => select(i(), e.modifiers.shift)}
              hoverStyle={{ backgroundColor: c().hover }}
            >
              <Mark active={selected().has(i())} />
              <Label fill text={parts(item())} lines={0} color={i() === line() ? c().accent : c().text} />
              {i() === line() && <Label text="当前" size={12} color={c().accent} />}
            </View>
          )}
        </List>
      </View>
      <View class="flex-row items-center pt-2" style={{ gap: compact() ? 6 : 12 }}>
        <Button small={compact()} icon="copy" label="复制全部" press={() => copy(true)} />
        <View class="flex-1" />
        <Button small={compact()} label="取消" press={close} />
        <Button
          small={compact()}
          primary
          icon="copy"
          label={'复制已选（' + selected().size + '）'}
          disabled={!selected().size}
          press={() => copy()}
        />
      </View>
    </Content>
  )
}
export function LyricDialogs() {
  const hasItems = signal(false)
  const width = () => Math.min(800, windowSize().width * 0.92)
  const copyWidth = () => Math.min(560, windowSize().width * 0.92)
  const height = () =>
    Math.min(
      windowSize().height - 64,
      224 +
        (width() <= 480 ? 48 : 0) +
        (hasItems() ? Math.max(144, Math.min(320, windowSize().height - 350)) : 144),
    )
  return (
    <>
      <Modal
        id="lyric-source"
        open={popup() === 'lyric-source' && !!song()}
        close={close}
        width={width()}
        height={height()}
      >
        {() => <LyricSource width={width()} hasItems={hasItems.set} />}
      </Modal>
      <Modal
        id="copy-lyrics"
        open={popup() === 'copy-lyrics' && !!lines().length}
        close={close}
        width={copyWidth()}
        height={Math.min(windowSize().height - 96, 201 + Math.min(360, windowSize().height * 0.44))}
      >
        {() => <CopyLyrics width={copyWidth()} />}
      </Modal>
    </>
  )
}
