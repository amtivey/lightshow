struct Frame {
    resolution: vec2f, t: f32, sceneWeight: f32,
    bass: f32, mid: f32, high: f32, energy: f32,
    kick: f32, glow: f32, beatAge: f32, gain: f32,
    scene: u32, palette: u32, steps: u32, rows: u32,
    colors: array<vec4f, 5>,
    spectrum: array<vec4f, 16>,
    psychedelia: f32, oldMirror: f32, newMirror: f32, blend: f32,
    intensity: f32, burst: f32, dropAge: f32, dancers: f32,
    danceOpacity: f32, danceBlur: f32, tileScale: f32, ripple: f32,
    danceLight: vec3f,
}
@group(0) @binding(0) var<uniform> frame: Frame;
const tau = 6.28318530718;

fn hash(n: f32) -> f32 {
    var x = bitcast<u32>(n);
    x = (x ^ (x >> 16u)) * 0x7feb352du;
    x = (x ^ (x >> 15u)) * 0x846ca68bu;
    return f32(x ^ (x >> 16u)) / 4294967296.0;
}
fn band(u: f32) -> f32 {
    let v = saturate(u) * 62.99;
    let a = u32(v);
    let b = a + 1;
    return mix(frame.spectrum[a / 4][a % 4], frame.spectrum[b / 4][b % 4], fract(v)) * frame.gain;
}
fn pigment(h: f32) -> vec3f {
    let f = saturate(h) * 3.999;
    let i = u32(f);
    return mix(frame.colors[i].rgb, frame.colors[i + 1].rgb, smoothstep(0, 1, fract(f)));
}
fn sq(x: f32) -> f32 { return x*x; }
fn pulse(x: f32) -> f32 {
    return exp2(-sq((x - frame.beatAge * 1.65) * 7)) * saturate(1 - frame.beatAge) * frame.gain;
}
struct SamplePoint {
    p: vec2f, normal: vec2f, light: vec3f,
}

// A sheet of light is traced twice, first with connected threads and then
// with scattered droplets. All scenes share the same projected geometry.
fn trace(u: f32, f: f32, seed: f32, layer: f32) -> SamplePoint {
    var o: SamplePoint;
    let aspect = frame.resolution.x / frame.resolution.y;
    o.normal = vec2f(0, 1);
    let phase = frame.t * .55;
    let q = f - .5;
    let j = hash(seed) - .5;
    if (frame.scene == 0) {
        var x = (u - .5) * 2.32;
        let k = layer - 1.45;
        let a = x * 5.2 - phase + k * .95 + q * 1.14;
        let b = x * 8.3 + phase * 1.24 - k * .93 + q * .78;
        let w = x * 13 - phase + k * 2.4;
        let spectrumPos = abs(x * .83 + k * .078);
        let amp = band(.04 + spectrumPos * .91);
        let front = pulse(abs(x));
        var y = (.24 + .09 * frame.bass) * sin(a) + (.135 + .064 * frame.mid) * sin(b)
                + (.067 + .035 * frame.high) * sin(w + q * 2.5 + phase * 1.34)
                + .04 * cos(x * 3.0 + phase * .64 + k * 4.0)
                + .045 * q * sin(23 * x + k + phase * 1.3)
                + .014 * j * cos(x * 18 + j * 8 - phase)
                + (.08 * amp + .061 * front) * sin(w * 1.2 - frame.t + k + q * 3);
        x += .053 * sin(a + phase * .56 + q * 1.2) + .023 * cos(b * 1.25 + phase);
        o.p = vec2f(x * aspect, y * (1 + .13 * frame.kick));
        let h = .5 + x * .51 + .048 * sin(phase + k + 4 * x) + .077 * k + .06 * q;
        let intensity = (.76 + .29 * sin(w + k * 3 + phase) + .16 * cos(14*x + 5*k - frame.t))
                        * (1 + .72 * amp + .85 * front + .22 * frame.kick);
        o.light = pigment(h) * intensity * select(1.34, .7, layer == 3);
    }
    else if (frame.scene == 1) {
        let a = u * tau;
        let k = layer * .34 + q * .65;
        let dir = vec2f(cos(a), sin(a));
        let wave = sin(a * 3 + phase + k * 3) * .055
                   + sin(a * 5 - frame.t * .8 + k * 2) * .047
                   + cos(a * 8 + phase * 2.4 - k * 3) * .03
                   + sin(a * 13 - phase + k * 4) * .012;
        let amp = band(abs(u * 2 - 1));
        var r = .46 + .07 * frame.bass + .048 * frame.kick + wave * (1 + .75 * frame.mid)
                + .035 * q + (.06 + .18 * f) * amp + .01 * j
                + .015 * sin(21*a + k*4 - phase) * (1 + frame.high);
        o.p = dir * r * min(1, aspect * 1.16);
        o.normal = dir;
        o.light = pigment(.5 + .475 * sin(a + phase * .62 + .35 * k)) *
            (.68 + .32 * cos(a * 7 + k * 3 + frame.t) + amp + frame.kick * .4);
    }
    else if (frame.scene == 2) {
        // A corkscrew flight through a field of moving lights.
        let d = fract(hash(seed * 4 + 1) + frame.t * (.122 + hash(seed * 3) * .05));
        let z = d - u * (.054 + .24 * hash(seed + 3) + .075 * frame.bass);
        let h = hash(seed * 3 + 5);
        let a = f * tau + phase * .51 + z * 1.25 + sin(phase + z * 2) * .44;
        let dir = vec2f(cos(a), sin(a));
        var r = .072 / max(.027, 1 - z * .987);
        r *= 1 + .25 * frame.kick + .34 * band(h);
        o.p = dir * r + (1 - saturate(z)) * vec2f(.16 * cos(phase * 1.3), .16 * sin(phase));
        o.normal = vec2f(dir.y, -dir.x);
        let hue = .5 + .47 * sin(a * 2 + phase * .6 + h * .8);
        o.light = pigment(hue) * sq(saturate(1 - u)) * (.14 + 3.4 * pow(saturate(z), 3))
                  * smoothstep(.05, .56, z) * (1 + frame.kick + frame.high);
    }
    else {
        // Camera above a rolling, illuminated frequency surface.
        let z = fract(f + frame.t * .054);
        var x = (u - .5) * 2.1;
        let world = x * (1.7 - z);
        let edge = abs(world);
        let freq = edge * .83;
        let amp = (band(freq - .014) + 2 * band(freq) + band(freq + .014)) * .25;
        let w = 8 * world + phase * 1.2;
        var y = .14 * sin(w + z * 11 + sin(z * 14 - frame.t))
                + .095 * cos(13 * world - z * 9 + phase)
                + .058 * cos(w * 2.8 + z * 18 - frame.t * 1.3)
                + amp * (.26 + z * .20) + .13 * pulse(z);
        y *= (.28 + 1.2 * z) * (.4 + 1.2 * smoothstep(.1, .52, edge));
        y += .12 - 1.35 * z * z + .05 * cos(w * .42 + frame.t) + frame.kick * .12;
        o.p = vec2f(x * aspect, y);
        o.light = pigment(.5 + .36*x + .16*sin(phase + w*.34 + z*4)) *
            (.31 + 1.6*z + amp) * smoothstep(0, .18, z) * smoothstep(0, .1, 1 - z);
    }
    return o;
}

struct Fragment {
    @builtin(position) pos: vec4f,
    @location(0) light: vec3f,
    @location(1) uv: vec2f,
}
fn project(p: vec2f) -> vec4f {
    return vec4f(p.x * frame.resolution.y / frame.resolution.x, p.y, 0, 1);
}

@vertex fn fieldVS(@builtin(vertex_index) id: u32, @builtin(instance_index) line: u32) -> Fragment {
    let steps = f32(frame.steps);
    let rows = frame.rows;
    let u = f32(id / 2) / steps;
    let side = f32(id % 2) * 2 - 1;
    var f = f32(line % (rows / 4)) / f32(rows / 4 - 1);
    let seed = f32(line + 1);
    if (frame.scene == 2) { f = hash(seed * 7); }
    if (frame.scene == 3) { f = f32(line) / f32(rows); }
    let layer = f32(line / (rows / 4));
    let s = trace(u, f, seed, layer);
    let r = hash(seed + 31.1);
    var thickness = (.82 + .98 * r) * max(1, frame.resolution.y / 1050);
    var luminance = (.032 + .063 * r + .62 * pow(r, 16)) * max(1, frame.resolution.y / 960);
    if (frame.scene == 1) { luminance *= .55; }
    if (frame.scene == 2) { luminance *= 1.95; }
    if (frame.scene == 0 || frame.scene == 3) {
        let delta = trace(u + 1.0 / steps, f, seed, layer).p - s.p;
        let slope = delta.y / max(.0006, abs(delta.x));
        thickness *= min(6, sqrt(1 + slope * slope));
        luminance *= select(1.56, 1.28, frame.scene == 0);
    }
    let pos = project(s.p + side * s.normal * thickness * 2 / frame.resolution.y);
    return Fragment(pos, s.light * (luminance * frame.sceneWeight), vec2f(u, side));
}
@fragment fn fieldPS(i: Fragment) -> @location(0) vec4f {
    return vec4f(i.light * exp2(-7 * i.uv.y * i.uv.y), 1);
}

@vertex fn dustVS(@builtin(vertex_index) id: u32, @builtin(instance_index) particle: u32) -> Fragment {
    let coord = vec2f(f32(id % 2), f32(id / 2)) * 2 - 1;
    let seed = f32(particle + 1);
    let a = hash(seed);
    let b = hash(seed + 451.73);
    let c = hash(seed + 218.12);
    let d = hash(seed + 78.7);
    let e = hash(seed + 327.79);
    let aspect = frame.resolution.x / frame.resolution.y;
    let scale = max(.82, frame.resolution.y / 860);
    let t = frame.t;
    var p: vec2f;
    var light: vec3f;
    var radius = (.74 + 1.85 * b*b + 4.3 * pow(b, 31)) * scale;
    if (particle < 5400) {
        p = vec2f((fract(a + t*.004) - .5) * 2.1 * aspect,
                  (fract(c + t * (.003 + e * .011)) - .5) * 2.16);
        p.x += .022 * sin(t*.32 + d * 14);
        let br = (.065 + .74 * pow(d, 6)) * (.6 + .4 * cos(e * 15 + t * 1.6));
        radius *= .82;
        light = pigment(.5 + p.x * .39 / aspect + .24 * (e - .5)) * br * (1 + 1.4 * frame.high);
    } else {
        var u = fract(a + t * (.015 + .038 * e));
        var f = c;
        if (frame.scene == 2) { u = d * .17; f = hash(seed + 13.9); }
        let s = trace(u, f, seed, floor(e * 4));
        var scatter = (d - .5) * (.045 + .88 * pow(abs(2*c - 1), 4));
        scatter *= (.6 + .4 * sin(seed + t*.68)) * (1 + .9*frame.mid);
        if (frame.scene == 2) { scatter *= .14; }
        if (frame.scene == 3) { scatter *= .34; }
        p = s.p + scatter * s.normal;
        var br = .078 + .5 * pow(e, 3) + pow(d, 18);
        br *= .53 + .47 * sin(t * 2.8 + 97 * a + seed);
        light = br * s.light * (1 + frame.high * 1.9);
        if (frame.scene == 1) { light *= .42; }
        if (frame.scene == 2) { light *= .5; }
        radius *= .94 + .32 * frame.high;
    }
    return Fragment(project(p + coord * radius * 2 / frame.resolution.y), light * frame.sceneWeight, coord);
}
@fragment fn dustPS(i: Fragment) -> @location(0) vec4f {
    let d = dot(i.uv, i.uv);
    return vec4f(i.light * (exp2(-7 * d) + .11 * exp2(-2.8 * d)), 1);
}

struct Quad { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn screenVS(@builtin(vertex_index) id: u32) -> Quad {
    let uv = vec2f(f32((id << 1u) & 2), f32(id & 2));
    return Quad(vec4f(uv * vec2f(2,-2) + vec2f(-1,1), 0, 1), uv);
}
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var blur: texture_2d<f32>;
@group(0) @binding(3) var linearClamp: sampler;
// Procedural scenes share the floating-point light buffer with the particle scenes.
fn spin(p: vec2f, a: f32) -> vec2f {
    return vec2f(p.x*cos(a)-p.y*sin(a),p.x*sin(a)+p.y*cos(a));
}
fn ridge(d: f32, width: f32) -> f32 {
    return 1.0/(1.0+sq(d/width));
}
fn paint(p: vec2f) -> vec3f {
    var r: f32 = length(p)+.0001;
    var a: f32 = atan2(p.y,p.x+.000001);
    var beat: f32 = pulse(r*.62);
    var amp: f32 = band(abs(a)/3.141593);
    var wave: f32 = band(fract(r*.49));
    var phase: f32 = frame.t*.36;
    var col: vec3f = vec3f(0,0,0);
    if (frame.scene == 4 || frame.scene == 14) {
        // Quadratic Julia orbit traps, with a folded variant for branching coral.
        var z: vec2f = spin(p,phase*.42)*(1.17-.18*frame.bass-.08*frame.kick);
        var c: vec2f = vec2f(-.75+.068*sin(phase),.15+.09*cos(phase*.71)+.035*frame.mid);
        if (frame.scene == 14) { c = vec2f(-.51+.09*sin(phase),-.53+.055*cos(phase)+.04*frame.bass); }
        var trap: f32 = 4.0;
        var stepsTaken: f32 = 0.0;
        for (var j=0;j<28;j++) {
            if (dot(z,z)>9) { break; }
            if (frame.scene == 14) { z = abs(z); }
            z = vec2f(z.x*z.x-z.y*z.y,2*z.x*z.y)+c;
            var d: f32 = abs(length(z)-.64-.07*sin(phase));
            if (frame.scene == 14) { d = min(abs(z.x),abs(z.y)); }
            trap = min(trap,d);
            stepsTaken += 1;
        }
        var h: f32 = .5+.49*sin(stepsTaken*.23+phase+trap*3);
        col = pigment(h)*(.005*stepsTaken+ridge(trap,.013+.008*frame.high)*.73);
        col += pigment(1-h)*.38*ridge(trap-.09,.006);
    } else if (frame.scene == 5) {
        // Tunnel depth increases towards the vanishing point.
        var depth: f32 = 1.0/(.14+r);
        var twist: f32 = 5*a + 4*depth + 2*phase + 1.7*sin(3*a-phase+depth);
        var fog: f32 = sin(twist)+.65*cos(9*depth-3*frame.t+2*sin(4*a+frame.t))+.26*sin(13*a+depth*7+frame.t);
        var ring: f32 = sin(15*depth-4*frame.t+fog*.8);
        col = pigment(.5+.49*sin(twist*1.0+depth*3))*(.18*ridge(fog,.44)+.85*ridge(fog,.055+.04*amp));
        col += pigment(.5+.49*sin(depth*3+frame.t))*.42*ridge(ring,.06+.05*frame.bass);
        col *= smoothstep(.07,.32,r);
    } else if (frame.scene == 6) {
        // Tilted spiral disc. Stars orbit more quickly near the nucleus.
        var q: vec2f = spin(p,.3*sin(phase*.48)-.27);
        q.y *= 1.48+.27*cos(phase);
        var d: f32 = length(q)+.001;
        var turn: f32 = phase*.65/(.37+d)+.22*frame.bass;
        var arm: f32 = 3*(atan2(q.y,q.x+.0001)+turn+2.7*log(d+.18));
        var haze: f32 = sin(arm+.24*sin(q.x*14+frame.t)+.23*sin(q.y*18));
        var density: f32 = (.12+.77*ridge(haze,.33+.13*frame.mid))*exp(-1.8*d);
        col = pigment(.48+.48*cos(arm*.666667+d*4))*density;
        col += pigment(.94)*1.7*exp(-11*d/(1+.36*frame.kick));
        for (var j=0;j<3;j++) {
            var stars: vec2f = spin(q,phase*(.27+.13*f32(j)))*(28+f32(j)*31);
            var seed: f32 = hash(dot(floor(stars),vec2f(29.13,113.9)));
            var local: vec2f = fract(stars)-vec2f(.18+.64*seed,.18+.64*fract(seed*15));
            var spark: f32 = exp2(-dot(local,local)*170)*(.24+4*density)*seed;
            col += pigment(seed)*spark*(1+2*frame.high);
        }
    } else if (frame.scene == 7) {
        var z: vec2f = spin(p,phase*.3);
        var size: f32 = 1.0;
        for (var j=0;j<8;j++) {
            z = spin(abs(z),.68+.17*sin(phase*.59)+.035*frame.mid)*1.48-vec2f(.64,.86);
            size *= 1.48;
            var d: f32 = abs(abs(z.x)+abs(z.y)-.58-.13*frame.bass);
            col += pigment(.5+.49*cos(f32(j)*.95+phase))*ridge(d,.014*size)*(.42+.22*beat)/sqrt(size);
        }
    } else if (frame.scene == 8) {
        for (var j=0;j<5;j++) {
            var k: f32 = f32(j)*.54;
            var x: f32 = p.x+phase*.6+k;
            var y: f32 = p.y+.23*sin(2*x+k)+.15*cos(4*x-frame.t)+.13*sin(5*p.x+k+phase)+k*.24-.11-.18*wave;
            var curtain: f32 = .5+.5*sin(x*47+5*sin(x*12+phase)+y*3);
            col += pigment(.49+.49*sin(x*1.7+2*k))*(.06+.28*curtain)*exp(-abs(y)*5)*(.7+.7*frame.mid);
            col += pigment(fract(k))*.49*ridge(y,.009+.013*frame.high);
        }
    } else if (frame.scene == 9) {
        for (var j=0;j<10;j++) {
            var k: f32 = f32(j)*.628319;
            var q: vec2f = spin(p,k+phase*.38);
            q.y *= 1.75+.83*sin(phase+k);
            var d: f32 = length(q)-.69-.14*frame.bass-.07*cos(3*a+frame.t+k);
            col += pigment(.5+.5*cos(k+phase))*(.65*ridge(d,.006+.005*frame.high)+.12*ridge(d,.037));
        }
    } else if (frame.scene == 10) {
        var q: vec2f = spin(p,phase*.4+sin(r*4-frame.t)*.085)*(5.4-.7*frame.kick);
        var cell: vec2f = vec2f(1.73205,1);
        var m: vec2f = (fract(q/cell)-.5)*cell;
        var n: vec2f = (fract(q/cell+.5)-.5)*cell;
        if (dot(n,n)<dot(m,m)) { m=n; }
        var h: f32 = length(q-m);
        m = abs(m);
        var edge: f32 = max(dot(m,vec2f(.866025,.5)),m.y);
        var ripple: f32 = .5+.5*sin(h*1.4-2*frame.t);
        col = pigment(.5+.5*cos(h*.7-phase))*(.05+.75*ripple)*ridge(edge-.43+.11*ripple+.07*frame.bass,.018);
        col += pigment(1-ripple)*ridge(length(m),.042+.11*beat);
    } else if (frame.scene == 11) {
        var x: f32 = length(p-vec2f(.64*cos(phase),.38*sin(frame.t)));
        var y: f32 = length(p+vec2f(.55*cos(phase*.85),.41*sin(phase)));
        var interference: f32 = sin(18*x-3*frame.t)+sin(19*y-2*frame.t)+.6*cos(13*r+phase+frame.mid);
        col = pigment(.5+.5*sin(5*x-6*y+phase))*ridge(interference,.095+.07*wave)*.72;
        col += pigment(.5+.5*cos(4*r-frame.t))*ridge(interference-1,.073)*(.32+beat);
    } else if (frame.scene == 12) {
        var q: vec2f = p;
        for (var j=1;j<=6;j++) {
            var k: f32 = f32(j);
            q += .36*vec2f(sin(q.y*k*2+phase+k),cos(q.x*k*2-phase))/sqrt(k);
            var gas: f32 = sin(q.x*3+q.y*4+.5*frame.t)+cos(q.y*5+k+phase);
            col += pigment(.5+.49*sin(k+q.x+phase))*ridge(gas,.16+.08*frame.mid)*.17;
            col += pigment(k/6)*ridge(gas-.3,.025)*(.11+.15*frame.high);
        }
    } else if (frame.scene == 13) {
        for (var j=0;j<4;j++) {
            var k: f32 = f32(j);
            var q: vec2f = p-vec2f(1.22*cos(k*1.57+phase),.72*sin(k*1.57+phase));
            var angle: f32 = atan2(q.y,q.x+.0001);
            var beam: f32 = sin(9*angle+3*sin(phase+k)+2*length(q)+frame.bass);
            col += pigment(.5+.49*cos(k*1.5+phase))*(.72*ridge(beam,.032+.03*frame.high)+.08*ridge(beam,.21))/(.5+length(q));
        }
    } else {
        var major: f32 = .65+.11*frame.bass;
        var d: f32 = r-major;
        var tube: f32 = .23+.044*sin(5*a+2*frame.t)+.04*frame.kick;
        var v: f32 = asin(clamp(d/tube,-1,1));
        var thread: f32 = sin(15*v+9*a+3*frame.t);
        var crossThread: f32 = sin(24*a-3*v-2*frame.t);
        col = pigment(.5+.49*cos(3*a+v+phase))*(.12+.58*ridge(thread,.15)+.37*ridge(crossThread,.12));
        col *= 1-smoothstep(tube-.01,tube+.01,abs(d));
        col += pigment(.5+.5*sin(5*a+frame.t))*.55*ridge(abs(d)-tube,.007);
    }
    var exposure = .76;
    if (frame.scene == 4 || frame.scene == 8 || frame.scene == 12 || frame.scene == 14) { exposure = .45; }
    return col*exposure*(.87+.31*frame.energy+.32*frame.kick+.48*beat+.35*amp+.26*wave);
}
@fragment fn artPS(i: Quad) -> @location(0) vec4f {
    let p = (i.uv*2-1)*vec2f(frame.resolution.x/frame.resolution.y,1);
    return vec4f(paint(p)*frame.sceneWeight,1);
}
fn taps(uv: vec2f) -> vec3f {
    let px = .87 / vec2f(textureDimensions(source));
    let py = vec2f(px.x,-px.y);
    return .25 * (textureSample(source, linearClamp, uv + px).rgb
                + textureSample(source, linearClamp, uv - px).rgb
                + textureSample(source, linearClamp, uv + py).rgb
                + textureSample(source, linearClamp, uv - py).rgb);
}
@fragment fn downPS(i: Quad) -> @location(0) vec4f {
    return vec4f(mix(textureSample(source,linearClamp,i.uv).rgb, taps(i.uv), .65), 1);
}
@fragment fn upPS(i: Quad) -> @location(0) vec4f {
    return vec4f(taps(i.uv) * .99, 1);
}
// Fold in height units so circles stay round on ultrawide and portrait screens.
fn mirrorPoint(p: vec2f, mode: f32) -> vec2f {
    var q = p * vec2f(frame.resolution.x/frame.resolution.y, 1);
    let radius = length(q);
    let twist = .16 * sin(.46*frame.t + 2.8*radius) + .032 * frame.mid * sin(7*radius - frame.t);
    if (mode == 1) { q.x = abs(q.x); }
    if (mode == 3) { q = abs(q) * vec2f(-1, 1); }
    if (mode >= 4 && mode <= 7) {
        var n: f32 = 3;
        if (mode == 5) { n = 5; }
        if (mode == 6) { n = 6; }
        if (mode == 7) { n = 8; }
        let angle = atan2(q.y, q.x + .000001) + frame.t*.114 + twist;
        let wedge = abs(fract(angle*n/tau + .5) - .5) - .25;
        let a = wedge * tau/n;
        let r = radius * (1.10 + .12*sin(frame.t*.71) - .07*frame.kick);
        let offset = .57 + .19*cos(frame.t*.32 + mode) + .04*frame.bass;
        q = vec2f(r*cos(a) - offset, r*sin(a)*1.43 + .14*sin(.67*frame.t));
    }
    if (mode == 8) {
        q = abs(q)*2.1 - vec2f(frame.resolution.x/frame.resolution.y,1);
    }
    if (mode < 4 || mode == 8) {
        q += vec2f(.15*cos(frame.t*.57), .13*sin(frame.t*.64));
        q.y += .11*sin(q.x*3.7 + frame.t) * (1 + .2*frame.bass);
    }
    return q;
}

// Triangular repeat avoids black borders and texture seams as the camera moves.
fn reflectUV(p: vec2f) -> vec2f {
    let uv = .5 + .5*p/vec2f(frame.resolution.x/frame.resolution.y,1);
    return vec2f(1) - abs(fract(uv*.5)*2 - 1);
}
@group(0) @binding(4) var figure: texture_2d<f32>;
fn mist(pos: vec2f) -> f32 {
    var n = dot(floor(pos),vec2f(1,157));
    var f = smoothstep(vec2f(0),vec2f(1),fract(pos));
    return mix(mix(hash(n),hash(n+1),f.x),mix(hash(n+157),hash(n+158),f.x),f.y);
}
fn dancersAt(origin: vec2f, light: vec3f, mirror: f32) -> vec3f {
    var base = light;
    var uv = origin;
    var ratio = frame.resolution.x/frame.resolution.y;
    var tint = frame.colors[3].rgb;
    var paper = frame.colors[1].rgb;
    var tileOffset=vec2f(0);
    var tileSize=vec2f(1);
    if (mirror == 1) { ratio *= .5; }
    if (frame.dancers == 3) {
        var cols = clamp(round(1.55*ratio),1,8);
        let dims=vec2f(cols,2)*frame.tileScale;
        var grid = uv*dims;
        var cell = floor(grid);
        var slot:i32;
        if (frame.ripple>=4 && any(dims>vec2f(2))) {
            let r=length(2*cell+1-dims);
            let inner=length((dims+1)%vec2f(2));
            let outer=length(dims-1);
            slot=i32(.5+5*(r-inner)/(outer-inner));
            if (frame.ripple==5) { slot=5-slot; }
        } else {
            var p=cell;
            if (i32(frame.ripple)%2==1) { p.x=dims.x-1-p.x; }
            if (frame.ripple>=2) { p.y=dims.y-1-p.y; }
            slot=i32(p.x+2*p.y)%6;
        }
        tileOffset=vec2f(f32(slot%3),f32(slot/3));
        tileSize=vec2f(1./3.,.5);
        uv = fract(grid);
        ratio *= 2/cols;
        var index = cell.x+cell.y*3;
        tint = frame.colors[i32(index)%5].rgb;
        paper = frame.colors[(i32(index)+2)%5].rgb;
        if (i32(index)%2 == 1) { uv.x = 1-uv.x; }
        base = base*.56 + (.24+frame.intensity*.43)*paper;
    }
    var q = (uv-.5)*vec2f(ratio,1);
    var scale = min(1.,ratio/.80);
    if (frame.dancers == 4 || frame.dancers == 5) { scale = min(1.,ratio/1.78); }
    if (frame.dancers == 5) { scale *= .78; }
    var local = q*vec2f(.5625,1)/scale+.5;
    var floorY = 514./540.;
    var reflection = max(0.,local.y-floorY);
    if (frame.dancers == 5) {
        local.y -= 2*reflection;
        var dx = abs(local.x-.5);
        var beam = vec2f(min(dx,abs(dx-.3))*10,(local.y-.69)*2);
        var spotlight = exp(-dot(beam,beam)*1.6);
        var gray = dot(base,vec3f(.3,.6,.1));
        base = vec3f(1,1,1)*spotlight*(1.7+frame.intensity+min(gray,2.)*.28)*exp(-reflection*17);
    }
    if (frame.dancers == 4) {
        let backlight = .5+.65*exp(-dot(q,q)*3)+.22*sin(q.x*5+q.y*7+frame.t);
        base = (base*.16+frame.danceLight*backlight)*(.55+.65*frame.intensity);
    }
    if (frame.dancers == 6) {
        var cloud = q*5+vec2f(.17*frame.t,.31*frame.t);
        var noise = mist(cloud)+.54*mist(cloud*2.2)+.29*mist(cloud*5)+.16*mist(cloud*11);
        let fog = exp(-dot(q,q)*8)*(.38+noise*noise*(.48+frame.intensity+.27*frame.kick));
        base = frame.danceLight*fog+frame.colors[4].rgb*.16*fog*fog+base*.043;
    }
    if (frame.dancers==3) { local=(clamp(local,vec2f(.009),vec2f(.991))+tileOffset)*tileSize; }
    var mask = textureSampleLevel(figure,linearClamp,local,0.0).rgb;
    if (frame.danceBlur > .035) {
        let dx = vec2f(.0046,0)*frame.danceBlur*tileSize;
        let dy = vec2f(0,.006)*frame.danceBlur*tileSize;
        let soft = (textureSampleLevel(figure,linearClamp,local+dx,0.0).rgb + textureSampleLevel(figure,linearClamp,local-dx,0.0).rgb +
            textureSampleLevel(figure,linearClamp,local+dy,0.0).rgb + textureSampleLevel(figure,linearClamp,local-dy,0.0).rgb +
            textureSampleLevel(figure,linearClamp,local+dx+dy,0.0).rgb + textureSampleLevel(figure,linearClamp,local-dx-dy,0.0).rgb +
            textureSampleLevel(figure,linearClamp,local+dx-dy,0.0).rgb + textureSampleLevel(figure,linearClamp,local-dx+dy,0.0).rgb)*.125;
        mask = mix(mask,soft,.78*frame.danceBlur);
    }
    var ink = vec3f(.023,.019,.022);
    if (frame.dancers == 1) {
        let wash = mix(frame.colors[4].rgb,frame.danceLight,saturate(uv.y*.68+uv.x*.43));
        base = base*.26 + wash*(.89+frame.intensity*.42);
        base = mix(base,frame.danceLight*.36,mask.y);
    } else if (frame.dancers == 3) {
        ink = tint*(.49+.91*frame.intensity);
    } else {
        ink *= .11;
    }
    var trailColor = vec3f(.065,.57,.91)+tint*.65;
    if (frame.dancers == 5) { trailColor = vec3f(.27,.27,.27); }
    base = mix(base,trailColor,mask.z);
    if (frame.dancers == 4 || frame.dancers == 5) { base += mask.y*(vec3f(1.5,1.24,.95)+tint*.6); }
    return mix(light,mix(base,ink,mask.x),frame.danceOpacity);
}
fn sampleLight(uv: vec2f, mirror: f32) -> vec3f {
    let core = textureSampleLevel(source,linearClamp,uv,0.0).rgb;
    let haze = textureSampleLevel(blur,linearClamp,uv,0.0).rgb;
    var base = core*1.48 + haze*.33*frame.glow;
    if (frame.dancers == 2 && mirror != 1 && mirror != 3) {
        base = dancersAt(uv,base,mirror);
    }
    return base;
}

fn trip(p: vec2f, mode: f32) -> vec3f {
    var q = mirrorPoint(p,mode);
    let r = length(p * vec2f(frame.resolution.x/frame.resolution.y,1));
    let ripple = .025*sin(r*11 - frame.t*1.52) + .03*pulse(r*.6);
    q *= 1 + ripple*frame.psychedelia;
    let uv = reflectUV(q);
    var mainLight = sampleLight(uv,mode);
    // Keep the whole pose inside each half or quadrant as the camera drifts.
    if (frame.dancers == 2 && (mode == 1 || mode == 3)) {
        var tile = .5+.5*p;
        tile.x = abs(p.x);
        if (mode == 3) { tile.y = abs(p.y); }
        mainLight = dancersAt(tile,mainLight,mode);
    }

    // A second, oppositely turning image echoes the bright threads in the gaps.
    let a = .48 + .31*cos(frame.t*.47) + .12*sin(3*r - frame.t*.35);
    var echo = vec2f(q.x*cos(a)-q.y*sin(a), q.x*sin(a)+q.y*cos(a));
    echo = echo*(1.39 + .11*frame.bass) + vec2f(.27*sin(.54*frame.t), .23*cos(.41*frame.t));
    let ghost = sampleLight(reflectUV(echo),mode);
    return mainLight + ghost*(.16 + .09*frame.high)*frame.psychedelia;
}
@fragment fn finalPS(i: Quad) -> @location(0) vec4f {
    let aspect = frame.resolution/frame.resolution.y;
    var world = (i.uv * 2 - 1)*aspect;
    let radius = length(world);
    let front = radius-2.35*frame.dropAge;
    let shock = frame.burst*exp2(-sq(front*3.7));
    world = spin(world,.24*frame.burst*sin(5*radius-7*frame.dropAge));
    let p = world/aspect/(1+.32*frame.burst+.18*shock);
    var light: vec3f;
    if (frame.psychedelia <= 0) {
        light = sampleLight(.5+.5*p,9);
    } else {
        light = trip(p,frame.newMirror);
        if (frame.blend < 1) {
            light = mix(trip(p,frame.oldMirror),light,smoothstep(0,1,frame.blend));
        }
        if (frame.psychedelia < .5) {
            light = mix(sampleLight(.5+.5*p,9),light,smoothstep(0,.5,frame.psychedelia));
        }
    }
    light *= .14 + 1.17*frame.intensity + .44*frame.burst + .5*shock;
    if (frame.burst>.001) {
        let angle = atan2(world.y,world.x+.00001);
        let rays = pow(abs(cos(21*angle+2*sin(8*angle+radius*4-frame.t))),16);
        light += pigment(.81+.17*cos(radius*4-frame.t))*
            (shock*(.13+.63*ridge(front,.022))+.39*frame.burst*rays*smoothstep(.06,.7,radius));
    }
    if (frame.dancers == 1 || frame.dancers >= 3) { light = dancersAt(i.uv,light,9); }
    let mask = 1 - .33 * smoothstep(.25, 1.9, dot(p, p));
    light *= mask;
    let lum = max(light.r, max(light.g,light.b));
    light += vec3f(lum * (1 - exp(-lum*.34)) * .16);
    var rgb = 1 - exp(-light);
    rgb = pow(max(rgb, vec3f(0)), vec3f(.73));
    rgb += vec3f(.012, .014, .036) + vec3f(.009, .01, .028) * mask;
    let grain = fract(52.982 * fract(dot(i.pos.xy, vec2f(.06711056,.00583715)))) - .5;
    return vec4f(rgb + grain * .009, 1);
}
