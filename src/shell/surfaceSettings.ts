import { signal, platform } from 'nsh'
import { save, type SettingsReader } from '../state'

export const menuDefaults = {
  enabled: false,
  displayMode: 0,
  secondaryContent: 2,
  maxWidth: 280,
  family: '',
  fontSize: 13,
  fontWeight: 500,
  colorMode: 0,
  secondaryColorMode: 0,
  primaryColor: '#ffffff',
  secondaryColor: '#cde8ff',
  opacity: 100,
  wordByWord: true,
  scrolling: false,
  idleBehavior: 1,
  pauseBehavior: 0,
}
export type MenuStyle = typeof menuDefaults
type ScreenPrefs = { enabled: boolean; fps: number }
export const wallDefaults = {
  enabled: false,
  follow: 1,
  hidePaused: 0,
  opaque: 0,
  palette: 0,
  dim: 0,
  dust: 0,
  displays: {} as Record<string, ScreenPrefs>,
}
export const menuStyle = signal(menuDefaults),
  wallStyle = signal(wallDefaults)
const num = (v: number | undefined, fallback: number, max: number, min = 0) =>
  v !== undefined && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback
const color = (s: string | undefined, d: string) => (s && /^#[\da-f]{6}$/i.test(s) ? s : d)
export function validateMenu(raw: Partial<MenuStyle>) {
  return {
    enabled: raw.enabled === true,
    displayMode: num(raw.displayMode, 0, 3),
    secondaryContent: num(raw.secondaryContent, 2, 2),
    maxWidth: num(raw.maxWidth, 280, 800, 128),
    family: typeof raw.family === 'string' ? raw.family.slice(0, 256) : '',
    fontSize: num(raw.fontSize, 13, 22, 10),
    fontWeight: 100 * num((raw.fontWeight ?? 500) / 100, 5, 7, 4),
    colorMode: num(raw.colorMode, 0, 2),
    secondaryColorMode: num(raw.secondaryColorMode, 0, 2),
    primaryColor: color(raw.primaryColor, menuDefaults.primaryColor),
    secondaryColor: color(raw.secondaryColor, menuDefaults.secondaryColor),
    opacity: num(raw.opacity, 100, 100, 20),
    wordByWord: raw.wordByWord !== false,
    scrolling: raw.scrolling === true,
    idleBehavior: num(raw.idleBehavior, 1, 2),
    pauseBehavior: num(raw.pauseBehavior, 0, 2),
  }
}
export function validateWall(raw: Partial<typeof wallDefaults>) {
  const displays: Record<string, ScreenPrefs> = {}
  for (const [id, v] of Object.entries(raw.displays ?? {})) {
    if (!v || !/^[-a-z0-9_]{1,128}$/i.test(id) || id === '__proto__') continue
    displays[id] = { enabled: v.enabled !== false, fps: num(v.fps, 60, 120) }
  }
  return {
    enabled: raw.enabled === true,
    follow: num(raw.follow, 1, 1),
    hidePaused: num(raw.hidePaused, 0, 1),
    opaque: num(raw.opaque, 0, 1),
    palette: num(raw.palette, 0, 3),
    dim: num(raw.dim, 0, 90),
    dust: num(raw.dust, 0, 100),
    displays,
  }
}
export function rates(refresh?: number | null) {
  const hz = refresh && refresh > 0 ? Math.round(refresh) : 0
  const choices = [15, 24, 30, 60, 90, 120].filter((n) => !hz || n <= hz)
  if (!choices.length) choices.push(hz)
  return [...choices, 0]
}
export function effectiveFps(fps: number, refresh?: number | null) {
  if (fps === 0) return 0
  const list = rates(refresh)
  return list.filter((n) => n > 0 && n <= fps).pop() ?? list[0]
}
export async function restoreSurfaces(read: SettingsReader) {
  const [menu, wall, task] = await Promise.all([
    read('menu-lyrics', menuDefaults),
    read('wall-lyrics', wallDefaults),
    read('taskbar-lyrics', taskDefaults),
  ])
  taskStyle.set(validateTask(task))
  menuStyle.set(validateMenu(menu))
  wallStyle.set(validateWall(wall))
}
export function changeMenu(p: Partial<MenuStyle>) {
  menuStyle.set(validateMenu({ ...menuStyle(), ...p }))
  save('menu-lyrics', menuStyle())
}
export function changeWall(p: Partial<typeof wallDefaults>) {
  wallStyle.set(validateWall({ ...wallStyle(), ...p }))
  save('wall-lyrics', wallStyle())
}
export function changeScreen(id: string, p: Partial<ScreenPrefs>) {
  const list = wallStyle().displays
  changeWall({ displays: { ...list, [id]: { ...(list[id] ?? { enabled: true, fps: 60 }), ...p } } })
}

export const taskDefaults = {
  enabled:false, position:1, playingDisplay:2, pausedDisplay:2,
  maxWidth:400, infoOffset:6, family:'', fontSize:14, singleLine:false,
  showTranslation:true, wordByWord:true, dragOffsetX:0,
  played:'', unplayed:'', subtitle:'',
}
export type TaskStyle=typeof taskDefaults
export const taskStyle=signal(taskDefaults)
export const taskDark=signal(true)
export const singleEffective=(p:TaskStyle)=>p.singleLine&&p.playingDisplay!==0
export const taskSize=(p:TaskStyle)=>Math.min(singleEffective(p)?48:22,p.fontSize)
const taskColor=(c:string|undefined)=>c==='cover'?c:color(c,'')
export function validateTask(p:Partial<TaskStyle>){
 return {
 enabled:p.enabled===true,position:num(p.position,1,5),
 playingDisplay:num(p.playingDisplay,2,2), pausedDisplay:num(p.pausedDisplay,2,3),
 maxWidth:num(p.maxWidth,400,800,160),infoOffset:num(p.infoOffset,6,6),
 family:typeof p.family==='string'?p.family.slice(0,256):'',
 fontSize:num(p.fontSize,14,48,11),singleLine:p.singleLine===true,
 showTranslation:p.showTranslation!==false,wordByWord:p.wordByWord!==false,
 dragOffsetX:num(p.dragOffsetX,0,2147483647),
 played:taskColor(p.played),unplayed:taskColor(p.unplayed),subtitle:taskColor(p.subtitle)
 }
}
export function changeTask(p:Partial<TaskStyle>){
 taskStyle.set(validateTask({...taskStyle(),...p}))
 save('taskbar-lyrics',taskStyle())
}
export const wallBackend=signal(platform.os==='linux'?0:platform.os==='macos'||platform.os==='windows'?1:-1)
export const wallAvailable=()=>wallBackend()>0
