// previews/preview.js - the preview page: live water options and the Feeding Frenzy plan.
(function () {
  'use strict';
  const { Scene, makeCanvas } = window.KoiScene;
  const { Fish, VARIETY_KEYS } = window.KoiFish;
  const { Water, buildFloor, makeRipple, rippleWave, Plankton, buildPadSprites, pixelPadShadow } = window.KoiWater;
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------ looks (dark only; values tuned by you)
  const PRESETS = {
    moonlit: { name: 'Moonlit depths', sand: [64, 78, 90], sandDark: [30, 40, 54], shallow: [52, 140, 170], mid: [12, 56, 110], deep: [1, 6, 22], sky: [130, 160, 220], caus: [0.6, 0.8, 1.0], sun: [-0.15, -0.18, 0.97], sunUv: [0.15, 0.14], night: true,
      v: { depth: 4.5, glow: 1.09, grad: 1.0, net: 0.64, plank: 0, wake: 1.0, fishGlow: 0.21, moon: 0.25, refl: 0 } },
    biolum: { name: 'Bioluminescent', sand: [44, 60, 66], sandDark: [20, 30, 38], shallow: [16, 120, 128], mid: [6, 40, 78], deep: [0, 3, 12], sky: [40, 64, 120], caus: [0.35, 1.0, 0.88], sun: [0.12, -0.15, 0.98], sunUv: [0.8, 0.2], night: true,
      v: { depth: 4.5, glow: 1.01, grad: 0.9, net: 1.05, plank: 0, wake: 1.2, fishGlow: 0.2, moon: 0.84, refl: 0 } },
    twilight: { name: 'Twilight', sand: [86, 80, 98], sandDark: [46, 40, 62], shallow: [70, 140, 175], mid: [40, 52, 120], deep: [14, 6, 42], sky: [160, 120, 210], caus: [0.85, 0.75, 1.0], sun: [0.1, -0.2, 0.97], sunUv: [0.7, 0.1], night: true,
      v: { depth: 4.5, glow: 0.9, grad: 0.85, net: 1.25, plank: 0.68, wake: 0.9, fishGlow: 0.1, moon: 0.59, refl: 0.1 } },
  };
  const SLIDERS = [
    ['depth', 'Depth', 0.5, 7], ['glow', 'Glow', 0, 2.5], ['grad', 'Gradient', 0, 1], ['net', 'Light net', 0, 1.5],
    ['plank', 'Plankton', 0, 1.5], ['wake', 'Stirred glow', 0, 2.5], ['fishGlow', 'Fish glow', 0, 1.5], ['moon', 'Moon pool', 0, 2.5], ['refl', 'Reflection', 0, 0.8],
  ];
  let presetKey = 'moonlit', vals = Object.assign({}, PRESETS.moonlit.v);
  let padStyle = 'pixel'; // 'pixel' | 'painted' | 'none'

  // ------------------------------------------------------------ water tab
  const wc = document.getElementById('water');
  let water = null, W = 0, H = 0, PW = 0, PH = 0, scene = null, fishLayer = null, surf = null, fctx = null, sctx = null;
  const plankton = new Plankton(5000);
  let swimmers = [];
  const fish = [], ripples = [];
  let t = 0, last = 0, rippleT = 1, dartT = 3;
  function rnd(a, b) { return a + Math.random() * (b - a); }

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(wc.clientWidth * dpr); H = Math.round(wc.clientHeight * dpr);
    wc.width = W; wc.height = H;
    PW = Math.ceil(W / (3 * dpr)); PH = Math.ceil(H / (3 * dpr));
    fishLayer = makeCanvas(PW, PH); fctx = fishLayer.getContext('2d');
    surf = makeCanvas(PW, PH); sctx = surf.getContext('2d');
    fctx.imageSmoothingEnabled = false; sctx.imageSmoothingEnabled = false;
    const screens = [{ x: 0, y: 0, w: PW, h: PH, cx: PW / 2, cy: PH / 2, primary: false }];
    scene = new Scene(PW, PH, screens, 7);
    // smooth, high-res lily pads drawn by the GPU above the water
    const s = W / PW;
    scene.pads.forEach((p, i) => {
      p.ox = 0; p.oy = 0; p.vx = 0; p.vy = 0; p.a = 0; p.av = 0; p.z = 0;
      const sp = buildPadSprites(p.r * s, 100 + i * 7, (i * 37) % 3 === 0);
      p.painted = { img: sp.pad, sh: sp.shadow, tex: water.makeTexture(sp.pad), shTex: water.makeTexture(sp.shadow) };
      const psh = pixelPadShadow(p.sprite, s);
      p.pixel = { img: p.sprite, w: p.sprite.width * s, sh: psh, tex: water.makeTexture(p.sprite, true), shTex: water.makeTexture(psh) };
    });
    plankton.reset(PW, PH, 45);
    if (!fish.length) {
      VARIETY_KEYS.slice().sort(() => Math.random() - 0.5).slice(0, 10).forEach((k, i) => {
        const f = new Fish(k, i < 2 ? 50 : 30 + Math.random() * 12, 100 + i * 31);
        f.place(30 + Math.random() * (PW - 60), 30 + Math.random() * (PH - 60), Math.random() * TAU);
        f.cruise = 8 + Math.random() * 4; f.speed = f.cruise; f.wd = f.heading; f.scare = 0;
        fish.push(f);
      });
    }
    swimmers = fish.map((f) => ({ f }));
    applyLook();
  }

  function applyLook(rebuildFloor) {
    if (!water) return;
    const th = PRESETS[presetKey];
    if (rebuildFloor !== false) water.upload(0, buildFloor(Math.max(64, W >> 1), Math.max(64, H >> 1), th, 7));
    water.setLook(th, { refr: 0.8, caus: vals.net, refl: vals.refl, depth: vals.depth, glow: vals.glow, norm: 5.5,
      grad: vals.grad, plank: vals.plank, wake: vals.wake, fishGlow: vals.fishGlow, moon: vals.moon });
    document.querySelectorAll('[data-pads]').forEach((b) => b.addEventListener('click', () => { padStyle = b.dataset.pads; document.querySelectorAll('[data-pads]').forEach((x) => x.classList.toggle('on', x === b)); }));
  document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('on', b.dataset.preset === presetKey));
    for (const [k] of SLIDERS) { const el = document.getElementById('s-' + k); if (el) { el.value = vals[k]; el.nextElementSibling.textContent = (+vals[k]).toFixed(2); } }
    document.getElementById('readout').textContent = PRESETS[presetKey].name + ': ' + SLIDERS.map(([k, l]) => l.toLowerCase() + ' ' + (+vals[k]).toFixed(2)).join(', ');
  }

  // every ripple is different: size, number of rings, spacing, outline (see makeRipple in water.js)
  function ripple(x, y, kind) {
    const r = makeRipple(kind); r.x = x; r.y = y; r.age = 0;
    ripples.unshift(r);
    if (ripples.length > 12) ripples.pop();
  }
  // where the background ripples come from
  function ambientRipple() {
    const k = Math.random();
    if (k < 0.35) ripple(Math.random(), Math.random(), 'drop'); // an insect touching down
    else if (k < 0.6 && scene.pads.length) { // a drip off the edge of a lily pad
      const p = scene.pads[(Math.random() * scene.pads.length) | 0], a = rnd(0, TAU);
      ripple((p.x + p.ox + Math.cos(a) * (p.r + 2)) / PW, (p.y + p.oy + Math.sin(a) * (p.r + 2)) / PH, 'drop');
    } else if (k < 0.85) { const f = fish[(Math.random() * fish.length) | 0]; ripple(f.hx / PW, f.hy / PH, 'flick'); } // a fish at the surface
    else ripple(Math.random(), Math.random(), Math.random() < 0.6 ? 'small' : 'medium');
  }

  wc.addEventListener('pointerdown', (e) => {
    const r = wc.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    ripple(x, y, 'splash');
    for (const f of fish) { // fish dart away from a splash
      const dx = f.hx / PW - x, dy = f.hy / PH - y;
      if (Math.hypot(dx * W / H, dy) < 0.22) { f.scare = 1; f.wd = Math.atan2(dy, dx); }
    }
  });

  function stepFish(dt) {
    dartT -= dt;
    if (dartT <= 0) { dartT = rnd(2.5, 5); const f = fish[(Math.random() * fish.length) | 0]; f.scare = 0.8; f.wd += rnd(-1.5, 1.5); } // now and then a fish darts off
    for (const f of fish) {
      f.wd += (Math.random() - 0.5) * 0.9 * dt;
      let dx = Math.cos(f.wd), dy = Math.sin(f.wd);
      const m = 34;
      if (f.hx < m) dx += 2; if (f.hx > PW - m) dx -= 2; if (f.hy < m) dy += 2; if (f.hy > PH - m) dy -= 2;
      const a = Math.atan2(dy, dx);
      f.wd += Math.atan2(Math.sin(a - f.wd), Math.cos(a - f.wd)) * 0.5 * dt;
      f.steer(a, f.cruise * (1 + f.scare * 4), 0.8 + f.scare * 4, 1 + f.scare * 3, dt);
      f.scare = Math.max(0, f.scare - dt * 0.6);
      f.integrate(dt);
    }
    plankton.update(dt, swimmers);
  }

  // lily pads: a slow breeze makes them drift and turn; passing ripples carry them outward and
  // make them bob; a fish darting underneath bumps them. They always ease back home.
  function stepPads(dt) {
    const asp = PW / PH, toW = 1000 / PH;
    for (const p of scene.pads) {
      const w = rippleWave(ripples, (p.x + p.ox) * toW, (p.y + p.oy) * toW, asp);
      // the breeze: a slowly wandering resting place and heading
      const hx = Math.sin(t * 0.09 + p.ph) * 5 + Math.sin(t * 0.031 + p.ph * 2.1) * 4;
      const hy = Math.cos(t * 0.07 + p.ph * 1.7) * 4 + Math.sin(t * 0.026 + p.ph) * 3;
      const ha = Math.sin(t * 0.05 + p.ph * 1.3) * 0.35;
      p.vx += (w.ex * 22 - (p.ox - hx) * 0.9 - p.vx * 1.1) * dt;
      p.vy += (w.ey * 22 - (p.oy - hy) * 0.9 - p.vy * 1.1) * dt;
      p.av += ((w.ex * Math.sin(p.rot + p.a) - w.ey * Math.cos(p.rot + p.a)) * 0.8 - (p.a - ha) * 0.8 - p.av * 1.2) * dt;
      for (const f of fish) { // a fast fish passing underneath gives it a nudge
        if (f.speed < f.cruise * 1.4) continue;
        const dx = f.hx - (p.x + p.ox), dy = f.hy - (p.y + p.oy);
        if (dx * dx + dy * dy < (p.r + 3) * (p.r + 3)) { p.vx += Math.cos(f.heading) * f.speed * 0.6 * dt; p.vy += Math.sin(f.heading) * f.speed * 0.6 * dt; p.av += (Math.random() - 0.5) * 2 * dt; }
      }
      p.ox += p.vx * dt; p.oy += p.vy * dt; p.a += p.av * dt;
      p.z += (w.h - p.z) * Math.min(1, 10 * dt);
    }
  }
  function padSprites() {
    if (padStyle === 'none') return [];
    const s = W / PW, night = PRESETS[presetKey].night, out = [];
    for (const p of scene.pads) {
      const st = p[padStyle];
      const rot = p.rot + p.a, x = (p.x + p.ox) * s, y = (p.y + p.oy) * s;
      const bob = Math.max(-1.5, Math.min(1.5, p.z)), k = 1 + bob * 0.035, lift = 1 + bob * 0.35;
      const sw = st.sh.width * k;
      out.push({ tex: st.shTex, x: x + 2.2 * s * lift, y: y + 3.2 * s * lift, w: sw, h: sw, rot, tint: [1, 1, 1, 0.45] });
      const pw = (padStyle === 'pixel' ? st.w : st.img.width) * k;
      out.push({ tex: st.tex, x, y, w: pw, h: pw, rot, tint: night ? [0.62, 0.68, 0.82, 1] : [1, 1, 1, 1] });
    }
    return out;
  }

  function drawLayers() {
    fctx.clearRect(0, 0, PW, PH);
    for (const f of fish) f.draw(fctx);
    sctx.clearRect(0, 0, PW, PH);
  }
  const flies = [];
  for (let i = 0; i < 10; i++) flies.push({ x: 0, y: 0, b: 0 });
  function moveFlies() {
    flies.forEach((f, i) => {
      f.x = Math.sin(i * 7.3 + t * 0.07) * 0.45 + 0.5; f.y = Math.cos(i * 3.1 + t * 0.05) * 0.45 + 0.5;
      f.b = Math.pow(Math.max(0, Math.sin(t * (0.5 + (i % 5) * 0.17) + i * 2.1)), 3);
    });
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    if (document.getElementById('tab-water').hidden) { last = ts; return; }
    let dt = Math.min(0.05, (ts - last) / 1000 || 0); last = ts; t += dt;
    rippleT -= dt;
    if (rippleT <= 0) { rippleT = rnd(0.5, 2.2); ambientRipple(); }
    for (let i = ripples.length - 1; i >= 0; i--) { const r = ripples[i]; r.age += dt; if (r.age > r.maxR / r.speed + 0.3) ripples.splice(i, 1); }
    stepFish(dt);
    stepPads(dt);
    drawLayers();
    water.upload(1, fishLayer); water.upload(2, surf);
    moveFlies();
    water.draw(W, H, t, ripples, flies);
    const th = PRESETS[presetKey];
    water.drawParticles(plankton, PW, PH, W / PW, th.caus.map((c) => c * vals.wake), t);
    water.drawSprites(padSprites(), W, H);
  }

  // ------------------------------------------------------------ game plan tab
  // Seven zones. In each one your fish grows 4x over three levels, then a boss. Beating the boss
  // dives you into the next zone: the camera zooms out 4x, so you are small again among bigger
  // creatures, and the water gets deeper and darker. Sizes below are drawn to scale per zone.
  const ZONES = [
    { name: 'Lily Pond', size: '2 – 8 cm', water: ['#5fdccf', '#0f86a6'], prey: ['minnow', 'tadpole'], hunt: ['koi'], boss: ['Old Pike', 'pike'] },
    { name: 'Stream', size: '8 – 32 cm', water: ['#6fc8a8', '#1d6e63'], prey: ['minnow', 'shrimp'], hunt: ['trout', 'frog'], boss: ['Snapping Turtle', 'turtle'] },
    { name: 'Lake', size: '32 cm – 1.3 m', water: ['#4aa6b8', '#0d4d6b'], prey: ['perch', 'crab'], hunt: ['catfish', 'eel'], boss: ['Lake Lord catfish', 'catfish'] },
    { name: 'Coral Reef', size: '1.3 – 5 m', water: ['#46d6e8', '#0a6fa8'], prey: ['tang', 'crab'], hunt: ['barracuda', 'eel'], boss: ['Reef Shark', 'shark'] },
    { name: 'Open Ocean', size: '5 – 20 m', water: ['#2f86d0', '#08306e'], prey: ['tuna', 'tang'], hunt: ['shark', 'swordfish'], boss: ['Great White', 'shark'] },
    { name: 'Deep Sea', size: '20 – 80 m', water: ['#1c4c7e', '#03122c'], prey: ['squid', 'angler'], hunt: ['squid', 'angler'], boss: ['Kraken', 'kraken'] },
    { name: 'Abyss', size: '80 – 330 m', water: ['#132b4a', '#01040c'], prey: ['whale', 'shark'], hunt: ['whale', 'serpent'], boss: ['Leviathan', 'serpent'] },
  ];

  function body(g, x, y, L, hgt, col) { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, L / 2, hgt / 2, 0, 0, TAU); g.fill(); }
  function tri(g, a, b, c) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(c[0], c[1]); g.closePath(); g.fill(); }
  // side-view silhouettes, facing right, centred at x,y, total length L
  function creature(g, kind, x, y, L, col) {
    g.save(); g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round';
    const l = L / 2;
    const fish = (h, tail) => { body(g, x + l * 0.1, y, L * 0.82, L * h, col); tri(g, [x - l * 0.62, y], [x - l, y - L * tail], [x - l, y + L * tail]); };
    switch (kind) {
      case 'minnow': case 'perch': case 'tang': case 'koi': case 'trout': case 'tuna': fish(kind === 'tang' ? 0.5 : kind === 'tuna' ? 0.3 : 0.27, kind === 'tuna' ? 0.2 : 0.14); break;
      case 'pike': case 'barracuda': case 'swordfish':
        fish(0.16, 0.12);
        if (kind === 'swordfish') { g.lineWidth = Math.max(1, L * 0.025); g.beginPath(); g.moveTo(x + l * 0.5, y); g.lineTo(x + l * 1.15, y - L * 0.02); g.stroke(); }
        break;
      case 'catfish': fish(0.26, 0.13); g.lineWidth = Math.max(1, L * 0.012); g.beginPath(); g.moveTo(x + l * 0.48, y + L * 0.04); g.quadraticCurveTo(x + l * 0.8, y + L * 0.12, x + l * 0.95, y + L * 0.2); g.stroke(); break;
      case 'tadpole': body(g, x + l * 0.4, y, L * 0.4, L * 0.32, col); tri(g, [x + l * 0.1, y], [x - l, y - L * 0.06], [x - l, y + L * 0.06]); break;
      case 'shrimp': g.lineWidth = L * 0.14; g.beginPath(); g.arc(x, y + L * 0.2, L * 0.38, Math.PI * 1.1, Math.PI * 1.95); g.stroke(); break;
      case 'crab': body(g, x, y, L * 0.8, L * 0.5, col); g.lineWidth = Math.max(1, L * 0.08); g.beginPath(); g.moveTo(x + l * 0.6, y); g.lineTo(x + l, y - L * 0.25); g.moveTo(x - l * 0.6, y); g.lineTo(x - l, y - L * 0.25); g.stroke(); break;
      case 'frog': body(g, x, y, L * 0.6, L * 0.4, col); g.lineWidth = Math.max(1, L * 0.1); g.beginPath(); g.moveTo(x - l * 0.4, y + L * 0.1); g.lineTo(x - l, y + L * 0.25); g.stroke(); break;
      case 'eel': case 'serpent': {
        g.lineWidth = L * (kind === 'serpent' ? 0.08 : 0.06); g.beginPath();
        for (let i = 0; i <= 20; i++) { const u = i / 20, px = x - l + u * L, py = y + Math.sin(u * TAU * 1.5) * L * 0.08; i ? g.lineTo(px, py) : g.moveTo(px, py); }
        g.stroke(); body(g, x + l * 0.95, y, L * 0.14, L * 0.1, col);
        if (kind === 'serpent') for (let i = 2; i < 18; i += 3) { const u = i / 20; tri(g, [x - l + u * L - L * 0.02, y + Math.sin(u * TAU * 1.5) * L * 0.08 - L * 0.03], [x - l + u * L + L * 0.02, y + Math.sin(u * TAU * 1.5) * L * 0.08 - L * 0.03], [x - l + u * L, y + Math.sin(u * TAU * 1.5) * L * 0.08 - L * 0.08]); }
        break;
      }
      case 'shark': body(g, x, y, L * 0.86, L * 0.22, col); tri(g, [x - l * 0.1, y - L * 0.08], [x + l * 0.15, y - L * 0.08], [x - l * 0.12, y - L * 0.26]); tri(g, [x - l * 0.75, y], [x - l, y - L * 0.22], [x - l * 0.9, y + L * 0.14]); break;
      case 'turtle': body(g, x, y, L * 0.7, L * 0.38, col); body(g, x + l * 0.75, y, L * 0.2, L * 0.14, col); tri(g, [x + l * 0.2, y + L * 0.1], [x + l * 0.6, y + L * 0.32], [x - l * 0.1, y + L * 0.14]); break;
      case 'squid': case 'kraken': {
        body(g, x + l * 0.3, y, L * 0.5, L * 0.2, col); tri(g, [x + l * 0.95, y], [x + l * 0.6, y - L * 0.14], [x + l * 0.6, y + L * 0.14]);
        g.lineWidth = Math.max(1, L * (kind === 'kraken' ? 0.035 : 0.02));
        for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(x, y + k * L * 0.025); g.quadraticCurveTo(x - l * 0.5, y + k * L * 0.07 + Math.sin(k) * L * 0.05, x - l, y + k * L * 0.1); g.stroke(); }
        break;
      }
      case 'angler': body(g, x, y, L * 0.75, L * 0.5, col); tri(g, [x - l * 0.3, y], [x - l, y - L * 0.2], [x - l, y + L * 0.2]); g.fillStyle = '#ffe37a'; body(g, x + l * 0.9, y - L * 0.32, L * 0.08, L * 0.08, '#ffe37a'); break;
      case 'whale': body(g, x + l * 0.05, y, L * 0.85, L * 0.26, col); tri(g, [x - l * 0.7, y], [x - l, y - L * 0.16], [x - l * 0.92, y + L * 0.12]); break;
      default: fish(0.27, 0.14);
    }
    g.restore();
  }

  function drawPlan() {
    const cv = document.getElementById('plan');
    const dpr = window.devicePixelRatio || 1, cw = cv.clientWidth;
    const rowH = 118, hdr = 0, ch = ZONES.length * rowH + hdr;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); cv.style.height = ch + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const labelW = 170;
    const SIZES = [10, 16, 28, 36, 112, 145, 330], GAP = 14;
    const k = Math.min(0.7, (cw - labelW - 12 - GAP * SIZES.length) / SIZES.reduce((a, b) => a + b, 0));
    ZONES.forEach((z, i) => {
      const y0 = hdr + i * rowH, grad = g.createLinearGradient(0, y0, 0, y0 + rowH);
      grad.addColorStop(0, z.water[0]); grad.addColorStop(1, z.water[1]);
      g.fillStyle = grad; g.fillRect(0, y0, cw, rowH);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, y0 + rowH - 1, cw, 1);
      g.fillStyle = '#fff'; g.font = '600 16px Segoe UI, sans-serif'; g.fillText(`${i + 1}. ${z.name}`, 14, y0 + 26);
      g.font = '12px Segoe UI, sans-serif'; g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillText(`you: ${z.size}`, 14, y0 + 46); g.fillText(`3 levels, then boss:`, 14, y0 + 64);
      g.font = '600 13px Segoe UI, sans-serif'; g.fillStyle = '#ffd6a0'; g.fillText(z.boss[0], 14, y0 + 82);
      // to scale: prey ~0.3-0.6x, you at start (28) and end (112), hunters ~1.3x your current size, boss ~3x
      const cy = y0 + rowH / 2 + 6; let x = labelW;
      const put = (kind, len, col, label) => {
        const L = len * k;
        creature(g, kind, x + L / 2, cy, L, col);
        if (label) {
          g.font = '600 11px Segoe UI, sans-serif'; g.fillStyle = '#fff'; g.textAlign = 'center';
          g.fillText(label, x + L / 2, y0 + rowH - 8); g.textAlign = 'left';
        }
        x += L + GAP;
      };
      const PREY = 'rgba(255,255,255,0.8)', YOU = '#ffcf3d', HUNT = '#ff7f70', BOSS = 'rgba(70,0,14,0.6)';
      put(z.prey[0], SIZES[0], PREY); put(z.prey[1], SIZES[1], PREY);
      put('koi', SIZES[2], YOU, 'you');
      put(z.hunt[0], SIZES[3], HUNT);
      put('koi', SIZES[4], YOU, 'you, 3 levels later');
      put(z.hunt[1] || z.hunt[0], SIZES[5], HUNT);
      put(z.boss[1], SIZES[6], BOSS, 'BOSS');
    });
  }

  // ------------------------------------------------------------ tabs and buttons
  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b));
    document.getElementById('tab-water').hidden = b.dataset.tab !== 'water';
    document.getElementById('tab-game').hidden = b.dataset.tab !== 'game';
    if (b.dataset.tab === 'game') drawPlan();
  }));
  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => { presetKey = b.dataset.preset; vals = Object.assign({}, PRESETS[presetKey].v); applyLook(); }));
  const sl = document.getElementById('sliders');
  for (const [k, label, lo, hi] of SLIDERS) {
    const w = document.createElement('label');
    w.innerHTML = '<span>' + label + '</span><input type="range" id="s-' + k + '" min="' + lo + '" max="' + hi + '" step="0.01"><em></em>';
    sl.appendChild(w);
    w.querySelector('input').addEventListener('input', (e) => { vals[k] = +e.target.value; applyLook(false); });
  }
  document.getElementById('copy').addEventListener('click', () => { try { navigator.clipboard.writeText(document.getElementById('readout').textContent); } catch (_) {} });
  window.addEventListener('resize', () => { resize(); if (!document.getElementById('tab-game').hidden) drawPlan(); });

  try {
    water = new Water(wc);
  } catch (e) {
    document.getElementById('note').textContent = 'WebGL failed: ' + e.message;
    throw e;
  }
  const q = new URLSearchParams(location.hash.slice(1));
  if (PRESETS[q.get('preset')]) { presetKey = q.get('preset'); vals = Object.assign({}, PRESETS[presetKey].v); }
  resize();
  if (q.get('tab') === 'game') document.querySelector('[data-tab="game"]').click();
  if (q.has('demo')) { ripple(0.35, 0.45, 'splash'); ripple(0.62, 0.6, 'medium'); }
  requestAnimationFrame((ts) => { last = ts; requestAnimationFrame(frame); });
})();
