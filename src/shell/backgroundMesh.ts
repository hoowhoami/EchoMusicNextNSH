// BackgroundMesh.cpp seeds the same 6x6 Hermite patch on every reopening.
// Keep geometry independent of window size and of the animation clock.
export function meshPoints(url: string) {
  let seed = 2166136261
  for (let i = 0; i < url.length; i++) seed = Math.imul(seed ^ url.charCodeAt(i), 16777619)
  if (!seed) seed = 1
  function random() {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return ((seed & 0xffffff) / 0xffffff) * 2 - 1
  }
  const step = 0.4
  let points = Array.from({ length: 36 }, (_, i) => {
    const x = i % 6,
      y = Math.floor(i / 6),
      u = x * step - 1,
      v = y * step - 1
    if (!x || !y || x === 5 || y === 5) return [u, v, step, 0, 0, step]
    const dx = random(),
      dy = random(),
      a = random(),
      b = random()
    const du = step * (1 + random() * 0.2),
      dv = step * (1 + random() * 0.2)
    return [
      u + dx * step * 0.45,
      v + dy * step * 0.45,
      Math.cos(a) * du,
      Math.sin(a) * du,
      -Math.sin(b) * dv,
      Math.cos(b) * dv,
    ]
  })
  for (let n = 0; n < 3; n++) {
    points = points.map((p, i) => {
      if (i < 6 || i >= 30 || i % 6 === 0 || i % 6 === 5) return p
      const copy = p.slice()
      for (let axis = 0; axis < 2; axis++) {
        let sum = 0
        for (let y = -1; y <= 1; y++)
          for (let x = -1; x <= 1; x++) sum += points[i + y * 6 + x][axis] * (y ? 1 : 2) * (x ? 1 : 2)
        copy[axis] = p[axis] * 0.75 + sum / 64
      }
      return copy
    })
  }
  return { points: points.map((p) => p.slice(0, 4)), tangents: points.map((p) => [p[4], p[5], 0, 0]) }
}
// Qt deforms a grid of vertices. NSH shades a rectangle, so invert that
// mapping in texture space before the same rotation and mirrored sampling.
export const meshShader = `
struct Uniforms {
 phase: f32, pulse: f32, brightness:f32,
 points: array<vec4f, 36>,
 tangents: array<vec4f, 36>
}
fn basis(t:f32)->vec4f{
 let q=t*t;
 let r=q*t;
 return vec4f(2.*r-3.*q+1.,-2.*r+3.*q,r-2.*q+t,r-q);
}
fn hermite(uv:vec2f)->vec2f{
 let pt=clamp(uv,vec2f(0.),vec2f(1.))*5.;
 let base=min(vec2i(pt),vec2i(4));
 let f=pt-vec2f(base);
 let a=basis(f.x);
 let b=basis(f.y);
 var sum=vec2f(0.);
 for(var j=0;j<2;j++){
  for(var i=0;i<2;i++){
   let k=(base.y+j)*6+base.x+i;
   let pos=uniforms.points[k];
   sum+=pos.xy*a[i]*b[j]+pos.zw*a[i+2]*b[j]+uniforms.tangents[k].xy*a[i]*b[j+2];
  }
 }
 return sum;
}
// The original subdivides each patch 20 times. Solve for the triangle
// containing the pixel, then interpolate its source coordinates.
fn inverseMesh(dest:vec2f)->vec2f{
 var xy=(dest+vec2f(1.))*.5;
 for(var i=0;i<4;i++){
   xy+=(dest-hermite(xy))*.5;
 }
 for(var i=0;i<2;i++){
   let cell=clamp(floor(xy*100.),vec2f(0.),vec2f(99.))*.01;
   let flip=dot(xy-cell,vec2f(1.))>.01;
   let start=select(cell,cell+vec2f(.01),flip);
   let stepSize=select(.01,-.01,flip);
   let a=hermite(start);
   let b=hermite(start+vec2f(stepSize,0.))-a;
   let c=hermite(start+vec2f(0.,stepSize))-a;
   let delta=dest-a;
   let det=b.x*c.y-b.y*c.x;
   if(abs(det)<0.0000001){break;}
   let bary=vec2f(delta.x*c.y-delta.y*c.x,delta.y*b.x-delta.x*b.y)/det;
   xy=start+stepSize*bary;
   if(min(bary.x,bary.y)>=0. && bary.x+bary.y<=1.){break;}
 }
 return xy;
}
fn shade(uv:vec2f)->vec4f{
 let aspect=nsh.size.x/max(1.,nsh.size.y);
 let dest=(uv*2.-vec2f(1.))*vec2f(min(1.,aspect),-1./max(1.,aspect));
 let xy=inverseMesh(dest);
 let coord=vec2f(xy.x,1.-xy.y);
 let pulse=uniforms.pulse;
 let angle=uniforms.phase*.2+2.*pulse;
 let q=mat2x2f(cos(angle),sin(angle),-sin(angle),cos(angle))*(coord-vec2f(.2))*(1.-2.*pulse)+vec2f(.5);
 let tile=vec2f(1.)-abs(fract(q*.5)*2.-vec2f(1.));
 let vignette=1.-smoothstep(.3,.8,distance(coord,vec2f(.5)));
 let art=sample_content(tile);
 return vec4f(art.rgb*(.6+.4*vignette)*(1.-pulse*.5)*uniforms.brightness,art.a);
}
`

// BackgroundArtwork.qml grades once before four separable radius-two box
// filters. Keep the passes static while the outer mesh changes uniforms.
export const preprocess = `
struct Uniforms { axis: vec2f, grade: f32 }
fn shade(uv:vec2f)->vec4f{
  if(uniforms.grade>.5){
    let art=sample_content(uv);
    if(uniforms.grade>1.5){
      let l=dot(art.rgb,vec3f(.2126,.7152,.0722));
      return vec4f(clamp(mix(vec3f(l),art.rgb,1.2),vec3f(0.),vec3f(1.)),art.a);
    }
    let mid=vec3f(128./255.);
    let c=(art.rgb-mid)*.4+mid;
    let gray=dot(c,vec3f(.3,.59,.11));
    let rgb=((3.*c-vec3f(2.*gray)-mid)*1.7+mid)*.75;
    return vec4f(round(clamp(rgb,vec3f(0.),vec3f(1.))*255.)/255.,art.a);
  }
  var sum=vec4f(0.);
  for(var n=-2;n<=2;n++){
    let art=sample_content(clamp(uv+f32(n)*uniforms.axis,vec2f(.5/32.),vec2f(31.5/32.)));
    sum+=vec4f(art.rgb*art.a,art.a);
  }
  return vec4f(sum.rgb/max(.00001,sum.a),sum.a*.2);
}`
export const softShader = `
struct Uniforms { albumAspect:f32 }
fn shade(uv:vec2f)->vec4f{
 let aspect=nsh.size.x/max(1.,nsh.size.y)/uniforms.albumAspect;
 let coord=(uv-vec2f(.5))/1.5*min(vec2f(1.),vec2f(aspect,1./aspect))+vec2f(.5);
 let art=sample_content(coord);
 return vec4f(art.rgb*.5,art.a);
}`

// lyric-fluid.frag. NSH effects expose straight sRGB, so leave the cover
// straight and attenuate alpha only once at compositing time.
export const fullAlbum = `
struct Uniforms { aspect:f32, inset:vec2f }
fn shade(uv:vec2f)->vec4f{
  let retained=vec2f(1.)-2.*uniforms.inset;
  let ratio=nsh.size.x/max(1.,nsh.size.y)*retained.y/(uniforms.aspect*retained.x);
  let coord=(uv-vec2f(.5))*min(vec2f(1.),vec2f(ratio,1./ratio))+vec2f(.5);
  let art=sample_content(uniforms.inset+coord*retained);
  let shadeFactor=1.-.56*smoothstep(.69,1.,uv.y)-.26*(1.-smoothstep(0.,.18,uv.y));
  return vec4f(art.rgb*shadeFactor,art.a*(1.-smoothstep(.08,.60,uv.x*.60)));
}`

// Apply the stationary sub-LSB noise at screen resolution after both scenes
// have been blended. Sampling it on the small mesh texture magnifies noise.
export const finishScene = `
fn grain(p:vec2f)->f32{
  return fract(52.9829189*fract(dot(p,vec2f(.06711056,.00583715))));
}
fn shade(uv:vec2f)->vec4f{
  let pixel=floor(uv*nsh.size*nsh.scale);
  let color=sample_content(uv);
  return vec4f(color.rgb+vec3f((grain(pixel)-grain(pixel+vec2f(17.)))/255.),color.a);
}`

export const portraitShade = `
struct Uniforms { brightness:f32 }
fn shade(uv:vec2f)->vec4f{
  let picture=sample_content(uv);
  let shadeFactor=1.-.48*smoothstep(.4,1.,uv.y);
  return vec4f(picture.rgb*uniforms.brightness*shadeFactor,picture.a);
}`
