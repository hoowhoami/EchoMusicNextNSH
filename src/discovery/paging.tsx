import { cleanup, linkedSignal, View } from 'nsh'
import { Spinner } from '../ui/Spinner'
import { Button, Label } from '../ui/controls'
import { palette as c } from '../ui/theme'

// The first result belongs to the route's resource. Further requests append to
// this exact instance, so switching tabs, refreshing or leaving retires them.
export function continuation<T extends { more?: boolean }>(
  initial: () => T | undefined,
  fetch: (page: number, previous: T) => Promise<T>,
  append: (old: T, page: T) => T,
) {
  const result = linkedSignal(initial)
  const run = linkedSignal(() => ({ first: initial(), page: 1, busy: false, error: '', all: false }))
  let disposed = false
  cleanup(() => {
    disposed = true
  })
  async function load(done?: () => void) {
    let state = run()
    if (disposed || state.busy) return
    if (!result()?.more) return done?.()
    state = { ...state, busy: true, error: '', all: !!done }
    run.set(state)
    try {
      do {
        const next = await fetch(state.page + 1, result()!)
        if (disposed || run() !== state) return
        const merged = append(result()!, next)
        result.set(merged)
        state = { ...state, page: state.page + 1 }
        run.set(state)
      } while (done && result()?.more)
    } catch (e) {
      if (!disposed && run() === state)
        run.set({
          ...state,
          busy: false,
          all: false,
          error: e instanceof Error ? e.message : String(e) || '加载失败',
        })
      return
    }
    if (disposed || run() !== state) return
    run.set({ ...state, busy: false, all: false })
    done?.()
  }
  return {
    result,
    run,
    load,
    cancel: () => run.set({ ...run(), busy: false, all: false }),
    scroll: (event: { offset: { y: number }; size: { height: number }; contentSize: { height: number } }) => {
      if (
        event.offset.y > 0 &&
        event.offset.y + event.size.height >= event.contentSize.height - 180 &&
        result()?.more &&
        !run().busy &&
        !run().error
      )
        void load()
    },
  }
}
export type Paging = ReturnType<typeof continuation>
export function More(p: { pages: Paging; count: number; total?: number | null }) {
  const state = p.pages.run
  return (
    <View class="h-11 flex-row items-center justify-center gap-3 px-6">
      {state().busy && <Spinner id="more-spinner" diameter={18} tint={c().accent} />}
      <Label
        size={12}
        color={c().secondary}
        text={state().error || '已加载 ' + p.count + (p.total ? ' / ' + p.total : '')}
      />
      {state().all ? (
        <Button small label="取消加载" press={p.pages.cancel} />
      ) : (
        <Button
          id="load-more"
          small
          disabled={state().busy}
          label={state().busy ? '正在加载…' : state().error ? '重试' : '加载更多'}
          press={() => void p.pages.load()}
        />
      )}
    </View>
  )
}
