// Positions use half the viewport height as one world unit.
cbuffer Frame : register(b0) {
    float2 resolution;
    float t, sceneWeight;
    float bass, mid, high, energy;
    float kick, glow, beatAge, gain;
    uint scene, palette, steps, rows;
    float4 colors[5];
    float4 spectrum[16];
    float psychedelia, oldMirror, newMirror, blend;
    float intensity, burst, dropAge, dancers;
    float danceOpacity, danceBlur, tileScale, ripple;
    float4 danceLight;
};

static const float tau = 6.28318530718;
#define aspect (resolution.x / resolution.y)
float hash(float n) {
    uint x = asuint(n);
    x = (x ^ (x >> 16)) * 0x7feb352dU;
    x = (x ^ (x >> 15)) * 0x846ca68bU;
    return (x ^ (x >> 16)) / 4294967296.0;
}
float band(float u) {
    float v = saturate(u) * 62.99;
    uint a = uint(v), b = a + 1;
    return lerp(spectrum[a / 4][a % 4], spectrum[b / 4][b % 4], frac(v)) * gain;
}
float3 pigment(float h) {
    float f = saturate(h) * 3.999;
    int i = int(f);
    return lerp(colors[i].rgb, colors[i + 1].rgb, smoothstep(0, 1, frac(f)));
}
float sq(float x) { return x*x; }
float pulse(float x) {
    return exp2(-sq((x - beatAge * 1.65) * 7)) * saturate(1 - beatAge) * gain;
}

struct SamplePoint {
    float2 p, normal;
    float3 light;
};

// A sheet of light is traced twice, first with connected threads and then
// with scattered droplets. All scenes share the same projected geometry.
SamplePoint trace(float u, float f, float seed, float group) {
    SamplePoint o;
    o.normal = float2(0, 1);
    float phase = t * .55;
    float q = f - .5;
    float j = hash(seed) - .5;
    if (scene == 0) {
        float x = (u - .5) * 2.32;
        float k = group - 1.45;
        float a = x * 5.2 - phase + k * .95 + q * 1.14;
        float b = x * 8.3 + phase * 1.24 - k * .93 + q * .78;
        float w = x * 13 - phase + k * 2.4;
        float spectrumPos = abs(x * .83 + k * .078);
        float amp = band(.04 + spectrumPos * .91);
        float front = pulse(abs(x));
        float y = (.24 + .09 * bass) * sin(a) + (.135 + .064 * mid) * sin(b)
                + (.067 + .035 * high) * sin(w + q * 2.5 + phase * 1.34)
                + .04 * cos(x * 3.0 + phase * .64 + k * 4.0)
                + .045 * q * sin(23 * x + k + phase * 1.3)
                + .014 * j * cos(x * 18 + j * 8 - phase)
                + (.08 * amp + .061 * front) * sin(w * 1.2 - t + k + q * 3);
        x += .053 * sin(a + phase * .56 + q * 1.2) + .023 * cos(b * 1.25 + phase);
        o.p = float2(x * aspect, y * (1 + .13 * kick));
        float h = .5 + x * .51 + .048 * sin(phase + k + 4 * x) + .077 * k + .06 * q;
        float intensity = (.76 + .29 * sin(w + k * 3 + phase) + .16 * cos(14*x + 5*k - t))
                        * (1 + .72 * amp + .85 * front + .22 * kick);
        o.light = pigment(h) * intensity * (group == 3 ? .7 : 1.34);
    }
    else if (scene == 1) {
        float a = u * tau;
        float k = group * .34 + q * .65;
        float2 dir = float2(cos(a), sin(a));
        float wave = sin(a * 3 + phase + k * 3) * .055
                   + sin(a * 5 - t * .8 + k * 2) * .047
                   + cos(a * 8 + phase * 2.4 - k * 3) * .03
                   + sin(a * 13 - phase + k * 4) * .012;
        float amp = band(abs(u * 2 - 1));
        float r = .46 + .07 * bass + .048 * kick + wave * (1 + .75 * mid)
                + .035 * q + (.06 + .18 * f) * amp + .01 * j
                + .015 * sin(21*a + k*4 - phase) * (1 + high);
        o.p = dir * r * min(1, aspect * 1.16);
        o.normal = dir;
        o.light = pigment(.5 + .475 * sin(a + phase * .62 + .35 * k)) *
            (.68 + .32 * cos(a * 7 + k * 3 + t) + amp + kick * .4);
    }
    else if (scene == 2) {
        // A corkscrew flight through a field of moving lights.
        float d = frac(hash(seed * 4 + 1) + t * (.122 + hash(seed * 3) * .05));
        float z = d - u * (.054 + .24 * hash(seed + 3) + .075 * bass);
        float h = hash(seed * 3 + 5);
        float a = f * tau + phase * .51 + z * 1.25 + sin(phase + z * 2) * .44;
        float2 dir = float2(cos(a), sin(a));
        float r = .072 / max(.027, 1 - z * .987);
        r *= 1 + .25 * kick + .34 * band(h);
        o.p = dir * r + (1 - saturate(z)) * float2(.16 * cos(phase * 1.3), .16 * sin(phase));
        o.normal = float2(dir.y, -dir.x);
        float hue = .5 + .47 * sin(a * 2 + phase * .6 + h * .8);
        o.light = pigment(hue) * sq(saturate(1 - u)) * (.14 + 3.4 * pow(saturate(z), 3))
                  * smoothstep(.05, .56, z) * (1 + kick + high);
    }
    else {
        // Camera above a rolling, illuminated frequency surface.
        float z = frac(f + t * .054);
        float x = (u - .5) * 2.1;
        float world = x * (1.7 - z);
        float edge = abs(world);
        float freq = edge * .83;
        float amp = (band(freq - .014) + 2 * band(freq) + band(freq + .014)) * .25;
        float w = 8 * world + phase * 1.2;
        float y = .14 * sin(w + z * 11 + sin(z * 14 - t))
                + .095 * cos(13 * world - z * 9 + phase)
                + .058 * cos(w * 2.8 + z * 18 - t * 1.3)
                + amp * (.26 + z * .20) + .13 * pulse(z);
        y *= (.28 + 1.2 * z) * (.4 + 1.2 * smoothstep(.1, .52, edge));
        y += .12 - 1.35 * z * z + .05 * cos(w * .42 + t) + kick * .12;
        o.p = float2(x * aspect, y);
        o.light = pigment(.5 + .36*x + .16*sin(phase + w*.34 + z*4)) *
            (.31 + 1.6*z + amp) * smoothstep(0, .18, z) * smoothstep(0, .1, 1 - z);
    }
    return o;
}

struct Fragment {
    float4 pos : SV_Position;
    float3 light : COLOR;
    float2 uv : TEXCOORD;
};
float4 project(float2 p) { return float4(p.x / aspect, p.y, 0, 1); }

Fragment fieldVS(uint id : SV_VertexID, uint lineID : SV_InstanceID) {
    Fragment o;
    float u = float(id / 2) / steps;
    float side = (id % 2) * 2.0 - 1;
    float f = float(lineID % (rows / 4)) / (rows / 4 - 1);
    float seed = lineID + 1;
    if (scene == 2) f = hash(seed * 7);
    if (scene == 3) f = float(lineID) / rows;
    SamplePoint s = trace(u, f, seed, lineID / (rows / 4));
    float r = hash(seed + 31.1);
    float thickness = (.82 + .98 * r) * max(1, resolution.y / 1050);
    float luminance = (.032 + .063 * r + .62 * pow(r, 16)) * max(1, resolution.y / 960);
    if (scene == 1) luminance *= .55;
    if (scene == 2) luminance *= 1.95;
    if (scene == 0 || scene == 3) {
        // Widen the vertical cross-section on steep slopes to keep the apparent
        // width of the thread constant and prevent gaps between adjacent samples.
        SamplePoint next = trace(u + 1.0 / steps, f, seed, lineID / (rows / 4));
        float2 delta = next.p - s.p;
        float slope = delta.y / max(.0006, abs(delta.x));
        thickness *= min(6, sqrt(1 + slope * slope));
    }
    if (scene == 0) luminance *= 1.28;
    if (scene == 3) luminance *= 1.56;
    o.pos = project(s.p + side * s.normal * thickness * 2 / resolution.y);
    o.light = s.light * (luminance * sceneWeight);
    o.uv = float2(u, side);
    return o;
}
float4 fieldPS(Fragment i) : SV_Target {
    return float4(i.light * exp2(-7 * i.uv.y * i.uv.y), 1);
}

Fragment dustVS(uint id : SV_VertexID, uint particle : SV_InstanceID) {
    Fragment o;
    float2 coord = float2(id % 2, id / 2) * 2 - 1;
    float seed = float(particle + 1);
    float a = hash(seed), b = hash(seed + 451.73);
    float c = hash(seed + 218.12), d = hash(seed + 78.7);
    float e = hash(seed + 327.79);
    float scale = max(.82, resolution.y / 860);
    float2 p;
    float3 light;
    float radius = (.74 + 1.85 * b*b + 4.3 * pow(b, 31)) * scale;
    if (particle < 5400) {
        // Distant pinpricks and drifting motes across the whole viewport.
        p = float2((frac(a + t*.004) - .5) * 2.1 * aspect,
                   (frac(c + t * (.003 + e * .011)) - .5) * 2.16);
        p.x += .022 * sin(t*.32 + d * 14);
        float br = (.065 + .74 * pow(d, 6)) * (.6 + .4 * cos(e * 15 + t * 1.6));
        radius *= .82;
        light = pigment(.5 + p.x * .39 / aspect + .24 * (e - .5)) * br * (1 + 1.4 * high);
    } else {
        float u = frac(a + t * (.015 + .038 * e));
        float f = c;
        if (scene == 2) { u = d * .17; f = hash(seed + 13.9); }
        SamplePoint s = trace(u, f, seed, floor(e * 4));
        float scatter = (d - .5) * (.045 + .88 * pow(abs(2*c - 1), 4));
        scatter *= (.6 + .4 * sin(seed + t*.68)) * (1 + .9*mid);
        if (scene == 2) scatter *= .14;
        if (scene == 3) scatter *= .34;
        p = s.p + scatter * s.normal;
        float br = .078 + .5 * pow(e, 3) + pow(d, 18);
        br *= .53 + .47 * sin(t * 2.8 + 97 * a + seed);
        light = br * s.light * (1 + high * 1.9);
        if (scene == 1) light *= .42;
        if (scene == 2) light *= .5;
        radius *= .94 + .32 * high;
    }
    o.pos = project(p + coord * radius * 2 / resolution.y);
    o.light = light * sceneWeight;
    o.uv = coord;
    return o;
}
float4 dustPS(Fragment i) : SV_Target {
    float d = dot(i.uv, i.uv);
    return float4(i.light * (exp2(-7 * d) + .11 * exp2(-2.8 * d)), 1);
}

struct Quad { float4 pos : SV_Position; float2 uv : TEXCOORD; };
Quad screenVS(uint id : SV_VertexID) {
    Quad o;
    o.uv = float2((id << 1) & 2, id & 2);
    o.pos = float4(o.uv * float2(2, -2) + float2(-1, 1), 0, 1);
    return o;
}
Texture2D source : register(t0);
Texture2D blur : register(t1);
SamplerState linearClamp : register(s0);
// Procedural scenes share the floating-point light buffer with the particle scenes.
float2 spin(float2 p, float a) {
    return float2(p.x*cos(a)-p.y*sin(a),p.x*sin(a)+p.y*cos(a));
}
float ridge(float d, float width) {
    return 1.0/(1.0+sq(d/width));
}
float3 paint(float2 p) {
    float r = length(p)+.0001;
    float a = atan2(p.y,p.x+.000001);
    float beat = pulse(r*.62);
    float amp = band(abs(a)/3.141593);
    float wave = band(frac(r*.49));
    float phase = t*.36;
    float3 col = float3(0,0,0);
    if (scene == 4 || scene == 14) {
        // Quadratic Julia orbit traps, with a folded variant for branching coral.
        float2 z = spin(p,phase*.42)*(1.17-.18*bass-.08*kick);
        float2 c = float2(-.75+.068*sin(phase),.15+.09*cos(phase*.71)+.035*mid);
        if (scene == 14) { c = float2(-.51+.09*sin(phase),-.53+.055*cos(phase)+.04*bass); }
        float trap = 4.0;
        float stepsTaken = 0.0;
        for (int j=0;j<28;j++) {
            if (dot(z,z)>9) { break; }
            if (scene == 14) { z = abs(z); }
            z = float2(z.x*z.x-z.y*z.y,2*z.x*z.y)+c;
            float d = abs(length(z)-.64-.07*sin(phase));
            if (scene == 14) { d = min(abs(z.x),abs(z.y)); }
            trap = min(trap,d);
            stepsTaken += 1;
        }
        float h = .5+.49*sin(stepsTaken*.23+phase+trap*3);
        col = pigment(h)*(.005*stepsTaken+ridge(trap,.013+.008*high)*.73);
        col += pigment(1-h)*.38*ridge(trap-.09,.006);
    } else if (scene == 5) {
        // Tunnel depth increases towards the vanishing point.
        float depth = 1.0/(.14+r);
        float twist = 5*a + 4*depth + 2*phase + 1.7*sin(3*a-phase+depth);
        float fog = sin(twist)+.65*cos(9*depth-3*t+2*sin(4*a+t))+.26*sin(13*a+depth*7+t);
        float ring = sin(15*depth-4*t+fog*.8);
        col = pigment(.5+.49*sin(twist*1.0+depth*3))*(.18*ridge(fog,.44)+.85*ridge(fog,.055+.04*amp));
        col += pigment(.5+.49*sin(depth*3+t))*.42*ridge(ring,.06+.05*bass);
        col *= smoothstep(.07,.32,r);
    } else if (scene == 6) {
        // Tilted spiral disc. Stars orbit more quickly near the nucleus.
        float2 q = spin(p,.3*sin(phase*.48)-.27);
        q.y *= 1.48+.27*cos(phase);
        float d = length(q)+.001;
        float turn = phase*.65/(.37+d)+.22*bass;
        float arm = 3*(atan2(q.y,q.x+.0001)+turn+2.7*log(d+.18));
        float haze = sin(arm+.24*sin(q.x*14+t)+.23*sin(q.y*18));
        float density = (.12+.77*ridge(haze,.33+.13*mid))*exp(-1.8*d);
        col = pigment(.48+.48*cos(arm*.666667+d*4))*density;
        col += pigment(.94)*1.7*exp(-11*d/(1+.36*kick));
        for (int j=0;j<3;j++) {
            float2 stars = spin(q,phase*(.27+.13*float(j)))*(28+float(j)*31);
            float seed = hash(dot(floor(stars),float2(29.13,113.9)));
            float2 local = frac(stars)-float2(.18+.64*seed,.18+.64*frac(seed*15));
            float spark = exp2(-dot(local,local)*170)*(.24+4*density)*seed;
            col += pigment(seed)*spark*(1+2*high);
        }
    } else if (scene == 7) {
        float2 z = spin(p,phase*.3);
        float size = 1.0;
        for (int j=0;j<8;j++) {
            z = spin(abs(z),.68+.17*sin(phase*.59)+.035*mid)*1.48-float2(.64,.86);
            size *= 1.48;
            float d = abs(abs(z.x)+abs(z.y)-.58-.13*bass);
            col += pigment(.5+.49*cos(float(j)*.95+phase))*ridge(d,.014*size)*(.42+.22*beat)/sqrt(size);
        }
    } else if (scene == 8) {
        for (int j=0;j<5;j++) {
            float k = float(j)*.54;
            float x = p.x+phase*.6+k;
            float y = p.y+.23*sin(2*x+k)+.15*cos(4*x-t)+.13*sin(5*p.x+k+phase)+k*.24-.11-.18*wave;
            float curtain = .5+.5*sin(x*47+5*sin(x*12+phase)+y*3);
            col += pigment(.49+.49*sin(x*1.7+2*k))*(.06+.28*curtain)*exp(-abs(y)*5)*(.7+.7*mid);
            col += pigment(frac(k))*.49*ridge(y,.009+.013*high);
        }
    } else if (scene == 9) {
        for (int j=0;j<10;j++) {
            float k = float(j)*.628319;
            float2 q = spin(p,k+phase*.38);
            q.y *= 1.75+.83*sin(phase+k);
            float d = length(q)-.69-.14*bass-.07*cos(3*a+t+k);
            col += pigment(.5+.5*cos(k+phase))*(.65*ridge(d,.006+.005*high)+.12*ridge(d,.037));
        }
    } else if (scene == 10) {
        float2 q = spin(p,phase*.4+sin(r*4-t)*.085)*(5.4-.7*kick);
        float2 cell = float2(1.73205,1);
        float2 m = (frac(q/cell)-.5)*cell;
        float2 n = (frac(q/cell+.5)-.5)*cell;
        if (dot(n,n)<dot(m,m)) { m=n; }
        float h = length(q-m);
        m = abs(m);
        float edge = max(dot(m,float2(.866025,.5)),m.y);
        float ripple = .5+.5*sin(h*1.4-2*t);
        col = pigment(.5+.5*cos(h*.7-phase))*(.05+.75*ripple)*ridge(edge-.43+.11*ripple+.07*bass,.018);
        col += pigment(1-ripple)*ridge(length(m),.042+.11*beat);
    } else if (scene == 11) {
        float x = length(p-float2(.64*cos(phase),.38*sin(t)));
        float y = length(p+float2(.55*cos(phase*.85),.41*sin(phase)));
        float interference = sin(18*x-3*t)+sin(19*y-2*t)+.6*cos(13*r+phase+mid);
        col = pigment(.5+.5*sin(5*x-6*y+phase))*ridge(interference,.095+.07*wave)*.72;
        col += pigment(.5+.5*cos(4*r-t))*ridge(interference-1,.073)*(.32+beat);
    } else if (scene == 12) {
        float2 q = p;
        for (int j=1;j<=6;j++) {
            float k = float(j);
            q += .36*float2(sin(q.y*k*2+phase+k),cos(q.x*k*2-phase))/sqrt(k);
            float gas = sin(q.x*3+q.y*4+.5*t)+cos(q.y*5+k+phase);
            col += pigment(.5+.49*sin(k+q.x+phase))*ridge(gas,.16+.08*mid)*.17;
            col += pigment(k/6)*ridge(gas-.3,.025)*(.11+.15*high);
        }
    } else if (scene == 13) {
        for (int j=0;j<4;j++) {
            float k = float(j);
            float2 q = p-float2(1.22*cos(k*1.57+phase),.72*sin(k*1.57+phase));
            float angle = atan2(q.y,q.x+.0001);
            float beam = sin(9*angle+3*sin(phase+k)+2*length(q)+bass);
            col += pigment(.5+.49*cos(k*1.5+phase))*(.72*ridge(beam,.032+.03*high)+.08*ridge(beam,.21))/(.5+length(q));
        }
    } else {
        float major = .65+.11*bass;
        float d = r-major;
        float tube = .23+.044*sin(5*a+2*t)+.04*kick;
        float v = asin(clamp(d/tube,-1,1));
        float thread = sin(15*v+9*a+3*t);
        float crossThread = sin(24*a-3*v-2*t);
        col = pigment(.5+.49*cos(3*a+v+phase))*(.12+.58*ridge(thread,.15)+.37*ridge(crossThread,.12));
        col *= 1-smoothstep(tube-.01,tube+.01,abs(d));
        col += pigment(.5+.5*sin(5*a+t))*.55*ridge(abs(d)-tube,.007);
    }
    float exposure = .76;
    if (scene == 4 || scene == 8 || scene == 12 || scene == 14) { exposure = .45; }
    return col*exposure*(.87+.31*energy+.32*kick+.48*beat+.35*amp+.26*wave);
}
float4 artPS(Quad i) : SV_Target {
    float2 p = (i.uv*2-1)*float2(aspect,1);
    return float4(paint(p)*sceneWeight,1);
}
float3 taps(float2 uv) {
    uint w, h;
    source.GetDimensions(w,h);
    float2 px = .87 / float2(w,h);
    return .25 * (source.Sample(linearClamp, uv + px).rgb
                + source.Sample(linearClamp, uv - px).rgb
                + source.Sample(linearClamp, uv + float2(px.x, -px.y)).rgb
                + source.Sample(linearClamp, uv + float2(-px.x, px.y)).rgb);
}
float4 downPS(Quad i) : SV_Target {
    return float4(lerp(source.Sample(linearClamp, i.uv).rgb, taps(i.uv), .65), 1);
}
float4 upPS(Quad i) : SV_Target {
    return float4(taps(i.uv) * .99, 1);
}
// Fold in height units so circles stay round on ultrawide and portrait screens.
float2 mirrorPoint(float2 p, float mode) {
    float2 q = p * float2(aspect, 1);
    float radius = length(q);
    float twist = .16 * sin(.46*t + 2.8*radius) + .032 * mid * sin(7*radius - t);
    if (mode == 1) { q.x = abs(q.x); }
    if (mode == 3) { q = abs(q) * float2(-1, 1); }
    if (mode >= 4 && mode <= 7) {
        float n = 3;
        if (mode == 5) { n = 5; }
        if (mode == 6) { n = 6; }
        if (mode == 7) { n = 8; }
        float angle = atan2(q.y, q.x + .000001) + t*.114 + twist;
        float wedge = abs(frac(angle*n/tau + .5) - .5) - .25;
        float a = wedge * tau/n;
        float r = radius * (1.10 + .12*sin(t*.71) - .07*kick);
        float offset = .57 + .19*cos(t*.32 + mode) + .04*bass;
        q = float2(r*cos(a) - offset, r*sin(a)*1.43 + .14*sin(.67*t));
    }
    if (mode == 8) {
        q = abs(q)*2.1 - float2(aspect,1);
    }
    if (mode < 4 || mode == 8) {
        q += float2(.15*cos(t*.57), .13*sin(t*.64));
        q.y += .11*sin(q.x*3.7 + t) * (1 + .2*bass);
    }
    return q;
}

// Triangular repeat avoids black borders and texture seams as the camera moves.
float2 reflectUV(float2 p) {
    float2 uv = .5 + .5*p/float2(aspect,1);
    return 1 - abs(frac(uv*.5)*2 - 1);
}
Texture2D figure : register(t2);
float mist(float2 pos) {
    float n = dot(floor(pos),float2(1,157));
    float2 f = smoothstep(0,1,frac(pos));
    return lerp(lerp(hash(n),hash(n+1),f.x),lerp(hash(n+157),hash(n+158),f.x),f.y);
}
float3 dancersAt(float2 uv, float3 base, float mirror) {
    float3 original = base;
    float ratio = aspect;
    float3 tint = colors[3].rgb;
    float3 paper = colors[1].rgb;
    float2 tileOffset=0, tileSize=1;
    if (mirror == 1) { ratio *= .5; }
    if (dancers == 3) {
        float cols = clamp(round(1.55*ratio),1,8);
        float2 dims=float2(cols,2)*tileScale;
        float2 grid = uv*dims;
        float2 cell = floor(grid);
        uint slot;
        if (ripple>=4 && any(dims>2)) {
            float r=length(2*cell+1-dims);
            float inner=length(fmod(dims+1,2));
            float outer=length(dims-1);
            slot=uint(.5+5*(r-inner)/(outer-inner));
            if (ripple==5) slot=5-slot;
        } else {
            float2 p=cell;
            if (uint(ripple)%2==1) p.x=dims.x-1-p.x;
            if (ripple>=2) p.y=dims.y-1-p.y;
            slot=uint(p.x+2*p.y)%6;
        }
        tileOffset=float2(slot%3,slot/3);
        tileSize=float2(1./3.,.5);
        uv = frac(grid);
        ratio *= 2/cols;
        float index = cell.x+cell.y*3;
        tint = colors[uint(index)%5].rgb;
        paper = colors[(uint(index)+2)%5].rgb;
        if (uint(index)%2 == 1) { uv.x = 1-uv.x; }
        base = base*.56 + (.24+intensity*.43)*paper;
    }
    float2 q = (uv-.5)*float2(ratio,1);
    float scale = min(1.,ratio/.80);
    if (dancers == 4 || dancers == 5) { scale = min(1.,ratio/1.78); }
    if (dancers == 5) { scale *= .78; }
    float2 local = q*float2(.5625,1)/scale+.5;
    float floorY = 514./540.;
    float reflection = max(0.,local.y-floorY);
    if (dancers == 5) {
        local.y -= 2*reflection;
        float dx = abs(local.x-.5);
        float2 beam = float2(min(dx,abs(dx-.3))*10,(local.y-.69)*2);
        float spotlight = exp(-dot(beam,beam)*1.6);
        float gray = dot(base,float3(.3,.6,.1));
        base = float3(1,1,1)*spotlight*(1.7+intensity+min(gray,2.)*.28)*exp(-reflection*17);
    }
    if (dancers == 4) {
        float backlight = .5+.65*exp(-dot(q,q)*3)+.22*sin(q.x*5+q.y*7+t);
        base = (base*.16+danceLight.rgb*backlight)*(.55+.65*intensity);
    }
    if (dancers == 6) {
        float2 cloud = q*5+float2(.17*t,.31*t);
        float noise = mist(cloud)+.54*mist(cloud*2.2)+.29*mist(cloud*5)+.16*mist(cloud*11);
        float fog = exp(-dot(q,q)*8)*(.38+noise*noise*(.48+intensity+.27*kick));
        base = danceLight.rgb*fog+colors[4].rgb*.16*fog*fog+base*.043;
    }
    if (dancers==3) local=(clamp(local,.009,.991)+tileOffset)*tileSize;
    float3 mask = figure.SampleLevel(linearClamp,local,0.0).rgb;
    if (danceBlur > .035) {
        float2 dx = float2(.0046,0)*danceBlur*tileSize;
        float2 dy = float2(0,.006)*danceBlur*tileSize;
        float3 soft = (figure.SampleLevel(linearClamp,local+dx,0.0).rgb + figure.SampleLevel(linearClamp,local-dx,0.0).rgb +
            figure.SampleLevel(linearClamp,local+dy,0.0).rgb + figure.SampleLevel(linearClamp,local-dy,0.0).rgb +
            figure.SampleLevel(linearClamp,local+dx+dy,0.0).rgb + figure.SampleLevel(linearClamp,local-dx-dy,0.0).rgb +
            figure.SampleLevel(linearClamp,local+dx-dy,0.0).rgb + figure.SampleLevel(linearClamp,local-dx+dy,0.0).rgb)*.125;
        mask = lerp(mask,soft,.78*danceBlur);
    }
    float3 ink = float3(.023,.019,.022);
    if (dancers == 1) {
        float3 wash = lerp(colors[4].rgb,danceLight.rgb,saturate(uv.y*.68+uv.x*.43));
        base = base*.26 + wash*(.89+intensity*.42);
        base = lerp(base,danceLight.rgb*.36,mask.y);
    } else if (dancers == 3) {
        ink = tint*(.49+.91*intensity);
    } else {
        ink *= .11;
    }
    float3 trailColor = float3(.065,.57,.91)+tint*.65;
    if (dancers == 5) { trailColor = float3(.27,.27,.27); }
    base = lerp(base,trailColor,mask.z);
    if (dancers == 4 || dancers == 5) base += mask.y*(float3(1.5,1.24,.95)+tint*.6);
    return lerp(original,lerp(base,ink,mask.x),danceOpacity);
}
float3 sampleLight(float2 uv, float mirror) {
    float3 core = source.SampleLevel(linearClamp,uv,0).rgb;
    float3 haze = blur.SampleLevel(linearClamp,uv,0).rgb;
    float3 base = core*1.48 + haze*.33*glow;
    if (dancers == 2 && mirror != 1 && mirror != 3) {
        base = dancersAt(uv,base,mirror);
    }
    return base;
}

float3 trip(float2 p, float mode) {
    float2 q = mirrorPoint(p,mode);
    float r = length(p * float2(aspect,1));
    float ripple = .025*sin(r*11 - t*1.52) + .03*pulse(r*.6);
    q *= 1 + ripple*psychedelia;
    float2 uv = reflectUV(q);
    float3 mainLight = sampleLight(uv,mode);
    // Keep the whole pose inside each half or quadrant as the camera drifts.
    if (dancers == 2 && (mode == 1 || mode == 3)) {
        float2 tile = .5+.5*p;
        tile.x = abs(p.x);
        if (mode == 3) { tile.y = abs(p.y); }
        mainLight = dancersAt(tile,mainLight,mode);
    }

    // A second, oppositely turning image echoes the bright threads in the gaps.
    float a = .48 + .31*cos(t*.47) + .12*sin(3*r - t*.35);
    float2 echo = float2(q.x*cos(a)-q.y*sin(a), q.x*sin(a)+q.y*cos(a));
    echo = echo*(1.39 + .11*bass) + float2(.27*sin(.54*t), .23*cos(.41*t));
    float3 ghost = sampleLight(reflectUV(echo),mode);
    return mainLight + ghost*(.16 + .09*high)*psychedelia;
}
float4 finalPS(Quad i) : SV_Target {
    float2 p = i.uv * 2 - 1;
    float2 world = p*float2(aspect,1);
    float radius = length(world);
    float front = radius-2.35*dropAge;
    float shock = burst*exp2(-sq(front*3.7));
    world = spin(world,.24*burst*sin(5*radius-7*dropAge));
    p = world/float2(aspect,1)/(1+.32*burst+.18*shock);
    float3 light;
    if (psychedelia <= 0) {
        light = sampleLight(.5+.5*p,9);
    } else {
        light = trip(p,newMirror);
        if (blend < 1) {
            light = lerp(trip(p,oldMirror),light,smoothstep(0,1,blend));
        }
        if (psychedelia < .5) {
            light = lerp(sampleLight(.5+.5*p,9),light,smoothstep(0,.5,psychedelia));
        }
    }
    light *= .14 + 1.17*intensity + .44*burst + .5*shock;
    if (burst>.001) {
        float angle = atan2(world.y,world.x+.00001);
        float rays = pow(abs(cos(21*angle+2*sin(8*angle+radius*4-t))),16);
        light += pigment(.81+.17*cos(radius*4-t))*
            (shock*(.13+.63*ridge(front,.022))+.39*burst*rays*smoothstep(.06,.7,radius));
    }
    if (dancers == 1 || dancers >= 3) light = dancersAt(i.uv,light,9);
    float mask = 1 - .33 * smoothstep(.25, 1.9, dot(p, p));
    light *= mask;
    float lum = max(light.r, max(light.g,light.b));
    light += lum * (1 - exp(-lum*.34)) * .16;
    float3 rgb = 1 - exp(-light);
    rgb = pow(max(rgb, 0), .73);
    rgb += float3(.012, .014, .036) + float3(.009, .01, .028) * mask;
    float grain = frac(52.982 * frac(dot(i.pos.xy, float2(.06711056,.00583715)))) - .5;
    return float4(rgb + grain * .009, 1);
}
