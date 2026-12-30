import type { Line } from '../model'
import { singleEffective, taskSize, type TaskStyle } from './surfaceSettings'

const limit=(v:number,min:number,max:number)=>Math.max(min,Math.min(v,max))
type Gap=[number,number]
export type Seat={x:number;width:number;height:number;right:boolean;center:boolean;scale:number;bar:number}
// UI Automation reports physical client coordinates. Grow all occupied
// intervals (including the hull of Start and the task buttons) before merging.
export function freeAreas(bar:number, occupied:number[]){
 const gaps:[Gap,Gap]=[[0,0],[0,0]]
 if(occupied.length<2||occupied[0]>=occupied[1])return gaps
 const blocks:Gap[]=[]
 for(let i=0;i+1<occupied.length;i+=2){
  if(occupied[i+1]>occupied[i])blocks.push([limit(occupied[i]-6,0,bar),limit(occupied[i+1]+6,0,bar)])
 }
 blocks.sort((a,b)=>a[0]-b[0])
 let end=0
 for(const [x,r] of [...blocks,[bar,bar]]){
  const side=x<=occupied[0]?0:end>=occupied[1]?1:-1
  if(side!==-1&&x-end>gaps[side][1])gaps[side]=[end,x-end]
  end=Math.max(r,end)
 }
 return gaps
}
export function taskSeat(layout:number[],style:TaskStyle):Seat|null{
 const [pixels,h,dpi,,...occupied]=layout
 const scale=dpi/96,bar=pixels/scale,height=h/scale
 if(!(scale>0&&bar>=176&&height>=28&&height<=100))return null
 const pos=style.position, center=pos===5
 const seat=(x:number,width:number,right:boolean)=>({x,width,height,right,center,bar,scale})
 if(pos>=2&&pos<=4){
  const width=Math.min(style.maxWidth,bar-16)
  return seat(pos===4?limit(style.dragOffsetX/scale,0,bar-width):pos===3?bar-width-8:8,width,pos===3)
 }
 const gaps=freeAreas(pixels,occupied)
 const first=center?Number(gaps[1][1]>gaps[0][1]):pos
 for(const side of [first,1-first]){
  const [left,w]=gaps[side], width=Math.min(style.maxWidth,w/scale-16)
  if(width>=160)return seat(left/scale+(center?(w/scale-width)/2:side?w/scale-width-8:8),width,!center&&!!side)
 }
 return null
}
export function taskClip(s:Seat,content:number){
 const width=Math.round(s.width*s.scale),length=limit(Math.round(content*s.scale),0,width)
 return [Math.round(s.x*s.scale),width,Math.round(s.height*s.scale),s.center?Math.floor((width-length)/2):s.right?width-length:0,length] as const
}
export function taskFont(height:number,p:TaskStyle,lyrics=true){
 const size=taskSize(p)
 const paired=!(lyrics&&singleEffective(p))&&height-8>=26&&size<=Math.max(11,(height-10)/2.3)
 return {paired,size:paired?size:Math.min(size,Math.max(11,(height-8)/1.4))}
}
export function taskInk(p:TaskStyle,dark:boolean,accent:string,cover:string){
 const resolve=(c:string,fallback:string)=>c==='cover'?cover:c||fallback
 return {played:resolve(p.played,accent),unplayed:resolve(p.unplayed,dark?'#ffffff':'#000000'),subtitle:resolve(p.subtitle,dark?'#bcbcbc':'#666666')}
}
export function taskText(p:TaskStyle,track:{title:string;artist:string;key:string}|undefined,playing:boolean,rows:Line[],i:number,roman:boolean,total:number){
 const mode=playing?p.playingDisplay:p.pausedDisplay
 const lyrics=playing||mode===3
 const row=lyrics?rows[i]:undefined,next=row?rows[i+1]:undefined
 const sub=(p.showTranslation&&row?.translation)||(roman&&row?.romanization)
 const preview=!!next?.text&&!sub&&!singleEffective(p)
 const secondary=lyrics&&singleEffective(p)?'':sub||next?.text||track?.artist||''
 return {key:track?.key,index:row?i:-1,lyrics,primary:row?.text||track?.title||'Noxus',secondary,
   preview,subtitle:!!sub||preview,cover:!track||mode!==1,copy:!!track&&mode!==0,
   start:row?.time??0,end:row?(next?.time??total):0, next:next?.time,
   words:p.wordByWord&&row?.words?.some(w=>w.duration>0)?row.words:[]}
}
export function scrollDistance(overflow:number,time:number,start:number,end:number){
 const duration=end-start
 return overflow>0&&duration>0?overflow*limit((time-start)/(duration-Math.min(2,duration*.25)),0,1):0
}
export function sungWidth(words:NonNullable<Line['words']>,prefix:number[],time:number,scale:number){
 let width=0
 for(let i=0;i<words.length;i++){
  const w=words[i]
  if(time<w.time+w.duration){
   if(w.duration>0)width+=(prefix[i]-width)*limit((time-w.time)/w.duration,0,1)
   break
  }
  width=prefix[i]
 }
 return Math.round(width*scale)/scale
}
