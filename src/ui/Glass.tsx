import { ShaderEffect, View, shadersAvailable } from 'nsh'
import { liquid, palette } from './theme'
// Sample only the local backdrop. No pixel data leaves the compositor.
const lens = `
struct Uniforms { tint:vec4f }
fn shade(uv:vec2f)->vec4f{
 let halfBox=nsh.size*.5;
 let p=(uv-vec2f(.5))*nsh.size;
 let r=min(12.,min(halfBox.x,halfBox.y));
 let q=abs(p)-halfBox+vec2f(r);
 let d=length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.)-r;
 let normal=normalize(max(q,vec2f(.001)))*sign(p);
 let band=exp(min(0.,d*.20));
 let sampleAt=uv-normal*band*8./max(nsh.size,vec2f(1.));
 let diffuse=sample_backdrop(sampleAt);
 let light=pow(band,6.)*(.12+.26*max(-normal.y,0.));
 return vec4f(mix(mix(uniforms.tint.rgb,diffuse.rgb,clamp(diffuse.a*.84,0.,1.)),vec3f(1.),.07+light),.55*(1.-smoothstep(-1.,.0,d)));
}`
export function Glass() {
  return (
    <>
      {liquid() && shadersAvailable() && (
        <ShaderEffect
          source={lens}
          uniforms={{ tint: palette().panel }}
          paused
          class="absolute inset-0"
          style={{ pointerEvents: 'none' }}
          maxSampleOffset={8}
        >
          <View class="absolute inset-0" style={{ backgroundColor: '#ffffff01' }} />
        </ShaderEffect>
      )}
    </>
  )
}
