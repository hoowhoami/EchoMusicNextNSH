import { scrollTheme } from '../ui/Page'
import {
  computed,
  keymap,
  linkedSignal,
  List,
  Overlay,
  resource,
  Scroll,
  signal,
  View,
  windowSize,
  type InputRef,
  type ListRef,
  type ViewRef,
} from 'nsh'
import { Music, type MusicModule, type SearchGroup } from 'noxus-native'
import { current, go, refresh, popup, close, searches, storeSearches, defaultSearch, rail } from '../state'
import { account } from '../music'
import { Button, Field, IconButton, Label } from '../ui/controls'
import { outsidePress } from '../ui/overlay'
import { popupMotion } from '../shell/ShellPopup'
import { Skeleton } from 'shadcn-nsh/skeleton'
import { metrics, floatingPalette as c } from '../ui/theme'

type SearchService = Pick<MusicModule, 'searchSuggestions' | 'searchHot' | 'searchDefaults'>
type Choose = (term: string) => void

function History(p: { choose: Choose; focus: () => void }) {
  const expanded = signal(false),
    height = signal(0)
  function edit(terms: string[]) {
    storeSearches(terms)
    p.focus()
  }
  return (
    <View class="gap-2">
      <View class="flex-row items-center gap-2">
        <Label text="历史搜索" size={13} weight={600} fill />
        <IconButton icon="trash" label="清空搜索历史" size={28} glyph={16} press={() => edit([])} />
      </View>
      <View class="flex-row items-start gap-2">
        <View class="flex-1 overflow-hidden" style={{ maxHeight: expanded() ? undefined : 64 }}>
          <View class="flex-row flex-wrap gap-2" onLayout={(e) => height.set(e.bounds.size.height)}>
            {searches().map((term, i) => (
              <View
                class="flex-row items-center h-7 gap-1 pl-3 pr-1 rounded-md"
                style={{ maxWidth: 240, backgroundColor: c().muted }}
                hoverStyle={{ backgroundColor: c().hover }}
              >
                <View
                  role="button"
                  testID={'recent-' + i}
                  class="h-7 justify-center cursor-pointer"
                  style={{ maxWidth: 194 }}
                  onPress={() => p.choose(term)}
                >
                  <Label text={term} />
                </View>
                <IconButton
                  id={'forget-' + i}
                  label={'删除历史 ' + term}
                  icon="x"
                  size={20}
                  glyph={12}
                  press={() => edit(searches().filter((t) => t !== term))}
                />
              </View>
            ))}
          </View>
        </View>
        {searches().length > 2 && (
          <View class="w-7">
            {height() > 64 && (
              <IconButton
                id="expand-history"
                label={expanded() ? '收起搜索历史' : '展开全部搜索历史'}
                icon={expanded() ? 'chevron-up' : 'chevron-down'}
                size={28}
                glyph={16}
                press={() => expanded.set(!expanded())}
              />
            )}
          </View>
        )}
      </View>
    </View>
  )
}
function Hot(p: { group: SearchGroup; width: number; choose: Choose }) {
  const columns = () => (p.width > 580 ? 3 : p.width > 360 ? 2 : 1)
  const rows = () => Math.ceil(p.group.terms.length / columns())
  return (
    <View class="gap-2">
      <Label text={p.group.title || '热门搜索'} size={17} weight={600} />
      <View class="flex-row gap-3">
        {Array.from({ length: columns() }, (_, column) => (
          <View class="flex-1 gap-1">
            {p.group.terms.slice(column * rows(), (column + 1) * rows()).map((term, i) => {
              const rank = column * rows() + i + 1
              return (
                <View
                  class="flex-row gap-2 px-2 items-center h-8 rounded-md cursor-pointer transition-colors duration-120"
                  role="button"
                  accessibilityLabel={term.text}
                  hoverStyle={{ backgroundColor: c().hover }}
                  onPress={() => p.choose(term.text)}
                >
                  <View class="w-5">
                    <Label text={String(rank)} weight={600} color={rank <= 3 ? '#ef5350' : c().secondary} />
                  </View>
                  <Label text={term.text} fill />
                  {!!term.reason && term.reason.length <= 2 && term.reason !== term.text && (
                    <Label text={term.reason} size={11} color={c().accent} />
                  )}
                </View>
              )
            })}
          </View>
        ))}
      </View>
    </View>
  )
}
function Navigation(p: { step: (n: number) => void }) {
  keymap.bind({ up: () => p.step(-1), down: () => p.step(1) }, { when: 'always', repeat: true })
  return <></>
}

export function SearchBox(p: { service?: SearchService }) {
  const service = p.service ?? Music
  const keyword = linkedSignal(() => (current().key === 'search' ? current().title || '' : ''))
  const term = computed(() => keyword().trim())
  const composing = signal(false),
    discoveryHeight = signal(520)
  const opened = () => popup() === 'search'
  const { phase, slide } = popupMotion(opened, true)
  const offset = () => (term() ? 8 : 8 + (metrics.title - 30) / 2)
  let anchor!: ViewRef, input: InputRef | undefined, list: ListRef | undefined
  const defaults = resource(
    () => (defaultSearch() ? { account: account() } : null),
    () => service.searchDefaults(),
  )
  const hot = resource(
    () => (opened() && !term() ? true : null),
    () => service.searchHot(),
  )
  const hints = resource(
    () => (opened() && !composing() && term()) || null,
    async (text, { signal: abort }) => {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 280)
        abort.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            resolve()
          },
          { once: true },
        )
      })
      if (abort.aborted) return []
      return service.searchSuggestions(text)
    },
  )
  const rows = computed(() =>
    hints.state() === 'ready'
      ? (hints() ?? []).flatMap((g) =>
          g.terms.map((t, i) => ({ text: t.text, group: i === 0 ? g.title : '' })),
        )
      : [],
  )
  const active = linkedSignal(() => {
    rows()
    return -1
  })
  const focus = () => input?.focus()
  const open = () => popup.set('search')
  const dismiss = () => {
    if (opened()) {
      close()
      input?.blur()
    }
  }
  const outside = outsidePress(dismiss)
  const fallback = () => (defaultSearch() ? defaults()?.keyword || '' : '')
  const width = () =>
    Math.max(
      0,
      Math.min(
        windowSize().width - 24,
        term() ? 440 : windowSize().width - (rail() ? metrics.rail : metrics.sidebar) - 24,
      ),
    )
  const height = () =>
    Math.min(
      520,
      windowSize().height - 12 - offset() - (metrics.title + 30) / 2,
      !term()
        ? discoveryHeight()
        : hints.loading()
          ? 188
          : rows().length
            ? rows().reduce((sum, r) => sum + 36 + (r.group ? 33 : 0), 38)
            : 118,
    )
  function submit(value: string) {
    if (composing()) return
    const text = value.trim() || fallback()
    if (!text) return
    keyword.set(text)
    storeSearches([text, ...searches()])
    input?.blur()
    if (current().key === 'search' && current().title === text) refresh()
    else go({ key: 'search', title: text })
  }
  function step(n: number) {
    const count = rows().length
    if (!count || !opened()) return
    const i = active() < 0 ? (n < 0 ? count - 1 : 0) : (active() + count + n) % count
    active.set(i)
    list?.scrollToIndex({ index: i, viewPosition: 0.5, animated: false })
  }
  return (
    <View
      class="w-55 mx-2 min-w-20"
      style={{ flexShrink: 1 }}
      testID="search-anchor"
      onPress={() => {
        open()
        focus()
      }}
      ref={(v) => (anchor = v)}
    >
      <Field
        id="search"
        search
        inputRef={(v) => (input = v)}
        composition={composing.set}
        focus={open}
        value={keyword()}
        placeholder={fallback() || '搜索音乐、歌手、专辑'}
        change={(v) => {
          keyword.set(v)
          open()
          if (!v) focus()
        }}
        submit={(v) => submit(opened() ? (rows()[active()]?.text ?? v) : v)}
      />
      {phase.mounted() && (
        <Overlay
          testID={opened() ? 'search-popup' : undefined}
          onLayout={phase.ready}
          closing={!opened()}
          accessibilityElementsHidden={!opened()}
          anchor={anchor}
          placement="bottom"
          align="start"
          margin={12}
          offset={offset()}
          onCancel={dismiss}
          onPressOutside={outside}
          class="overflow-hidden rounded-[10px]"
          style={{
            width: width(),
            height: height(),
            backgroundColor: c().panel,
            borderWidth: 1,
            borderColor: c().subtleBorder,
            boxShadow: c().shadow,
            opacity: phase.opacity,
            transform: [{ translateY: slide }],
            pointerEvents: opened() ? 'auto' : 'none',
          }}
        >
          {!term() ? (
            <Scroll
              scrollbar={scrollTheme()}
              class="flex-1"
              contentStyle={{ paddingHorizontal: 19, paddingVertical: 21 }}
            >
              <View class="gap-3" onLayout={(e) => discoveryHeight.set(Math.ceil(e.bounds.size.height) + 44)}>
                {!!searches().length && <History choose={submit} focus={focus} />}
                {hot.error() ? (
                  <Button label="热门搜索加载失败，点击重试" press={() => hot.refetch()} />
                ) : hot.loading() ? (
                  <Label text="正在加载热门搜索…" color={c().secondary} />
                ) : hot()?.length ? (
                  hot()!.map((g) => <Hot group={g} width={width() - 40} choose={submit} />)
                ) : (
                  <Label text="暂无热门搜索" color={c().secondary} />
                )}
                {defaultSearch() && !!defaults()?.promotions.length && (
                  <View class="gap-2">
                    <Label text="推荐搜索" size={12} weight={600} color={c().secondary} />
                    <View class="flex-row flex-wrap gap-2">
                      {defaults()!.promotions.map((text) => (
                        <Button small label={text} press={() => submit(text)} />
                      ))}
                    </View>
                  </View>
                )}
              </View>
            </Scroll>
          ) : (
            <>
              {!composing() && <Navigation step={step} />}
              {rows().length ? (
                <List
                  scrollbar={scrollTheme()}
                  class="flex-1"
                  each={rows()}
                  ref={(v) => (list = v)}
                  estimatedItemSize={42}
                >
                  {(row, i) => (
                    <View class="px-[7px]">
                      {!!row().group && (
                        <View class="h-[33px] pt-2.5 px-2.5">
                          <Label text={row().group} size={11} color={c().secondary} />
                        </View>
                      )}
                      <View
                        testID={'suggestion-' + i()}
                        role="button"
                        accessibilityState={{ selected: active() === i() }}
                        class="h-9 px-2.5 justify-center cursor-pointer rounded-md"
                        style={{ backgroundColor: active() === i() ? c().selected : 'transparent' }}
                        onMouseEnter={() => active.set(i())}
                        onPress={() => submit(row().text)}
                      >
                        <Label text={row().text} match={term()} />
                      </View>
                    </View>
                  )}
                </List>
              ) : hints.loading() ? (
                <View testID="search-loading" class="flex-1 p-[15px] gap-3">
                  <Label text="正在查找建议…" color={c().secondary} />
                  {[0, 1, 2].map(() => (
                    <Skeleton style={{ height: 24, borderRadius: 4, backgroundColor: c().muted }} />
                  ))}
                </View>
              ) : (
                <View class="flex-1 justify-center items-center">
                  {hints.error() ? (
                    <Button label="建议加载失败，点击重试" press={() => hints.refetch()} />
                  ) : (
                    <Label text="暂无相关建议" color={c().secondary} />
                  )}
                </View>
              )}
              <View
                role="button"
                testID="search-submit"
                class="h-[37px] px-[15px] flex-row gap-3 cursor-pointer items-center"
                style={{ borderTopWidth: 0.5, borderColor: c().subtleBorder }}
                onPress={() => submit(term())}
              >
                <Label fill text={'搜索“' + term() + '”'} size={12} color={c().accent} />
                <Label text="↑↓ 选择 · Enter 确认" size={11} color={c().secondary} />
              </View>
            </>
          )}
        </Overlay>
      )}
    </View>
  )
}
