// water.js - smooth, full-resolution water (WebGL) under pixel-art fish. Shared by the game and the pond.
// Layers: a soft floor texture (sand + depth), the pixel fish layer (nearest sampling), and a
// surface layer (lily pads, fireflies). The shader adds waves, ripples, refraction, smooth
// Voronoi caustics, depth absorption, glow, sky/cloud reflection and sun glints.
(function (root) {
  'use strict';

  const VS = `attribute vec2 aPos; varying vec2 vUv;
void main(){ vUv = vec2(aPos.x*0.5+0.5, 0.5-aPos.y*0.5); gl_Position = vec4(aPos,0.0,1.0); }`;

  const FS = `precision highp float;
varying vec2 vUv;
uniform sampler2D uFloor, uFish, uSurf;
uniform float uAspect, uTime, uRefr, uCausK, uRefl, uDepthK, uGlow, uNight, uNorm, uGrad, uPlank, uFishGlow, uMoon;
uniform vec4 uRip[12];   // x, y (0..1), age (s), strength
uniform vec4 uRip2[12];  // wavenumber, speed, seed, decay
uniform vec4 uRip3[12];  // packet width, -, max radius, stretch
uniform vec4 uFly[12];
uniform vec3 uShallow, uMid, uDeep, uSky, uCaus, uSun;
uniform vec2 uSunUv;

vec2 h2(vec2 p){ p = vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
float h1(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x), mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x), f.y); }

// distance to the nearest Voronoi edge: thin bright lines = the light net on the floor
float voro(vec2 p, float t){
  vec2 g = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){
    vec2 b = vec2(float(i),float(j));
    vec2 o = 0.5 + 0.38*sin(t*0.55 + 6.2831*h2(g+b));
    float d = length(b + o - f);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
  }
  return f2 - f1;
}
// x: the sharp light net, y: a soft halo around it (the glow)
vec2 caustic(vec2 p, float t){
  float va = voro(p, t), vb = voro(p*1.73 + 3.1, t*1.27);
  float a = 1.0 - smoothstep(0.0, 0.17, va), b = 1.0 - smoothstep(0.0, 0.13, vb);
  return vec2(a*0.7 + b*0.4 + a*b*0.7, exp(-va*5.0)*0.7 + exp(-vb*6.0)*0.35);
}
float rh(float n){ return fract(sin(n*91.345)*47453.5453); }
// Ripples like a drop on a pond: a packet of thin rings riding just behind the front, longer
// waves at the front and shorter ones behind, fading as the packet spreads.
float ripH(vec2 p){
  float h = 0.0;
  for (int i=0;i<12;i++){
    vec4 r = uRip[i];
    if (r.w <= 0.0) continue;
    vec4 q = uRip2[i];   // wavenumber, speed, seed, decay
    vec4 s = uRip3[i];   // packet width, -, max radius, stretch
    vec2 dv = p - vec2(r.x*uAspect, r.y)*1000.0;
    float front = r.z*q.y;
    if (abs(dv.x) > front*1.4 + 30.0 || abs(dv.y) > front*1.4 + 30.0) continue;
    float sa = q.z*1.7;
    vec2 dir = vec2(cos(sa), sin(sa));
    float d = length(dv + dir*dot(dv, dir)*s.w);
    float ang = atan(dv.y, dv.x + 0.0001);
    float pw = s.x*(0.6 + 0.4*sqrt(r.z + 0.1));
    float x = (d - (front - pw*0.5))/pw;
    float env = exp(-x*x*2.5);
    float k = q.x*(1.15 - 0.3*(1.0 - smoothstep(front - pw, front, d)));
    float amp = r.w*3.0/sqrt(1.0 + d*0.04) * exp(-r.z*q.w) * (1.0 - smoothstep(s.z*0.6, s.z, front)) * smoothstep(0.0, 0.05, r.z);
    float around = 1.0 + 0.3*sin(ang*3.0 + q.z)*sin(ang*2.0 - q.z*1.7);
    h += amp*around*env*sin((d - front)*k);
  }
  return h;
}
float waves(vec2 p, float t){
  return sin(dot(p, vec2(0.0189, 0.0071)) + t*0.9)*0.9
       + sin(dot(p, vec2(-0.0102, 0.0236)) + t*1.3)*0.6
       + sin(dot(p, vec2(0.0341, -0.0193)) - t*1.7)*0.35
       + sin(dot(p, vec2(-0.0451, -0.0402)) + t*2.3)*0.2
       + sin(dot(p, vec2(0.113, 0.071)) + t*3.1)*0.07
       + sin(dot(p, vec2(-0.094, 0.127)) - t*3.7)*0.06;
}
// drifting specks of glowing plankton, two layers
float plankton(vec2 p, float t){
  float s = 0.0;
  for (int k=0;k<2;k++){
    float fk = float(k);
    vec2 q = p*(0.03 + fk*0.025) + vec2(t*0.05*(1.0+fk), -t*0.03);
    vec2 g = floor(q), f = fract(q);
    vec2 r = h2(g + fk*17.0);
    vec2 pos = 0.2 + 0.6*r + 0.12*vec2(sin(t*0.7 + r.x*6.0), cos(t*0.6 + r.y*6.0));
    float d2 = dot(f - pos, f - pos);
    float tw = 0.5 + 0.5*sin(t*(1.0 + r.x*2.0) + r.y*20.0);
    s += step(0.55, h1(g + 31.0 + fk)) * tw * (exp(-d2*900.0)*0.9 + exp(-d2*60.0)*0.15);
  }
  return s;
}
void main(){
  vec2 uv = vUv;
  vec2 asp = vec2(uAspect, 1.0);
  vec2 p = uv*asp*1000.0;
  float t = uTime;
  float r0 = ripH(p), rx = ripH(p+vec2(1.0,0.0)), ry = ripH(p+vec2(0.0,1.0));
  float h0 = waves(p,t) + r0, hx = waves(p+vec2(1.0,0.0),t) + rx, hy = waves(p+vec2(0.0,1.0),t) + ry;
  vec3 n = normalize(vec3((h0-hx)*uNorm*0.06, (h0-hy)*uNorm*0.06, 1.0));
  vec2 off = n.xy * uRefr * 0.03 / asp;

  // depth: shallow banks with slow lumps, blended with a big gradient running away from the moon
  vec2 e = min(uv, 1.0 - uv)*asp;
  float edge = min(e.x, e.y);
  float dEdge = clamp(smoothstep(0.0, 0.32, edge)*0.85 + (vn(p*0.0072 + 3.0) - 0.5)*0.45 + 0.08, 0.0, 1.0);
  vec2 md = (uv - uSunUv)*asp;
  float dGrad = clamp(length(md)/(0.75*max(uAspect, 1.0)), 0.0, 1.0);
  float depth = clamp(mix(dEdge, dEdge*0.35 + dGrad*0.8, uGrad), 0.0, 1.0);

  vec3 col = texture2D(uFloor, uv + off).rgb;
  vec2 cc = caustic(p*0.0125 + n.xy*0.9, t);
  float c = cc.x;
  col *= 0.82 + uCausK * c * uCaus * (0.6 - depth*0.25);
  col = col / (1.0 + max(col - 0.85, 0.0));
  vec2 so = vec2(0.005, 0.01);
  float fsh = texture2D(uFish, uv + off - so*(0.7 + depth)).a;
  float psh = texture2D(uSurf, uv - so*2.4).a;
  col *= 1.0 - 0.3*fsh - 0.33*psh;

  // the water column: a three-colour gradient from the shallows to the deep
  vec3 water = depth < 0.5 ? mix(uShallow, uMid, depth*2.0) : mix(uMid, uDeep, depth*2.0 - 1.0);
  col = mix(col, water, 1.0 - exp(-uDepthK*(0.22 + depth*1.25)));

  // fish, with a soft halo of their own colour glowing in the water around them
  vec4 fs = texture2D(uFish, uv + off*0.5);
  vec3 halo = vec3(0.0);
  for (int k=0;k<8;k++){
    float a = float(k)*0.7854;
    vec2 o = vec2(cos(a), sin(a))/asp;
    vec4 s1 = texture2D(uFish, uv + o*0.006);
    vec4 s2 = texture2D(uFish, uv + o*0.013);
    halo += s1.rgb*s1.a + s2.rgb*s2.a*0.5;
  }
  halo /= 12.0;
  vec3 fc = fs.rgb * (0.94 + 0.22*uCausK*c) * mix(1.0, 0.6, uNight);
  fc = mix(fc, water, 0.1 + 0.18*depth);
  col = mix(col, fc, fs.a);
  col += halo * uFishGlow * (1.0 - fs.a*0.6);

  // glow: halos around the light net, plankton, ripples lighting up, the moon pool
  col += uCaus * uGlow * (0.03 + 0.11*cc.y + 0.05*c) * (1.0 - depth*0.6);
  col += uCaus * uPlank * plankton(p, t) * (1.1 - depth*0.4);
  // ripples catch the light: the side of each ring facing the moon is bright, the far side darker
  vec2 L2 = normalize((uSunUv - uv)*asp + vec2(0.0001));
  float lit = dot(vec2(r0 - rx, r0 - ry), L2);
  col += (uSky*0.5 + uCaus*0.35) * clamp(lit*0.9, -0.22, 0.9);
  col += uSky * uMoon * 0.32 * exp(-dot(md,md)*2.2);

  // reflection of the sky and slow clouds
  float cl = vn(p*0.0016 + vec2(t*0.012, t*0.004) + n.xy*0.25)*0.6 + vn(p*0.004 + vec2(-t*0.02, t*0.01))*0.4;
  cl = smoothstep(0.45, 0.8, cl);
  vec3 sky = mix(uSky, vec3(1.0), cl*0.55*(1.0 - uNight*0.7));
  col = mix(col, sky, clamp(uRefl*(0.07 + 1.6*(1.0 - n.z) + cl*0.12), 0.0, 0.65));
  // moon/sun glints where a wave faces it
  vec3 R = reflect(-normalize(uSun), n);
  col += mix(vec3(1.0,0.97,0.88), vec3(0.75,0.85,1.0), uNight) * pow(max(R.z, 0.0), 420.0) * 1.7;

  // fireflies: a soft bloom, and a wobbly reflection on the water
  for (int i=0;i<12;i++){
    vec4 f = uFly[i];
    if (f.z > 0.0) {
      vec2 d = (uv - f.xy)*asp;
      vec2 dr = d + n.xy*0.012;
      float r2 = dot(d,d), q2 = dot(dr,dr);
      col += vec3(1.0,0.88,0.45) * f.z * (exp(-r2*40000.0)*1.4 + exp(-r2*1800.0)*0.35 + exp(-q2*700.0)*0.12);
    }
  }
  // the bank: a soft darker rim around the edge of the screen
  col *= mix(0.62, 1.0, smoothstep(0.0, 0.09, edge));
  vec4 sf = texture2D(uSurf, uv);
  col = mix(col, sf.rgb * mix(1.0, 0.42, uNight) + uSky*uNight*0.06, sf.a);
  gl_FragColor = vec4(col, 1.0);
}`;

  // soft glowing points for the stirred plankton (additive)
  const PVS = `attribute vec4 aP; varying float vB;
void main(){ gl_Position = vec4(aP.x*2.0-1.0, 1.0-aP.y*2.0, 0.0, 1.0); gl_PointSize = aP.z; vB = aP.w; }`;
  const PFS = `precision mediump float; varying float vB; uniform vec3 uCol;
void main(){ vec2 d = gl_PointCoord*2.0 - 1.0; float r2 = dot(d,d); if (r2 > 1.0) discard;
  float a = exp(-r2*7.0) + exp(-r2*2.0)*0.22; gl_FragColor = vec4(uCol*vB*a, 1.0); }`;

  // textured quads in screen pixels, rotated: smooth lily pads and their shadows
  const SVS = `attribute vec2 aQ; varying vec2 vT; uniform vec2 uRes, uPos, uSize; uniform float uRot;
void main(){ vec2 q = aQ*uSize; float c = cos(uRot), s = sin(uRot); q = vec2(c*q.x - s*q.y, s*q.x + c*q.y);
  vec2 pp = uPos + q; gl_Position = vec4(pp.x/uRes.x*2.0 - 1.0, 1.0 - pp.y/uRes.y*2.0, 0.0, 1.0); vT = aQ + 0.5; }`;
  const SFS = `precision mediump float; varying vec2 vT; uniform sampler2D uTex; uniform vec4 uTint;
void main(){ vec4 c = texture2D(uTex, vT); gl_FragColor = vec4(c.rgb*uTint.rgb, c.a*uTint.a); }`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  class Water {
    constructor(canvas) {
      const gl = canvas.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false });
      if (!gl) throw new Error('WebGL not available');
      this.gl = gl;
      const pr = gl.createProgram();
      gl.attachShader(pr, compile(gl, gl.VERTEX_SHADER, VS));
      gl.attachShader(pr, compile(gl, gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      gl.useProgram(pr);
      this.pr = pr;
      const pp = gl.createProgram();
      gl.attachShader(pp, compile(gl, gl.VERTEX_SHADER, PVS));
      gl.attachShader(pp, compile(gl, gl.FRAGMENT_SHADER, PFS));
      gl.linkProgram(pp);
      if (!gl.getProgramParameter(pp, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pp));
      this.pp = pp; this.pLoc = gl.getAttribLocation(pp, 'aP'); this.pCol = gl.getUniformLocation(pp, 'uCol');
      this.pbuf = gl.createBuffer();
      const sp = gl.createProgram();
      gl.attachShader(sp, compile(gl, gl.VERTEX_SHADER, SVS));
      gl.attachShader(sp, compile(gl, gl.FRAGMENT_SHADER, SFS));
      gl.linkProgram(sp);
      if (!gl.getProgramParameter(sp, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(sp));
      this.sp = sp; this.sLoc = gl.getAttribLocation(sp, 'aQ');
      this.su = {}; for (const k of ['uRes', 'uPos', 'uSize', 'uRot', 'uTex', 'uTint']) this.su[k] = gl.getUniformLocation(sp, k);
      this.sbuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sbuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
      gl.useProgram(pr);
      const buf = gl.createBuffer();
      this.qbuf = buf;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'aPos');
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      this.qLoc = loc;
      this.u = {};
      for (const k of ['uFloor', 'uFish', 'uSurf', 'uAspect', 'uTime', 'uRefr', 'uCausK', 'uRefl', 'uDepthK', 'uGlow', 'uNight', 'uNorm',
        'uRip', 'uRip2', 'uRip3', 'uFly', 'uShallow', 'uMid', 'uDeep', 'uSky', 'uCaus', 'uSun', 'uSunUv', 'uGrad', 'uPlank', 'uFishGlow', 'uMoon']) this.u[k] = gl.getUniformLocation(pr, k);
      this.tex = [0, 1, 2].map((i) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
        const filt = i === 0 ? gl.LINEAR : gl.NEAREST; // floor is smooth, fish and pads stay pixel art
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        // start as one transparent pixel: an empty texture would sample as opaque black
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        return t;
      });
      gl.uniform1i(this.u.uFloor, 0); gl.uniform1i(this.u.uFish, 1); gl.uniform1i(this.u.uSurf, 2);
      this.rip = new Float32Array(48); this.rip2 = new Float32Array(48); this.rip3 = new Float32Array(48); this.fly = new Float32Array(48);
    }
    upload(i, source) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    setLook(theme, style) {
      const gl = this.gl, u = this.u, c = (a) => a.map((v) => v / 255);
      gl.useProgram(this.pr);
      gl.uniform3fv(u.uShallow, c(theme.shallow)); gl.uniform3fv(u.uMid, c(theme.mid || theme.shallow.map((v, i) => (v + theme.deep[i]) / 2))); gl.uniform3fv(u.uDeep, c(theme.deep));
      gl.uniform3fv(u.uSky, c(theme.sky)); gl.uniform3fv(u.uCaus, theme.caus);
      gl.uniform3fv(u.uSun, theme.sun); gl.uniform2fv(u.uSunUv, theme.sunUv);
      gl.uniform1f(u.uNight, theme.night ? 1 : 0);
      gl.uniform1f(u.uRefr, style.refr); gl.uniform1f(u.uCausK, style.caus);
      gl.uniform1f(u.uRefl, style.refl); gl.uniform1f(u.uDepthK, style.depth);
      gl.uniform1f(u.uGlow, style.glow); gl.uniform1f(u.uNorm, style.norm);
      gl.uniform1f(u.uGrad, style.grad || 0); gl.uniform1f(u.uPlank, style.plank || 0);
      gl.uniform1f(u.uFishGlow, style.fishGlow || 0); gl.uniform1f(u.uMoon, style.moon === undefined ? 0.7 : style.moon);
    }
    draw(w, h, t, ripples, flies) {
      const gl = this.gl;
      gl.useProgram(this.pr);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.qbuf);
      gl.enableVertexAttribArray(this.qLoc); gl.vertexAttribPointer(this.qLoc, 2, gl.FLOAT, false, 0, 0);
      gl.viewport(0, 0, w, h);
      gl.uniform1f(this.u.uAspect, w / h); gl.uniform1f(this.u.uTime, t);
      this.rip.fill(0);
      this.rip2.fill(0); this.rip3.fill(0);
      ripples.slice(0, 12).forEach((r, i) => {
        if (!r.speed) Object.assign(r, makeRipple('medium', i * 3.7), { str: r.str });
        this.rip.set([r.x, r.y, r.age, r.str], i * 4);
        this.rip2.set([r.k, r.speed, r.seed, r.decay], i * 4);
        this.rip3.set([r.packetW, 0, r.maxR, r.stretch], i * 4);
      });
      gl.uniform4fv(this.u.uRip2, this.rip2); gl.uniform4fv(this.u.uRip3, this.rip3);
      gl.uniform4fv(this.u.uRip, this.rip);
      this.fly.fill(0);
      (flies || []).slice(0, 12).forEach((f, i) => { this.fly.set([f.x, f.y, f.b, 0], i * 4); });
      gl.uniform4fv(this.u.uFly, this.fly);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // a texture from a canvas, smooth (for sprites)
    makeTexture(canvas, nearest) {
      const gl = this.gl, t = gl.createTexture(), f = nearest ? gl.NEAREST : gl.LINEAR;
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      return t;
    }
    // sprites: [{ tex, x, y, w, h, rot, tint: [r,g,b,a] }] in canvas pixels, drawn in order
    drawSprites(list, cw, ch) {
      if (!list.length) return;
      const gl = this.gl, su = this.su;
      gl.useProgram(this.sp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sbuf);
      gl.enableVertexAttribArray(this.sLoc); gl.vertexAttribPointer(this.sLoc, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(su.uRes, cw, ch); gl.uniform1i(su.uTex, 4);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE4);
      for (const s of list) {
        gl.bindTexture(gl.TEXTURE_2D, s.tex);
        gl.uniform2f(su.uPos, s.x, s.y); gl.uniform2f(su.uSize, s.w, s.h); gl.uniform1f(su.uRot, s.rot || 0);
        gl.uniform4fv(su.uTint, s.tint || [1, 1, 1, 1]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disable(gl.BLEND);
      gl.useProgram(this.pr);
    }
    // additive glowing points on top of the water: stirred plankton
    drawParticles(pl, W, H, px, color, t) {
      const n = pl.fill(W, H, px, t);
      if (!n) return;
      const gl = this.gl;
      gl.useProgram(this.pp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pbuf);
      gl.bufferData(gl.ARRAY_BUFFER, pl.buf.subarray(0, n * 4), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(this.pLoc); gl.vertexAttribPointer(this.pLoc, 4, gl.FLOAT, false, 0, 0);
      gl.uniform3fv(this.pCol, color);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, n);
      gl.disable(gl.BLEND);
      gl.useProgram(this.pr);
    }
  }

  // ------------------------------------------------------------ ripples
  // A ripple is a packet of thin rings. Kinds differ in size, ring spacing (wavenumber k),
  // packet width (how many rings), speed and how long they last. World units: 1000 = height.
  function rr(a, b) { return a + Math.random() * (b - a); }
  const RIPPLE_KINDS = {
    drop: () => ({ str: rr(0.35, 0.6), speed: rr(38, 65), k: rr(0.55, 0.8), packetW: rr(9, 16), maxR: rr(22, 55), decay: rr(0.9, 1.4), stretch: rr(0, 0.08) }),
    small: () => ({ str: rr(0.45, 0.75), speed: rr(52, 82), k: rr(0.45, 0.65), packetW: rr(15, 26), maxR: rr(50, 110), decay: rr(0.6, 1.0), stretch: rr(0, 0.12) }),
    medium: () => ({ str: rr(0.6, 0.9), speed: rr(62, 92), k: rr(0.36, 0.52), packetW: rr(22, 38), maxR: rr(90, 170), decay: rr(0.45, 0.75), stretch: rr(0, 0.12) }),
    flick: () => ({ str: rr(0.5, 0.8), speed: rr(48, 78), k: rr(0.45, 0.6), packetW: rr(14, 24), maxR: rr(40, 90), decay: rr(0.7, 1.1), stretch: rr(0.3, 0.6) }),
    splash: () => ({ str: rr(1.0, 1.3), speed: rr(72, 100), k: rr(0.3, 0.42), packetW: rr(36, 60), maxR: rr(170, 270), decay: rr(0.35, 0.55), stretch: rr(0, 0.06) }),
  };
  function makeRipple(kind, seed) {
    const r = (RIPPLE_KINDS[kind] || RIPPLE_KINDS.medium)();
    r.seed = seed === undefined ? rr(0, 1000) : seed;
    r.kind = kind;
    return r;
  }
  function smooth01(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  // the ripple surface height at a point (same formula as the shader, minus the small extras)
  function rippleHeight(ripples, wx, wy, aspect) {
    let h = 0;
    for (const r of ripples) {
      if (!r.speed) continue;
      const front = r.age * r.speed, d = Math.hypot(wx - r.x * aspect * 1000, wy - r.y * 1000);
      if (d > front + 40) continue;
      const pw = r.packetW * (0.6 + 0.4 * Math.sqrt(r.age + 0.1)), x = (d - (front - pw * 0.5)) / pw;
      const amp = (r.str * 3) / Math.sqrt(1 + d * 0.04) * Math.exp(-r.age * r.decay) * (1 - smooth01(r.maxR * 0.6, r.maxR, front)) * smooth01(0, 0.05, r.age);
      h += amp * Math.exp(-x * x * 2.5) * Math.sin((d - front) * r.k);
    }
    return h;
  }

  // what a floating thing feels at a point: the surface height h, and a steady push (ex, ey) away
  // from each passing ripple, stronger where the rings are tall (how waves carry floating things)
  const waveOut = { h: 0, ex: 0, ey: 0 };
  function rippleWave(ripples, wx, wy, aspect) {
    waveOut.h = 0; waveOut.ex = 0; waveOut.ey = 0;
    for (const r of ripples) {
      if (!r.speed) continue;
      const cx = r.x * aspect * 1000, cy = r.y * 1000, front = r.age * r.speed;
      const dx = wx - cx, dy = wy - cy, d = Math.hypot(dx, dy) || 1;
      if (d > front + 40) continue;
      const pw = r.packetW * (0.6 + 0.4 * Math.sqrt(r.age + 0.1)), x = (d - (front - pw * 0.5)) / pw;
      const amp = (r.str * 3) / Math.sqrt(1 + d * 0.04) * Math.exp(-r.age * r.decay) * (1 - smooth01(r.maxR * 0.6, r.maxR, front)) * smooth01(0, 0.05, r.age);
      const env = amp * Math.exp(-x * x * 2.5);
      waveOut.h += env * Math.sin((d - front) * r.k);
      waveOut.ex += (dx / d) * env * env; waveOut.ey += (dy / d) * env * env;
    }
    return waveOut;
  }

  // ------------------------------------------------------------ plankton
  // A field of specks spread through the whole pond, invisible while calm. Fish push the water
  // around them like any moving body (ahead: shoved forward and aside; alongside: sliding past;
  // behind: dragged along by the tail's wiggling wash). A speck lights up when the water around it
  // moves fast enough (each has its own threshold and fade), then coasts, slows down and dims.
  class Plankton {
    constructor(max) {
      this.max = max || 4000; this.n = 0;
      const F = () => new Float32Array(this.max);
      this.x = F(); this.y = F(); this.vx = F(); this.vy = F(); this.glow = F(); this.thr = F();
      this.tau = F(); this.drag = F(); this.ph = F(); this.fl = F(); this.sz = F(); this.dx = F(); this.dy = F();
      this.buf = new Float32Array(this.max * 4);
      this.W = 1; this.H = 1;
    }
    reset(W, H, perSpeck) {
      this.W = W; this.H = H;
      this.n = Math.min(this.max, Math.round((W * H) / (perSpeck || 55)));
      for (let i = 0; i < this.n; i++) {
        this.x[i] = Math.random() * W; this.y[i] = Math.random() * H; this.vx[i] = 0; this.vy[i] = 0; this.glow[i] = 0;
        this.thr[i] = rr(5, 13); this.tau[i] = rr(0.35, 1.3); this.drag[i] = rr(1.2, 3.0);
        this.ph[i] = rr(0, 6.28); this.fl[i] = rr(4, 16); this.sz[i] = rr(0.6, 1.5); this.dx[i] = rr(-1, 1); this.dy[i] = rr(-1, 1);
      }
    }
    // swimmers: [{ f: Fish }]. dt in seconds.
    update(dt, swimmers) {
      const near = [];
      for (const s of swimmers) {
        const f = s.f, U = f.speed;
        if (U < 3) continue;
        const reach = f.len * 0.7 + 10;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const j of [0, 13]) { x0 = Math.min(x0, f.x[j]); y0 = Math.min(y0, f.y[j]); x1 = Math.max(x1, f.x[j]); y1 = Math.max(y1, f.y[j]); }
        near.push({ f, U, x0: x0 - reach, y0: y0 - reach, x1: x1 + reach, y1: y1 + reach });
      }
      const W = this.W, H = this.H;
      for (let i = 0; i < this.n; i++) {
        let px = this.x[i], py = this.y[i], ux = 0, uy = 0;
        for (const s of near) {
          if (px < s.x0 || px > s.x1 || py < s.y0 || py > s.y1) continue;
          const f = s.f, U = s.U;
          // flow around a moving body: a cylinder at a few points along the spine
          for (const j of [0, 3, 6, 9]) {
            const R = f.radii[j] * 1.25 + 1.5, rx = px - f.x[j], ry = py - f.y[j], r2 = rx * rx + ry * ry;
            if (r2 > R * R * 30) continue;
            const Ux = Math.cos(f.ang[j]) * U, Uy = Math.sin(f.ang[j]) * U;
            const k = (R * R) / Math.max(r2, R * R * 0.7), rl = Math.sqrt(r2) || 1, nx = rx / rl, ny = ry / rl;
            const ud = Ux * nx + Uy * ny;
            ux += k * (2 * ud * nx - Ux) * 0.55; uy += k * (2 * ud * ny - Uy) * 0.55;
          }
          // the tail's wash: a wiggling jet behind the tail
          const a = f.ang[13], hx = Math.cos(a), hy = Math.sin(a), tx = px - f.x[13], ty = py - f.y[13];
          const behind = -(tx * hx + ty * hy), lat = -tx * hy + ty * hx;
          if (behind > -4 && behind < f.len * 0.8) {
            const wl = f.len * 0.16 + 3;
            const fall = Math.exp(-Math.max(0, behind) / (f.len * 0.35)) * Math.exp(-(lat * lat) / (wl * wl));
            const wig = Math.sin(f.phase - behind * 0.18) * 0.9;
            ux += (-hx * 0.45 - hy * wig) * U * fall; uy += (-hy * 0.45 + hx * wig) * U * fall;
          }
        }
        const flow = Math.hypot(ux, uy);
        if (flow > 0.5) { const k = Math.min(1, 6 * dt); this.vx[i] += (ux - this.vx[i]) * k; this.vy[i] += (uy - this.vy[i]) * k; }
        else { const k = Math.exp(-this.drag[i] * dt); this.vx[i] *= k; this.vy[i] *= k; }
        // stirred water lights them up; each speck has its own threshold and fade
        if (flow > this.thr[i]) this.glow[i] = Math.min(1.4, this.glow[i] + (flow - this.thr[i]) * 0.05 * dt * 30);
        this.glow[i] *= Math.exp(-dt / this.tau[i]);
        // a slow drift of their own
        this.dx[i] += rr(-1, 1) * dt; this.dy[i] += rr(-1, 1) * dt;
        this.dx[i] *= 0.995; this.dy[i] *= 0.995;
        px += (this.vx[i] + this.dx[i] * 0.6) * dt; py += (this.vy[i] + this.dy[i] * 0.6) * dt;
        if (px < 0) px += W; else if (px >= W) px -= W;
        if (py < 0) py += H; else if (py >= H) py -= H;
        this.x[i] = px; this.y[i] = py;
      }
    }
    fill(W, H, px, t) {
      let n = 0;
      const b = this.buf;
      for (let i = 0; i < this.n; i++) {
        const g = this.glow[i];
        if (g < 0.02) continue;
        const lum = g * (0.75 + 0.25 * Math.sin(t * this.fl[i] + this.ph[i]));
        b[n * 4] = this.x[i] / W; b[n * 4 + 1] = this.y[i] / H; b[n * 4 + 2] = px * (0.7 + 0.6 * this.sz[i]) * (0.8 + 0.35 * Math.min(1, lum)); b[n * 4 + 3] = lum;
        n++;
      }
      return n;
    }
  }

  // ------------------------------------------------------------ lily pads, smooth and high-res
  // returns { pad, shadow } canvases sized for radius R (screen px)
  function buildPadSprites(R, seed, flower) {
    const rng = root.KoiScene.mulberry32(seed);
    const S = Math.ceil(R * 2 + 12), c = S / 2;
    const pad = document.createElement('canvas'); pad.width = pad.height = S;
    const g = pad.getContext('2d');
    const notch = rng() * Math.PI * 2, half = 0.2 + rng() * 0.1;
    const leaf = (ctx, r) => { ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, r, notch + half, notch - half + Math.PI * 2); ctx.closePath(); };
    const hue = 95 + rng() * 25, light = 32 + rng() * 8;
    const gr = g.createRadialGradient(c - R * 0.25, c - R * 0.3, R * 0.1, c, c, R);
    gr.addColorStop(0, `hsl(${hue}, 48%, ${light + 12}%)`); gr.addColorStop(0.7, `hsl(${hue}, 52%, ${light}%)`); gr.addColorStop(1, `hsl(${hue + 6}, 55%, ${light - 9}%)`);
    leaf(g, R); g.fillStyle = gr; g.fill();
    // veins
    g.save(); leaf(g, R - 1); g.clip();
    g.strokeStyle = `hsla(${hue - 10}, 60%, ${light + 22}%, 0.28)`; g.lineWidth = Math.max(0.8, R / 28);
    for (let k = 1; k < 14; k++) { const a = notch + half + (k / 14) * (Math.PI * 2 - half * 2); g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * R, c + Math.sin(a) * R); g.stroke(); }
    // a wet sheen on the side facing the light
    const sh = g.createRadialGradient(c - R * 0.35, c - R * 0.4, 0, c - R * 0.35, c - R * 0.4, R * 0.7);
    sh.addColorStop(0, 'rgba(255,255,255,0.22)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sh; g.fillRect(0, 0, S, S);
    g.restore();
    // a raised rim: darker edge, a thin bright lip on top
    leaf(g, R - 0.5); g.strokeStyle = `hsla(${hue + 10}, 50%, ${light - 14}%, 0.9)`; g.lineWidth = Math.max(1, R / 16); g.stroke();
    g.beginPath(); g.arc(c, c, R - R / 14, Math.PI * 1.05, Math.PI * 1.6); g.strokeStyle = 'rgba(230,255,200,0.35)'; g.lineWidth = Math.max(0.8, R / 22); g.stroke();
    if (flower) {
      const fx = c + Math.cos(notch + Math.PI) * R * 0.3, fy = c + Math.sin(notch + Math.PI) * R * 0.3, fr = R * 0.42, rot = rng() * 6;
      const petal = (n, len, wid, col, off) => {
        for (let k = 0; k < n; k++) {
          const a = rot + off + (k / n) * Math.PI * 2;
          g.save(); g.translate(fx, fy); g.rotate(a);
          const pg = g.createLinearGradient(0, 0, len, 0); pg.addColorStop(0, col[0]); pg.addColorStop(1, col[1]);
          g.fillStyle = pg; g.beginPath(); g.ellipse(len * 0.5, 0, len * 0.5, wid, 0, 0, Math.PI * 2); g.fill();
          g.restore();
        }
      };
      g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = R * 0.12;
      petal(9, fr, fr * 0.22, ['#f7a8c8', '#e2508e'], 0);
      g.shadowBlur = 0;
      petal(7, fr * 0.72, fr * 0.18, ['#ffe0ee', '#f58ab6'], 0.35);
      const cg = g.createRadialGradient(fx, fy, 0, fx, fy, fr * 0.22); cg.addColorStop(0, '#fff4a0'); cg.addColorStop(1, '#e8b830');
      g.fillStyle = cg; g.beginPath(); g.arc(fx, fy, fr * 0.2, 0, Math.PI * 2); g.fill();
    }
    // the soft shadow it casts on the water
    const shadow = document.createElement('canvas'); shadow.width = shadow.height = S + 24;
    const s2 = shadow.getContext('2d');
    s2.filter = `blur(${Math.max(2, R * 0.12)}px)`;
    s2.translate(12, 12); leaf(s2, R); s2.fillStyle = 'rgba(0,0,0,1)'; s2.fill();
    return { pad, shadow };
  }

  // floor: smooth sand with soft dark patches, darker where the pond gets deep (opaque)
  function buildFloor(w, h, theme, seed) {
    const { fbm, hash2 } = root.KoiScene;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), img = g.createImageData(w, h), d = img.data;
    const asp = w / h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, i = (y * w + x) * 4;
      const edge = Math.min(u * asp, (1 - u) * asp, v, 1 - v);
      let depth = Math.min(1, edge / 0.32);
      depth = depth * depth * (3 - 2 * depth);
      const patch = Math.max(0, Math.min(1, (fbm(x / 60, y / 60, seed) - 0.48) * 3));
      const grain = (hash2(x, y, seed) - 0.5) * 0.05 + (fbm(x / 9, y / 9, seed + 9) - 0.5) * 0.12;
      for (let k = 0; k < 3; k++) {
        const s = theme.sand[k] + (theme.sandDark[k] - theme.sand[k]) * (patch * 0.8 + depth * 0.35);
        d[i + k] = Math.max(0, Math.min(255, s * (1 + grain)));
      }
      d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  // ------------------------------------------------------------ lily pads (pixel art, moving smoothly)
  // A slow breeze makes each pad drift and turn; passing ripples carry it outward and make it bob;
  // a fish darting underneath bumps it. It always eases back home. Drawn by the GPU (drawSprites)
  // with nearest sampling, so the pixel art stays crisp while the motion is smooth.
  class Pads {
    // scenePads: from KoiScene.Scene (x, y, r, sprite, rot, ph, sp), positions in layer px;
    // s: canvas px per layer px
    constructor(water, scenePads, s) {
      this.s = s;
      this.list = scenePads.map((p) => {
        const sh = pixelPadShadow(p.sprite, s);
        return Object.assign(p, {
          ox: 0, oy: 0, vx: 0, vy: 0, a: 0, av: 0, z: 0,
          tex: water.makeTexture(p.sprite, true), shTex: water.makeTexture(sh), shW: sh.width, w: p.sprite.width * s,
          spShadow: { tex: null, x: 0, y: 0, w: 0, h: 0, rot: 0, tint: [1, 1, 1, 0.45] },
          spPad: { tex: null, x: 0, y: 0, w: 0, h: 0, rot: 0, tint: [1, 1, 1, 1] },
        });
      });
      this.out = [];
    }
    // swimmers: Fish objects with .cruise; layerH: layer height (world height 1000 maps to it)
    step(dt, t, ripples, swimmers, layerH, aspect) {
      const toW = 1000 / layerH;
      for (const p of this.list) {
        const w = rippleWave(ripples, (p.x + p.ox) * toW, (p.y + p.oy) * toW, aspect);
        const hx = Math.sin(t * 0.09 + p.ph) * 5 + Math.sin(t * 0.031 + p.ph * 2.1) * 4;
        const hy = Math.cos(t * 0.07 + p.ph * 1.7) * 4 + Math.sin(t * 0.026 + p.ph) * 3;
        const ha = Math.sin(t * 0.05 + p.ph * 1.3) * 0.35;
        p.vx += (w.ex * 22 - (p.ox - hx) * 0.9 - p.vx * 1.1) * dt;
        p.vy += (w.ey * 22 - (p.oy - hy) * 0.9 - p.vy * 1.1) * dt;
        p.av += ((w.ex * Math.sin(p.rot + p.a) - w.ey * Math.cos(p.rot + p.a)) * 0.8 - (p.a - ha) * 0.8 - p.av * 1.2) * dt;
        for (let i = 0; i < swimmers.length; i++) {
          const f = swimmers[i];
          if (!f.cruise || f.speed < f.cruise * 1.4) continue;
          const dx = f.x[0] - (p.x + p.ox), dy = f.y[0] - (p.y + p.oy);
          if (dx * dx + dy * dy < (p.r + 3) * (p.r + 3)) {
            p.vx += Math.cos(f.heading) * f.speed * 0.6 * dt; p.vy += Math.sin(f.heading) * f.speed * 0.6 * dt;
            p.av += (Math.random() - 0.5) * 2 * dt;
          }
        }
        p.ox += p.vx * dt; p.oy += p.vy * dt; p.a += p.av * dt;
        p.z += (w.h - p.z) * Math.min(1, 10 * dt);
      }
    }
    // the sprite list for Water.drawSprites (no allocation)
    sprites(tint) {
      const s = this.s, out = this.out;
      out.length = 0;
      for (const p of this.list) {
        const rot = p.rot + p.a, x = (p.x + p.ox) * s, y = (p.y + p.oy) * s;
        const bob = Math.max(-1.5, Math.min(1.5, p.z)), k = 1 + bob * 0.035, lift = 1 + bob * 0.35;
        const a = p.spShadow; a.tex = p.shTex; a.x = x + 2.2 * s * lift; a.y = y + 3.2 * s * lift; a.w = a.h = p.shW * k; a.rot = rot;
        const b = p.spPad; b.tex = p.tex; b.x = x; b.y = y; b.w = b.h = p.w * k; b.rot = rot; if (tint) b.tint = tint;
        out.push(a, b);
      }
      return out;
    }
  }

  // the pixel-art pad sprite as a soft blurred shadow, scaled up by s
  function pixelPadShadow(sprite, s) {
    const w = Math.ceil(sprite.width * s), pad = 16;
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = w;
    const tg = tmp.getContext('2d'); tg.imageSmoothingEnabled = false; tg.drawImage(sprite, 0, 0, w, w);
    tg.globalCompositeOperation = 'source-in'; tg.fillStyle = '#000'; tg.fillRect(0, 0, w, w);
    const c = document.createElement('canvas'); c.width = c.height = w + pad * 2;
    const g = c.getContext('2d'); g.filter = 'blur(' + Math.max(2, s * 1.3) + 'px)'; g.drawImage(tmp, pad, pad);
    return c;
  }

  root.KoiWater = { Water, buildFloor, makeRipple, rippleHeight, rippleWave, Plankton, Pads, buildPadSprites, pixelPadShadow };
})(this);
