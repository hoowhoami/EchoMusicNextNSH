import { List, View, signal, windowSize, computed, type ListRef } from 'nsh'
import { account, type Profile } from '../music'
import { artistBlockRevision } from '../state'
import { Icon, IconButton, Label } from '../ui/controls'
import { Tabs } from '../ui/Surface'
import { Spinner } from '../ui/Spinner'
import { scrollTheme } from '../ui/Page'
import { Soft } from '../shell/ShellPopup'
import { floatingPalette as c } from '../ui/theme'
import { api, requestState, localDate } from './model'
import { panelNotice, Footer, Host, Failure, Note } from './Surface'

type Blocked = { key?: string; name?: string; mix_song_id?: string; created_at?: string }
type Page = { items: Blocked[]; total?: number; page?: number; page_size?: number }
type Bucket = { items: Blocked[]; total?: number; page: number; size: number; more: boolean }
const cache = new WeakMap<Profile, { category: number; pages: Bucket[]; version: number }>()
const empty = (): Bucket => ({ items: [], page: 0, size: 30, more: false })

export function blockedDate(value?: string) {
  const s = String(value ?? '').trim()
  if (!s) return ''
  const numeric = /^\d+$/.test(s)
  if (numeric && !Number(s)) return ''
  const date = new Date(numeric ? Number(s) * (s.length <= 10 ? 1000 : 1) : s)
  if (!Number.isFinite(date.getTime())) return ''
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : localDate(date)
}

export function Blacklist() {
  const user = account()!,
    notice = panelNotice()
  const session = cache.get(user) ?? {
    category: 0,
    pages: [empty(), empty()],
    version: artistBlockRevision(),
  }
  if (session.version !== artistBlockRevision()) {
    session.pages[1] = empty()
    session.version = artistBlockRevision()
  }
  cache.set(user, session)
  const tab = signal(session.category),
    pages = signal(session.pages)
  const bucket = computed(() => pages()[tab()])
  const requests = [requestState(), requestState()],
    requested = [1, 1],
    write = requestState()
  const state = () => requests[tab()]
  const selected = signal<Blocked | null>(null)
  const label = (index: number) => (index ? 'singer' : 'song')
  const title = () => (tab() ? '已屏蔽的歌手' : '不感兴趣的歌曲')
  const blockedName = (v?: Blocked | null) => v?.name?.trim() || (tab() ? '未命名歌手' : '未命名歌曲')
  const busy = () => state().busy() || write.busy()
  let list: ListRef | undefined
  function publish(index: number, data: Bucket) {
    session.pages = pages().map((b, i) => (index === i ? data : b))
    pages.set(session.pages)
  }
  function read(next = 1, index = tab()) {
    const request = requests[index]
    if (request.busy() || write.busy()) return
    const previous = pages()[index]
    requested[index] = next
    void request.run(
      () => api<Page>('blacklist', { label: label(index), page: next, page_size: previous.size }),
      (v) => {
        const page = v.page && v.page > 0 ? v.page : next
        const size = v.page_size && v.page_size > 0 ? v.page_size : previous.size
        const total = v.total != null && v.total >= 0 ? v.total : undefined
        const more = v.items.length > 0 && (total != null ? page * size < total : v.items.length >= size)
        publish(index, {
          page,
          size,
          total,
          more,
          items: next === 1 ? v.items : [...previous.items, ...v.items],
        })
        if (index === tab() && page === 1) list?.scrollTo({ y: 0, animated: false })
      },
    )
  }
  // Reopening refreshes the active category, switching tabs keeps their own page and count.
  read()
  function change(i: number) {
    if (write.busy() || i === tab()) return
    session.category = i
    tab.set(i)
    list?.scrollTo({ y: 0, animated: false })
    if (!pages()[i].page) read(1, i)
  }
  const retry = () => read(requested[tab()])
  function undo() {
    const item = selected(),
      index = tab(),
      current = bucket()
    if (busy() || !item?.key) return
    if (!current.items.includes(item)) return selected.set(null)
    void write.run(
      () =>
        api<{ updated: boolean }>('changeBlacklist', {
          label: label(index),
          key: item.key,
          name: item.name ?? '',
          mix_song_id: item.mix_song_id,
          remove: true,
        }),
      (ack) => {
        if (!ack.updated) return write.error.set('操作失败，请重试')
        selected.set(null)
        publish(index, {
          ...current,
          items: current.items.filter((row) => row.key !== item.key),
          total: current.total == null ? undefined : Math.max(0, current.total - 1),
        })
        if (index === 1) {
          artistBlockRevision.update((n) => n + 1)
          session.version = artistBlockRevision()
        }
        notice.show(
          index ? '已取消屏蔽“' + blockedName(item) + '”' : '已撤销对“' + blockedName(item) + '”的不感兴趣',
        )
        if (current.more) read(1, index)
      },
    )
  }
  const listHeight = () =>
    Math.max(
      60,
      Math.min(310, windowSize().height - 340) - (state().error() && bucket().items.length ? 40 : 0),
    )
  const symbol = () => (tab() ? 'eye-off' : 'heart-off')
  return (
    <>
      <View class="mr-6 gap-3">
        <Note text="管理个性化推荐中不想看到的歌曲和歌手。" />
        <Tabs
          id="contentBlacklistCategories"
          labels={['不感兴趣', '已屏蔽歌手']}
          counts={pages().map((b) => b.total)}
          selected={tab()}
          choose={change}
          disabled={write.busy()}
        />
        <View class="flex-row items-center gap-2">
          <View class="flex-1 gap-1">
            <Label text={title()} weight={700} />
            <Note
              size={11}
              text={
                tab()
                  ? '屏蔽后，该歌手的内容将不再出现在个性化推荐中。'
                  : '这些歌曲及相似内容将减少出现在个性化推荐中。'
              }
            />
          </View>
          <IconButton
            id="contentBlacklistRefresh"
            label={'刷新' + title()}
            size={32}
            glyph={14}
            icon="refresh"
            loading={state().busy()}
            disabled={busy()}
            press={() => read()}
          />
        </View>
        {!!bucket().items.length && !!state().error() && requested[tab()] === 1 && (
          <Failure text={state().error()} retry={retry} />
        )}
      </View>
      {bucket().items.length ? (
        <List
          each={bucket().items}
          testID="contentBlacklistList"
          ref={(v) => (list = v)}
          estimatedItemSize={56}
          scrollbar={scrollTheme()}
          style={{ height: listHeight() }}
          contentStyle={{ paddingRight: 24 }}
          onScroll={(e) => {
            if (
              bucket().more &&
              !busy() &&
              !state().error() &&
              !selected() &&
              e.offset.y + e.size.height >= e.contentSize.height - 100
            )
              read(bucket().page + 1)
          }}
        >
          {(row) => (
            <View
              class="flex-row items-center h-14 px-2 gap-2.5 rounded-md"
              hoverStyle={{ backgroundColor: c().hover }}
            >
              <View
                class="size-9 shrink-0 rounded-md justify-center items-center"
                style={{ backgroundColor: c().muted }}
              >
                <Icon name={symbol()} size={16} color={c().secondary} />
              </View>
              <View class="flex-1 gap-0.5 min-w-0">
                <Label size={12} weight={900} text={blockedName(row())} />
                {!!blockedDate(row().created_at) && (
                  <Note size={10} text={(tab() ? '屏蔽于 ' : '标记于 ') + blockedDate(row().created_at)} />
                )}
              </View>
              <IconButton
                icon="rotate-2"
                size={32}
                glyph={16}
                id={'undo-' + row().key}
                label={(tab() ? '取消屏蔽 ' : '撤销不感兴趣 ') + blockedName(row())}
                disabled={!row().key || busy()}
                loading={write.busy() && row().key === selected()?.key}
                press={() => {
                  write.error.set('')
                  selected.set(row())
                }}
              />
            </View>
          )}
        </List>
      ) : (
        <View class="mr-6 items-center justify-center gap-2 px-6" style={{ height: listHeight() }}>
          {state().busy() ? (
            <>
              <Spinner diameter={22} tint={c().secondary} />
              <Note text="正在加载" />
            </>
          ) : state().error() ? (
            <>
              <Label text={state().error()} lines={2} color="#e45151" size={12} />
              <Soft label="重新加载" press={retry} />
            </>
          ) : (
            <>
              <View
                class="size-11 rounded-full justify-center items-center"
                style={{ backgroundColor: c().muted }}
              >
                <Icon name={symbol()} size={22} />
              </View>
              <Label
                size={12}
                weight={900}
                text={tab() ? '还没有屏蔽任何歌手' : '还没有标记不感兴趣的歌曲'}
              />
              <Note size={10} text="你可以随时在歌曲或歌手页面添加" />
            </>
          )}
        </View>
      )}
      {!!bucket().items.length && !!state().error() && requested[tab()] > 1 && (
        <View class="mr-6">
          <Failure text={state().error()} retry={retry} />
        </View>
      )}
      {notice.render()}
      <Host
        id="contentBlacklistConfirmation"
        visible={!!selected()}
        locked={write.busy()}
        title={tab() ? '取消屏蔽歌手' : '撤销不感兴趣'}
        width={420}
        close={() => selected.set(null)}
        body={() => (
          <>
            <View class="mr-6">
              <Note
                size={14}
                text={
                  tab()
                    ? '确定取消屏蔽“' + blockedName(selected()) + '”吗？该歌手的内容可能会再次出现在推荐中。'
                    : '确定撤销对“' +
                      blockedName(selected()) +
                      '”的不感兴趣吗？这首歌可能会再次出现在推荐中。'
                }
              />
              <Failure text={write.error()} />
            </View>
            <Footer>
              <Soft label="取消" tone="outline" disabled={write.busy()} press={() => selected.set(null)} />
              <Soft
                selected
                id="contentBlacklistConfirmUndo"
                label={tab() ? '取消屏蔽' : '确认撤销'}
                loading={write.busy()}
                disabled={write.busy()}
                press={undo}
              />
            </Footer>
          </>
        )}
      />
    </>
  )
}
