// WGSL port of EchoMusicNext Playback/shaders/background-landscape.frag.
// The effect samples the same softened cover as the rotating mesh.
export const landscape = `
struct Uniforms { mode: f32, phase: f32 }
fn hash(p: vec2f) -> f32 {
    var q = fract(p.xyx * vec3f(.1031, .1030, .0973));
    q += vec3f(dot(q, q.yzx + vec3f(33.33)));
    return fract((q.x + q.y) * q.z);
}
fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    var u = fract(p);
    u *= u * (vec2f(3.0) - 2.0 * u);
    return mix(mix(hash(i), hash(i + vec2f(1, 0)), u.x),
               mix(hash(i + vec2f(0, 1)), hash(i + vec2f(1.0)), u.x), u.y);
}
fn clouds(point: vec2f) -> f32 {
    var p = point;
    var f = 0.0;
    var w = 0.55;
    for (var i = 0; i < 5; i++) {
        f += w * noise(p);
        w *= .5;
        p = mat2x2f(1.62, 1.26, -1.26, 1.62) * p + vec2f(8.3);
    }
    return f;
}
// Grain is fixed in the scene. Neither its position nor its intensity depends
// on the animated wash, so isolated specks cannot flicker as a crest passes.
fn sand(p: vec2f, t: f32, tint: vec3f, light: vec3f) -> vec3f {
    let angle = .36 + .29 * sin(t * .52);
    let q = mat2x2f(cos(angle), sin(angle), -sin(angle), cos(angle)) * (p - vec2f(0., .5));
    let edge = q.y - .1 * sin(2.6 * q.x + t) - .12 * cos(t * .73);
    let wash = exp(-abs(edge) * select(3.0, 21.0, edge > 0.0));
    let sheen = .52 + .48 * sin(1.75 * q.x + t * .77);
    let silk = mix(vec3f(.45, .42, .48), mix(tint, light, sheen), .55);
    let grains = .14 * pow(noise(p * 260.0), 5.0) + .04 * pow(noise(p * 151.0), 4.0);
    let base = vec3f(.065, .061, .074) + tint * (.08 + .16 * (1.0 - smoothstep(-.46, .18, edge)));
    return base + silk * wash * (.4 + .53 * sheen) + vec3f(grains);
}
fn dunes(p: vec2f, t: f32, tint: vec3f, light: vec3f) -> vec3f {
    var color = vec3f(.038, .024, .061) + .07 * tint;
    let gold = mix(vec3f(1.0, .67, .31), light, .45);
    for (var i = 0; i < 3; i++) {
        let k = f32(i);
        let x = p.x * (2.5 + .46 * k) + t * (.45 + k * .12) + k * 3.4;
        let ridge = .30 + .24 * k + .18 * sin(x) + .065 * sin(2.1 * x - t);
        let d = p.y - ridge;
        let streak = sin(115.0 * d + 3.0 * sin(1.6 * x + t) + 14.0 * sin(4.5 * d - x));
        let silk = mix(tint, gold, .25 + .65 * smoothstep(-1., 1., sin(x))) * (.3 + .06 * streak);
        color += gold * .13 * exp(-abs(d) * 11.0);
        color =
            mix(color, .05 * tint + silk * exp(-max(0.0, d) * 11.0), smoothstep(-.005, .005, d));
        color += gold * (.46 * exp(-abs(d) * 125.0) + .19 * exp(-abs(d) * 32.0));
    }
    return color;
}
fn aurora(p: vec2f, t: f32, tint: vec3f) -> vec3f {
    var color = vec3f(.018, .044, .123) + .035 * tint;
    for (var i = 0; i < 2; i++) {
        let k = f32(i);
        let x = p.x + .16 * p.y + .08 * sin(p.y * 3.0 + t) + .07 * t + k * 1.5;
        let y = .59 + .20 * sin(3.8 * x + t * .36) + .06 * sin(8.7 * x - t * .52) - p.y;
        let folds = .5 + .35 * noise(vec2f(x * 36.0, t * .6)) + .15 * noise(vec2f(x * 135., t));
        let hue = mix(vec3f(.09, .97, .73), vec3f(.48, .26, 1.), smoothstep(.01, .34, y + k * .19));
        color += mix(hue, tint, .19) * folds * exp(-abs(y) * select(5., 24., y < 0.)) *
                 (.6 + .4 * sin(x * 4. + t));
    }
    return color;
}
fn ripples(p: vec2f, t: f32, tint: vec3f, light: vec3f) -> vec3f {
    var q = p * vec2f(4., 6.5);
    q += .55 * sin(q.yx * 1.6 + vec2f(t)) + .24 * sin(q * 2.8 - vec2f(t * .7));
    let swell = .5 + .5 * sin(q.x * .82 + q.y + t);
    var color = mix(vec3f(.006, .07, .17), vec3f(.01, .40, .47) + tint * .16, swell);
    var lines = 0.;
    for (var i = 0; i < 3; i++) {
        q = mat2x2f(.82, .57, -.57, .82) * q;
        q += .55 * cos(q.yx * 1.85 + vec2f(t + f32(i)));
        let d = abs(sin(q.x + t * .47) + .6 * sin(q.y - t * .83));
        lines += .33 * exp(-d * 7.) + .37 * exp(-d * 32.);
    }
    return color * (.88 - .34 * p.y) + mix(vec3f(.41, .92, 1.), light, .33) * lines * .48;
}
fn galaxy(p: vec2f, t: f32, tint: vec3f, light: vec3f) -> vec3f {
    let q = p + vec2f(.023 * t, 0.);
    let dust = clouds(q * 4.4 + vec2f(0., .06 * t));
    let band = exp(-abs(p.y - .47 + p.x * .61 + .35 * (dust - .5)) * 6.);
    let fog = clouds(q * 9. + vec2f(dust * 2.));
    var color = vec3f(.018, .026, .083) + tint * .034;
    color +=
        mix(vec3f(.12, .21, .65), mix(vec3f(.68, .21, .69), light, .34), smoothstep(.23, .76, dust)) *
        (dust * .44 + band * fog);
    color += vec3f(.82, .68, 1.) * band * smoothstep(.45, .85, fog) * .46;
    return color;
}

fn shade(uv: vec2f) -> vec4f {
    let aspect = nsh.size.x / max(1., nsh.size.y);
    let p = vec2f((uv.x - .5) * aspect, uv.y);
    let tint = (sample_content(vec2f(.28,.34)).rgb + sample_content(vec2f(.68,.76)).rgb) * .5;
    let light = sample_content(vec2f(.52,.42)).rgb;
    let t = uniforms.phase * .34;
    var color: vec3f;
    switch i32(uniforms.mode) {
      case 0: { color = sand(p, t, tint, light); }
      case 1: { color = aurora(p, t, tint); }
      case 2: { color = ripples(p, t, tint, light); }
      case 3: { color = galaxy(p, t, tint, light); }
      default: { color = dunes(p, t, tint, light); }
    }
    let mask = 1. - .36 * smoothstep(.30, .66, uv.x) - .28 * smoothstep(.76, 1., p.y);
    return vec4f(color * mask, 1.);
}
`
