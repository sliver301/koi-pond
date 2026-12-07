// game.js - Feeding Frenzy: eat smaller creatures, avoid bigger ones, beat each zone's boss and
// dive deeper. Seven zones from a lily pond to the abyss. In every zone you grow 4x over three
// levels; beating the boss zooms the camera out 4x, so you are small again among bigger things.
// Creatures are pixel art (fish.js + species.js) under smooth WebGL water (water.js).
(function () {
  'use strict';
  const { Scene, makeCanvas } = window.KoiScene;
  const { Fish, VARIETY_KEYS } = window.KoiFish;
  const { S, BOSSES } = window.KoiSpecies;
  const { Water, buildFloor } = window.KoiWater;
  const Chip = window.KoiChip;
  const TAU = Math.PI * 2;

  const koi = window.koi || { init: { settings: {}, screens: [{ x: 0, y: 0, w: 1, h: 1, primary: true }] }, on() {}, send() {}, browser: true };
  const HASH = new URLSearchParams(location.hash.slice(1));
  const SPAN = HASH.has('span');

  // ------------------------------------------------------------ zones
  const LOOK_BASE = { sun: [-0.12, -0.15, 0.98], sunUv: [0.2, 0.15] };
  const ZONES = [
    { name: 'LILY POND', prey: ['minnow', 'tadpole', 'guppy'], hunters: ['koi'], boss: 'pike', pads: true,
      look: { sand: [118, 124, 104], sandDark: [66, 76, 64], shallow: [52, 160, 146], mid: [18, 88, 100], deep: [4, 32, 52], sky: [120, 160, 186], caus: [0.8, 1, 0.86],
        v: { depth: 1.9, glow: 1.0, grad: 0.5, net: 0.62, plank: 0.08, fishGlow: 0.22, moon: 0.7, refl: 0.14 } } },
    { name: 'STREAM', prey: ['minnow', 'shrimp', 'guppy'], hunters: ['trout', 'catfish'], boss: 'turtle',
      look: { sand: [120, 112, 86], sandDark: [70, 66, 50], shallow: [76, 166, 120], mid: [26, 92, 78], deep: [6, 40, 38], sky: [150, 190, 160], caus: [0.9, 1, 0.78],
        v: { depth: 2.0, glow: 1.0, grad: 0.5, net: 0.6, plank: 0.08, fishGlow: 0.22, moon: 0.6, refl: 0.14 } } },
    { name: 'LAKE', prey: ['perch', 'shrimp', 'minnow'], hunters: ['catfish', 'eel'], boss: 'catfish',
      look: { sand: [96, 104, 100], sandDark: [52, 60, 62], shallow: [54, 136, 166], mid: [16, 72, 112], deep: [4, 24, 52], sky: [120, 160, 210], caus: [0.7, 0.88, 1],
        v: { depth: 2.2, glow: 1.05, grad: 0.55, net: 0.55, plank: 0.12, fishGlow: 0.25, moon: 0.7, refl: 0.15 } } },
    { name: 'CORAL REEF', prey: ['clown', 'tang', 'sardine'], hunters: ['barracuda', 'moray'], boss: 'reefShark',
      look: { sand: [210, 180, 160], sandDark: [150, 100, 110], shallow: [60, 196, 206], mid: [16, 108, 158], deep: [4, 40, 90], sky: [170, 220, 255], caus: [0.85, 1, 1],
        v: { depth: 1.8, glow: 1.15, grad: 0.5, net: 0.8, plank: 0.15, fishGlow: 0.25, moon: 0.9, refl: 0.16 } } },
    { name: 'OPEN OCEAN', prey: ['sardine', 'tuna'], hunters: ['reefShark', 'swordfish'], boss: 'greatWhite',
      look: { sand: [70, 90, 120], sandDark: [30, 44, 70], shallow: [34, 112, 200], mid: [10, 52, 132], deep: [2, 14, 52], sky: [130, 170, 240], caus: [0.7, 0.85, 1],
        v: { depth: 2.6, glow: 1.2, grad: 0.7, net: 0.5, plank: 0.25, fishGlow: 0.3, moon: 1.0, refl: 0.16 } } },
    { name: 'DEEP SEA', prey: ['lantern', 'squid'], hunters: ['angler', 'squid'], boss: 'kraken',
      look: { sand: [40, 52, 62], sandDark: [16, 24, 34], shallow: [18, 84, 112], mid: [6, 34, 72], deep: [1, 6, 20], sky: [40, 70, 120], caus: [0.35, 1, 0.88],
        v: { depth: 3.0, glow: 1.6, grad: 0.6, net: 0.6, plank: 0.9, fishGlow: 0.6, moon: 0.5, refl: 0.12 } } },
    { name: 'THE ABYSS', prey: ['lantern', 'whale'], hunters: ['whale', 'serpent'], boss: 'leviathan',
      look: { sand: [30, 28, 44], sandDark: [12, 10, 22], shallow: [30, 50, 100], mid: [10, 14, 46], deep: [0, 2, 10], sky: [70, 50, 130], caus: [0.62, 0.42, 1],
        v: { depth: 3.4, glow: 1.8, grad: 0.7, net: 0.55, plank: 1.1, fishGlow: 0.75, moon: 0.6, refl: 0.1 } } },
  ];
  const LEVEL_AT = [0, 28, 45, 70, 112]; // your length at the start of levels 1..3, and at the boss
  const START_LIVES = 3, MAX_LIVES = 5;

  // ------------------------------------------------------------ canvases
  const wcan = document.getElementById('water'), hcan = document.getElementById('hud');
  const hctx = hcan.getContext('2d');
  let water = null, W = 0, H = 0, PX = 3, dpr = 1, CW = 0, CH = 0;
  let fishLayer, fctx, zoomBuf, zctx, surf, sctx, scene, hud, surfDirty = true;

  function layout() {
    dpr = window.devicePixelRatio || 1;
    PX = Math.max(2, Math.round(3 * dpr));
    CW = Math.round(innerWidth * dpr); CH = Math.round(innerHeight * dpr);
    wcan.width = CW; wcan.height = CH;
    W = Math.ceil(CW / PX); H = Math.ceil(CH / PX);
    hcan.width = W; hcan.height = H;
    hcan.style.width = (W * PX) / dpr + 'px'; hcan.style.height = (H * PX) / dpr + 'px';
    fishLayer = makeCanvas(W, H); fctx = fishLayer.getContext('2d');
    zoomBuf = makeCanvas(W, H); zctx = zoomBuf.getContext('2d');
    surf = makeCanvas(W, H); sctx = surf.getContext('2d');
    for (const c of [fctx, zctx, sctx, hctx]) c.imageSmoothingEnabled = false;
    const fw = CW / PX, fh = CH / PX;
    const fr = SPAN ? koi.init.screens : [{ x: 0, y: 0, w: 1, h: 1, primary: true }];
    const screens = fr.map((s) => {
      const r = { x: s.x * fw, y: s.y * fh, w: s.w * fw, h: s.h * fh, primary: !!s.primary };
      r.cx = r.x + r.w / 2; r.cy = r.y + r.h / 2;
      return r;
    });
    scene = new Scene(W, H, screens, 19);
    hud = screens.find((s) => s.primary) || screens[0];
    surfDirty = true;
    applyLook(zone, 0, true);
  }

  // ------------------------------------------------------------ water look per zone (and blends during a dive)
  function lerp(a, b, t) { return a + (b - a) * t; }
  function mixArr(a, b, t) { return a.map((v, i) => lerp(v, b[i], t)); }
  let floorZone = -1;
  function applyLook(z, t, rebuildFloor) {
    if (!water) return;
    const A = ZONES[z].look, B = ZONES[Math.min(ZONES.length - 1, z + 1)].look;
    const L = {}, V = {};
    for (const k of ['sand', 'sandDark', 'shallow', 'mid', 'deep', 'sky', 'caus']) L[k] = t ? mixArr(A[k], B[k], t) : A[k];
    for (const k in A.v) V[k] = t ? lerp(A.v[k], B.v[k], t) : A.v[k];
    Object.assign(L, LOOK_BASE);
    const fz = Math.min(ZONES.length - 1, t > 0.5 ? z + 1 : z);
    if (rebuildFloor || fz !== floorZone) {
      floorZone = fz;
      water.upload(0, buildFloor(Math.max(64, CW >> 2), Math.max(64, CH >> 2), ZONES[fz].look, 7 + fz));
    }
    water.setLook(L, { refr: 0.8, caus: V.net, refl: V.refl, depth: V.depth, glow: V.glow, norm: 5.5, grad: V.grad, plank: V.plank, fishGlow: V.fishGlow, moon: V.moon });
  }

  // ------------------------------------------------------------ state
  let state = 'title'; // title | play | boss | dive | over | won
  let zone = 0, level = 1, lives = START_LIVES, score = 0, zoneScore = 0, invuln = 0, stateT = 0;
  let player = null, targetLen = LEVEL_AT[1], boss = null;
  let banner = null, bannerSub = null, bannerT = 0, combo = 0, lastEat = -9, now = 0;
  let save = { best: 0, deepest: 0 };
  try { save = Object.assign(save, JSON.parse(localStorage.getItem('koi.frenzy2') || '{}')); } catch (_) {}
  function persist() { try { localStorage.setItem('koi.frenzy2', JSON.stringify(save)); } catch (_) {} }
  const npcs = [], schools = [], powerups = [], ripples = [], popups = [];
  const active = { speed: 0, shield: 0, magnet: 0 };
  let spawnT = 0, schoolT = 12, powerT = 20, ambientT = 2;
  const mouse = { x: -100, y: -100, seen: false };
  const bits = []; for (let i = 0; i < 64; i++) bits.push({ on: false, x: 0, y: 0, tx: 0, ty: 0, t: 0, c: '#fff' });

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(a) { return a[(Math.random() * a.length) | 0]; }
  function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }
  function ease(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  function ripple(x, y, str) { ripples.unshift({ x: x / W, y: y / H, age: 0, str }); if (ripples.length > 12) ripples.pop(); }

  // ------------------------------------------------------------ 3x5 pixel font
  const GLYPHS = {
    0: '####.##.##.####', 1: '.#.##..#..#.###', 2: '##...#.#.#..###', 3: '##...#.#...###.',
    4: '#.##.####..#..#', 5: '####..##...###.', 6: '.###..####.####', 7: '###..#.#..#..#.',
    8: '####.#####.####', 9: '####.####..###.', A: '####.#####.##.#', B: '##.#.###.#.###.',
    C: '.###..#..#...##', D: '##.#.##.##.###.', E: '####..##.#..###', F: '####..##.#..#..',
    G: '.###..#.##.#.##', H: '#.##.#####.##.#', I: '###.#..#..#.###', J: '..#..#..##.#.#.',
    K: '#.##.###.#.##.#', L: '#..#..#..#..###', M: '#.#' + '###' + '###' + '#.#' + '#.#', N: '##.' + '#.#' + '#.#' + '#.#' + '#.#',
    O: '####.##.##.####', P: '##.#.###.#..#..', Q: '####.##.####..#', R: '##.#.###.#.##.#',
    S: '.###...#...###.', T: '###.#..#..#..#.', U: '#.##.##.##.####', V: '#.##.##.##.#.#.',
    W: '#.##.########.#', X: '#.##.#.#.#.##.#', Y: '#.##.#.#..#..#.', Z: '###..#.#.#..###',
    ':': '....#.....#....', '!': '.#..#..#.....#.', '-': '......###......', '.': '.............#.',
    '+': '....#.###.#....', '/': '..#..#.#.#..#..', '?': '##...#.#.....#.', ' ': '...............',
  };
  const textCache = new Map();
  function textSprite(str, color, scale) {
    const key = str + '|' + color + '|' + scale;
    let c = textCache.get(key);
    if (c) return c;
    const w = str.length * 4 - 1;
    c = makeCanvas((w + 1) * scale, 6 * scale);
    const g = c.getContext('2d');
    for (const [col, off] of [['rgba(0,10,20,0.75)', 1], [color, 0]]) {
      g.fillStyle = col;
      for (let i = 0; i < str.length; i++) {
        const gl = GLYPHS[str[i]] || GLYPHS[' '];
        for (let p = 0; p < 15; p++) if (gl[p] === '#') g.fillRect((i * 4 + (p % 3)) * scale, Math.floor(p / 3) * scale + off * Math.max(1, scale >> 1), scale, scale);
      }
    }
    if (textCache.size > 400) textCache.clear();
    textCache.set(key, c);
    return c;
  }
  // returns the rectangle drawn (for clickable menu lines)
  function text(ctx, str, x, y, color, scale, align) {
    const c = textSprite(str, color || '#ffffff', scale || 1);
    const dx = Math.round(align === 'center' ? x - c.width / 2 : align === 'right' ? x - c.width : x);
    ctx.drawImage(c, dx, Math.round(y));
    return { x: dx, y: Math.round(y), w: c.width, h: c.height };
  }
  const HEART = ['.#.#.', '#####', '#####', '.###.', '..#..'];
  function heartSprite(full) {
    const c = makeCanvas(6, 6), g = c.getContext('2d');
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) if (HEART[y][x] === '#') { g.fillStyle = 'rgba(0,10,20,0.75)'; g.fillRect(x + 1, y + 1, 1, 1); }
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) if (HEART[y][x] === '#') { g.fillStyle = full ? (x === 1 && y === 1 ? '#ffc4c4' : '#e8303a') : '#4a6a70'; g.fillRect(x, y, 1, 1); }
    return c;
  }
  const HEART_FULL = heartSprite(true), HEART_EMPTY = heartSprite(false);

  // ------------------------------------------------------------ creatures
  function speciesFor(key) { return key === 'koi' ? pick(VARIETY_KEYS) : S[key]; }

  function edgeSpawn(len) {
    const s = pick(scene.screens), side = (Math.random() * 4) | 0, m = len * 0.9 + 6;
    let x, y, a;
    if (side === 0) { x = s.x - m; y = rnd(s.y + 20, s.y + s.h - 20); a = 0; }
    else if (side === 1) { x = s.x + s.w + m; y = rnd(s.y + 20, s.y + s.h - 20); a = Math.PI; }
    else if (side === 2) { x = rnd(s.x + 20, s.x + s.w - 20); y = s.y - m; a = Math.PI / 2; }
    else { x = rnd(s.x + 20, s.x + s.w - 20); y = s.y + s.h + m; a = -Math.PI / 2; }
    return { x, y, a: a + rnd(-0.6, 0.6) };
  }

  function spawnNpc(kind, len, key, at) {
    const f = new Fish(speciesFor(key), len, (Math.random() * 1e9) | 0);
    const p = at || edgeSpawn(len);
    f.place(p.x, p.y, p.a);
    const n = {
      f, kind, mode: kind === 'hunter' ? 'cruise' : 'swim', t: kind === 'hunter' ? rnd(1, 2.5) : 0,
      wander: p.a, wturn: 0, cruise: clamp(8 + len * 0.28, 9, 34) * rnd(0.85, 1.15), age: 0, school: null,
    };
    f.speed = n.cruise;
    npcs.push(n);
    return n;
  }

  function huntersNow() { let h = 0; for (const n of npcs) if (n.kind === 'hunter' && n.mode !== 'leave') h++; return h; }

  function spawnSome(dt) {
    spawnT -= dt;
    if (spawnT > 0) return;
    spawnT = rnd(0.4, 1.0);
    const Z = ZONES[zone], P = player ? player.len : LEVEL_AT[1];
    const wantPrey = state === 'title' ? 12 : state === 'boss' ? 5 : [0, 12, 10, 9][level];
    const maxH = state === 'play' ? Math.min(4, [0, 1, 2, 3][level] + (zone >= 3 ? 1 : 0)) : 0;
    let prey = 0; for (const n of npcs) if (n.kind === 'prey') prey++;
    // fair difficulty: hunters are only a bit bigger than you (1.15 - 1.45x, rarely more)
    if (huntersNow() < maxH && Math.random() < 0.35) {
      const k = Math.random() < 0.1 ? rnd(1.45, 1.7) : rnd(1.15, 1.45);
      spawnNpc('hunter', P * k, pick(Z.hunters));
    } else if (prey < wantPrey) {
      spawnNpc('prey', Math.max(8, P * rnd(0.35, 0.85)), pick(Z.prey));
    }
  }

  // a school of small fish swimming together: eat them in a row for a combo
  function spawnSchool() {
    const Z = ZONES[zone], P = player ? player.len : LEVEL_AT[1];
    const len = Math.max(7, P * rnd(0.26, 0.36)), key = Z.prey[0];
    const p = edgeSpawn(len * 3);
    const sc = { dir: p.a, wturn: 0, x: p.x, y: p.y, age: 0 };
    schools.push(sc);
    const count = 7 + ((Math.random() * 5) | 0);
    for (let i = 0; i < count; i++) {
      const n = spawnNpc('prey', len * rnd(0.9, 1.1), key, { x: p.x + rnd(-18, 18) - Math.cos(p.a) * i * 4, y: p.y + rnd(-18, 18) - Math.sin(p.a) * i * 4, a: p.a });
      n.school = sc; n.cruise = 26;
    }
  }

  function inView(x, y, pad) { return x > -pad && y > -pad && x < W + pad && y < H + pad; }
  function nearestScreen(x, y) {
    let best = scene.screens[0], bd = Infinity;
    for (const s of scene.screens) { const d = Math.hypot(s.cx - x, s.cy - y); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  function thinkNpc(n, dt) {
    const f = n.f;
    n.age += dt;
    let desired, speed = n.cruise, rate = 1.2;
    if (n.mode === 'leave') { // making room for the boss
      const s = nearestScreen(f.hx, f.hy);
      f.steer(Math.atan2(f.hy - s.cy, f.hx - s.cx), n.cruise * 2.2, 2, 1.5, dt); f.integrate(dt);
      return;
    }
    n.wturn = clamp(n.wturn + rnd(-1, 1) * 0.8 * dt, -0.5, 0.5);
    n.wander += n.wturn * dt;
    n.wander += angDiff(f.heading, n.wander) * 0.3 * dt;
    desired = n.wander;
    if (n.school) {
      const sc = n.school;
      desired = sc.dir + angDiff(Math.atan2(sc.y - f.hy, sc.x - f.hx), sc.dir) * 0.35;
      for (const m of npcs) { // keep a little space inside the school
        if (m === n || m.school !== sc) continue;
        const dx = f.hx - m.f.hx, dy = f.hy - m.f.hy, d = Math.hypot(dx, dy);
        if (d < f.len * 0.8 && d > 0.01) desired += angDiff(Math.atan2(dy, dx), desired) * 0.15;
      }
      rate = 2.2;
    }
    if (player && (state === 'play' || state === 'boss')) {
      const dx = player.hx - f.hx, dy = player.hy - f.hy, d = Math.hypot(dx, dy) || 1;
      const bigger = f.len > player.len * 1.05, smaller = f.len < player.len * 0.97;
      if (n.kind === 'hunter' && bigger) {
        n.t -= dt;
        if (n.mode === 'cruise' && n.t <= 0) {
          if (d < 280 && invuln <= 0) { n.mode = 'chase'; n.t = rnd(3, 4.5); } else n.t = rnd(0.5, 1.5);
        } else if (n.mode === 'chase') {
          desired = Math.atan2(dy, dx);
          speed = 40 + player.len * 0.55; rate = 2.4; // slower than you at full speed: you can always get away
          if (n.t <= 0 || invuln > 0) { n.mode = 'rest'; n.t = rnd(3.5, 5.5); n.wander = desired + Math.PI + rnd(-0.8, 0.8); }
        } else if (n.mode === 'rest') {
          speed = n.cruise * 0.7;
          if (n.t <= 0) { n.mode = 'cruise'; n.t = rnd(0.5, 2); }
        }
      } else if (smaller) {
        if (active.magnet > 0 && d < 100) { desired = Math.atan2(dy, dx); speed = n.cruise * 1.4; rate = 3; }
        else if (d < 50 + f.len) { desired = Math.atan2(-dy, -dx); speed = n.cruise * 2.2; rate = 2.2; } // flee, slower than you
      }
    }
    if (n.age < 14 && !scene.inside(f.hx + Math.cos(f.heading) * 30, f.hy + Math.sin(f.heading) * 30, 10)) {
      const s = nearestScreen(f.hx, f.hy), home = Math.atan2(s.cy - f.hy, s.cx - f.hx);
      if (scene.inside(f.hx, f.hy, 0) || n.age > 3) { desired = home; n.wander = home; if (n.school) n.school.dir = home; rate = Math.max(rate, 1.4); }
    }
    f.steer(desired, speed, rate, 1.5, dt);
    f.integrate(dt);
  }

  function updateSchools(dt) {
    for (let i = schools.length - 1; i >= 0; i--) {
      const sc = schools[i];
      sc.age += dt;
      sc.wturn = clamp(sc.wturn + rnd(-1, 1) * 0.6 * dt, -0.35, 0.35);
      sc.dir += sc.wturn * dt;
      let cx = 0, cy = 0, k = 0;
      for (const n of npcs) if (n.school === sc) { cx += n.f.hx; cy += n.f.hy; k++; }
      if (!k) { schools.splice(i, 1); continue; }
      sc.x = cx / k + Math.cos(sc.dir) * 20; sc.y = cy / k + Math.sin(sc.dir) * 20;
    }
  }

  // ------------------------------------------------------------ player
  function newPlayer(len) {
    const f = new Fish('ogon', len, 4242);
    f.place(hud.cx, hud.cy, -Math.PI / 2);
    return f;
  }
  function thinkPlayer(dt) {
    const f = player;
    const dx = mouse.x - f.hx, dy = mouse.y - f.hy, d = Math.hypot(dx, dy);
    const maxSp = (130 + f.len * 0.9) * (active.speed > 0 ? 1.5 : 1);
    const sp = d < 2 ? 0 : Math.min(maxSp, d * 5);
    f.steer(d < 2 ? f.heading : Math.atan2(dy, dx), sp, 9, 10, dt);
    f.integrate(dt);
    if (!scene.inside(f.x[0], f.y[0], 2)) {
      const s = nearestScreen(f.x[0], f.y[0]);
      f.x[0] = clamp(f.x[0], s.x + 2, s.x + s.w - 3); f.y[0] = clamp(f.y[0], s.y + 2, s.y + s.h - 3);
    }
    if (targetLen - f.len > 0.05) f.resize(Math.min(targetLen, f.len + Math.max(0.7, (targetLen - f.len) * 0.25)));
  }

  function mouthOf(f, reach) { return [f.hx + Math.cos(f.heading) * reach, f.hy + Math.sin(f.heading) * reach]; }
  function touches(f, x, y, r, from, to) {
    for (let j = from; j <= to; j++) if (Math.hypot(f.x[j] - x, f.y[j] - y) < r + f.radii[j]) return j;
    return -1;
  }

  function slurp(f) {
    const [mx, my] = mouthOf(player, player.maxR);
    let k = 0;
    for (const b of bits) {
      if (b.on) continue;
      const i = (k * 3) % 14;
      b.on = true; b.t = 0; b.x = f.x[i] + rnd(-2, 2); b.y = f.y[i] + rnd(-2, 2); b.tx = mx; b.ty = my;
      b.c = k % 2 ? '#ffffff' : '#ffd9a0';
      if (++k >= 8) break;
    }
    ripple(mx, my, 0.35);
    player.flick = 1;
  }

  function popup(x, y, str, color) {
    popups.push({ x, y, str, color: color || '#ffffff', t: 0 });
    if (popups.length > 16) popups.shift();
  }

  function checkBites() {
    const P = player;
    const [mx, my] = mouthOf(P, P.maxR * 0.9 + P.len * 0.12); // a generous bite: the mouth reaches a little ahead
    const biteR = 3 + P.maxR * 1.1;
    for (let i = npcs.length - 1; i >= 0; i--) {
      const n = npcs[i], f = n.f;
      if (f.len < P.len * 0.97 && touches(f, mx, my, biteR, 0, 12) >= 0) {
        slurp(f);
        npcs.splice(i, 1);
        combo = now - lastEat < 1.6 ? Math.min(8, combo + 1) : 1;
        lastEat = now;
        const pts = Math.round(f.len * 5) * combo;
        score += pts;
        popup(mx, my - 6, combo > 1 ? '+' + pts + ' X' + combo : '+' + pts, combo > 1 ? '#ffd34a' : '#ffffff');
        const cap = state === 'boss' ? P.len : LEVEL_AT[4];
        targetLen = Math.min(cap, targetLen + ((f.len * f.len) / P.len) * 0.12); // more for bigger fish
        Chip.sfx(combo > 2 ? 'combo' : 'eat');
        continue;
      }
      if (f.len > P.len * 1.05 && invuln <= 0 && n.mode !== 'leave') {
        const [hx, hy] = mouthOf(f, f.maxR * 0.6);
        if (touches(P, hx, hy, f.maxR * 0.6 + 2, 1, 9) >= 0) {
          hurt(f);
          if (n.kind === 'hunter') { n.mode = 'rest'; n.t = rnd(4, 6); n.wander = f.heading + Math.PI; }
        }
      }
    }
    for (let i = powerups.length - 1; i >= 0; i--) {
      const u = powerups[i];
      if (Math.hypot(u.x - P.hx, u.y - P.hy) < 8 + P.maxR) {
        powerups.splice(i, 1);
        active[u.type] = u.type === 'shield' ? 10 : u.type === 'speed' ? 7 : 8;
        popup(u.x, u.y - 8, u.type.toUpperCase() + '!', '#9fe8ff');
        Chip.sfx('power');
      }
    }
  }

  function hurt(by) {
    if (invuln > 0 || state === 'over') return;
    if (active.shield > 0) { active.shield = 0; invuln = 1; popup(player.hx, player.hy - 10, 'BLOCKED', '#9fe8ff'); Chip.sfx('power'); return; }
    lives--;
    invuln = 2; // a short blink of safety, only after getting hurt
    if (by) by.flick = 1;
    ripple(player.hx, player.hy, 0.9);
    Chip.sfx('hurt');
    combo = 0;
    if (lives <= 0) gameOver();
  }

  function checkLevel() {
    while (level < 3 && player.len >= LEVEL_AT[level + 1]) {
      level++;
      lives = Math.min(MAX_LIVES, lives + 1);
      score += 500;
      showBanner('LEVEL ' + level + '/3', ZONES[zone].name, 2.2);
      Chip.sfx('grow');
      npcs.sort((a, b) => a.f.len - b.f.len);
      while (npcs.length > 14) npcs.shift();
    }
    if (state === 'play' && level === 3 && player.len >= LEVEL_AT[4] - 0.5) startBoss();
  }

  function showBanner(a, b, t) { banner = a; bannerSub = b || null; bannerT = t || 2.2; }

  // ------------------------------------------------------------ bosses
  // Too big to swallow. Each boss circles, then stops and shakes (a warning), then charges in a
  // straight line. After a charge it is tired for a moment: bite its tail half to hurt it.
  function startBoss() {
    state = 'boss';
    const Z = ZONES[zone], def = BOSSES[Z.boss];
    for (const n of npcs) if (n.kind === 'hunter') n.mode = 'leave';
    const len = LEVEL_AT[4] * (zone >= 5 ? 2.9 : 2.6);
    const p = edgeSpawn(len);
    const f = new Fish(def, len, 777 + zone);
    f.place(p.x, p.y, p.a);
    f.speed = 30;
    const hp = 4 + Math.floor(zone / 2);
    boss = { f, def, hp, max: hp, mode: 'enter', t: 2.5, aim: 0, shake: 0, alpha: 1, hitFlash: 0 };
    showBanner(def.name, 'BITE ITS TAIL WHEN IT TIRES', 3);
    Chip.setBoss(true);
    Chip.sfx('boss');
  }

  function thinkBoss(dt) {
    const b = boss, f = b.f;
    b.t -= dt; b.hitFlash = Math.max(0, b.hitFlash - dt * 3);
    const s = hud, dx = player.hx - f.hx, dy = player.hy - f.hy;
    let desired = f.heading, speed = 40, rate = 1.4, accel = 1.5;
    switch (b.mode) {
      case 'enter': desired = Math.atan2(s.cy - f.hy, s.cx - f.hx); speed = 70; if (b.t <= 0) { b.mode = 'circle'; b.t = rnd(2.5, 3.5); } break;
      case 'circle': {
        // orbit around you at a respectful distance, staying on screen
        const R = Math.min(s.w, s.h) * 0.36;
        const a = Math.atan2(f.hy - player.hy, f.hx - player.hx) + 0.6;
        const tx = clamp(player.hx + Math.cos(a) * R, s.x + 30, s.x + s.w - 30), ty = clamp(player.hy + Math.sin(a) * R, s.y + 30, s.y + s.h - 30);
        desired = Math.atan2(ty - f.hy, tx - f.hx); speed = 75 + zone * 6; rate = 1.6;
        if (b.t <= 0) { b.mode = 'aim'; b.t = 0.95; }
        break;
      }
      case 'aim': // the warning: stop, face you, shake
        desired = Math.atan2(dy, dx); speed = 0; rate = 3; accel = 4; b.shake = 1;
        b.aim = desired;
        if (b.t <= 0) { b.mode = 'charge'; b.t = 1.1; b.shake = 0; Chip.sfx('dash'); ripple(f.hx, f.hy, 0.8); }
        break;
      case 'charge':
        desired = b.aim; speed = 250 + zone * 18; rate = 0.4; accel = 6;
        if (b.t <= 0 || !scene.inside(f.hx, f.hy, -10)) { b.mode = 'tired'; b.t = 2.6; }
        break;
      case 'tired': speed = 8; accel = 3; rate = 0.5; if (b.t <= 0) { b.mode = 'circle'; b.t = rnd(2.5, 3.5); } break;
      case 'hurt': desired = Math.atan2(-dy, -dx); speed = 140; rate = 3; accel = 4; if (b.t <= 0) { b.mode = 'circle'; b.t = rnd(2, 3); } break;
      case 'dying':
        speed = 0; desired = f.heading + 2; rate = 1.2; b.alpha = Math.max(0, b.t / 2.5);
        if (Math.random() < 0.4) scene.bubble(f.x[5] + rnd(-9, 9), f.y[5] + rnd(-9, 9), 2);
        if (b.t <= 0) { boss = null; afterBoss(); return; }
        break;
    }
    f.steer(desired, speed, rate, accel, dt);
    f.integrate(dt);
    if (b.mode === 'dying') return;
    // its mouth hurts you, except while it is tired or recoiling
    if (b.mode !== 'tired' && b.mode !== 'hurt' && invuln <= 0) {
      const [hx, hy] = mouthOf(f, f.maxR * 0.7);
      if (touches(player, hx, hy, f.maxR * 0.7, 0, 10) >= 0) hurt(f);
    }
    // you can bite its tail half while it is tired
    if (b.mode === 'tired' && state === 'boss') {
      const [mx, my] = mouthOf(player, player.maxR * 0.9 + player.len * 0.12);
      if (touches(f, mx, my, 3 + player.maxR, 6, 13) >= 0) {
        b.hp--; b.hitFlash = 1; f.flick = 1;
        ripple(mx, my, 1); popup(mx, my - 8, b.hp > 0 ? 'HIT!' : 'K.O.!', '#ff9a8a');
        Chip.sfx('hit');
        score += 300 * (zone + 1);
        if (b.hp <= 0) {
          b.mode = 'dying'; b.t = 2.5; Chip.sfx('bossDown'); score += 2000 * (zone + 1);
          showBanner(b.def.name + ' DEFEATED', zone < ZONES.length - 1 ? 'DIVING DEEPER...' : '', 2.5);
        } else { b.mode = 'hurt'; b.t = 0.8; }
      }
    }
  }

  function afterBoss() {
    Chip.setBoss(false);
    if (zone >= ZONES.length - 1) { win(); return; }
    startDive();
  }

  // ------------------------------------------------------------ diving into the next zone
  function startDive() {
    state = 'dive'; stateT = 0;
    for (let i = 0; i < 10; i++) ripple(rnd(0, W), rnd(0, H), rnd(0.3, 0.7));
    Chip.sfx('dive');
  }
  function updateDive(dt) {
    stateT += dt / 3;
    applyLook(zone, ease(stateT));
    if (Math.random() < 0.5) scene.bubble(rnd(0, W), rnd(0, H), 1 + (Math.random() < 0.4));
    if (stateT >= 1) {
      zone++; level = 1; zoneScore = score;
      save.deepest = Math.max(save.deepest, zone); persist();
      npcs.length = 0; schools.length = 0; powerups.length = 0;
      const x = player.hx, y = player.hy, h = player.heading;
      player = new Fish('ogon', LEVEL_AT[1], 4242); player.place(x, y, h);
      targetLen = LEVEL_AT[1];
      applyLook(zone, 0, true);
      surfDirty = true;
      state = 'play';
      showBanner(ZONES[zone].name, 'ZONE ' + (zone + 1) + ' OF 7', 3);
      Chip.setZone(zone);
    }
  }

  // ------------------------------------------------------------ game flow
  function startGame(fromZone) {
    zone = fromZone || 0; level = 1; lives = START_LIVES; invuln = 0; combo = 0;
    score = fromZone ? zoneScore : 0; zoneScore = score;
    player = newPlayer(LEVEL_AT[1]); targetLen = LEVEL_AT[1];
    boss = null; npcs.length = 0; schools.length = 0; powerups.length = 0;
    active.speed = active.shield = active.magnet = 0;
    state = 'play';
    applyLook(zone, 0, true); surfDirty = true;
    showBanner(ZONES[zone].name, 'ZONE ' + (zone + 1) + ' OF 7', 2.6);
    for (let i = 0; i < 8; i++) {
      const n = spawnNpc('prey', LEVEL_AT[1] * rnd(0.4, 0.8), pick(ZONES[zone].prey));
      n.f.place(rnd(hud.x + 30, hud.x + hud.w - 30), rnd(hud.y + 30, hud.y + hud.h - 30), rnd(0, TAU));
    }
    Chip.setZone(zone); Chip.setBoss(false); Chip.start();
  }
  function gameOver() {
    state = 'over'; stateT = 0;
    save.newBest = score > save.best;
    if (save.newBest) save.best = score;
    persist();
    Chip.stop(); Chip.sfx('over'); banner = null;
  }
  function win() {
    state = 'won'; stateT = 0;
    save.newBest = score > save.best;
    if (save.newBest) save.best = score;
    save.deepest = ZONES.length - 1; persist();
    Chip.stop(); Chip.sfx('boss'); banner = null;
  }

  // ------------------------------------------------------------ power-ups
  function spawnPower() {
    const s = pick(scene.screens);
    powerups.push({ type: pick(['speed', 'shield', 'magnet']), x: rnd(s.x + 40, s.x + s.w - 40), y: rnd(s.y + 40, s.y + s.h - 40), t: 12, ph: rnd(0, TAU) });
  }
  const POWER_COL = { speed: ['#5fc8ff', 'S'], shield: ['#6fe08a', 'O'], magnet: ['#ffd34a', 'M'] };
  function drawPowerups(g) {
    for (const u of powerups) {
      if (u.t < 3 && Math.floor(now * 6) % 2) continue;
      const y = u.y + Math.sin(now * 2 + u.ph) * 2;
      const [col, ch] = POWER_COL[u.type];
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(Math.round(u.x), Math.round(y), 7, 0, TAU); g.fill();
      g.fillStyle = col; g.beginPath(); g.arc(Math.round(u.x), Math.round(y), 6, 0, TAU); g.fill();
      text(g, ch, u.x, y - 3, '#ffffff', 1, 'center');
    }
  }

  // ------------------------------------------------------------ drawing
  function drawCreatures() {
    fctx.clearRect(0, 0, W, H);
    for (const n of npcs) n.f.draw(fctx);
    if (boss) {
      const f = boss.f;
      fctx.globalAlpha = boss.alpha;
      if (boss.shake) {
        const sx = rnd(-1.5, 1.5), sy = rnd(-1.5, 1.5);
        for (let i = 0; i < 14; i++) { f.x[i] += sx; f.y[i] += sy; }
        f.draw(fctx);
        for (let i = 0; i < 14; i++) { f.x[i] -= sx; f.y[i] -= sy; }
      } else f.draw(fctx);
      fctx.globalAlpha = 1;
      if (boss.mode === 'tired' && Math.floor(now * 5) % 2) { // the weak spot blinks
        fctx.fillStyle = '#fff3a0';
        for (let i = 7; i < 13; i += 2) fctx.fillRect(Math.round(f.x[i]) - 1, Math.round(f.y[i]) - 1, 3, 3);
      }
      if (boss.mode === 'aim') { // the charge line
        fctx.fillStyle = 'rgba(255,80,80,0.6)';
        for (let k = 10; k < 160; k += 6) fctx.fillRect(Math.round(f.hx + Math.cos(boss.aim) * k), Math.round(f.hy + Math.sin(boss.aim) * k), 2, 2);
      }
    }
    if (player && (state === 'play' || state === 'boss' || state === 'dive') && !(invuln > 0 && Math.floor(invuln * 10) % 2 === 0)) {
      player.draw(fctx);
      if (active.shield > 0) {
        fctx.strokeStyle = 'rgba(120,240,150,0.7)'; fctx.lineWidth = 1;
        fctx.beginPath(); fctx.arc(Math.round(player.x[4]), Math.round(player.y[4]), player.len * 0.45, 0, TAU); fctx.stroke();
      }
    }
    drawPowerups(fctx);
    // a small red mark over hunters that are chasing you
    fctx.fillStyle = 'rgba(255,60,60,0.8)';
    for (const n of npcs) if (n.mode === 'chase') {
      const f = n.f;
      fctx.fillRect(Math.round(f.hx - 1), Math.round(f.hy - f.maxR - 4), 3, 1); fctx.fillRect(Math.round(f.hx), Math.round(f.hy - f.maxR - 5), 1, 3);
    }
    for (const b of bits) if (b.on) {
      const e = b.t * b.t;
      fctx.fillStyle = b.c; fctx.fillRect(Math.round(b.x + (b.tx - b.x) * e), Math.round(b.y + (b.ty - b.y) * e), 1, 1);
    }
    // the dive: everything shrinks toward you as the camera pulls back
    if (state === 'dive') {
      const z = lerp(1, 0.25, ease(stateT)), cx = player.hx, cy = player.hy;
      zctx.clearRect(0, 0, W, H); zctx.drawImage(fishLayer, 0, 0);
      fctx.clearRect(0, 0, W, H);
      fctx.drawImage(zoomBuf, cx - cx * z, cy - cy * z, W * z, H * z);
    }
  }

  function drawSurface() {
    if (!surfDirty) return false;
    sctx.clearRect(0, 0, W, H);
    if (ZONES[zone].pads && state !== 'title') for (const p of scene.pads) {
      sctx.setTransform(Math.cos(p.rot), Math.sin(p.rot), -Math.sin(p.rot), Math.cos(p.rot), Math.round(p.x), Math.round(p.y));
      sctx.drawImage(p.sprite, -p.sprite.width / 2, -p.sprite.height / 2);
    }
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    surfDirty = false;
    return true;
  }

  const menu = []; // clickable lines on the title / game over screens
  function drawHud() {
    hctx.clearRect(0, 0, W, H);
    menu.length = 0;
    const x0 = hud.x + 4, y0 = hud.y + 4, cx = hud.x + hud.w / 2, cy = hud.y + hud.h / 2;
    if (state === 'play' || state === 'boss' || state === 'dive') {
      text(hctx, 'SCORE ' + score, x0, y0, '#ffffff', 2);
      for (let i = 0; i < MAX_LIVES; i++) hctx.drawImage(i < lives ? HEART_FULL : HEART_EMPTY, x0 + i * 13, y0 + 15, 12, 12);
      text(hctx, ZONES[zone].name + (state === 'boss' ? '  BOSS' : '  ' + level + '/3'), cx, y0, '#fff4b0', 2, 'center');
      const bw = 80, bx = Math.round(cx - bw / 2), by = y0 + 14;
      const lo = LEVEL_AT[level], hi = LEVEL_AT[Math.min(4, level + 1)];
      const k = state === 'boss' ? 1 : clamp((player.len - lo) / (hi - lo), 0, 1);
      hctx.fillStyle = 'rgba(0,10,20,0.6)'; hctx.fillRect(bx - 1, by - 1, bw + 2, 5);
      hctx.fillStyle = '#2a5f78'; hctx.fillRect(bx, by, bw, 3);
      hctx.fillStyle = '#ffd34a'; hctx.fillRect(bx, by, Math.round(bw * k), 3);
      text(hctx, 'BEST ' + Math.max(save.best, score), hud.x + hud.w - 4, y0, '#ffffff', 2, 'right');
      let px = hud.x + hud.w - 4;
      for (const t of ['magnet', 'shield', 'speed']) if (active[t] > 0) {
        const r = text(hctx, POWER_COL[t][1] + ' ' + Math.ceil(active[t]), px, y0 + 15, POWER_COL[t][0], 1, 'right'); px = r.x - 6;
      }
      if (boss && boss.mode !== 'dying') {
        const w = Math.min(220, hud.w * 0.5), bx2 = Math.round(cx - w / 2), by2 = hud.y + hud.h - 16;
        text(hctx, boss.def.name, cx, by2 - 9, '#ffb0a0', 1, 'center');
        hctx.fillStyle = 'rgba(0,10,20,0.7)'; hctx.fillRect(bx2 - 1, by2 - 1, w + 2, 6);
        hctx.fillStyle = boss.hitFlash > 0 ? '#ffffff' : '#e84a4a'; hctx.fillRect(bx2, by2, Math.round((w * boss.hp) / boss.max), 4);
      }
      if (combo > 1 && now - lastEat < 1.6) text(hctx, 'COMBO X' + combo, cx, y0 + 22, '#ffd34a', 1, 'center');
      text(hctx, 'ESC QUIT  M MUSIC', hud.x + hud.w - 4, hud.y + hud.h - 8, Chip.muted ? '#9fc6cc' : '#ffffff', 1, 'right');
      if (banner && bannerT > 0) {
        hctx.globalAlpha = Math.min(1, bannerT / 0.4);
        text(hctx, banner, cx, cy - 30, banner.indexOf('DEFEATED') >= 0 ? '#ffd34a' : '#ffffff', banner.length > 12 ? 4 : 5, 'center');
        if (bannerSub) text(hctx, bannerSub, cx, cy + 2, '#bfe9ff', 2, 'center');
        hctx.globalAlpha = 1;
      }
    } else if (state === 'title') {
      text(hctx, 'FEEDING FRENZY', cx, cy - 64, '#fff4b0', 5, 'center');
      text(hctx, 'EAT SMALLER FISH. AVOID BIGGER ONES.', cx, cy - 22, '#ffffff', 2, 'center');
      text(hctx, 'BEAT EACH BOSS TO DIVE DEEPER: 7 ZONES', cx, cy - 8, '#bfe9ff', 2, 'center');
      const blink = Math.floor(now * 2) % 2 ? '#ffffff' : '#ffd34a';
      menu.push(['new', text(hctx, 'NEW GAME', cx, cy + 14, blink, 3, 'center')]);
      if (save.deepest > 0) menu.push(['continue', text(hctx, 'CONTINUE: ' + ZONES[save.deepest].name, cx, cy + 36, '#9fe8ff', 2, 'center')]);
      if (save.best) text(hctx, 'BEST ' + save.best, cx, cy + 56, '#ffffff', 2, 'center');
      text(hctx, 'ESC QUIT  M MUSIC', hud.x + hud.w - 4, hud.y + hud.h - 8, '#ffffff', 1, 'right');
    } else if (state === 'over' || state === 'won') {
      const won = state === 'won';
      text(hctx, won ? 'YOU RULE THE DEEP' : 'GAME OVER', cx, cy - 50, won ? '#ffd34a' : '#ff8a80', won ? 5 : 6, 'center');
      text(hctx, 'SCORE ' + score, cx, cy - 12, '#ffffff', 3, 'center');
      text(hctx, save.newBest ? 'NEW BEST!' : 'BEST ' + save.best, cx, cy + 10, '#ffd34a', 2, 'center');
      if (stateT > 1) {
        const blink = Math.floor(now * 2) % 2 ? '#ffffff' : '#ffd34a';
        if (!won) menu.push(['continue-here', text(hctx, 'CONTINUE: ' + ZONES[zone].name, cx, cy + 30, blink, 2, 'center')]);
        menu.push(['title', text(hctx, won ? 'PLAY AGAIN' : 'NEW GAME', cx, cy + (won ? 30 : 48), '#9fe8ff', 2, 'center')]);
      }
      text(hctx, 'ESC QUIT  M MUSIC', hud.x + hud.w - 4, hud.y + hud.h - 8, '#ffffff', 1, 'right');
    }
    for (const p of popups) { hctx.globalAlpha = 1 - p.t; text(hctx, p.str, p.x, p.y - p.t * 14, p.color, 1, 'center'); }
    hctx.globalAlpha = 1;
    if (mouse.seen) { // the crosshair
      const x = Math.round(mouse.x), y = Math.round(mouse.y);
      hctx.fillStyle = 'rgba(0,10,20,0.8)';
      hctx.fillRect(x - 5, y - 1, 4, 3); hctx.fillRect(x + 2, y - 1, 4, 3); hctx.fillRect(x - 1, y - 5, 3, 4); hctx.fillRect(x - 1, y + 2, 3, 4);
      hctx.fillStyle = '#ffffff';
      hctx.fillRect(x - 4, y, 3, 1); hctx.fillRect(x + 2, y, 3, 1); hctx.fillRect(x, y - 4, 1, 3); hctx.fillRect(x, y + 2, 1, 3); hctx.fillRect(x, y, 1, 1);
    }
  }

  // ------------------------------------------------------------ loop
  let last = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    let dt = (ts - last) / 1000; last = ts;
    if (!(dt > 0)) return;
    if (dt > 0.05) dt = 0.05;
    now += dt;
    if (state !== 'dive') spawnSome(dt);
    updateSchools(dt);
    for (let i = npcs.length - 1; i >= 0; i--) {
      const n = npcs[i];
      thinkNpc(n, dt);
      if ((n.age > 6 || n.mode === 'leave') && !inView(n.f.hx, n.f.hy, n.f.len + 20)) npcs.splice(i, 1);
    }
    if (state === 'play' || state === 'boss') {
      thinkPlayer(dt);
      checkBites();
      if (state === 'play') checkLevel();
      if (boss) thinkBoss(dt);
      if (invuln > 0) invuln -= dt;
      for (const k in active) active[k] = Math.max(0, active[k] - dt);
      schoolT -= dt; if (schoolT <= 0 && state === 'play') { schoolT = rnd(18, 28); spawnSchool(); }
      powerT -= dt; if (powerT <= 0) { powerT = rnd(25, 35); spawnPower(); }
      for (let i = powerups.length - 1; i >= 0; i--) { powerups[i].t -= dt; if (powerups[i].t <= 0) powerups.splice(i, 1); }
    } else if (state === 'dive') { thinkPlayer(dt); updateDive(dt); }
    else if (state === 'over' || state === 'won') stateT += dt;
    if (bannerT > 0) bannerT -= dt;
    for (const b of bits) if (b.on) { b.t += dt / 0.28; if (b.t >= 1) b.on = false; }
    for (let i = popups.length - 1; i >= 0; i--) { popups[i].t += dt / 1.1; if (popups[i].t >= 1) popups.splice(i, 1); }
    ambientT -= dt; if (ambientT <= 0) { ambientT = rnd(2, 4); ripple(rnd(0, W), rnd(0, H), rnd(0.25, 0.5)); }
    for (let i = ripples.length - 1; i >= 0; i--) { ripples[i].age += dt; if (ripples[i].age > 5) ripples.splice(i, 1); }
    scene.update(dt, now);

    drawCreatures();
    water.upload(1, fishLayer);
    if (drawSurface()) water.upload(2, surf);
    water.draw(CW, CH, now, ripples, null);
    drawHud();
  }

  // ------------------------------------------------------------ input
  window.addEventListener('mousemove', (e) => { mouse.x = (e.clientX * dpr) / PX; mouse.y = (e.clientY * dpr) / PX; mouse.seen = true; });
  window.addEventListener('mousedown', () => {
    for (const [what, r] of menu) {
      if (mouse.x >= r.x - 4 && mouse.x <= r.x + r.w + 4 && mouse.y >= r.y - 3 && mouse.y <= r.y + r.h + 3) {
        if (what === 'title') state = 'title';
        else if (what === 'new') startGame(0);
        else if (what === 'continue') { zoneScore = 0; startGame(save.deepest); }
        else if (what === 'continue-here') startGame(zone);
        return;
      }
    }
    ripple(mouse.x, mouse.y, 0.6);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { Chip.close(); koi.send('game', { type: 'quit' }); }
    else if (e.key === 'm' || e.key === 'M') Chip.toggleMute();
  });
  window.addEventListener('resize', () => { if (innerWidth > 200 && innerHeight > 200) layout(); });
  window.addEventListener('beforeunload', () => Chip.close());

  // dev: game.html#zone=4&boss jumps to a zone or its boss; #gallery shows every creature
  function devStart() {
    if (HASH.has('gallery')) { state = 'gallery'; gallery(); return; }
    if (HASH.has('zone')) {
      startGame(clamp(+HASH.get('zone') - 1, 0, 6));
      if (HASH.has('boss')) {
        player.resize(LEVEL_AT[4]); targetLen = LEVEL_AT[4]; level = 3; startBoss();
        boss.f.place(hud.cx + 150, hud.cy, Math.PI); boss.mode = 'circle';
      }
    }
  }
  function gallery() {
    const all = Object.keys(S).map((k) => S[k]).concat(Object.keys(BOSSES).map((k) => BOSSES[k]));
    const cols = 8, cw = W / cols, rh = H / Math.ceil(all.length / cols);
    all.forEach((def, i) => {
      const f = new Fish(def, Math.min(cw * 0.7, rh * 1.3), 50 + i);
      const x = (i % cols) * cw + cw / 2 + f.len * 0.35, y = Math.floor(i / cols) * rh + rh / 2 - 4;
      f.place(x, y, 0);
      for (let j = 0; j < 14; j++) f.y[j] += Math.sin(j * 0.45) * 1.5;
      f.phase = 1.2; f.integrate(0);
      npcs.push({ f, label: def.name });
    });
  }

  function start() {
    if (innerWidth < 200 || innerHeight < 200) { setTimeout(start, 100); return; }
    try { water = new Water(wcan); } catch (e) { koi.send('log', 'game WebGL failed: ' + e.message); throw e; }
    layout();
    mouse.x = hud.cx; mouse.y = hud.cy;
    devStart();
    if (state === 'gallery') {
      drawCreatures(); water.upload(1, fishLayer); drawSurface(); water.upload(2, surf); water.draw(CW, CH, 1, [], null);
      hctx.clearRect(0, 0, W, H);
      for (const n of npcs) text(hctx, n.label.toUpperCase(), n.f.x[7], n.f.y[7] + n.f.maxR + 5, '#ffffff', 1, 'center');
      window.__koiReady = true;
      return;
    }
    requestAnimationFrame((ts) => { last = ts; requestAnimationFrame(frame); });
  }
  start();
})();
