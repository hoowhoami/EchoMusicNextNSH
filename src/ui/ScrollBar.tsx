import { reduceMotion, type ViewRef } from 'nsh'
import { Scrollbar, type ScrollbarTheme } from 'nsh/base'
import { palette as c } from './theme'
// EchoScrollBar anchors the thumb at the trailing edge. Expanding the
// thumb takes space from the left, without changing the content width.
function barMotion() {
  const duration = reduceMotion() ? 0 : 200
  return { idle: 600, enter: duration, exit: duration }
}
const thumb =
  'self-end w-1 hover:w-2 active:w-2 rounded-full opacity-[0.22] hover:opacity-[0.45] active:opacity-[0.45]'
function look() {
  return {
    class: 'absolute inset-y-0 right-0 w-3 px-0.5 py-1.5 items-end',
    thumbClass: thumb + (reduceMotion() ? '' : ' transition-all duration-200'),
    thumbStyle: { backgroundColor: c().text },
  }
}
export function scrollTheme(): ScrollbarTheme {
  return { mode: 'hover', minThumbLength: 30, motion: barMotion(), vertical: look() }
}
export function ScrollBar(p: { target?: ViewRef; id: string; right?: number; bottom?: number }) {
  return (
    <Scrollbar
      testID={p.id}
      scroll={p.target}
      mode="hover"
      minThumbLength={30}
      motion={barMotion()}
      class={look().class}
      style={{ right: p.right ?? 0, paddingBottom: p.bottom ?? 6 }}
      thumbClass={look().thumbClass}
      thumbStyle={look().thumbStyle}
    />
  )
}
