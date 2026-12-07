// scene.js - everything in the pond that isn't a fish: sand, water, moving light
// (caustics), lily pads, garden stones, fireflies, ripples, bubbles and Day track light.
// Shared by the wallpaper (pond.js) and Feeding Frenzy (game.js).
(function (root) {
  'use strict';

  // Fill the window with water colour immediately, before anything else loads.
  try {
    const t = root.koi && root.koi.init && root.koi.init.settings && root.koi.init.settings.theme;
    const bg = { turquoise: '#2fcfc6', deep: '#16609f', night: '#0b2140', garden: '#3c8a6a' }[t];
    if (bg) document.documentElement.style.background = document.body ? (document.body.style.background = bg) : bg;
  } catch (_) {}

  // ------------------------------------------------------------ themes
  const THEMES = {
    turquoise: {
      sand: [240, 214, 156], sandDark: [204, 172, 112], water: [0, 200, 224], deep: [0, 146, 190], waterA: 0.64,
      caustic: [220, 255, 250], causticA: 0.42, veil: [0, 190, 215], veilA: 0.06, shadow: '#00404a',
      ripple: 'rgba(235,255,252,1)', fireflies: false, stones: false, nightNative: false,
    },
    deep: {
      sand: [196, 184, 150], sandDark: [150, 138, 108], water: [18, 92, 166], deep: [8, 40, 104], waterA: 0.66,
      caustic: [150, 214, 255], causticA: 0.36, veil: [14, 70, 150], veilA: 0.18, shadow: '#001028',
      ripple: 'rgba(200,232,255,1)', fireflies: false, stones: false, nightNative: false,
    },
    night: {
      sand: [118, 116, 108], sandDark: [84, 84, 80], water: [10, 32, 66], deep: [4, 12, 34], waterA: 0.72,
      caustic: [170, 196, 255], causticA: 0.2, veil: [10, 26, 64], veilA: 0.26, shadow: '#000814',
      ripple: 'rgba(190,210,255,1)', fireflies: true, stones: false, nightNative: true,
    },
    garden: {
      sand: [176, 156, 112], sandDark: [124, 110, 80], water: [56, 140, 104], deep: [26, 92, 70], waterA: 0.58,
      caustic: [216, 252, 204], causticA: 0.34, veil: [50, 120, 90], veilA: 0.14, shadow: '#082414',
      ripple: 'rgba(225,255,230,1)', fireflies: false, stones: true, nightNative: false,
    },
  };

  // ------------------------------------------------------------ helpers
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(x, y, seed) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 982451653)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
    const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, seed) {
    return vnoise(x, y, seed) * 0.5 + vnoise(x * 2.03, y * 2.03, seed + 1) * 0.3 + vnoise(x * 4.1, y * 4.1, seed + 2) * 0.2;
  }
  function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; }
  function rgb(c, a) { return a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }

  function insideAny(screens, x, y, inset) {
    for (let i = 0; i < screens.length; i++) {
      const s = screens[i];
      if (x >= s.x + inset && x < s.x + s.w - inset && y >= s.y + inset && y < s.y + s.h - inset) return true;
    }
    return false;
  }
  function screenAt(screens, x, y) {
    for (let i = 0; i < screens.length; i++) {
      const s = screens[i];
      if (x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h) return s;
    }
    return null;
  }

  // ------------------------------------------------------------ background (sand + water), pre-rendered once per theme
  function buildBackground(W, H, screens, T, seed) {
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H);
    const d = img.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (!insideAny(screens, x + 0.5, y + 0.5, 0)) { d[i + 3] = 255; continue; }
        const n = fbm(x / 26, y / 26, seed);
        const pk = smooth(0.5, 0.68, fbm(x / 70 + 37, y / 70 - 11, seed + 7));
        const depth = vnoise(x / 150, y / 150, seed + 13);
        const g = hash2(x, y, seed + 5);
        const pebble = g > 0.994 ? 0.78 : g < 0.004 ? 1.1 : 1;
        const shade = (n - 0.5) * 26 + (g - 0.5) * 10;
        for (let k = 0; k < 3; k++) {
          let sand = lerp(T.sand[k], T.sandDark[k], pk * 0.75) + shade;
          sand *= pebble;
          const water = lerp(T.water[k], T.deep[k], depth * 0.55);
          d[i + k] = lerp(sand, water, T.waterA);
        }
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // ------------------------------------------------------------ caustics: tileable drifting Voronoi, pre-rendered frames
  // 48 frames over one slow loop: each step moves the light net by under a pond pixel, so it
  // morphs smoothly instead of jumping (no sliding offsets: those move in whole 3-point steps)
  const CT = 96, CF = 48, CG = 4, CELL = CT / CG, CLOOP = 9; // seconds per loop
  let causticMasks = null;
  function buildCausticMasks(seed) {
    const rng = mulberry32(seed);
    const pts = [];
    for (let i = 0; i < CG * CG; i++) {
      pts.push({ bx: (0.2 + rng() * 0.6) * CELL, by: (0.2 + rng() * 0.6) * CELL, r: 3 + rng() * 4, ph: rng() * Math.PI * 2, k: rng() < 0.5 ? 1 : -1 });
    }
    const masks = [];
    const px = new Float32Array(CG * CG), py = new Float32Array(CG * CG);
    for (let f = 0; f < CF; f++) {
      const ang = (f / CF) * Math.PI * 2;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        px[i] = p.bx + Math.cos(ang * p.k + p.ph) * p.r;
        py[i] = p.by + Math.sin(ang * p.k + p.ph) * p.r;
      }
      const m = new Uint8Array(CT * CT);
      for (let y = 0; y < CT; y++) {
        for (let x = 0; x < CT; x++) {
          const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
          let f1 = 1e9, f2 = 1e9;
          for (let j = -1; j <= 1; j++) {
            for (let i = -1; i <= 1; i++) {
              const ncx = cx + i, ncy = cy + j;
              const wi = ((ncy % CG) + CG) % CG * CG + ((ncx % CG) + CG) % CG;
              const qx = ncx * CELL + px[wi], qy = ncy * CELL + py[wi];
              const dd = Math.hypot(qx - x - 0.5, qy - y - 0.5);
              if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd;
            }
          }
          const b = 1 - (f2 - f1) / 3.2;
          m[y * CT + x] = b > 0 ? Math.pow(b, 1.6) * 255 : 0;
        }
      }
      masks.push(m);
    }
    return masks;
  }
  function buildCausticPatterns(ctx, T) {
    if (!causticMasks) causticMasks = buildCausticMasks(1234);
    return causticMasks.map((m) => {
      const c = makeCanvas(CT, CT);
      const cx = c.getContext('2d');
      const img = cx.createImageData(CT, CT);
      for (let i = 0; i < m.length; i++) {
        img.data[i * 4] = T.caustic[0]; img.data[i * 4 + 1] = T.caustic[1]; img.data[i * 4 + 2] = T.caustic[2];
        img.data[i * 4 + 3] = m[i] * T.causticA;
      }
      cx.putImageData(img, 0, 0);
      return ctx.createPattern(c, 'repeat');
    });
  }

  // ------------------------------------------------------------ lily pads
  function buildPadSprite(r, rng, flower) {
    const s = r * 2 + 3, c = makeCanvas(s, s), ctx = c.getContext('2d');
    const img = ctx.createImageData(s, s), d = img.data;
    const notch = rng() * Math.PI * 2, notchHalf = 0.22 + rng() * 0.12;
    const base = [62 + rng() * 20, 140 + rng() * 25, 52 + rng() * 15];
    const cx = s / 2, cy = s / 2;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, dist = Math.hypot(dx, dy);
      if (dist > r) continue;
      const a = Math.atan2(dy, dx);
      let da = Math.abs(((a - notch + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (da < notchHalf && dist > 1.2) continue;
      let k = 1;
      if (dist > r - 1.2) k = 0.72; // rim
      else if (Math.abs(Math.sin((a - notch) * 4.5)) < 0.13 && dist > 2) k = 1.16; // veins
      k *= 1 + (-(dx + dy) / (r * 2)) * 0.18; // light from top-left
      k *= 0.95 + hash2(x, y, 77) * 0.1;
      const i = (y * s + x) * 4;
      d[i] = Math.min(255, base[0] * k); d[i + 1] = Math.min(255, base[1] * k); d[i + 2] = Math.min(255, base[2] * k); d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    if (flower) {
      // a small pink water lily on the pad
      const fr = Math.max(2.5, r * 0.42);
      const fx = cx + Math.cos(notch + Math.PI) * r * 0.32, fy = cy + Math.sin(notch + Math.PI) * r * 0.32;
      const fimg = ctx.getImageData(0, 0, s, s), fd = fimg.data;
      const rot = rng() * 6;
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
        const dx = x + 0.5 - fx, dy = y + 0.5 - fy, dist = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx) + rot;
        const edge = fr * (0.55 + 0.45 * Math.abs(Math.cos(a * 3)));
        if (dist > edge) continue;
        const i = (y * s + x) * 4;
        let col;
        if (dist < 1.3) col = [255, 214, 70];
        else if (dist < edge * 0.55) col = [255, 196, 222];
        else col = dist > edge - 0.9 ? [214, 92, 150] : [246, 140, 186];
        fd[i] = col[0]; fd[i + 1] = col[1]; fd[i + 2] = col[2]; fd[i + 3] = 255;
      }
      ctx.putImageData(fimg, 0, 0);
    }
    return c;
  }

  function buildPads(screens, rng) {
    const pads = [];
    for (const s of screens) {
      const n = 4 + Math.floor(rng() * 3); // 4 to 6 per screen
      let tries = 0;
      while (pads.filter((p) => p.screen === s).length < n && tries++ < 200) {
        const r = Math.round(8 + rng() * 7);
        // keep clear of the very edge, the centre (where dances happen) and the icon column on the primary screen
        const x = s.x + r + 6 + rng() * (s.w - 2 * r - 12);
        const y = s.y + r + 6 + rng() * (s.h - 2 * r - 12);
        const cxn = (x - s.x) / s.w - 0.5, cyn = (y - s.y) / s.h - 0.5;
        if (Math.abs(cxn) < 0.22 && Math.abs(cyn) < 0.25) continue;
        if (s.primary && (x - s.x) < s.w * 0.12) continue;
        if (pads.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + 8)) continue;
        const flower = rng() < 0.45;
        pads.push({ screen: s, x, y, r, sprite: buildPadSprite(r, rng, flower), rot: rng() * 6.28, ph: rng() * 6.28, sp: 0.2 + rng() * 0.25 });
      }
    }
    return pads;
  }

  // ------------------------------------------------------------ garden stones along the outer edges
  function buildStones(W, H, screens, rng) {
    const c = makeCanvas(W, H), ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H), d = img.data;
    const stones = [];
    const outer = (x, y) => !insideAny(screens, x, y, 0);
    for (const s of screens) {
      const edges = [
        [s.x, s.y, 1, 0, s.w, 0, -1], [s.x, s.y + s.h, 1, 0, s.w, 0, 1],
        [s.x, s.y, 0, 1, s.h, -1, 0], [s.x + s.w, s.y, 0, 1, s.h, 1, 0],
      ];
      for (const [ex, ey, dx, dy, len, nx, ny] of edges) {
        let t = rng() * 10;
        while (t < len) {
          const x = ex + dx * t, y = ey + dy * t;
          if (outer(x + nx * 3, y + ny * 3) && rng() < 0.75) {
            const rx = 5 + rng() * 9, ry = 4 + rng() * 6;
            stones.push({ x: x - nx * rng() * 3, y: y - ny * rng() * 3, rx: dx ? rx : ry, ry: dx ? ry : rx, tone: 0.8 + rng() * 0.35, moss: rng() });
          }
          t += 7 + rng() * 9;
        }
      }
    }
    for (const st of stones) {
      const x0 = Math.max(0, Math.floor(st.x - st.rx - 2)), x1 = Math.min(W, Math.ceil(st.x + st.rx + 2));
      const y0 = Math.max(0, Math.floor(st.y - st.ry - 2)), y1 = Math.min(H, Math.ceil(st.y + st.ry + 2));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        if (!insideAny(screens, x + 0.5, y + 0.5, 0)) continue;
        const ux = (x + 0.5 - st.x) / st.rx, uy = (y + 0.5 - st.y) / st.ry;
        const r2 = ux * ux + uy * uy;
        if (r2 > 1) {
          // soft dark contact shadow in the water
          if (r2 < 1.5) { const i = (y * W + x) * 4; if (d[i + 3] < 70) { d[i] = 10; d[i + 1] = 30; d[i + 2] = 20; d[i + 3] = 70; } }
          continue;
        }
        const light = 1 + (-ux - uy) * 0.18 - r2 * 0.25;
        const n = hash2(x, y, 31);
        let col = [128 * st.tone, 126 * st.tone, 116 * st.tone];
        if (st.moss > 0.35 && vnoise(x / 4, y / 4, 9) > 0.62 - st.moss * 0.2) col = [86, 124, 58];
        const i = (y * W + x) * 4;
        d[i] = col[0] * light * (0.94 + n * 0.12);
        d[i + 1] = col[1] * light * (0.94 + n * 0.12);
        d[i + 2] = col[2] * light * (0.94 + n * 0.12);
        d[i + 3] = r2 > 0.86 ? 230 : 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // ------------------------------------------------------------ sprites: rings, bubbles, glow
  const ringCache = [];
  function ringSprite(r) {
    r = Math.max(1, Math.min(200, Math.round(r)));
    if (ringCache[r]) return ringCache[r];
    const s = r * 2 + 3, c = makeCanvas(s, s), ctx = c.getContext('2d');
    const img = ctx.createImageData(s, s), d = img.data, cc = s / 2;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dist = Math.hypot(x + 0.5 - cc, y + 0.5 - cc);
      if (Math.abs(dist - r) < 0.55) { const i = (y * s + x) * 4; d[i] = 240; d[i + 1] = 255; d[i + 2] = 252; d[i + 3] = 255; }
    }
    ctx.putImageData(img, 0, 0);
    ringCache[r] = c;
    return c;
  }
  const bubbleCache = [];
  function bubbleSprite(r) {
    r = Math.max(1, Math.min(4, Math.round(r)));
    if (bubbleCache[r]) return bubbleCache[r];
    const s = r * 2 + 2, c = makeCanvas(s, s), ctx = c.getContext('2d');
    const img = ctx.createImageData(s, s), d = img.data, cc = s / 2;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dist = Math.hypot(x + 0.5 - cc, y + 0.5 - cc);
      const i = (y * s + x) * 4;
      if (dist <= r + 0.3) {
        const rim = dist > r - 0.8;
        d[i] = 235; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = rim ? 210 : 60;
      }
    }
    // highlight
    const hi = ((Math.floor(cc - r * 0.4)) * s + Math.floor(cc - r * 0.4)) * 4;
    d[hi] = d[hi + 1] = d[hi + 2] = 255; d[hi + 3] = 255;
    ctx.putImageData(img, 0, 0);
    bubbleCache[r] = c;
    return c;
  }
  let glow = null;
  function glowSprite() {
    if (glow) return glow;
    const s = 15, c = makeCanvas(s, s), ctx = c.getContext('2d');
    const img = ctx.createImageData(s, s), d = img.data;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dist = Math.hypot(x - 7, y - 7);
      const a = dist < 1.2 ? 255 : Math.max(0, 1 - dist / 7.4) ** 2 * 190;
      const i = (y * s + x) * 4;
      d[i] = 255; d[i + 1] = dist < 0.8 ? 255 : 236; d[i + 2] = dist < 0.8 ? 200 : 120; d[i + 3] = a;
    }
    ctx.putImageData(img, 0, 0);
    glow = c;
    return c;
  }

  // ------------------------------------------------------------ Scene
  class Scene {
    constructor(W, H, screens, seed) {
      this.W = W; this.H = H; this.screens = screens; this.seed = seed || 7;
      this.themeKey = null; this.T = null;
      this.bg = null; this.prevBg = null; this.fade = 0;
      this.patterns = null; this.stones = null;
      this.pads = buildPads(screens, mulberry32(this.seed + 3));
      // particle pools (no allocation while running)
      this.ripples = []; for (let i = 0; i < 96; i++) this.ripples.push({ on: false, x: 0, y: 0, r: 0, max: 0, age: 0, life: 1, a: 1 });
      this.bubbles = []; for (let i = 0; i < 128; i++) this.bubbles.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, r: 1, age: 0, life: 1, ph: 0, pop: true });
      this.flies = [];
      const rng = mulberry32(this.seed + 11);
      for (const s of screens) for (let i = 0; i < 16; i++) {
        this.flies.push({ s, x: s.x + rng() * s.w, y: s.y + rng() * s.h, vx: 0, vy: 0, ph: rng() * 6.28, sp: 0.4 + rng() * 0.9 });
      }
      this.light = null; this.lightStrength = 1;
      this.mulStyle = '#fff'; this.glowStyle = 'rgba(0,0,0,0)'; this.glowA = 0; this.night = 0;
      this.shadowDx = 3; this.shadowDy = 4; this.shadowA = 0.22;
      this.bubbleTimer = 0;
    }

    setTheme(key, ctx, crossfade) {
      if (key === this.themeKey) return;
      const T = THEMES[key] || THEMES.turquoise;
      const t0 = performance.now();
      if (crossfade && this.bg) { this.prevBg = this.bg; this.fade = 1; }
      this.themeKey = key; this.T = T;
      this.bg = buildBackground(this.W, this.H, this.screens, T, this.seed);
      this.patterns = buildCausticPatterns(ctx, T);
      this.stones = T.stones ? buildStones(this.W, this.H, this.screens, mulberry32(this.seed + 21)) : null;
      this.veilStyle = rgb(T.veil, T.veilA);
      this.shadowStyle = T.shadow;
      this.buildMs = Math.round(performance.now() - t0);
    }

    // light from KoiSun.lightAt(); strength 0..1; null = no day tracking
    setLight(light, strength) {
      if (!light) {
        this.light = null; this.night = this.T && this.T.fireflies ? 1 : 0;
        this.shadowDx = 3; this.shadowDy = 4; this.shadowA = 0.22; this.glowA = 0;
        return;
      }
      if (this.T && this.T.nightNative) strength *= 0.45;
      const m = light.mul.map((v) => 255 - (255 - v) * strength);
      this.light = light; this.lightStrength = strength;
      this.mulStyle = rgb(m);
      this.isWhite = m[0] > 252 && m[1] > 252 && m[2] > 252;
      this.glowA = light.glowA * strength;
      this.glowStyle = rgb(light.glow, this.glowA);
      this.night = Math.max(light.night, this.T && this.T.fireflies ? 1 : 0);
      this.shadowDx = light.shadowDx; this.shadowDy = light.shadowDy; this.shadowA = light.shadowA;
    }

    inside(x, y, inset) { return insideAny(this.screens, x, y, inset || 0); }
    screenAt(x, y) { return screenAt(this.screens, x, y); }

    ripple(x, y, max, life, alpha) {
      for (const r of this.ripples) if (!r.on) {
        r.on = true; r.x = x; r.y = y; r.r = 1; r.max = max; r.age = 0; r.life = life || 1.6; r.a = alpha || 0.7;
        return r;
      }
      return null;
    }
    bubble(x, y, r) {
      for (const b of this.bubbles) if (!b.on) {
        // seen from above, a rising bubble drifts and wobbles, swells as it nears the surface, then pops
        b.on = true; b.x = x; b.y = y; b.r = r || 1; b.age = 0; b.life = 2.6 + Math.random() * 2.2;
        b.vx = (Math.random() - 0.5) * 4; b.vy = (Math.random() - 0.5) * 4 - 1.5;
        b.ph = Math.random() * 6.28; b.pop = Math.random() < 0.7;
        return b;
      }
      return null;
    }

    update(dt, t) {
      if (this.fade > 0) { this.fade -= dt / 2.5; if (this.fade <= 0) { this.fade = 0; this.prevBg = null; } }
      for (const r of this.ripples) if (r.on) {
        r.age += dt;
        if (r.age >= r.life) { r.on = false; continue; }
        r.r = 1 + (r.max - 1) * (1 - Math.pow(1 - r.age / r.life, 1.7));
      }
      for (const b of this.bubbles) if (b.on) {
        b.age += dt;
        if (b.age >= b.life) {
          b.on = false;
          if (b.pop) this.ripple(b.x, b.y, 3 + b.r, 0.55, 0.5);
          continue;
        }
        b.x += (b.vx + Math.cos(b.age * 3.1 + b.ph) * 2.2) * dt;
        b.y += (b.vy + Math.sin(b.age * 2.3 + b.ph) * 1.6) * dt;
      }
      // ambient bubbles rising from the sand
      this.bubbleTimer -= dt;
      if (this.bubbleTimer <= 0) {
        this.bubbleTimer = 0.8 + Math.random() * 1.6;
        const s = this.screens[(Math.random() * this.screens.length) | 0];
        const x = s.x + Math.random() * s.w, y = s.y + Math.random() * s.h;
        for (let i = 0; i < 1 + (Math.random() * 3 | 0); i++) this.bubble(x + (Math.random() - 0.5) * 4, y + (Math.random() - 0.5) * 4, 1 + (Math.random() < 0.3));
      }
      if (this.night > 0.05) {
        for (const f of this.flies) {
          f.ph += dt * f.sp;
          f.vx += (Math.random() - 0.5) * 20 * dt; f.vy += (Math.random() - 0.5) * 20 * dt;
          f.vx *= 0.98; f.vy *= 0.98;
          f.x += f.vx * dt; f.y += f.vy * dt;
          const s = f.s;
          if (f.x < s.x + 4) f.vx += 6 * dt; if (f.x > s.x + s.w - 4) f.vx -= 6 * dt;
          if (f.y < s.y + 4) f.vy += 6 * dt; if (f.y > s.y + s.h - 4) f.vy -= 6 * dt;
        }
      }
    }

    // --- drawing, in order: drawBottom -> (fish shadows, fish) -> drawWater -> drawSurface -> drawLight
    drawBottom(ctx, t) {
      if (this.prevBg && this.fade > 0) {
        ctx.drawImage(this.prevBg, 0, 0);
        ctx.globalAlpha = 1 - this.fade;
        ctx.drawImage(this.bg, 0, 0);
        ctx.globalAlpha = 1;
      } else ctx.drawImage(this.bg, 0, 0);
      // lily pad shadows on the sand
      ctx.fillStyle = this.shadowStyle;
      ctx.globalAlpha = this.shadowA * 0.8;
      for (const p of this.pads) {
        ctx.beginPath();
        ctx.arc(p.x + this.shadowDx * 2.2, p.y + this.shadowDy * 2.2, p.r, 0, 6.2832);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawWater(ctx, t) {
      // a thin layer of water over the fish, then the moving light on top
      ctx.fillStyle = this.veilStyle;
      ctx.fillRect(0, 0, this.W, this.H);
      const pats = this.patterns;
      const f = Math.floor((t / CLOOP) * CF) % CF;
      ctx.fillStyle = pats[f];
      ctx.fillRect(0, 0, this.W, this.H);
      // a fainter second net, shifted and running the other way, so the light never looks tiled
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = pats[(CF - f + CF / 3) % CF];
      ctx.setTransform(1, 0, 0, 1, 37, 51);
      ctx.fillRect(-37, -51, this.W, this.H);
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    drawSurface(ctx, t) {
      for (const r of this.ripples) if (r.on) {
        const spr = ringSprite(r.r);
        ctx.globalAlpha = r.a * (1 - r.age / r.life);
        ctx.drawImage(spr, Math.round(r.x - spr.width / 2), Math.round(r.y - spr.height / 2));
      }
      for (const b of this.bubbles) if (b.on) {
        const k = b.age / b.life;
        const spr = bubbleSprite(b.r + (k > 0.45 ? 1 : 0) + (k > 0.85 ? 1 : 0));
        ctx.globalAlpha = k < 0.12 ? k / 0.12 : k > 0.94 ? (1 - k) / 0.06 : 1;
        ctx.drawImage(spr, Math.round(b.x - spr.width / 2), Math.round(b.y - spr.height / 2));
      }
      ctx.globalAlpha = 1;
      for (const p of this.pads) {
        const a = p.rot + Math.sin(t * p.sp + p.ph) * 0.07;
        const ca = Math.cos(a), sa = Math.sin(a);
        const x = Math.round(p.x + Math.sin(t * p.sp * 0.7 + p.ph) * 0.8), y = Math.round(p.y + Math.cos(t * p.sp * 0.6 + p.ph) * 0.8);
        ctx.setTransform(ca, sa, -sa, ca, x, y);
        ctx.drawImage(p.sprite, -p.sprite.width / 2, -p.sprite.height / 2);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (this.stones) ctx.drawImage(this.stones, 0, 0);
    }

    drawLight(ctx, t) {
      if (this.light && !this.isWhite) {
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = this.mulStyle;
        ctx.fillRect(0, 0, this.W, this.H);
        ctx.globalCompositeOperation = 'source-over';
      }
      if (this.light && this.glowA > 0.005) {
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = this.glowStyle;
        ctx.fillRect(0, 0, this.W, this.H);
        ctx.globalCompositeOperation = 'source-over';
      }
      if (this.night > 0.05) {
        const g = glowSprite();
        ctx.globalCompositeOperation = 'lighter';
        for (const f of this.flies) {
          const blink = Math.pow(Math.max(0, Math.sin(f.ph)), 2);
          if (blink < 0.03) continue;
          ctx.globalAlpha = blink * this.night;
          ctx.drawImage(g, Math.round(f.x) - 7, Math.round(f.y) - 7);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  root.KoiScene = { Scene, THEMES, mulberry32, hash2, vnoise, fbm, smooth, makeCanvas, rgb, insideAny, ringSprite };
})(this);
