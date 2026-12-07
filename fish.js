// fish.js - koi varieties, the spine-chain body, fins, cached disc sprites, and the pufferfish.
(function (root) {
  'use strict';
  const { makeCanvas, mulberry32, vnoise, hash2 } = root.KoiScene;

  const N = 14; // spine discs
  const PROFILE = [0.7, 0.86, 0.96, 1.0, 0.98, 0.93, 0.85, 0.76, 0.66, 0.55, 0.45, 0.36, 0.28, 0.22];
  const BODY = 0.84; // share of the length taken by the body (the rest is tail fin)
  const MAX_BEND = 0.34;

  // ---------------------------------------------------------- colours
  const WHITE = [246, 242, 233], RED = [212, 44, 34], BLACK = [30, 28, 34];
  const YELLOW = [242, 214, 58], ORANGE = [248, 122, 34];

  // n.a / n.b / n.c are per-fish seeded noise fields, n.r is a per-fish random 0..1
  const VARIETIES = {
    kohaku: {
      name: 'Kohaku', fin: [250, 246, 240], tip: [255, 160, 140], net: 0.08, netCol: null, metal: 0,
      paint(u, v, n) {
        if (u < 0.035 || u > 0.92) return WHITE;
        if (n.a(u * 3.6, v * 1.3) > 0.5) return RED;
        if (u < 0.2 && Math.abs(v) < 0.7 && n.b(u * 5, v * 2) > 0.38) return RED;
        return WHITE;
      },
    },
    tancho: {
      name: 'Tancho', fin: [250, 248, 244], tip: [176, 196, 214], net: 0.1, netCol: null, metal: 0,
      paint(u, v) {
        const du = (u - 0.11) / 0.085, dv = v / 0.62;
        return du * du + dv * dv < 1 ? RED : WHITE;
      },
    },
    sanke: {
      name: 'Sanke', fin: [248, 244, 238], tip: BLACK, net: 0.08, netCol: null, metal: 0,
      paint(u, v, n) {
        if (u > 0.18 && u < 0.9 && n.c(u * 11, v * 3.5) > 0.7) return BLACK;
        if (u < 0.035 || u > 0.92) return WHITE;
        if (n.a(u * 4.2, v * 1.6) > 0.56) return RED;
        if (u < 0.17 && Math.abs(v) < 0.6 && n.b(u * 5, v * 2) > 0.45) return RED;
        return WHITE;
      },
    },
    showa: {
      name: 'Showa', fin: [44, 40, 46], tip: [244, 240, 232], net: 0.12, netCol: [10, 10, 12], metal: 0,
      paint(u, v, n) {
        if (u < 0.17) {
          // red head split by a black lightning line
          if (Math.abs(v - 0.35 * Math.sin(u * 40 + n.r * 6)) < 0.14) return BLACK;
          return RED;
        }
        if (n.a(u * 3.8, v * 1.4) > 0.55) return RED;
        if (n.b(u * 4.4, v * 1.8) > 0.6) return WHITE;
        return BLACK;
      },
    },
    ogon: {
      name: 'Ogon', fin: [240, 192, 80], tip: [255, 242, 186], net: 0.22, netCol: [196, 132, 18], metal: 1,
      paint() { return [234, 178, 44]; },
    },
    platinum: {
      name: 'Platinum', fin: [238, 240, 242], tip: [150, 176, 204], net: 0.22, netCol: [176, 184, 196], metal: 1,
      paint() { return [234, 236, 238]; },
    },
    kigoi: {
      name: 'Kigoi', fin: [250, 236, 140], tip: [255, 254, 228], net: 0.12, netCol: [206, 174, 24], metal: 0.15,
      paint(u, v, n) {
        if (u < 0.2 + (n.a(v * 2, 3) - 0.5) * 0.06) return ORANGE;
        return [246, 230, 70];
      },
    },
    bekko: {
      name: 'Bekko', fin: [248, 246, 240], tip: BLACK, net: 0.08, netCol: null, metal: 0,
      paint(u, v, n) {
        if (u > 0.16 && u < 0.86 && Math.abs(v) < 0.62 && n.c(u * 9, v * 3.2) > 0.64) return BLACK;
        return WHITE;
      },
    },
    utsuri: {
      name: 'Utsuri', fin: [40, 36, 42], tip: null, net: 0.12, netCol: [8, 8, 10], metal: 0,
      paint(u, v, n) {
        const band = n.r < 0.5 ? WHITE : YELLOW;
        if (Math.abs(v) > 0.82) return BLACK;
        const s = Math.sin(u * Math.PI * 5.2 + n.r * 9 + (n.a(u * 2, v * 2) - 0.5) * 3);
        return s > 0.15 ? band : BLACK;
      },
    },
    kujaku: {
      name: 'Kujaku', fin: [236, 236, 232], tip: [252, 140, 48], net: 0.55, netCol: [40, 82, 156], metal: 1,
      paint(u, v, n) {
        if (n.a(u * 3.4, v * 1.4) > 0.47) return [248, 132, 40];
        return [236, 236, 230];
      },
    },
    goshiki: {
      name: 'Goshiki', fin: [92, 102, 130], tip: [242, 242, 242], net: 0.62, netCol: [22, 34, 76], metal: 0,
      paint(u, v, n) {
        if (n.a(u * 3.8, v * 1.5) > 0.52) return [196, 42, 40];
        return [118, 132, 160];
      },
    },
    asagi: {
      name: 'Asagi', fin: [238, 122, 52], tip: [255, 220, 176], net: 0.6, netCol: [48, 74, 108], metal: 0,
      paint(u, v) {
        if (u < 0.1) return [214, 226, 234];
        if (Math.abs(v) > 0.62 || (u < 0.18 && Math.abs(v) > 0.38)) return [238, 118, 44];
        return [116, 150, 180];
      },
    },
    chagoi: {
      name: 'Chagoi', fin: [150, 104, 60], tip: [218, 176, 116], net: 0.55, netCol: [84, 52, 24], metal: 0.2,
      paint() { return [142, 94, 50]; },
    },
    orenji: {
      name: 'Orenji', fin: [252, 150, 60], tip: [255, 230, 150], net: 0.16, netCol: [210, 86, 8], metal: 0.7,
      paint(u) { return u < 0.17 ? [204, 82, 14] : [252, 126, 28]; },
    },
  };
  const VARIETY_KEYS = Object.keys(VARIETIES);

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ---------------------------------------------------------- Fish
  class Fish {
    constructor(variety, len, seed) {
      // variety: a koi name from VARIETIES, or a species object (Feeding Frenzy) with the same
      // fields plus optional profile, body, pec, pecAt, pecSweep, pec2, tail, tailSpread, under, extras
      this.def = typeof variety === 'string' ? VARIETIES[variety] : variety;
      this.variety = typeof variety === 'string' ? variety : this.def.key;
      this.profile = this.def.profile || PROFILE;
      this.body = this.def.body || BODY;
      this.len = len;
      this.maxR = len * 0.135 * (this.def.wide || 1);
      this.seg = (len * this.body) / (N - 1);
      this.radii = new Float32Array(N);
      for (let i = 0; i < N; i++) this.radii[i] = Math.max(1.3, this.profile[i] * this.maxR);
      this.x = new Float32Array(N); this.y = new Float32Array(N);
      this.ang = new Float32Array(N); // segment angles (computed each step)
      this.heading = 0; this.speed = 0; this.phase = Math.random() * 6.28; this.paddle = Math.random() * 6.28;
      this.flick = 0; this.turnVel = 0;
      const rng = mulberry32(seed);
      const s1 = (rng() * 1e6) | 0, s2 = (rng() * 1e6) | 0, s3 = (rng() * 1e6) | 0;
      this.noise = {
        r: rng(),
        a: (x, y) => vnoise(x + 10, y + 10, s1),
        b: (x, y) => vnoise(x + 20, y + 20, s2),
        c: (x, y) => vnoise(x + 30, y + 30, s3),
      };
      const tip = this.def.tip || (this.noise.r < 0.5 ? WHITE : YELLOW);
      this.finStyle = `rgba(${this.def.fin[0]},${this.def.fin[1]},${this.def.fin[2]},0.82)`;
      this.tipStyle = `rgba(${tip[0]},${tip[1]},${tip[2]},0.92)`;
      this.buildSprites(seed);
    }

    halfWidthAt(u) { // u = 0 head .. 1 body end
      const f = clamp(u, 0, 1) * (N - 1), i = Math.min(N - 2, Math.floor(f)), t = f - i;
      return this.radii[i] + (this.radii[i + 1] - this.radii[i]) * t;
    }

    colorAt(u, v, bx, by, dist, r) {
      const d = this.def;
      const base = d.paint(clamp(u, 0, 1), clamp(v, -1, 1), this.noise);
      let cr = base[0], cg = base[1], cb = base[2];
      // scale net: a diamond lattice
      const ix = Math.round(bx), iy = Math.round(by) + 64;
      if (((ix + iy) & 3) === 0 || ((ix - iy) & 3) === 0) {
        const nc = d.netCol || [base[0] * 0.62, base[1] * 0.62, base[2] * 0.62];
        cr += (nc[0] - cr) * d.net; cg += (nc[1] - cg) * d.net; cb += (nc[2] - cb) * d.net;
      }
      let k = 1;
      if (u < 0.09) k *= 0.9; // darker head
      if (Math.abs(v) < 0.14 && u > 0.12 && u < 0.92) k *= 0.88; // back stripe
      if (Math.abs(v) > 0.7) k *= 0.9; // rounded sides
      if (dist > r - 0.9) k *= 0.8; // outline
      cr *= k; cg *= k; cb *= k;
      // shine line along the back
      if (v > -0.62 && v < -0.36 && u > 0.08 && u < 0.86) {
        const s = 0.16 + d.metal * 0.3;
        cr += (255 - cr) * s; cg += (255 - cg) * s; cb += (255 - cb) * s;
      }
      // metallic sparkle
      if (d.metal > 0 && hash2(ix, iy, 5) > 0.93) {
        const s = 0.28 * d.metal;
        cr += (255 - cr) * s; cg += (255 - cg) * s; cb += (255 - cb) * s;
      }
      return [cr, cg, cb];
    }

    buildSprites() {
      this.sprites = [];
      for (let i = 0; i < N; i++) {
        const r = this.radii[i], c = Math.ceil(r), s = c * 2 + 1;
        const cv = makeCanvas(s, s), ctx = cv.getContext('2d');
        const img = ctx.createImageData(s, s), dd = img.data;
        const ui = ((i / (N - 1)) * this.body * this.len);
        for (let py = 0; py < s; py++) for (let px = 0; px < s; px++) {
          const dx = px - c, dy = py - c, dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > r + 0.15) continue;
          const bx = ui - dx; // distance from the nose, in pond pixels
          const u = bx / (this.body * this.len);
          const v = dy / Math.max(1, this.halfWidthAt(u));
          let col = this.colorAt(u, v, bx, dy, dist, r);
          if (i === 0 && this.def.eyes !== false && dx >= r * 0.12 && dx <= r * 0.6 + 0.5 && Math.abs(Math.abs(dy) - r * 0.62) < 0.62) col = [16, 12, 14];
          const k = (py * s + px) * 4;
          dd[k] = col[0]; dd[k + 1] = col[1]; dd[k + 2] = col[2]; dd[k + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        this.sprites.push(cv);
      }
    }

    place(x, y, heading) {
      this.heading = heading;
      for (let i = 0; i < N; i++) {
        this.x[i] = x - Math.cos(heading) * this.seg * i;
        this.y[i] = y - Math.sin(heading) * this.seg * i;
        this.ang[i] = heading;
      }
    }

    get hx() { return this.x[0]; }
    get hy() { return this.y[0]; }

    // grow (Feeding Frenzy): new size and sprites, keeping the current pose of the spine
    resize(len) {
      this.len = len;
      this.maxR = len * 0.135 * (this.def.wide || 1);
      this.seg = (len * this.body) / (N - 1);
      for (let i = 0; i < N; i++) this.radii[i] = Math.max(1.3, this.profile[i] * this.maxR);
      for (let i = 1; i < N; i++) {
        this.x[i] = this.x[i - 1] - Math.cos(this.ang[i]) * this.seg;
        this.y[i] = this.y[i - 1] - Math.sin(this.ang[i]) * this.seg;
      }
      this.buildSprites();
    }

    // turn toward `desired` (radians) at most `rate` rad/s, ease speed toward `target`
    steer(desired, target, rate, accel, dt) {
      let da = desired - this.heading;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const step = clamp(da, -rate * dt, rate * dt);
      this.heading += step;
      this.turnVel = dt > 0 ? step / dt : 0;
      this.speed += (target - this.speed) * Math.min(1, accel * dt);
    }

    integrate(dt) {
      this.x[0] += Math.cos(this.heading) * this.speed * dt;
      this.y[0] += Math.sin(this.heading) * this.speed * dt;
      this.ang[0] = this.heading;
      for (let i = 1; i < N; i++) {
        const dx = this.x[i - 1] - this.x[i], dy = this.y[i - 1] - this.y[i];
        let a = Math.atan2(dy, dx);
        let diff = a - this.ang[i - 1];
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (diff > MAX_BEND) a = this.ang[i - 1] + MAX_BEND;
        else if (diff < -MAX_BEND) a = this.ang[i - 1] - MAX_BEND;
        this.ang[i] = a;
        this.x[i] = this.x[i - 1] - Math.cos(a) * this.seg;
        this.y[i] = this.y[i - 1] - Math.sin(a) * this.seg;
      }
      const rel = this.speed / (this.len * 0.4);
      this.phase += dt * (2.2 + rel * 5 + this.flick * 10);
      this.paddle += dt * (this.speed < this.len * 0.12 ? 5 : 2.5);
      if (this.flick > 0) this.flick = Math.max(0, this.flick - dt * 1.8);
    }

    wave(i) { // lateral swim offset of node i
      const amp = (0.28 + Math.min(1, this.speed / (this.len * 0.35)) * 0.6 + this.flick * 1.4) * this.maxR * 0.55;
      const t = i / (N - 1);
      return Math.sin(this.phase - i * 0.55) * amp * t * Math.sqrt(t);
    }

    drawShadow(ctx, dx, dy) {
      ctx.beginPath();
      for (let i = 0; i < N; i += 1) {
        const a = this.ang[i], w = this.wave(i);
        const x = this.x[i] - Math.sin(a) * w + dx, y = this.y[i] + Math.cos(a) * w + dy;
        ctx.moveTo(x + this.radii[i], y);
        ctx.arc(x, y, this.radii[i], 0, 6.2832);
      }
      ctx.fill();
    }

    drawFins(ctx) {
      const d = this.def;
      this.drawPectorals(ctx, d.pecAt || 2, d.pec === undefined ? 1 : d.pec, d.pecSweep === undefined ? 0.65 : d.pecSweep);
      if (d.pec2) this.drawPectorals(ctx, d.pec2At || 9, d.pec2, d.pecSweep === undefined ? 0.65 : d.pecSweep);
      if (d.tail === 0) return;
      this.drawTail(ctx, d.tail || 1, d.tailSpread || 0.5);
    }

    drawPectorals(ctx, i, scale, sweep) {
      if (!scale) return;
      const a = this.ang[i], r = this.radii[i];
      const ca = Math.cos(a), sa = Math.sin(a);
      const fl = this.maxR * 1.35 * scale, fw = this.maxR * 0.75 * Math.min(1.4, scale);
      for (let side = -1; side <= 1; side += 2) {
        const bx = this.x[i] - sa * r * 0.7 * side, by = this.y[i] + ca * r * 0.7 * side;
        const fa = a + side * (Math.PI / 2 + sweep + Math.sin(this.paddle + (side > 0 ? 0 : 1.2)) * 0.35);
        const tx = bx + Math.cos(fa) * fl, ty = by + Math.sin(fa) * fl;
        const p1x = bx + ca * fw * 0.5, p1y = by + sa * fw * 0.5;
        const p2x = bx - ca * fw * 0.5, p2y = by - sa * fw * 0.5;
        ctx.fillStyle = this.finStyle;
        ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(tx, ty); ctx.lineTo(p2x, p2y); ctx.closePath(); ctx.fill();
        ctx.fillStyle = this.tipStyle;
        ctx.beginPath();
        ctx.moveTo(p1x + (tx - p1x) * 0.6, p1y + (ty - p1y) * 0.6); ctx.lineTo(tx, ty);
        ctx.lineTo(p2x + (tx - p2x) * 0.6, p2y + (ty - p2y) * 0.6); ctx.closePath(); ctx.fill();
      }
    }

    drawTail(ctx, scale, spread) {
      // tail fin, flowing
      const j = N - 1, ta = this.ang[j] + Math.PI;
      const w = this.wave(j);
      const bx = this.x[j] - Math.sin(this.ang[j]) * w, by = this.y[j] + Math.cos(this.ang[j]) * w;
      const sway = Math.sin(this.phase - N * 0.55 - 0.6) * (0.35 + this.flick * 0.5);
      const tl = this.len * 0.25 * scale;
      const lA = ta + spread + sway, rA = ta - spread + sway, nA = ta + sway * 1.2;
      const lx = bx + Math.cos(lA) * tl, ly = by + Math.sin(lA) * tl;
      const rx = bx + Math.cos(rA) * tl, ry = by + Math.sin(rA) * tl;
      const nx = bx + Math.cos(nA) * tl * 0.62, ny = by + Math.sin(nA) * tl * 0.62;
      const px = -Math.sin(ta) * 1.2, py = Math.cos(ta) * 1.2;
      ctx.fillStyle = this.finStyle;
      ctx.beginPath(); ctx.moveTo(bx + px, by + py); ctx.lineTo(lx, ly); ctx.lineTo(nx, ny); ctx.lineTo(rx, ry); ctx.lineTo(bx - px, by - py); ctx.closePath(); ctx.fill();
      ctx.fillStyle = this.tipStyle;
      ctx.beginPath();
      ctx.moveTo(bx + (lx - bx) * 0.62, by + (ly - by) * 0.62); ctx.lineTo(lx, ly); ctx.lineTo(nx, ny); ctx.lineTo(rx, ry);
      ctx.lineTo(bx + (rx - bx) * 0.62, by + (ry - by) * 0.62); ctx.lineTo(bx + (nx - bx) * 0.75, by + (ny - by) * 0.75);
      ctx.closePath(); ctx.fill();
    }

    draw(ctx) {
      if (this.def.under) this.def.under(ctx, this);
      this.drawFins(ctx);
      for (let i = N - 1; i >= 0; i--) {
        const a = this.ang[i], w = this.wave(i);
        const ca = Math.cos(a), sa = Math.sin(a);
        const x = Math.round(this.x[i] - sa * w), y = Math.round(this.y[i] + ca * w);
        const spr = this.sprites[i], h = (spr.width - 1) / 2;
        ctx.setTransform(ca, sa, -sa, ca, x, y);
        ctx.drawImage(spr, -h, -h);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (this.def.extras) this.def.extras(ctx, this);
    }
  }

  // ---------------------------------------------------------- Pufferfish
  function buildPufferSprite(r, spiky) {
    const pad = spiky ? 3 : 1, c = Math.ceil(r) + pad, s = c * 2 + 1;
    const cv = makeCanvas(s, s), ctx = cv.getContext('2d');
    const img = ctx.createImageData(s, s), d = img.data;
    for (let py = 0; py < s; py++) for (let px = 0; px < s; px++) {
      const dx = px - c, dy = py - c, dist = Math.sqrt(dx * dx + dy * dy);
      let col = null;
      if (dist <= r) {
        const k = 1 + (-dx - dy) / (r * 4) - (dist / r) * 0.12;
        col = [224 * k, 198 * k, 122 * k];
        if (dist > r - 0.9) col = [150, 120, 64];
        else if (hash2(px, py, 91) > 0.82 && dist > 1.5) col = [126, 92, 48];
        // eyes, looking forward (+x)
        if (Math.abs(dx - r * 0.42) < 0.9 && Math.abs(Math.abs(dy) - r * 0.55) < 0.9) col = [250, 250, 240];
        if (Math.abs(dx - r * 0.52) < 0.55 && Math.abs(Math.abs(dy) - r * 0.55) < 0.55) col = [16, 16, 20];
        if (dx > r - 1.2 && Math.abs(dy) < 0.6) col = [120, 70, 50];
      } else if (spiky) {
        const a = Math.atan2(dy, dx);
        const spike = Math.abs(((a * 12 / (Math.PI * 2)) % 1 + 1) % 1 - 0.5) < 0.12;
        if (spike && dist <= r + 2.6) col = [170, 140, 76];
      }
      if (col) { const k = (py * s + px) * 4; d[k] = col[0]; d[k + 1] = col[1]; d[k + 2] = col[2]; d[k + 3] = 255; }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  class Puffer {
    constructor() {
      this.x = 0; this.y = 0; this.heading = 0; this.speed = 0; this.cruise = 5.5;
      this.puff = 0; this.hold = 0; this.phase = 0; this.len = 12; this.wander = 0;
      this.sprites = [];
      for (let r = 5; r <= 12; r++) this.sprites[r] = buildPufferSprite(r, r >= 8);
    }
    get hx() { return this.x; }
    get hy() { return this.y; }
    get radius() { return 6 + this.puff * 5.5; }
    puffUp(hold) { this.hold = Math.max(this.hold, hold || 2); }
    place(x, y, h) { this.x = x; this.y = y; this.heading = h; }
    steer(desired, target, rate, accel, dt) {
      let da = desired - this.heading;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      this.heading += clamp(da, -rate * dt, rate * dt);
      this.speed += (target - this.speed) * Math.min(1, accel * dt);
    }
    integrate(dt) {
      const slow = 1 - this.puff * 0.7;
      this.x += Math.cos(this.heading) * this.speed * slow * dt;
      this.y += Math.sin(this.heading) * this.speed * slow * dt;
      this.phase += dt * 9;
      if (this.hold > 0) { this.hold -= dt; this.puff = Math.min(1, this.puff + dt * 5); }
      else this.puff = Math.max(0, this.puff - dt * 0.6);
    }
    drawShadow(ctx, dx, dy) {
      ctx.beginPath(); ctx.arc(this.x + dx * 1.2, this.y + dy * 1.2, this.radius, 0, 6.2832); ctx.fill();
    }
    draw(ctx) {
      const r = Math.round(this.radius), spr = this.sprites[Math.max(5, Math.min(12, r))];
      const ca = Math.cos(this.heading), sa = Math.sin(this.heading);
      const x = Math.round(this.x), y = Math.round(this.y);
      // little tail and fluttering side fins
      ctx.fillStyle = 'rgba(214,180,100,0.9)';
      const tx = x - ca * (r + 0.5), ty = y - sa * (r + 0.5), sw = Math.sin(this.phase) * 0.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - Math.cos(this.heading + 0.6 + sw) * 4, ty - Math.sin(this.heading + 0.6 + sw) * 4);
      ctx.lineTo(tx - Math.cos(this.heading - 0.6 + sw) * 4, ty - Math.sin(this.heading - 0.6 + sw) * 4);
      ctx.closePath(); ctx.fill();
      const fl = Math.sin(this.phase * 1.7) * 0.5;
      for (let side = -1; side <= 1; side += 2) {
        const bx = x - sa * r * side * 0.9, by = y + ca * r * side * 0.9;
        const fa = this.heading + side * (Math.PI / 2 + 0.3 + fl);
        ctx.beginPath(); ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(fa) * 3 + ca, by + Math.sin(fa) * 3 + sa);
        ctx.lineTo(bx + Math.cos(fa) * 3 - ca * 1.5, by + Math.sin(fa) * 3 - sa * 1.5);
        ctx.closePath(); ctx.fill();
      }
      const h = (spr.width - 1) / 2;
      ctx.setTransform(ca, sa, -sa, ca, x, y);
      ctx.drawImage(spr, -h, -h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }

  root.KoiFish = { Fish, Puffer, VARIETIES, VARIETY_KEYS, N, PROFILE, BODY };
})(this);
