import { move } from '../layout'
import { reorder } from '../ui/reorder'
import { Window } from 'nsh/desktop'
import { Mini } from './PlayerBar'
import { pick } from '../music'
import { signal, View, type ViewRef } from 'nsh'
import { TitleBar as Caption } from 'nsh/base'
import { Button, Field, IconButton, Panel } from '../ui/controls'
import { metrics as m, palette as c } from '../ui/theme'
import { toolbar, save, previous, forward, go, refresh, travel, toggle, popup, close } from '../state'
function toolbarItems(order: string[]) {
  const drag = reorder(
    order.length,
    38,
    (from, to) => {
      const next = move(order, from, to)
      toolbar.set(next)
      save('toolbar', next)
    },
    undefined,
    'x',
  )
  return order.map((key, i) => {
    const row = drag.rows[i],
      tasks = key === 'tasks'
    return (
      <View
        testID={'action-' + key}
        pan={{ x: row.offset }}
        panActivation={{ activeOffsetX: 5 }}
        onPanStart={(e) => drag.begin(i, e)}
        onPanEnd={(e) => drag.end(i, e)}
        style={{
          transform: [{ translateX: row.offset }, { scale: row.scale }],
          zIndex: drag.from() === i ? 2 : 0,
        }}
      >
        <IconButton
          feedback="title"
          icon={tasks ? 'clipboard-list' : 'microphone'}
          label={tasks ? '任务中心' : '听歌识曲'}
          disabled={!tasks}
          color={drag.from() === i ? c().accent : undefined}
          press={() => go('tasks')}
        />
      </View>
    )
  })
}
export function TitleBar() {
  const keyword = signal('')
  let menu!: ViewRef
  return (
    <Caption style={{ height: m.title }}>
      <View class="flex-1 flex-row items-center gap-1 pl-4 pr-3">
        <IconButton
          feedback="title"
          icon="chevron-left"
          label="后退"
          glyph={22}
          disabled={!previous()}
          press={() => travel(-1)}
        />
        <IconButton
          feedback="title"
          icon="chevron-right"
          label="前进"
          glyph={22}
          disabled={!forward()}
          press={() => travel(1)}
        />
        <IconButton feedback="title" icon="refresh" label="刷新" press={refresh} />
        <View class="w-55 mx-2">
          <Field
            search
            id="search"
            placeholder="搜索音乐、歌手、专辑"
            value={keyword()}
            change={keyword.set}
            submit={(v) => {
              if (v.trim()) go({ key: 'search', title: v.trim() })
            }}
          />
        </View>
        {toolbarItems(toolbar())}
        <View desktop={{ windowDrag: true }} class="flex-1" style={{ height: m.title }} />
        <IconButton
          feedback="title"
          icon="dots"
          label="更多"
          id="more"
          anchor={(v) => (menu = v)}
          press={() => toggle('more')}
        />
        {popup() === 'more' && (
          <Panel title="更多" anchor={menu} width={200} close={close}>
            <Button
              label="添加本地音乐"
              icon="folder-open"
              press={() => {
                close()
                pick()
              }}
            />
            <Button label="设置" icon="settings" press={() => go('settings')} />
            <Button label="主题中心" icon="shirt" press={() => go('themes')} />
            <Button label="排行榜" icon="trophy" press={() => go('ranking')} />
            <Button label="新歌速递" icon="vinyl" press={() => go('new')} />
          </Panel>
        )}
        <View class="w-[1px] h-4.5 mx-1" style={{ backgroundColor: c().border }} />
        <IconButton
          feedback="title"
          icon="picture-in-picture"
          label="Mini 模式"
          press={() =>
            Window.open(Mini, {
              id: 'mini',
              title: 'Mini',
              titleBar: { style: 'hidden' },
              level: 'floating',
              defaultSize: { width: 414, height: 110 },
              minSize: { width: 360, height: 104 },
            })
          }
        />
      </View>
    </Caption>
  )
}
