import { Shader, cleanup, signal, reduceMotion, View } from 'nsh'
import { listenSpectrum } from './spectrum'
import { palette } from '../ui/theme'
import type { Spectrum } from './echomod'

const colors = {
  aurora: ['#42f5b3', '#35b7ff', '#a86dff'],
  ember: ['#ffe08a', '#ff8f4a', '#ff4d7d'],
  ice: ['#e9fbff', '#8ee7ff', '#6d8dff'],
  mono: ['#f7fbff', '#b8c4d6', '#6b7280'],
}
const source = `
struct Uniforms {
 a:vec4f, b:vec4f, c:vec4f, params:vec4f, mist:vec4f, bands:array<vec4f,32>, samples:array<vec4f,64>, energy:vec4f
}
fn sample_band(x:f32)->f32{
 let i=u32(clamp(x,0.,uniforms.params.y-1.));
 return uniforms.bands[i/4u][i%4u];
}
fn sample_wave(i:u32)->f32{
 return uniforms.samples[min(i,255u)/4u][min(i,255u)%4u];
}
fn shade(uv:vec2f)->vec4f{
 let style=uniforms.params.x;
 let n=uniforms.params.y;
 let pos=uv.x*n;
 let y=1.-uv.y;
 let local=fract(pos);
 let bar=sample_band(pos);
 let x=uv.x*255.;
 let wave=.5-.25*uniforms.params.z*mix(sample_wave(u32(x)),sample_wave(u32(x)+1u),fract(x));
 let edge=1.5/max(nsh.size.y,1.);
 let rgb=mix(mix(uniforms.a.rgb,uniforms.b.rgb,min(uv.x*2.,1.)),uniforms.c.rgb,max(uv.x*2.-1.,0.));
 let mask=1.-smoothstep(.39,.39+.025,abs(local-.5));
 var alpha=(1.-smoothstep(bar*uniforms.params.z,bar*uniforms.params.z+edge,y))*mask;
 if(style==1.||style==2.){
 let line=1.-smoothstep(edge,edge*2.,abs(y-wave));
 let glow=.32*exp(-abs(y-wave)*24.);
 alpha=max((line+glow)*uniforms.energy.z*select(.9,.38,style==2.),select(0.,alpha,style==2.));
 }
 if(style==3.){
 let phase=nsh.time*uniforms.mist.z;
 var cloud=0.;
 for(var i=-4;i<=4;i++){
 let x=pos+f32(i)*n*.022;
 cloud+=sample_band(x)*exp(-.11*f32(i*i));
 }
 cloud=cloud*.2;
 let d=y-.06*sin(uv.x*13.+phase)-.04*cos(uv.x*21.-phase*.78);
 alpha=uniforms.mist.x*min(1.,cloud*4.)*exp(-pow(abs(d)/(cloud+.07+uniforms.mist.y*.18),2.));
 }
 if(style==4.){
 let z=(uv.x-.5)*nsh.size.x;
 let k=uniforms.mist.w+1.;
 let h=sample_band(abs(z)*n/max(1.,nsh.size.x*.5));
 let v=abs(uv.y-.5)*2.;
 let w=abs(fract(z/k)-.5)*k;
 alpha=(1.-smoothstep(h,h+edge,v))*(1.-smoothstep(uniforms.mist.w*.5,k*.5,w))+.32*exp(-abs(v-h)*5.)*h;
 }
 alpha+=uniforms.energy.x*uniforms.energy.y*exp(-y*2.);
 return vec4f(rgb,clamp(alpha*uniforms.params.w,0.,1.));
}`
export function validSpectrum(v: Spectrum) {
  return (
    v &&
    ['bars', 'wave', 'hybrid', 'mist', 'centered'].includes(v.mode) &&
    ['theme', 'aurora', 'ember', 'ice', 'mono'].includes(v.palette) &&
    [32, 64, 96, 128].includes(v.binCount) &&
    [1024, 2048, 4096, 8192].includes(v.fftSize) &&
    [0, 15, 24, 30].includes(v.fps) &&
    ['log', 'linear', 'mel'].includes(v.scale) &&
    typeof v.showBackdrop === 'boolean' &&
    [
      v.fill,
      v.smoothing,
      v.opacity,
      v.mistIntensity,
      v.mistSoftness,
      v.mistMotion,
      v.centeredBarWidth,
      v.lyricHeight,
    ].every((x) => Number.isFinite(x) && x >= 0 && x <= 150) &&
    v.smoothing <= 95 &&
    v.centeredBarWidth <= 8
  )
}
export function Frequency(p: { config: Spectrum; lyric: boolean }) {
  const opt = p.config,
    bands = signal(Array(128).fill(0) as number[])
  const samples = signal(Array(256).fill(0) as number[]),
    rms = signal(0),
    live = signal(false)
  let last = 0
  const off = listenSpectrum((values, frame) => {
    if (opt.fps && Date.now() - last < 1000 / opt.fps - 3 && values.length) return
    last = Date.now()
    const wave = frame?.waveform
    live.set(!!wave?.length)
    rms.set(frame?.rms ?? 0)
    if (wave?.length)
      samples.set(Array.from({ length: 256 }, (_, i) => wave[Math.floor((i * wave.length) / 256)] ?? 0))
    bands.set(
      Array.from({ length: 128 }, (_, i) =>
        i < opt.binCount
          ? Math.max(0, Math.min(1, values[Math.floor((i * values.length) / opt.binCount)] ?? 0))
          : 0,
      ),
    )
  }, opt)
  cleanup(off)
  const gradient = () =>
    opt.palette === 'theme' ? [palette().accent, palette().accent, palette().accent] : colors[opt.palette]
  return (
    <View
      class="absolute bottom-0 left-0 right-0 overflow-hidden"
      style={{ height: p.lyric ? opt.lyricHeight : '100%', backgroundColor: 'transparent' }}
    >
      <Shader
        class="absolute inset-0"
        paused={opt.mode !== 'mist' || reduceMotion() || !opt.mistMotion}
        source={source}
        uniforms={{
          energy: [rms(), opt.showBackdrop ? 1 : 0, live() ? 1 : 0, 0],
          samples: Array.from({ length: 64 }, (_, i) => samples().slice(i * 4, i * 4 + 4)),
          a: gradient()[0],
          b: gradient()[1],
          c: gradient()[2],
          params: [
            ['bars', 'wave', 'hybrid', 'mist', 'centered'].indexOf(opt.mode),
            opt.binCount,
            opt.fill / 100,
            opt.opacity / 100,
          ],
          mist: [opt.mistIntensity / 100, opt.mistSoftness / 100, opt.mistMotion / 36, opt.centeredBarWidth],
          bands: Array.from({ length: 32 }, (_, i) => bands().slice(i * 4, i * 4 + 4)),
        }}
      />
    </View>
  )
}
