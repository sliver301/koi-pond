// pond.js - the wallpaper page: fish brains, feeding, cursor, dances, the frame loop.
// The water is drawn by water.js (WebGL, full resolution); fish, pellets and the pufferfish are
// pixel art in a small layer on top of it; lily pads are pixel sprites moving smoothly.
(function () {
  'use strict';
  const { Scene, makeCanvas } = window.KoiScene;
  const { Fish, Puffer, VARIETIES, VARIETY_KEYS, N } = window.KoiFish;
  const { Water, buildFloor, makeRipple, Plankton, Pads } = window.KoiWater;

  // the three dark looks (tuned by you in the previews)
  const THEMES = {
    moonlit: { name: 'Moonlit depths', sand: [64, 78, 90], sandDark: [30, 40, 54], shallow: [52, 140, 170], mid: [12, 56, 110], deep: [1, 6, 22], sky: [130, 160, 220], caus: [0.6, 0.8, 1.0], sun: [-0.15, -0.18, 0.97], sunUv: [0.15, 0.14], night: true,
      v: { depth: 4.5, glow: 1.09, grad: 1.0, net: 0.64, plank: 0, wake: 1.0, fishGlow: 0.21, moon: 0.25, refl: 0 } },
    biolum: { name: 'Bioluminescent', sand: [44, 60, 66], sandDark: [20, 30, 38], shallow: [16, 120, 128], mid: [6, 40, 78], deep: [0, 3, 12], sky: [40, 64, 120], caus: [0.35, 1.0, 0.88], sun: [0.12, -0.15, 0.98], sunUv: [0.8, 0.2], night: true,
      v: { depth: 4.5, glow: 1.01, grad: 0.9, net: 1.05, plank: 0, wake: 1.2, fishGlow: 0.2, moon: 0.84, refl: 0 } },
    twilight: { name: 'Twilight', sand: [86, 80, 98], sandDark: [46, 40, 62], shallow: [70, 140, 175], mid: [40, 52, 120], deep: [14, 6, 42], sky: [160, 120, 210], caus: [0.85, 0.75, 1.0], sun: [0.1, -0.2, 0.97], sunUv: [0.7, 0.1], night: true,
      v: { depth: 4.5, glow: 0.9, grad: 0.85, net: 1.25, plank: 0.68, wake: 0.9, fishGlow: 0.1, moon: 0.59, refl: 0.1 } },
  };
  function themeOf(key) { return THEMES[key] || THEMES.moonlit; }

  // Runs inside Electron (window.koi from preload) or standalone in a browser for testing:
  //   index.html#screens=dual|mixed&theme=night&day=off|tint|auto&time=2026-11-30T17:00&fish=24&showcase&feed
  const HASH = new URLSearchParams(location.hash.slice(1));
  const LAYOUTS = {
    single: [{ x: 0, y: 0, w: 1, h: 1, primary: true }],
    dual: [{ x: 0, y: 0, w: 0.5, h: 1, primary: true }, { x: 0.5, y: 0, w: 0.5, h: 1 }],
    // a 1920x1080 primary beside a taller 1440x2560 portrait screen, offset down: leaves dead corners
    mixed: [{ x: 0, y: 0.25, w: 1920 / 3360, h: 1080 / 2560, primary: true }, { x: 1920 / 3360, y: 0, w: 1440 / 3360, h: 1 }],
  };
  const koi = window.koi || {
    init: {
      version: 'dev', saver: false, sleeping: false,
      screens: LAYOUTS[HASH.get('screens')] || LAYOUTS.single,
      settings: {
        fishCount: +(HASH.get('fish') || 16), puffer: true, theme: HASH.get('theme') || 'moonlit',
      },
    },
    on() {},
    send(ch, d) {
      if (ch === 'snapshot-data') { const img = new Image(); img.src = d.data; img.style.cssText = 'position:absolute;left:0;top:0;width:100%;z-index:9'; document.body.appendChild(img); }
    },
    browser: true,
  };

  const canvas = document.getElementById('pond');
  canvas.style.display = 'none'; // stay on the plain water colour until the first real frame
  let water = null, fishLayer = null, ctx = null, pads = null, flashTex = null;
  const plankton = new Plankton(4000);
  const ripples = [];
  let CW = 0, CH = 0, rippleT = 1;

  let settings = koi.init.settings;
  let screensFrac = koi.init.screens;
  let saver = !!koi.init.saver;
  let sleepingMain = !!koi.init.sleeping, sleepingPage = false;
  let W = 0, H = 0, PX = 3, FW = 0, FH = 0;
  let scene = null, fish = [], drawOrder = [], puffer = null, roster = null;
  let t = 0, last = 0, frames = 0;
  let dancing = false;
  let fpsOverride = 0, lastDraw = 0; // dev: --cmd=fps:<n>
  const TAU = Math.PI * 2;

  const cursor = { x: -9999, y: -9999, speed: 0, lastMsg: -10, travel: 0, rippled: true };
  const pellets = [];
  for (let i = 0; i < 64; i++) pellets.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, depth: 0, age: 0 });

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nowS() { return performance.now() / 1000; }
  function log(m) { try { koi.send('log', m); } catch (_) {} }

  // ------------------------------------------------------------ layout
  function computeLayout() {
    const dpr = window.devicePixelRatio || 1;
    PX = Math.max(2, Math.round(3 * dpr)); // one pond pixel = 3 screen points, snapped to whole device pixels
    const physW = Math.round(innerWidth * dpr), physH = Math.round(innerHeight * dpr);
    W = Math.ceil(physW / PX); H = Math.ceil(physH / PX);
    FW = W; FH = H; // the water canvas is a whole number of pond pixels (a hair larger than the window)
    CW = W * PX; CH = H * PX;
    canvas.width = CW; canvas.height = CH;
    canvas.style.width = CW / dpr + 'px';
    canvas.style.height = CH / dpr + 'px';
    fishLayer = makeCanvas(W, H); ctx = fishLayer.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    return screensFrac.map((s) => {
      const r = { x: s.x * FW, y: s.y * FH, w: s.w * FW, h: s.h * FH, primary: !!s.primary };
      r.cx = r.x + r.w / 2; r.cy = r.y + r.h / 2;
      return r;
    });
  }

  // ------------------------------------------------------------ fish roster
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function makeRoster() {
    const keys = shuffle(VARIETY_KEYS.slice()).concat(shuffle(VARIETY_KEYS.slice())).slice(0, 24);
    // Chagoi is always one of the first six, so even a small pond has "the big calm one"
    const ci = keys.indexOf('chagoi');
    if (ci > 5) { const j = (Math.random() * 6) | 0; [keys[ci], keys[j]] = [keys[j], keys[ci]]; }
    let bigOther = false;
    return keys.map((k, i) => {
      let size = Math.random() < 0.3 ? 'small' : 'medium';
      if (k === 'chagoi' && i < 14) size = 'big';
      else if (!bigOther && i < 6 && k !== 'chagoi') { size = 'big'; bigOther = true; }
      return { variety: k, size, seed: (Math.random() * 1e9) | 0 };
    });
  }

  function spawnPoint(margin) {
    const s = scene.screens[(Math.random() * scene.screens.length) | 0];
    return { x: s.x + margin + Math.random() * (s.w - margin * 2), y: s.y + margin + Math.random() * (s.h - margin * 2) };
  }

  function makeFish(r) {
    const len = r.size === 'big' ? (r.variety === 'chagoi' ? 58 + Math.random() * 6 : 50 + Math.random() * 6)
      : r.size === 'small' ? 26 + Math.random() * 6 : 34 + Math.random() * 8;
    const f = new Fish(r.variety, len, r.seed);
    f.cruise = (len < 33 ? 11 : len < 45 ? 9.5 : 7.5) * (0.85 + Math.random() * 0.3);
    if (r.variety === 'chagoi') f.cruise *= 0.85;
    f.turnRate = r.variety === 'chagoi' ? 0.6 : 0.75 + Math.random() * 0.45;
    f.bold = Math.random() * (r.variety === 'chagoi' ? 1.4 : 1);
    f.social = Math.random();
    f.wander = 0; f.state = 'swim'; f.stateT = Math.random() * 6; f.leader = null;
    f.scare = 0; f.fleeA = 0; f.food = null; f.rippleCD = 0;
    const p = spawnPoint(40);
    f.place(p.x, p.y, Math.random() * TAU);
    f.speed = f.cruise;
    return f;
  }

  // ------------------------------------------------------------ arriving and leaving
  // New fish swim in from beyond the edge of a monitor; fish that are no longer wanted swim
  // out over the nearest outer edge and are removed once out of sight. "Outer" means no
  // other monitor is on the far side, so nobody enters through the gap between two screens.
  const SIDES = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  function edgePoint(s, side, along) {
    const [nx, ny] = SIDES[side];
    if (nx) return { x: nx < 0 ? s.x : s.x + s.w, y: s.y + along * s.h, nx, ny };
    return { x: s.x + along * s.w, y: ny < 0 ? s.y : s.y + s.h, nx, ny };
  }
  function isOuter(e) { return !scene.inside(e.x + e.nx * 3, e.y + e.ny * 3, 0); }

  // a start point just outside the pond, heading in, plus a point inside to swim to
  function arrival(len) {
    for (let tries = 0; tries < 60; tries++) {
      const s = scene.screens[(Math.random() * scene.screens.length) | 0];
      const e = edgePoint(s, (Math.random() * 4) | 0, 0.15 + Math.random() * 0.7);
      if (!isOuter(e)) continue;
      const out = len + 8, inn = 50 + Math.random() * 60;
      return {
        x: e.x + e.nx * out, y: e.y + e.ny * out, a: Math.atan2(-e.ny, -e.nx) + (Math.random() - 0.5) * 0.6,
        tx: e.x - e.nx * inn + (e.ny ? (Math.random() - 0.5) * 60 : 0), ty: e.y - e.ny * inn + (e.nx ? (Math.random() - 0.5) * 60 : 0),
      };
    }
    const p = spawnPoint(40);
    return { x: p.x, y: p.y, a: Math.random() * TAU, tx: p.x, ty: p.y };
  }

  // the nearest outer edge from where the fish is now, and a point well past it
  function departure(f) {
    let best = null, bd = Infinity;
    for (const s of scene.screens) for (let side = 0; side < 4; side++) {
      const along = SIDES[side][0] ? clamp((f.hy - s.y) / s.h, 0.05, 0.95) : clamp((f.hx - s.x) / s.w, 0.05, 0.95);
      const e = edgePoint(s, side, along);
      if (!isOuter(e)) continue;
      const d = Math.hypot(e.x - f.hx, e.y - f.hy);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return { x: -200, y: f.hy };
    const out = (f.len || 12) * 1.6 + 30;
    return { x: best.x + best.nx * out, y: best.y + best.ny * out };
  }

  function enter(f, len) {
    const a = arrival(len);
    f.place(a.x, a.y, a.a);
    f.entering = { x: a.tx, y: a.ty };
    f.wanderDir = a.a; f.wanderTurn = 0;
  }
  function leave(f) {
    f.leaving = departure(f);
    f.food = null;
    for (const g of fish) if (g.leader === f) { g.leader = null; g.state = 'swim'; }
  }
  function gone(f) { // every part of the body is off every screen
    if (f.x instanceof Float32Array) return !scene.inside(f.x[0], f.y[0], -2) && !scene.inside(f.x[13], f.y[13], -2);
    return !scene.inside(f.x, f.y, -14);
  }
  // swim straight to a point, ignoring walls (used for arriving and leaving)
  function swimTo(f, p, dt) {
    const a = Math.atan2(p.y - f.hy, p.x - f.hx);
    f.steer(a, f.cruise * 1.35, Math.max(1.1, f.turnRate || 1.2), 1, dt);
    f.integrate(dt);
  }

  // instant = true when (re)building the pond: fish are simply there, no swimming in
  function syncFishCount(instant) {
    const want = clamp(settings.fishCount | 0 || 16, 1, 24);
    let active = 0;
    for (const f of fish) if (!f.leaving) active++;
    // fish already on their way out turn back first
    for (const f of fish) { if (active >= want) break; if (f.leaving) { f.leaving = null; active++; } }
    while (active < want) {
      const used = new Set(fish.map((f) => f.rosterIdx));
      let idx = 0; while (used.has(idx)) idx++;
      const f = makeFish(roster[idx]);
      f.rosterIdx = idx;
      if (!instant) enter(f, f.len);
      fish.push(f); active++;
    }
    // the newest extras leave first
    for (let i = fish.length - 1; i >= 0 && active > want; i--) {
      if (fish[i].leaving) continue;
      if (instant) fish.splice(i, 1); else leave(fish[i]);
      active--;
    }
    drawOrder = fish.slice().sort((a, b) => a.len - b.len);
    syncSwimmers();
    if (scene && dance.on) buildStages();
    if (settings.puffer) {
      if (puffer && puffer.leaving) puffer.leaving = null;
      if (!puffer) {
        puffer = new Puffer(); puffer.wander = 0; puffer.food = null;
        if (instant) { const p = spawnPoint(40); puffer.place(p.x, p.y, Math.random() * TAU); }
        else { const a = arrival(14); puffer.place(a.x, a.y, a.a); puffer.entering = { x: a.tx, y: a.ty }; }
      }
    } else if (puffer) {
      if (instant) puffer = null;
      else if (!puffer.leaving) puffer.leaving = departure(puffer);
    }
  }

  // called every frame: fish that finished leaving are removed
  function updateTravellers(dt) {
    let removed = false;
    for (let i = fish.length - 1; i >= 0; i--) {
      const f = fish[i];
      if (!f.leaving) continue;
      swimTo(f, f.leaving, dt);
      if (gone(f) || Math.hypot(f.leaving.x - f.hx, f.leaving.y - f.hy) < 6) { fish.splice(i, 1); removed = true; }
    }
    if (removed) {
      drawOrder = fish.slice().sort((a, b) => a.len - b.len);
      syncSwimmers();
      if (dance.on) buildStages();
    }
    if (puffer && puffer.leaving) {
      swimTo(puffer, puffer.leaving, dt);
      if (gone(puffer)) puffer = null;
    }
  }

  // ------------------------------------------------------------ build / rebuild
  function applyLook() {
    if (!water) return;
    const th = themeOf(settings.theme), v = th.v;
    water.upload(0, buildFloor(Math.max(64, CW >> 2), Math.max(64, CH >> 2), th, 7));
    water.setLook(th, { refr: 0.8, caus: v.net, refl: v.refl, depth: v.depth, glow: v.glow, norm: 5.5, grad: v.grad, plank: v.plank, fishGlow: v.fishGlow, moon: v.moon });
    padTint = [0.62, 0.68, 0.82, 1];
    applyLook.key = settings.theme;
  }
  let padTint = [1, 1, 1, 1];

  function build() {
    const screens = computeLayout();
    const t0 = performance.now();
    scene = new Scene(W, H, screens, 7);
    if (!water) {
      water = new Water(canvas);
      const w1 = makeCanvas(1, 1), g1 = w1.getContext('2d'); g1.fillStyle = '#fff'; g1.fillRect(0, 0, 1, 1);
      flashTex = water.makeTexture(w1);
    }
    pads = new Pads(water, scene.pads, PX);
    plankton.reset(W, H, 70);
    ripples.length = 0;
    applyLook();
    if (!roster) roster = makeRoster();
    fish = []; puffer = null;
    syncFishCount(true);
    log(`pond ${W}x${H} px=${PX} screens=${screens.length} built in ${Math.round(performance.now() - t0)}ms`);
  }

  // ------------------------------------------------------------ steering helpers
  const DIRS = [];
  for (let k = 0; k < 8; k++) DIRS.push([Math.cos((k * TAU) / 8), Math.sin((k * TAU) / 8)]);
  const wf = { x: 0, y: 0 };
  function wallForce(x, y, m) {
    wf.x = 0; wf.y = 0;
    for (let k = 0; k < 8; k++) {
      const c = DIRS[k][0], s = DIRS[k][1];
      if (!scene.inside(x + c * m * 0.5, y + s * m * 0.5, 0)) { wf.x -= c * 2.2; wf.y -= s * 2.2; }
      else if (!scene.inside(x + c * m, y + s * m, 0)) { wf.x -= c; wf.y -= s; }
    }
    if (!scene.inside(x, y, 0)) {
      // outside every screen (e.g. the dead corner beside a smaller monitor): head back to the nearest screen
      let best = null, bd = Infinity;
      for (const s of scene.screens) { const d = Math.hypot(s.cx - x, s.cy - y); if (d < bd) { bd = d; best = s; } }
      wf.x += ((best.cx - x) / bd) * 6; wf.y += ((best.cy - y) / bd) * 6;
    }
    return wf;
  }

  function pickState(f) {
    const r = Math.random();
    if (r < 0.14) { f.state = 'pause'; f.stateT = 1.5 + Math.random() * 3; f.leader = null; return; }
    if (r < 0.14 + 0.25 * f.social && fish.length > 1) {
      const g = fish[(Math.random() * fish.length) | 0];
      if (g !== f && g.leader !== f) { f.state = 'follow'; f.leader = g; f.stateT = 6 + Math.random() * 10; return; }
    }
    f.state = 'swim'; f.stateT = 4 + Math.random() * 8; f.leader = null;
  }

  function nearestPellet(x, y, range) {
    let best = null, bd = range;
    for (const p of pellets) if (p.on) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  function eat(f, p, mx, my) {
    p.on = false;
    f.food = null;
    if (f.flick !== undefined) f.flick = 1;
    if (p.depth < 0.5) ripple(mx, my, 'drop');
  }

  const FAST = 230; // pond px per second (~700 screen points/s): slower cursors are ignored

  function thinkFish(f, dt, now) {
    if (f.entering) {
      // swimming in from off-screen: head for a point inside, ignore the walls until clear of them
      if (scene.inside(f.hx, f.hy, 30) || Math.hypot(f.entering.x - f.hx, f.entering.y - f.hy) < 10) {
        f.entering = null; f.wanderDir = f.heading;
      } else { swimTo(f, f.entering, dt); return; }
    }
    const hx = f.hx, hy = f.hy, ch = Math.cos(f.heading), sh = Math.sin(f.heading);
    let dx = 0, dy = 0;
    let speedT = f.cruise, rate = f.turnRate, accel = 0.8;

    // wander: the wish direction itself drifts slowly (a random walk of its turning speed),
    // which gives long lazy curves instead of circles
    f.wanderTurn = clamp((f.wanderTurn || 0) + (Math.random() - 0.5) * 0.5 * dt, -0.3, 0.3) * (1 - 0.15 * dt);
    if (f.wanderDir === undefined) f.wanderDir = f.heading;
    f.wanderDir += f.wanderTurn * dt;
    let wd = f.heading - f.wanderDir; // relax toward where we actually go (after walls, food, scares)
    while (wd > Math.PI) wd -= TAU;
    while (wd < -Math.PI) wd += TAU;
    f.wanderDir += wd * 0.25 * dt;
    dx += Math.cos(f.wanderDir); dy += Math.sin(f.wanderDir);
    // calm fish can't turn tighter than about one body length
    rate = Math.min(rate, (f.speed + f.cruise * 0.25) / (f.len * 0.75));

    f.stateT -= dt;
    if (f.stateT <= 0) pickState(f);
    if (f.state === 'pause') speedT = f.cruise * 0.1;
    else if (f.state === 'follow' && f.leader) {
      const L = f.leader, tx = L.x[N - 1], ty = L.y[N - 1];
      const d = Math.hypot(tx - hx, ty - hy) || 1;
      dx += ((tx - hx) / d) * 1.6; dy += ((ty - hy) / d) * 1.6;
      speedT = d > f.len ? f.cruise * 1.3 : Math.max(L.speed, f.cruise * 0.5);
    }

    // keep away from screen edges and the gaps between differently-sized monitors
    const w = wallForce(hx + ch * f.len * 0.5, hy + sh * f.len * 0.5, 34 + (scene.stones ? 12 : 0));
    if (w.x || w.y) { dx += w.x * 2.5; dy += w.y * 2.5; rate = Math.max(rate, 0.9); speedT *= 0.8; }

    // personal space
    for (let i = 0; i < fish.length; i++) {
      const g = fish[i];
      if (g === f) continue;
      const ox = hx - g.x[5], oy = hy - g.y[5];
      const R = (f.len + g.len) * 0.36;
      if (Math.abs(ox) > R || Math.abs(oy) > R) continue;
      const d = Math.hypot(ox, oy);
      if (d < R && d > 0.01) { const k = (1 - d / R) * 1.6; dx += (ox / d) * k; dy += (oy / d) * k; }
    }

    // food
    if (!f.food || !f.food.on) f.food = nearestPellet(hx, hy, 170);
    if (f.food) {
      const p = f.food, d = Math.hypot(p.x - hx, p.y - hy) || 1;
      dx += ((p.x - hx) / d) * 3.2; dy += ((p.y - hy) / d) * 3.2;
      speedT = f.cruise * (d < 20 ? 1.6 : 2.6); rate = 2.6; accel = 2;
      const mx = hx + ch * f.maxR * 0.8, my = hy + sh * f.maxR * 0.8;
      if (Math.hypot(p.x - mx, p.y - my) < 2.5 + f.maxR * 0.45) eat(f, p, mx, my);
    }

    // cursor: a fast cursor over a fish scatters it; a slow one is ignored
    if (cursor.speed > FAST && now - cursor.lastMsg < 0.3) {
      const reach = 34 + f.len * 0.5;
      const d0 = Math.hypot(hx - cursor.x, hy - cursor.y);
      const d1 = Math.hypot(f.x[6] - cursor.x, f.y[6] - cursor.y);
      if (Math.min(d0, d1) < reach) {
        f.scare = Math.min(1, f.scare + 1 - f.bold * 0.45);
        f.fleeA = Math.atan2(hy - cursor.y, hx - cursor.x) + (Math.random() - 0.5) * 0.6;
        f.food = null;
      }
    }
    if (f.scare > 0) {
      dx += Math.cos(f.fleeA) * 4 * f.scare; dy += Math.sin(f.fleeA) * 4 * f.scare;
      speedT = Math.max(speedT, f.cruise * (1.6 + 3.6 * f.scare));
      rate = 2 + 4 * f.scare; accel = 4;
      f.scare = Math.max(0, f.scare - dt * 0.55);
      if (f.state === 'pause') f.state = 'swim';
    }

    f.steer(Math.atan2(dy, dx), speedT, rate, accel, dt);
    f.integrate(dt);

    // a ripple when a fish turns sharply at speed
    f.rippleCD -= dt;
    if (f.rippleCD <= 0 && Math.abs(f.turnVel) > 1.5 && f.speed > f.cruise * 1.4) {
      ripple(hx, hy, 'flick');
      f.rippleCD = 2.5;
    }
  }

  function thinkPuffer(p, dt, now) {
    if (p.leaving) return; // handled by updateTravellers
    if (p.entering) {
      if (scene.inside(p.x, p.y, 25)) p.entering = null;
      else { swimTo(p, p.entering, dt); return; }
    }
    let dx = 0, dy = 0, speedT = p.cruise;
    p.wander = clamp(p.wander + (Math.random() - 0.5) * 2.5 * dt, -1, 1);
    dx += Math.cos(p.heading + p.wander); dy += Math.sin(p.heading + p.wander);
    const w = wallForce(p.x + Math.cos(p.heading) * 10, p.y + Math.sin(p.heading) * 10, 24 + (scene.stones ? 12 : 0));
    dx += w.x * 2.5; dy += w.y * 2.5;
    if (!p.food || !p.food.on) p.food = nearestPellet(p.x, p.y, 90);
    if (p.food) {
      const q = p.food, d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      dx += ((q.x - p.x) / d) * 3; dy += ((q.y - p.y) / d) * 3; speedT = p.cruise * 1.8;
      if (d < p.radius + 1.5) eat(p, q, q.x, q.y);
    }
    if (now - cursor.lastMsg < 1.5 && Math.hypot(cursor.x - p.x, cursor.y - p.y) < 34) p.puffUp(2.5);
    p.steer(Math.atan2(dy, dx), speedT, 1.3, 1, dt);
    p.integrate(dt);
  }

  // ------------------------------------------------------------ feeding
  function feed() {
    const now = nowS();
    let s = now - cursor.lastMsg < 30 ? scene.screenAt(cursor.x, cursor.y) : null;
    if (!s) s = scene.screens[(Math.random() * scene.screens.length) | 0];
    const cx = s.x + s.w * (0.25 + Math.random() * 0.5), cy = s.y + s.h * (0.25 + Math.random() * 0.5);
    let n = 0;
    for (const p of pellets) {
      if (p.on) continue;
      p.on = true; p.age = -Math.random() * 0.6; p.depth = 0;
      const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 16;
      p.x = cx + Math.cos(a) * r; p.y = cy + Math.sin(a) * r;
      p.vx = (Math.random() - 0.5) * 2; p.vy = (Math.random() - 0.5) * 2;
      if (n % 4 === 0) ripple(p.x, p.y, 'drop');
      if (++n >= 14) break;
    }
  }
  function updatePellets(dt) {
    for (const p of pellets) if (p.on) {
      p.age += dt;
      if (p.age < 0) continue;
      p.depth = Math.min(1, p.age / 11); // sinks slowly over ~11 s
      p.x += p.vx * (1 - p.depth) * dt; p.y += p.vy * (1 - p.depth) * dt;
      if (p.age > 60) p.on = false;
    }
  }
  function drawPellets() {
    for (const p of pellets) if (p.on && p.age >= 0) {
      const sz = p.depth < 0.5 ? 2 : 1;
      ctx.fillStyle = p.depth < 0.5 ? '#9a5e2c' : '#7d4c26';
      ctx.fillRect(Math.round(p.x), Math.round(p.y), sz, sz);
    }
  }

  // ------------------------------------------------------------ ripples
  // x, y in pond pixels. Kinds: drop, small, medium, flick, splash (see water.js)
  function ripple(x, y, kind) {
    const r = makeRipple(kind); r.x = x / FW; r.y = y / FH; r.age = 0;
    ripples.unshift(r);
    if (ripples.length > 12) ripples.pop();
  }
  // where the background ripples come from: insects touching down, drips off the lily pads
  function ambientRipple() {
    const s = scene.screens[(Math.random() * scene.screens.length) | 0], k = Math.random();
    if (k < 0.55 || !pads.list.length) ripple(s.x + Math.random() * s.w, s.y + Math.random() * s.h, Math.random() < 0.8 ? 'drop' : 'small');
    else {
      const p = pads.list[(Math.random() * pads.list.length) | 0], a = Math.random() * TAU;
      ripple(p.x + p.ox + Math.cos(a) * (p.r + 2), p.y + p.oy + Math.sin(a) * (p.r + 2), 'drop');
    }
  }
  function updateRipples(dt) {
    for (let i = ripples.length - 1; i >= 0; i--) { const r = ripples[i]; r.age += dt; if (r.age > r.maxR / r.speed + 0.3) ripples.splice(i, 1); }
    rippleT -= dt;
    if (rippleT <= 0) { rippleT = 1.2 + Math.random() * 3; ambientRipple(); }
  }
  // a click on the empty desktop (from main): a splash, and nearby fish dart away
  koi.on('click', (c) => {
    if (!scene || asleep()) return;
    const x = c.x * FW, y = c.y * FH;
    ripple(x, y, 'splash');
    for (const f of fish) {
      const d = Math.hypot(f.hx - x, f.hy - y);
      if (d < 70 + f.len) { f.scare = Math.min(1, f.scare + 0.9); f.fleeA = Math.atan2(f.hy - y, f.hx - x) + (Math.random() - 0.5) * 0.5; f.food = null; }
    }
    if (puffer && Math.hypot(puffer.x - x, puffer.y - y) < 60) puffer.puffUp(2.5);
  });

  // ------------------------------------------------------------ cursor
  koi.on('cursor', (c) => {
    if (!scene) return;
    const now = nowS();
    const x = c.x * FW, y = c.y * FH;
    const dtm = now - cursor.lastMsg;
    const d = Math.hypot(x - cursor.x, y - cursor.y);
    const inst = dtm < 0.5 && dtm > 0 ? d / Math.max(dtm, 0.04) : 0;
    cursor.speed = Math.max(inst, cursor.speed * 0.5);
    if (dtm < 0.5) cursor.travel += d;
    cursor.x = x; cursor.y = y; cursor.lastMsg = now; cursor.rippled = false;
  });
  function updateCursor(dt, now) {
    if (now - cursor.lastMsg > 0.2) cursor.speed *= Math.pow(0.02, dt);
    if (!cursor.rippled && now - cursor.lastMsg > 0.45) {
      if (cursor.travel > 10 && scene.inside(cursor.x, cursor.y, 0)) ripple(cursor.x, cursor.y, 'small');
      cursor.rippled = true; cursor.travel = 0;
    }
  }

  // ------------------------------------------------------------ dances
  // Formations are written in unit space (-1..1) around a "stage": the centre of one monitor,
  // never the bezel between two. With 2+ monitors, moves alternate between "mirror" (fish
  // split over every screen, the same dance on each) and "gather" (everyone on one screen).
  const Music = window.KoiMusic;
  const MOVES = ['ring', 'heart', 'wave', 'conga', 'flower', 'march', 'twins', 'spiral', 'starburst', 'scatter'];
  const WIDE = { wave: 1, march: 1, conga: 1 };
  const dance = {
    on: false, move: 'ring', bag: [], startBeat: 0, count: 0, mode: 'mirror', gatherAt: 0,
    stages: [], slot: new Int16Array(64), slotN: new Int16Array(64), stageOf: new Int16Array(64),
    lastBeats: -1, lastHit: 0, flash: 0, burstB: -99, forced: null,
  };
  let demoOn = false, gameRunning = false;
  const tp = { x: 0, y: 0, face: NaN }, tq = { x: 0, y: 0, face: NaN };
  const GOLD = 2.39996323;
  function ease(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  function easeOut(x) { x = clamp(x, 0, 1); return 1 - (1 - x) * (1 - x); }
  function hashf(a, b) { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }

  // unit-space target for fish k of n at beat position b (beats since the move began)
  function formation(move, k, n, b, o) {
    o.face = NaN;
    switch (move) {
      case 'ring': {
        const a = (TAU * k) / n + (b * TAU) / 8;
        o.x = Math.cos(a); o.y = Math.sin(a);
        break;
      }
      case 'heart': {
        const th = TAU * (k / n + b / 24);
        const s = Math.sin(th);
        o.x = (16 * s * s * s) / 17;
        o.y = -(13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th)) / 17 - 0.1;
        break;
      }
      case 'wave': {
        // a line facing up; a crest runs along it every 4 beats like a stadium wave
        o.x = -1 + (2 * (k + 0.5)) / n;
        const c = -1.4 + 2.8 * ((b % 4) / 4);
        const d = (o.x - c) / 0.24;
        o.y = 0.3 - 0.75 * Math.exp(-d * d);
        o.face = -Math.PI / 2;
        break;
      }
      case 'conga': {
        // follow the leader around a figure eight, each fish a little behind the one in front
        const s = b - k * Math.min(0.9, 13 / n);
        o.x = Math.sin((TAU * s) / 16);
        o.y = 0.8 * Math.sin((TAU * s) / 8);
        const wig = 0.04 * Math.sin(Math.PI * (b + k));
        o.x += wig; o.y -= wig;
        break;
      }
      case 'flower': {
        // a five-petal rose: every fish loops out from the centre and back
        const th = (TAU * k) / n + (TAU * b) / 32;
        const r = 0.14 + 0.9 * Math.abs(Math.sin(2.5 * th));
        o.x = Math.cos(th) * r; o.y = Math.sin(th) * r;
        break;
      }
      case 'march': {
        const cols = Math.ceil(Math.sqrt(n * 1.8)), rows = Math.ceil(n / cols);
        const c = k % cols, r = Math.floor(k / cols);
        // four steps up, four steps back; each step lands on the beat
        const bi = Math.floor(b) % 8, fr = b - Math.floor(b);
        const st = fr < 0.45 ? 0 : ease((fr - 0.45) / 0.55);
        const pos = bi < 4 ? bi + st : 8 - bi - st;
        o.x = (c - (cols - 1) / 2) * (1.7 / Math.max(1, cols - 1)) * (cols > 1 ? 1 : 0);
        o.y = (r - (rows - 1) / 2) * 0.36 + 0.3 - pos * 0.15;
        o.face = bi < 4 ? -Math.PI / 2 : Math.PI / 2;
        break;
      }
      case 'twins': {
        const m = Math.ceil(n / 2), p = k >> 1, side = k & 1 ? -1 : 1;
        o.y = -0.8 + (1.6 * (p + 0.5)) / m + 0.14 * Math.sin((TAU * b) / 8 + p);
        o.x = side * (0.16 + 0.7 * (0.5 + 0.5 * Math.sin((TAU * b) / 4 + p * 0.9)));
        if (n % 2 === 1 && k === n - 1) o.x = 0; // an odd one out swims the middle line
        break;
      }
      case 'spiral': {
        const breath = 0.5 - 0.5 * Math.cos((TAU * b) / 8);
        const r = (0.16 + 0.84 * breath) * Math.sqrt((k + 0.5) / n);
        const th = k * GOLD + (TAU * b) / 8;
        o.x = Math.cos(th) * r; o.y = Math.sin(th) * r;
        break;
      }
      case 'starburst': {
        const c = b - dance.burstB;
        const home = 0.08 + 0.2 * Math.sqrt((k + 0.5) / n), far = 1.05;
        const r = c < 0 ? home : c < 0.6 ? home + (far - home) * easeOut(c / 0.6) : far + (home - far) * ease((c - 0.6) / 3);
        const th = (TAU * k) / n + b * 0.12;
        o.x = Math.cos(th) * r; o.y = Math.sin(th) * r;
        break;
      }
      case 'scatter': {
        const r0 = 0.72 * Math.sqrt((k + 0.5) / n), th = k * GOLD;
        const bi = Math.floor(b), fr = b - bi;
        // dart out right after the beat, snap home landing on the next one
        const off = fr < 0.35 ? easeOut(fr / 0.35) : 1 - ease((fr - 0.35) / 0.55);
        const da = hashf(k, bi) * TAU;
        o.x = Math.cos(th) * r0 + Math.cos(da) * 0.38 * off;
        o.y = Math.sin(th) * r0 + Math.sin(da) * 0.38 * off;
        break;
      }
    }
  }

  function shuffleBag(last) {
    const b = shuffle(MOVES.slice());
    if (b[0] === last) { b.push(b.shift()); }
    return b;
  }

  function nextMove() {
    if (!dance.bag.length) dance.bag = shuffleBag(dance.move);
    dance.move = dance.forced || dance.bag.shift();
    dance.count++;
    const S = scene.screens.length;
    if (S > 1) {
      // alternate: mirrored on every screen, then gathered on one screen (taking turns)
      dance.mode = dance.count % 2 ? 'mirror' : 'gather';
      if (dance.mode === 'gather') dance.gatherAt = (dance.gatherAt + 1) % S;
    } else dance.mode = 'gather';
    buildStages();
    dance.burstB = dance.move === 'starburst' ? 0 : -99;
    log(`dance: ${dance.move} (${dance.mode}${S > 1 && dance.mode === 'gather' ? ' on screen ' + (dance.gatherAt + 1) : ''})`);
  }

  function buildStages() {
    const scr = scene.screens;
    const list = dance.mode === 'mirror' ? scr : [scr[dance.gatherAt % scr.length]];
    const meanLen = fish.reduce((a, f) => a + f.len, 0) / Math.max(1, fish.length);
    const perStage = Math.ceil(fish.length / list.length);
    dance.stages = list.map((s) => {
      // big enough that a ring of these fish has a body length of room each
      const need = (perStage * meanLen * 1.2) / TAU;
      const R = Math.min(0.46 * Math.min(s.w, s.h), Math.max(0.42 * Math.min(s.w, s.h), need));
      const wide = WIDE[dance.move] ? Math.min(s.w * 0.42, R * 1.75) : R;
      return { cx: s.cx, cy: s.cy, R, rx: wide, ry: R, n: 0 };
    });
    const S = dance.stages.length;
    let k = 0;
    const order = [];
    for (let i = 0; i < fish.length; i++) {
      if (fish[i].leaving) continue; // fish on their way out don't dance
      dance.stageOf[i] = k++ % S;
      order.push(i);
    }
    // small fish take the inner slots, big fish the outer ones
    order.sort((a, b) => fish[a].len - fish[b].len);
    for (const i of order) dance.slot[i] = dance.stages[dance.stageOf[i]].n++;
    for (let i = 0; i < fish.length; i++) dance.slotN[i] = dance.stages[dance.stageOf[i]].n;
  }

  function startDance() {
    dance.on = true; dancing = true;
    dance.startBeat = Music.out.beats; dance.lastBeats = Music.out.beats; dance.lastHit = Music.out.hit;
    nextMove();
    for (const f of fish) { f.food = null; f.scare = 0; }
  }
  function stopDance() {
    dance.on = false; dancing = false;
    for (const f of fish) { f.state = 'swim'; f.stateT = 2 + Math.random() * 4; f.leader = null; f.wanderDir = f.heading; f.wanderTurn = 0; }
  }

  function beatPos(now) {
    const o = Music.out;
    return o.beats + clamp((now - o.beatAt) / o.period, 0, 0.999);
  }

  function danceFish(f, i, b, pulse, period, dt) {
    const st = dance.stages[dance.stageOf[i]];
    const k = dance.slot[i], n = dance.slotN[i];
    formation(dance.move, k, n, b, tp);
    formation(dance.move, k, n, b + 0.06, tq);
    const tx = st.cx + tp.x * st.rx, ty = st.cy + tp.y * st.ry;
    const vx = ((tq.x - tp.x) * st.rx) / (0.06 * period), vy = ((tq.y - tp.y) * st.ry) / (0.06 * period);
    // pulse forward on every beat
    const ch = Math.cos(f.heading), sh = Math.sin(f.heading);
    const ex = tx + ch * pulse * 5 - f.hx, ey = ty + sh * pulse * 5 - f.hy;
    const d = Math.hypot(ex, ey);
    let dvx = vx + ex * 2.4, dvy = vy + ey * 2.4;
    // keep a body length between dancers so they never pile up
    for (let j = 0; j < fish.length; j++) {
      const g = fish[j];
      if (g === f || g.leaving) continue;
      for (const n of [2, 6]) {
        const ox = f.hx - g.x[n], oy = f.hy - g.y[n], R = (f.len + g.len) * 0.27;
        if (ox > R || ox < -R || oy > R || oy < -R) continue;
        const dd = Math.hypot(ox, oy);
        if (dd < R && dd > 0.01) { const push = (R - dd) * 3.2; dvx += (ox / dd) * push; dvy += (oy / dd) * push; }
      }
    }
    let sp = Math.hypot(dvx, dvy);
    const maxSp = 180;
    if (sp > maxSp) { dvx *= maxSp / sp; dvy *= maxSp / sp; sp = maxSp; }
    let desired;
    if (d < 5 && sp < 14) desired = isNaN(tp.face) ? f.heading : tp.face; // in place: face the set direction
    else desired = Math.atan2(dvy, dvx);
    f.steer(desired, sp * (1 + pulse * 0.5), 8, 6, dt);
    f.integrate(dt);
  }

  function updateDance(dt, now) {
    const o = Music.out;
    const b = beatPos(now);
    if (o.beats - dance.startBeat >= 32) { dance.startBeat += 32 * Math.floor((o.beats - dance.startBeat) / 32); nextMove(); }
    const bm = (b - dance.startBeat) * 0.5; // formation time runs at half the beat: calmer, still on the beat
    // on the beat: a little tail flick for everyone
    if (o.beats !== dance.lastBeats) {
      dance.lastBeats = o.beats;
      for (const f of fish) f.flick = Math.max(f.flick, 0.45);
      if (dance.move === 'starburst' && bm - dance.burstB >= 4) dance.burstB = Math.floor(bm); // a burst every two bars
    }
    // strong bass hit: shockwave ring from the centre, a soft flash, and the pufferfish puffs up
    if (o.hit !== dance.lastHit) {
      dance.lastHit = o.hit;
      for (const st of dance.stages) ripple(st.cx, st.cy, 'splash');
      dance.flash = 1;
      if (puffer) puffer.puffUp(1.2);
      if (dance.move === 'starburst' && bm - dance.burstB > 1.5) dance.burstB = bm; // burst on a big hit
    }
    dance.flash = Math.max(0, dance.flash - dt * 3);
    const fr = b - Math.floor(b);
    const pulse = Math.exp(-fr * 7);
    for (let i = 0; i < fish.length; i++) if (!fish[i].leaving) danceFish(fish[i], i, bm, pulse, o.period * 2, dt);
  }

  const flashSprites = [];
  function drawFlash() {
    if (dance.flash <= 0.01) return;
    flashSprites.length = 0;
    for (const st of dance.stages) {
      const s = scene.screenAt(st.cx, st.cy);
      if (s) flashSprites.push({ tex: flashTex, x: s.cx * PX, y: s.cy * PX, w: s.w * PX, h: s.h * PX, rot: 0, tint: [1, 1, 1, dance.flash * 0.08] });
    }
    water.drawSprites(flashSprites, CW, CH);
  }

  // the music module reports its state; main shows it in the tray
  if (Music) {
    Music.onState((s) => koi.send('music-state', s));
  }
  function syncMusic() {
    if (!Music) return;
    Music.setDemo(demoOn);
    if (settings.danceToMusic === false) Music.stop(); else Music.start();
    Music.setPaused(asleep() || gameRunning);
  }
  function musicWantsDance() {
    return !!Music && Music.out.playing && (demoOn || settings.danceToMusic !== false) && !gameRunning;
  }

  // ------------------------------------------------------------ frame loop
  function update(dt) {
    const now = nowS();
    updateCursor(dt, now);
    const want = musicWantsDance();
    if (want && !dance.on) startDance();
    else if (!want && dance.on) stopDance();
    if (dance.on) updateDance(dt, now);
    else for (let i = 0; i < fish.length; i++) { if (!fish[i].leaving) thinkFish(fish[i], dt, now); }
    updateTravellers(dt);
    if (puffer) thinkPuffer(puffer, dt, now);
    updatePellets(dt);
    updateRipples(dt);
    pads.step(dt, t, ripples, fish, H, W / H);
    plankton.update(dt, swimmers);
  }
  const swimmers = [];
  function syncSwimmers() { swimmers.length = 0; for (const f of fish) swimmers.push({ f }); if (puffer) {} }

  const flies = [];
  for (let i = 0; i < 10; i++) flies.push({ x: 0, y: 0, b: 0 });
  function moveFlies() {
    flies.forEach((f, i) => {
      f.x = Math.sin(i * 7.3 + t * 0.07) * 0.45 + 0.5; f.y = Math.cos(i * 3.1 + t * 0.05) * 0.45 + 0.5;
      f.b = Math.pow(Math.max(0, Math.sin(t * (0.5 + (i % 5) * 0.17) + i * 2.1)), 3);
    });
  }

  function draw() {
    // the pixel layer: pellets, fish (small ones first), the pufferfish
    ctx.clearRect(0, 0, W, H);
    drawPellets();
    for (let i = 0; i < drawOrder.length; i++) drawOrder[i].draw(ctx);
    if (puffer) puffer.draw(ctx);
    water.upload(1, fishLayer);
    moveFlies();
    water.draw(CW, CH, t, ripples, flies);
    const th = themeOf(settings.theme);
    water.drawParticles(plankton, W, H, PX, [th.caus[0] * th.v.wake, th.caus[1] * th.v.wake, th.caus[2] * th.v.wake], t);
    water.drawSprites(pads.sprites(padTint), CW, CH);
    drawFlash();
  }

  function asleep() { return sleepingMain || sleepingPage; }

  // Pacing: frames ride the display's own refresh (requestAnimationFrame) and we draw only
  // every Nth one (30 fps = every 2nd refresh at 60 Hz). A bare timer lands unevenly between
  // refreshes and judders. Measured: keeping rAF running is far cheaper than starting and
  // stopping it every frame (the GPU process re-arms its vsync wait each time).
  let rafId = 0;
  // Measured on a 2-monitor 3200x1080 desktop: ~0.1% of the whole PC per frame per second,
  // almost all of it Chromium presenting the full-screen window. 60 Hz friendly rates only
  // (60 / fps is a whole number) so every frame lasts the same number of refreshes.
  function targetFps() {
    if (fpsOverride) return fpsOverride;
    const smooth = settings.smoothness === 'smooth';
    if (dancing) return saver ? 20 : 30;
    return saver ? 15 : smooth ? 30 : 20;
  }
  function frame(ts) {
    rafId = 0;
    if (asleep() || !scene) return;
    rafId = requestAnimationFrame(frame);
    if (ts - lastDraw < 1000 / targetFps() - 4) return; // skip this refresh
    lastDraw = ts;
    const start = performance.now();
    let dt = (start - last) / 1000;
    last = start;
    if (dt > 0.2) dt = 0.2;
    t += dt;
    update(dt);
    draw();
    if (frames === 0) canvas.style.display = 'block';
    frames++;
  }
  function wake() {
    if (rafId || asleep() || !scene) return;
    last = performance.now(); lastDraw = 0;
    rafId = requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------ messages from main
  koi.on('settings', (s) => {
    const prev = settings;
    settings = s;
    if (!scene) return;
    if (s.fishCount !== prev.fishCount || s.puffer !== prev.puffer) syncFishCount();
    if (s.theme !== applyLook.key) applyLook();
    syncMusic();
  });
  koi.on('screens', (list) => {
    if (JSON.stringify(list) === JSON.stringify(screensFrac) && scene) return;
    screensFrac = list;
    if (scene) build();
  });
  koi.on('power', (p) => { saver = !!(p && p.saver); });
  koi.on('sleep', (s) => { sleepingMain = !!s; syncMusic(); if (!s) wake(); });
  document.addEventListener('visibilitychange', () => {
    sleepingPage = document.visibilityState === 'hidden';
    syncMusic();
    if (!sleepingPage) wake();
  });
  koi.on('cmd', (c) => {
    if (!c || !scene) return;
    if (c.type === 'feed') feed();
    else if (c.type === 'puff' && puffer) puffer.puffUp(3);
    else if (c.type === 'showcase') showcase(c.path);
    else if (c.type === 'demo') { demoOn = c.arg === true || c.arg === 'on' || (c.arg !== false && c.arg !== 'off' && !demoOn); syncMusic(); }
    else if (c.type === 'game') { gameRunning = !!c.arg; syncMusic(); }
    else if (c.type === 'music-retry' && Music) Music.retry();
    else if (c.type === 'fps') fpsOverride = +c.arg || 0;
    else if (c.type === 'move') { dance.forced = MOVES.includes(c.arg) ? c.arg : null; if (dance.on) { dance.startBeat = Music.out.beats; nextMove(); } }
  });

  // ------------------------------------------------------------ dev: snapshots
  function showcase(path) {
    const keys = VARIETY_KEYS, cols = 7, cw = 80, chh = 44, S = 5;
    const rows = Math.ceil(keys.length / cols);
    const sw = cols * cw, shh = rows * chh;
    const small = makeCanvas(sw, shh), g = small.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#0d3548'; g.fillRect(0, 0, sw, shh);
    keys.forEach((k, i) => {
      const f = new Fish(k, 50, 1000 + i * 77);
      const cx = (i % cols) * cw + cw / 2, cy = Math.floor(i / cols) * chh + chh / 2 - 3;
      f.place(cx + 22, cy, 0);
      for (let j = 0; j < N; j++) f.y[j] += Math.sin(j * 0.42) * 2.2;
      f.speed = 0; f.phase = 1.2; f.integrate(0);
      g.fillStyle = '#001018'; g.globalAlpha = 0.3; f.drawShadow(g, 3, 4); g.globalAlpha = 1;
      f.draw(g);
    });
    const big = makeCanvas(sw * S, shh * S + 0), b = big.getContext('2d');
    b.imageSmoothingEnabled = false;
    b.drawImage(small, 0, 0, sw * S, shh * S);
    b.font = 'bold 26px Segoe UI, sans-serif';
    b.textAlign = 'center';
    keys.forEach((k, i) => {
      const x = ((i % cols) * cw + cw / 2) * S, y = (Math.floor(i / cols) * chh + chh - 4) * S;
      b.lineWidth = 6; b.strokeStyle = 'rgba(0,40,45,0.85)'; b.strokeText(VARIETIES[k].name, x, y);
      b.fillStyle = '#fff'; b.fillText(VARIETIES[k].name, x, y);
    });
    koi.send('snapshot-data', { path, data: big.toDataURL('image/png') });
  }

  // ------------------------------------------------------------ start
  setInterval(() => koi.send('heartbeat', { frames, sleeping: asleep() }), 5000);

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (innerWidth >= 200 && innerHeight >= 200) { build(); wake(); } }, 300);
  });

  function start() {
    if (innerWidth < 200 || innerHeight < 200) { setTimeout(start, 100); return; } // wait for a real window size
    build();
    syncMusic();
    wake();
    if (koi.browser) {
      // let the fish settle into natural poses before a headless screenshot
      for (let i = 0; i < 60; i++) { t += 0.1; update(0.1); }
      if (HASH.has('feed')) { feed(); for (let i = 0; i < 40; i++) { t += 0.1; update(0.1); } }
      draw();
      canvas.style.display = 'block';
      if (HASH.has('showcase')) showcase('showcase.png');
      window.__koiReady = true;
    }
  }
  start();
})();
