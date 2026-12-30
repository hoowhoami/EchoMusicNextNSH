import {
  type JSX,
  Clipboard,
  Image,
  View,
  signal,
  computed,
  effect,
  untracked,
  cleanup,
  List,
  openUrl,
  reduceMotion,
  type ListRef,
} from 'nsh'
import { openPath } from 'nsh/desktop'
import {
  tasks,
  policy,
  busy,
  problem,
  ready,
  directory,
  registry,
  issues,
  installed,
  activeCount,
  safeMode,
  refreshPlugins,
  configure,
} from './runtime'
import {
  enabled,
  catalog,
  refreshCatalog,
  cancelRefresh,
  initCatalog,
  sourceName,
  loading,
  errors,
  updates,
  caches,
  type Listing,
} from './catalog'
import { dialogs, Dialogs, attempt, type Manager } from './dialogs'
import { Scroller, PageHeading, IconButton, Label, Button, Icon, Field } from '../ui/controls'
import { scrollTheme } from '../ui/ScrollBar'
import { Tabs } from '../ui/Surface'
import { Status } from '../ui/Library'
import { Select } from '../ui/Select'
import { palette as c, metrics } from '../ui/theme'
import { PopupSwitch } from '../shell/PopupControls'
import { go, revision, toast } from '../state'
import { requests } from './open'
import type { Installation } from './policy'

type Row = Listing | Installation
function OnlineActions(p: { item: Listing; manager: Manager; manage: (id: string) => void }) {
  const row = () => p.item
  const old = () => installed(row().id)
  const update = () => !!old() && !!old()?.artifact && !row().reason && row().build > old()!.build
  const manage = () => !!old() && !update()
  return (
    <>
      <IconButton
        size={30}
        icon="share"
        label="分享"
        press={() =>
          attempt(async () => {
            if ((await Clipboard.writeText('noxus://plugin/' + row().id)) === 'failed')
              throw Error('无法复制链接')
            toast('已复制插件链接')
          })
        }
      />
      <IconButton
        size={30}
        icon="github"
        label="仓库"
        press={() =>
          attempt(async () => {
            if (!(await openUrl(row().link)).opened) throw Error('无法打开仓库')
          })
        }
      />
      <View class="flex-1" />
      <Button
        label={manage() ? '管理' : row().reason ? '不兼容' : update() ? '更新' : '安装'}
        id={'market-action-' + row().id}
        small
        primary={!manage() && !row().reason}
        disabled={!manage() && (!!busy() || p.manager.pending() || policy().safe || !!row().reason)}
        press={() => (manage() ? p.manage(row().id) : attempt(() => p.manager.online([row()])))}
      />
    </>
  )
}
function Actions(p: { item: Installation; manager: Manager }) {
  const entry = () => registry.find(p.item.id)
  function enable(value: boolean) {
    if (value && p.item.requires.some((k) => !p.item.grants.includes(k)))
      p.manager.show({ kind: 'grant', title: '插件授权', item: p.item })
    else attempt(() => configure(p.item.id, value))
  }
  return (
    <>
      <IconButton
        size={30}
        icon="settings"
        label="设置"
        id={'plugin-settings-' + p.item.id}
        disabled={!entry()?.active()?.Settings}
        press={() => p.manager.show({ kind: 'settings', title: p.item.name + '设置', item: p.item })}
      />
      <IconButton
        size={30}
        icon="database"
        label="插件数据"
        press={() => p.manager.show({ kind: 'data', title: '插件数据', item: p.item })}
      />
      <IconButton
        size={30}
        icon="info-circle"
        label="插件详情"
        press={() => p.manager.show({ kind: 'detail', title: '插件详情', item: p.item })}
      />
      <IconButton
        size={30}
        icon="trash"
        label="移除"
        disabled={!!busy()}
        press={() => p.manager.show({ kind: 'remove', title: '移除插件', item: p.item })}
      />
      <View class="flex-1" />
      {entry()?.active()?.Page && (
        <Button small label="打开" press={() => go({ key: 'plugin-page', id: p.item.id })} />
      )}
      <PopupSwitch
        id={'enable-' + p.item.id}
        label={'启用 ' + p.item.name}
        checked={p.item.enabled}
        disabled={!!busy() || policy().safe}
        change={enable}
      />
    </>
  )
}
function Card(p: { item: Row; manager: Manager; manage: (id: string) => void; highlight: boolean }) {
  const failed = signal(false)
  const online = () => ('origins' in p.item ? p.item : undefined)
  const item = () => p.item
  const existing = () => installed(item().id)
  const issue = () => issues().get(item().id)
  const available = () => updates().some((i) => i.id === item().id)
  const state = () => {
    const r = online()
    if (r)
      return r.conflict
        ? '来源冲突'
        : r.offline
          ? '来源离线'
          : available()
            ? '有更新'
            : existing()
              ? '已安装'
              : r.reason
                ? '不兼容'
                : ''
    if (policy().safe) return '未加载'
    if (issue())
      return issue() === '待授权' ? '待授权' : issue()!.startsWith('待依赖') ? '待依赖' : '运行异常'
    if (!existing()?.enabled) return '已停用'
    if (existing()?.previous) return '待验证'
    return registry.find(item().id)?.active() ? '运行中' : '待加载'
  }
  return (
    <View class="pr-3.5 pb-3.5">
      <View
        testID={'plugin-card-' + item().id}
        class="gap-2.5"
        style={{
          backgroundColor: c().panel,
          borderRadius: metrics.card,
          borderWidth: 1,
          borderColor: p.highlight ? c().accent : c().muted,
          padding: 16,
          height: 222,
          transitionProperty: 'transform',
          transitionDuration: reduceMotion() ? 0 : 140,
        }}
        hoverStyle={{ transform: [{ translateY: reduceMotion() ? 0 : -1 }] }}
      >
        <View class="flex-row gap-2.5 items-center">
          <View
            class="w-11 h-11 rounded-lg items-center justify-center overflow-hidden"
            style={{ backgroundColor: c().selected }}
          >
            {online()?.icon && !failed() ? (
              <Image src={online()!.icon!} class="w-full h-full" onError={() => failed.set(true)} />
            ) : (
              <Label
                text={item().name.slice(0, 1).toUpperCase()}
                weight={650}
                size={20}
                color={c().accent}
              />
            )}
          </View>
          <View class="flex-1 min-w-0 gap-1">
            <View class="flex-row gap-1 items-center">
              <Label text={item().name} weight={650} size={15} fill />
              {!!state() && (
                <View
                  role="button"
                  accessibilityLabel={state()}
                  onPress={() => p.manager.details(item().name, issue() || online()?.reason || state())}
                >
                  <Label size={11} text={state()} color={c().accent} />
                </View>
              )}
            </View>
            <View class="flex-row gap-2 items-center">
              <View
                role="button"
                focusable
                accessibilityLabel={'查看 v' + item().version + ' 更新日志'}
                onPress={() => p.manager.log(item(), !!online() && available())}
              >
                <Label text={'v' + item().version} color={c().accent} size={12} />
              </View>
              <Label text={item().author || item().id} fill color={c().secondary} size={12} />
            </View>
          </View>
        </View>
        <View class="flex-1 gap-1">
          <Label text={item().description || online()?.reason || '暂无描述'} lines={2} lineHeight={18} />
          {!!item().platforms?.length && (
            <Label size={11} text={'平台 · ' + item().platforms!.join('、')} color={c().secondary} />
          )}
        </View>
        <View class="flex-row gap-2 items-center">
          <Label
            text={
              '来源 · ' + (online()?.origins.map(sourceName).join('、') || sourceName(item().source))
            }
            fill
            color={c().secondary}
            size={12}
          />
          <Label
            text={
              '热度 ' +
              (online()?.heat === undefined
                ? '☆☆☆☆☆'
                : '★'.repeat(Math.floor(online()!.heat!)) + ' ' + online()!.heat)
            }
            size={12}
            color={c().secondary}
          />
        </View>
        <View class="flex-row items-center gap-1">
          {online() ? (
            <OnlineActions item={online()!} manager={p.manager} manage={p.manage} />
          ) : (
            <Actions item={item() as Installation} manager={p.manager} />
          )}
        </View>
      </View>
    </View>
  )
}
export function PluginManagement() {
  const m = dialogs()
  const width = signal(900),
    market = signal(false),
    query = signal(''),
    filter = signal(''),
    highlight = signal(''),
    drag = signal(false)
  let list: ListRef | undefined, timer: number | undefined
  const compact = () => width() <= 720
  const columns = computed(() => Math.max(1, Math.floor((width() - 48 + 14) / 314)))
  const rows = computed<Row[]>(() => {
    if (!market()) return policy().items
    const q = query().trim().toLowerCase()
    return catalog().filter(
      (i) =>
        (!filter() || i.origins.includes(filter())) &&
        [i.id, i.name, i.author, i.description, ...i.tags].join(' ').toLowerCase().includes(q),
    )
  })
  const locked = () => busy() !== '' || !ready() || m.pending()
  function refresh() {
    if (market()) {
      if (loading()) cancelRefresh()
      else attempt(refreshCatalog)
    } else
      attempt(async () => {
        await refreshPlugins()
        if (!policy().safe) await m.files(false)
        else toast('已刷新插件列表')
      })
  }
  function manage(id: string) {
    choose(0)
    highlight.set(id)
    clearTimeout(timer)
    timer = setTimeout(() => highlight.set(''), 2000)
    requestAnimationFrame(() =>
      list?.scrollToIndex({
        index: Math.max(
          0,
          rows().findIndex((i) => i.id === id),
        ),
        viewPosition: 0.5,
        animated: !reduceMotion(),
      }),
    )
  }
  let initial = revision()
  effect(() => {
    const next = revision()
    if (initial !== next) {
      initial = next
      untracked(refresh)
    }
  })
  function choose(i: number) {
    if (market() === (i === 1)) return
    market.set(i === 1)
    if (i === 1) attempt(refreshCatalog)
    else cancelRefresh()
  }
  effect(() => {
    if (filter() && !enabled().some((s) => s.url === filter())) filter.set('')
  })
  cleanup(() => {
    cancelRefresh()
    clearTimeout(timer)
  })
  effect(() => {
    const incoming = requests()[0]
    if (!incoming || locked() || m.sheet()) return
    let live = true
    queueMicrotask(() => {
      if (!live || requests()[0] !== incoming) return
      requests.update((list) => list.slice(1))
      if ('files' in incoming) {
        if (policy().safe) m.details('安装插件', '请先关闭安全模式')
        else attempt(() => m.files(incoming.files))
      } else if (installed(incoming.id)) manage(incoming.id)
      else {
        query.set(incoming.id)
        filter.set('')
        choose(1)
      }
    })
    return () => {
      live = false
    }
  })
  attempt(initCatalog)
  const fetched = computed(() => Math.max(0, ...enabled().map((s) => caches()[s.url]?.time ?? 0)))
  const summary = () =>
    market()
      ? catalog().length +
        ' 个可浏览 · ' +
        enabled().length +
        ' 个源' +
        (fetched() ? ' · ' + new Date(fetched()).toLocaleString() : '')
      : activeCount() + '/' + policy().items.length + ' 个已启用'
  const details = () =>
    Object.entries(errors())
      .map(([url, e]) => sourceName(url) + ' · ' + e)
      .join('\n')
  const empty = () => (query() || filter() ? '未找到匹配插件' : '暂无在线插件')
  return (
    <View
      testID="plugin-management"
      class="flex-1 min-h-0"
      onLayout={(e) => width.set(e.bounds.size.width)}
      onFileDragEnter={() => drag.set(true)}
      onFileDragLeave={() => drag.set(false)}
      onFileDrop={(e) => {
        drag.set(false)
        if (!locked() && !policy().safe) attempt(() => m.files(e.uris))
      }}
    >
      <View class="px-6 py-4 gap-4" style={{ borderBottomWidth: 1, borderColor: c().border }}>
        <View class="flex-row gap-3 items-center">
          <View
            class="w-8 h-8 rounded-md items-center justify-center"
            style={{ backgroundColor: c().accent }}
          >
            <Icon name="puzzle" color={c().panel} size={20} />
          </View>
          <View class="flex-1 min-w-0">
            <Label text="插件管理" size={18} lineHeight={27} weight={650} />
            <Label text={directory() || '正在读取…'} lineHeight={18} color={c().secondary} size={12} />
          </View>
          <View class="flex-row" style={{ gap: compact() ? 0 : 8 }}>
            <IconButton
              icon="search"
              label="界面扩展检查器"
              press={() => m.show({ kind: 'inspect', title: '界面扩展检查器' })}
            />
            <IconButton
              id="plugin-install"
              icon="plus"
              label="安装插件"
              disabled={locked() || policy().safe}
              press={() => attempt(() => m.files(true))}
            />
            <IconButton
              icon="database"
              label="保留数据"
              press={() => m.show({ kind: 'retained', title: '保留数据' })}
            />
            <IconButton
              icon="lock-open"
              label="插件授权"
              press={() => m.show({ kind: 'permissions', title: '插件授权' })}
            />
            <IconButton
              icon="folder-open"
              label="打开插件目录"
              disabled={!directory()}
              press={() => attempt(() => openPath(directory()))}
            />
            <IconButton
              icon={loading() ? 'x' : 'refresh'}
              label={loading() ? '取消刷新' : '刷新插件列表'}
              disabled={!!busy()}
              press={refresh}
            />
          </View>
        </View>
        <View class="flex-row items-center gap-3">
          <View class="flex-1" style={{ maxWidth: 280 }}>
            <Tabs
              id="plugin-tab"
              labels={['已安装', '在线插件']}
              selected={market() ? 1 : 0}
              choose={choose}
            />
          </View>
          <View class="flex-1" style={{ display: compact() ? 'none' : 'flex' }} />
          <View
            class="flex-row gap-2 items-center rounded-lg px-3 py-1.5"
            style={{ backgroundColor: c().muted }}
          >
            <Icon name="shield" size={14} color={c().accent} />
            <Label text="安全模式" size={12} />
            <PopupSwitch
              id="plugin-safe"
              label="安全模式"
              disabled={locked()}
              checked={ready() && policy().safe}
              change={(v) => attempt(() => safeMode(v))}
            />
          </View>
        </View>
      </View>
      {market() && (
        <View class="mx-6 mt-3 gap-2" classList={{ 'flex-row items-center': !compact() }}>
          <View classList={{ 'flex-1': !compact() }}>
            <Field
              id="plugin-query"
              search
              placeholder="搜索插件、作者或标签"
              value={query()}
              change={query.set}
              submit={query.set}
            />
          </View>
          <View class="flex-row gap-1.5 items-center">
            <Select
              id="plugin-filter"
              title="筛选插件源"
              width={118}
              value={filter()}
              choices={[
                { id: '', label: '全部源' },
                ...enabled().map((s) => ({ id: s.url, label: s.name })),
              ]}
              change={filter.set}
            />
            <IconButton
              icon="settings"
              label="管理插件源"
              press={() => m.show({ kind: 'sources', title: '管理插件源' })}
            />
            <Button
              small
              label={'全部更新' + (updates().length ? ' (' + updates().length + ')' : '')}
              disabled={locked() || policy().safe || !updates().length}
              press={() => attempt(() => m.online(updates()))}
            />
          </View>
        </View>
      )}
      <View class="flex-row mx-6 my-3 gap-2 items-center">
        <Label text={market() ? '在线插件' : '已安装插件'} weight={650} size={15} />
        <Label
          text={
            busy() ||
            problem() ||
            (m.pending() ? m.progress() || '校验中…' : loading() ? '正在刷新插件源…' : summary())
          }
          fill
          color={c().secondary}
          size={12}
        />
        {!!m.progress() && <Button small label="取消下载" press={m.cancel} />}
        {market() && !!details() && (
          <Button small label="刷新失败 · 详情" press={() => m.details('插件源异常', details())} />
        )}
      </View>
      {!rows().length ? (
        <Status
          icon="puzzle"
          busy={loading() || (!ready() && !problem())}
          title={market() ? empty() : '暂无插件'}
        >
          <Label
            size={12}
            lines={2}
            color={c().secondary}
            text={
              market()
                ? loading()
                  ? '正在读取在线插件'
                  : query() || filter()
                    ? '试试其它关键词或切换插件源'
                    : '添加插件源或刷新在线列表后再试'
                : policy().safe
                  ? '安全模式已暂停插件加载'
                  : '安装 .echomod 插件包，或放入上方目录后刷新'
            }
          />
        </Status>
      ) : (
        <List
          class="flex-1 min-h-0"
          ref={(v) => (list = v)}
          testID="plugin-grid"
          each={rows()}
          keyExtractor={(i) => i.id}
          numColumns={columns()}
          estimatedItemSize={236}
          scrollbar={scrollTheme()}
          contentStyle={{ paddingLeft: 24, paddingRight: 10, paddingTop: 2, paddingBottom: 10 }}
        >
          {(row) => (
            <Card item={row()} manager={m} manage={manage} highlight={highlight() === row().id} />
          )}
        </List>
      )}
      {drag() && (
        <View
          class="absolute inset-0 items-center justify-center"
          style={{ pointerEvents: 'none', backgroundColor: c().panel + 'ee' }}
        >
          <Icon name="puzzle" size={34} />
          <Label text={policy().safe ? '安全模式已暂停安装' : '松开以检查插件包'} size={18} />
        </View>
      )}
      <Dialogs manager={m} />
    </View>
  )
}

export function PluginTasks(p: { children?: JSX.Element }) {
  return (
    <Scroller>
      <PageHeading title="任务中心">
        <Button small label="插件管理" press={() => go('plugin-management')} />
        <Button small label="清空记录" press={() => tasks.set([])} />
      </PageHeading>
      <View class="mx-6 gap-3">
        {p.children}
        {!!busy() && <Label id="plugin-task" text={busy()} weight={600} />}
        {tasks().map((t) => (
          <View class="gap-2 rounded-lg p-4" style={{ backgroundColor: c().panel }}>
            <Label text={t.name} weight={600} />
            <Label text={t.result} color={c().secondary} lines={0} />
          </View>
        ))}
      </View>
    </Scroller>
  )
}
