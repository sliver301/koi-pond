// species.js - every creature in Feeding Frenzy beyond the koi, drawn top-down in pixel art on
// the same spine-of-discs body as the koi (fish.js). Each species sets its body profile, colours
// (paint(u, v, n): u = 0 nose .. 1 tail, v = -1..1 across), fins, tail and extra details.
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;

  const PROFILES = {
    slim: [0.6, 0.8, 0.92, 1, 1, 0.97, 0.9, 0.8, 0.68, 0.56, 0.45, 0.36, 0.28, 0.22],
    round: [0.75, 0.95, 1, 1, 0.98, 0.92, 0.82, 0.7, 0.55, 0.42, 0.32, 0.25, 0.2, 0.16],
    tadpole: [0.85, 1, 1, 0.95, 0.7, 0.45, 0.32, 0.26, 0.22, 0.19, 0.16, 0.14, 0.12, 0.1],
    eel: [0.55, 0.75, 0.85, 0.88, 0.88, 0.86, 0.84, 0.8, 0.75, 0.68, 0.58, 0.46, 0.34, 0.22],
    shark: [0.35, 0.62, 0.82, 0.95, 1, 0.97, 0.88, 0.76, 0.62, 0.48, 0.36, 0.27, 0.2, 0.15],
    turtle: [0.32, 0.36, 0.72, 0.95, 1, 1, 1, 0.96, 0.85, 0.6, 0.3, 0.18, 0.12, 0.1],
    squid: [0.22, 0.48, 0.68, 0.82, 0.92, 0.98, 1, 0.97, 0.88, 0.72, 0.78, 0.62, 0.42, 0.26],
    whale: [0.72, 0.9, 0.98, 1, 1, 0.97, 0.9, 0.8, 0.68, 0.55, 0.42, 0.3, 0.2, 0.14],
    angler: [0.9, 1, 1, 0.95, 0.85, 0.72, 0.58, 0.46, 0.36, 0.28, 0.22, 0.18, 0.15, 0.12],
    catfish: [0.95, 1, 0.97, 0.92, 0.86, 0.78, 0.7, 0.6, 0.5, 0.4, 0.32, 0.25, 0.2, 0.16],
  };

  // ------------------------------------------------------------ little drawing helpers (pond px)
  function line(ctx, x0, y0, x1, y1, col, w) {
    ctx.strokeStyle = col; ctx.lineWidth = w || 1; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  }
  function dot(ctx, x, y, col, s) { ctx.fillStyle = col; const k = s || 1; ctx.fillRect(Math.round(x - k / 2), Math.round(y - k / 2), k, k); }
  function side(f, i, k) { // a point on the body's edge: k = +1 right side, -1 left side
    const a = f.ang[i], r = f.radii[i];
    return [f.x[i] - Math.sin(a) * r * k, f.y[i] + Math.cos(a) * r * k];
  }
  function ahead(f, d) { return [f.x[0] + Math.cos(f.ang[0]) * d, f.y[0] + Math.sin(f.ang[0]) * d]; }
  function whiskers(len, col) {
    return (ctx, f) => {
      const a = f.ang[0];
      for (const k of [-1, 1]) for (const [sp, l] of [[0.5, 0.55], [0.9, 0.4]]) {
        const [x, y] = side(f, 0, k * 0.6);
        const wa = a + k * sp + Math.sin(f.phase * 0.7 + k) * 0.15;
        line(ctx, x, y, x + Math.cos(wa) * f.len * l * len, y + Math.sin(wa) * f.len * l * len, col, Math.max(1, f.len / 90));
      }
    };
  }
  function tentacles(count, thick, col) {
    return (ctx, f) => {
      const j = 13, a = f.ang[j] + Math.PI, bx = f.x[j], by = f.y[j];
      ctx.strokeStyle = col; ctx.lineCap = 'round';
      for (let k = 0; k < count; k++) {
        const spread = (k / (count - 1) - 0.5) * 1.3;
        ctx.lineWidth = Math.max(1, f.len * thick * (k % 3 === 0 ? 1.3 : 1));
        ctx.beginPath(); ctx.moveTo(bx, by);
        const L = f.len * (k % 3 === 0 ? 0.75 : 0.5);
        for (let s = 1; s <= 6; s++) {
          const u = s / 6, w = Math.sin(f.phase * 0.8 - u * 4 + k) * 0.35 * u;
          ctx.lineTo(bx + Math.cos(a + spread * (1 - u * 0.4) + w) * L * u, by + Math.sin(a + spread * (1 - u * 0.4) + w) * L * u);
        }
        ctx.stroke();
      }
    };
  }
  function eyesAt(i, col) {
    return (ctx, f) => { for (const k of [-0.55, 0.55]) { const [x, y] = side(f, i, k); dot(ctx, x, y, col, Math.max(1, Math.round(f.len / 40))); } };
  }
  function spikes(col) {
    return (ctx, f) => {
      ctx.fillStyle = col;
      for (let i = 2; i < 13; i += 2) {
        const a = f.ang[i], h = f.radii[i] * 0.9, w = f.radii[i] * 0.4;
        for (const k of [-1, 1]) {
          const bx = f.x[i] - Math.sin(a) * f.radii[i] * 0.8 * k, by = f.y[i] + Math.cos(a) * f.radii[i] * 0.8 * k;
          ctx.beginPath();
          ctx.moveTo(bx + Math.cos(a) * w, by + Math.sin(a) * w);
          ctx.lineTo(bx - Math.cos(a) * w, by - Math.sin(a) * w);
          ctx.lineTo(bx - Math.sin(a) * h * k - Math.cos(a) * w, by + Math.cos(a) * h * k - Math.sin(a) * w);
          ctx.closePath(); ctx.fill();
        }
      }
    };
  }
  function both(...fns) { return (ctx, f) => fns.forEach((fn) => fn(ctx, f)); }

  // ------------------------------------------------------------ the cast
  const S = {
    minnow: { name: 'Minnow', profile: PROFILES.slim, fin: [190, 200, 186], tip: [230, 236, 226], net: 0.04,
      paint: (u, v) => (Math.abs(v) < 0.35 ? [104, 124, 96] : Math.abs(v) < 0.55 ? [60, 70, 58] : [200, 210, 202]) },
    guppy: { name: 'Guppy', fin: [255, 130, 60], tip: [90, 160, 255], net: 0.04, tail: 1.7, tailSpread: 0.7,
      paint: (u) => (u > 0.6 ? [240, 150, 70] : [170, 176, 186]) },
    tadpole: { name: 'Tadpole', profile: PROFILES.tadpole, body: 0.92, pec: 0, tail: 0.7, tailSpread: 0.25, fin: [70, 62, 56], tip: [110, 100, 90], net: 0,
      paint: (u, v, n) => (n.a(u * 6, v * 2) > 0.65 ? [86, 76, 64] : [48, 42, 38]) },
    shrimp: { name: 'Shrimp', profile: PROFILES.slim, pec: 0, tail: 0.75, tailSpread: 0.8, fin: [240, 170, 150], tip: [255, 210, 200], net: 0, eyes: false,
      paint: (u) => (Math.sin(u * 34) > 0.55 ? [214, 110, 96] : [240, 158, 138]),
      extras: both(eyesAt(1, '#1a1010'), (ctx, f) => { for (const k of [-1, 1]) { const [x, y] = side(f, 0, k * 0.4); const a = f.ang[0] + k * 0.35; line(ctx, x, y, x + Math.cos(a) * f.len * 0.6, y + Math.sin(a) * f.len * 0.6, '#f3b8a8', 1); } }) },
    perch: { name: 'Perch', fin: [236, 120, 50], tip: [255, 170, 90], net: 0.08,
      paint: (u, v) => (Math.sin(u * 26) > 0.35 && Math.abs(v) > 0.2 ? [70, 92, 40] : [178, 176, 76]) },
    trout: { name: 'Trout', profile: PROFILES.slim, fin: [150, 140, 110], tip: [220, 200, 170], net: 0.06,
      paint: (u, v, n) => (n.c(u * 14, v * 4) > 0.68 ? [40, 40, 30] : Math.abs(v) > 0.58 ? [212, 140, 142] : [128, 140, 92]) },
    pike: { name: 'Pike', profile: PROFILES.slim, body: 0.88, fin: [120, 140, 70], tip: [190, 200, 120], net: 0.05, tail: 0.85,
      paint: (u, v, n) => (n.c(u * 12, v * 3.5) > 0.62 ? [196, 204, 140] : u < 0.12 ? [70, 92, 52] : [82, 112, 60]) },
    catfish: { name: 'Catfish', profile: PROFILES.catfish, wide: 1.1, fin: [90, 80, 70], tip: [130, 118, 100], net: 0.05,
      paint: (u, v, n) => (n.a(u * 5, v * 2) > 0.6 ? [62, 56, 50] : [94, 86, 74]), extras: whiskers(1, '#3a332c') },
    turtle: { name: 'Turtle', profile: PROFILES.turtle, wide: 1.25, body: 0.95, pec: 1.9, pecSweep: 0.2, pec2: 1.2, pec2At: 9, tail: 0, fin: [120, 130, 90], tip: [150, 160, 110], net: 0, eyes: false,
      paint: (u, v, n) => (u < 0.14 ? [128, 136, 92] : Math.abs(v) > 0.86 ? [140, 130, 80] : n.a(u * 7, v * 3) > 0.5 ? [64, 74, 42] : [92, 104, 58]),
      extras: eyesAt(0, '#101008') },
    eel: { name: 'Eel', profile: PROFILES.eel, body: 0.96, pec: 0.45, tail: 0.4, tailSpread: 0.2, fin: [70, 80, 50], tip: [110, 120, 70], net: 0,
      paint: (u, v) => (Math.abs(v) > 0.7 ? [150, 150, 80] : [70, 82, 50]) },
    moray: { name: 'Moray', profile: PROFILES.eel, body: 0.96, pec: 0, tail: 0.35, tailSpread: 0.2, fin: [140, 130, 50], tip: [170, 160, 70], net: 0,
      paint: (u, v, n) => (n.c(u * 16, v * 4) > 0.6 ? [50, 50, 24] : [150, 140, 60]) },
    tang: { name: 'Blue tang', wide: 1.4, profile: PROFILES.round, fin: [30, 60, 180], tip: [250, 214, 40], net: 0.04,
      paint: (u, v) => (Math.abs(v) > 0.3 && Math.abs(v) < 0.75 && u > 0.2 && u < 0.7 ? [18, 24, 50] : [44, 96, 226]) },
    clown: { name: 'Clownfish', wide: 1.15, profile: PROFILES.round, fin: [250, 130, 40], tip: [20, 20, 20], net: 0,
      paint: (u) => { for (const b of [0.18, 0.5, 0.8]) { const d = Math.abs(u - b); if (d < 0.05) return [250, 250, 246]; if (d < 0.07) return [20, 20, 20]; } return [250, 120, 30]; } },
    barracuda: { name: 'Barracuda', profile: PROFILES.slim, body: 0.88, fin: [150, 160, 166], tip: [70, 76, 82], net: 0.03, tailSpread: 0.6,
      paint: (u) => (Math.sin(u * 22) > 0.7 ? [112, 122, 128] : [184, 194, 200]) },
    reefShark: { name: 'Reef shark', profile: PROFILES.shark, pec: 1.9, pecSweep: 1.0, tail: 1.3, tailSpread: 0.75, fin: [112, 122, 132], tip: [26, 26, 30], net: 0,
      paint: (u, v) => (Math.abs(v) < 0.18 && u > 0.2 && u < 0.85 ? [92, 102, 112] : [118, 128, 138]) },
    greatWhite: { name: 'Great white', profile: PROFILES.shark, wide: 1.1, pec: 2, pecSweep: 1.0, tail: 1.35, tailSpread: 0.8, fin: [110, 120, 130], tip: [80, 88, 96], net: 0,
      paint: (u, v, n) => (n.b(u * 9, v * 3) > 0.75 ? [90, 98, 108] : Math.abs(v) > 0.85 ? [200, 206, 212] : [122, 132, 142]) },
    sardine: { name: 'Sardine', profile: PROFILES.slim, fin: [170, 190, 210], tip: [220, 230, 240], net: 0.05,
      paint: (u, v) => (Math.abs(v) < 0.4 ? [70, 110, 160] : [196, 210, 226]) },
    tuna: { name: 'Tuna', profile: PROFILES.shark, wide: 1.1, fin: [236, 196, 40], tip: [255, 230, 120], tail: 1.2, tailSpread: 0.85, net: 0.03,
      paint: (u, v) => (Math.abs(v) > 0.6 ? [190, 200, 214] : [30, 50, 112]) },
    swordfish: { name: 'Swordfish', profile: PROFILES.shark, pec: 1.3, pecSweep: 0.9, tail: 1.3, tailSpread: 0.85, fin: [60, 80, 130], tip: [40, 52, 90], net: 0,
      paint: (u, v) => (Math.abs(v) > 0.7 ? [150, 160, 190] : [54, 72, 124]),
      extras: (ctx, f) => { const [x, y] = ahead(f, f.len * 0.4); line(ctx, f.x[0], f.y[0], x, y, '#5a6a90', Math.max(1, f.len / 60)); } },
    lantern: { name: 'Lanternfish', fin: [60, 70, 90], tip: [90, 110, 140], net: 0,
      paint: () => [36, 46, 66],
      extras: (ctx, f) => { for (let i = 2; i < 12; i += 2) for (const k of [-0.75, 0.75]) { const [x, y] = side(f, i, k); dot(ctx, x, y, '#8ff7ff', 1); } } },
    squid: { name: 'Squid', profile: PROFILES.squid, pec: 1.1, pecAt: 1, pecSweep: 0.15, tail: 0, fin: [230, 140, 140], tip: [250, 190, 190], net: 0, eyes: false,
      paint: (u, v, n) => (n.c(u * 10, v * 3) > 0.62 ? [170, 60, 70] : [226, 118, 118]),
      under: tentacles(8, 0.018, '#d77a7c'), extras: eyesAt(10, '#151018') },
    angler: { name: 'Anglerfish', profile: PROFILES.angler, wide: 1.3, fin: [60, 48, 44], tip: [90, 72, 64], net: 0,
      paint: (u, v, n) => (n.a(u * 6, v * 3) > 0.6 ? [46, 36, 34] : [66, 52, 46]),
      extras: (ctx, f) => {
        const [x, y] = ahead(f, f.len * 0.32), a = f.ang[0] + Math.sin(f.phase * 0.5) * 0.3;
        line(ctx, f.x[0], f.y[0], x, y, '#5a4a40', 1);
        dot(ctx, x, y, '#fff3a8', Math.max(2, Math.round(f.len / 28))); dot(ctx, x + Math.cos(a), y + Math.sin(a), '#ffffff', 1);
      } },
    whale: { name: 'Whale', profile: PROFILES.whale, wide: 1.15, pec: 1.5, pecSweep: 0.8, tail: 1.1, tailSpread: 1.25, fin: [70, 84, 108], tip: [110, 124, 150], net: 0,
      paint: (u, v, n) => (n.b(u * 7, v * 3) > 0.72 ? [130, 146, 170] : [70, 86, 112]) },
    serpent: { name: 'Sea serpent', profile: PROFILES.eel, body: 0.96, pec: 0.7, tail: 0.6, tailSpread: 0.35, fin: [30, 80, 90], tip: [90, 220, 210], net: 0,
      paint: (u, v, n) => (n.c(u * 18, v * 3) > 0.7 ? [110, 240, 220] : [28, 72, 82]), extras: spikes('#1d4c55') },
  };

  // bosses: big, darker, with a name; they can't be swallowed, only beaten
  const BOSSES = {
    pike: Object.assign({}, S.pike, { name: 'OLD PIKE', paint: (u, v, n) => (n.c(u * 12, v * 3.5) > 0.6 ? [170, 176, 120] : Math.abs(v) < 0.2 && u > 0.3 ? [40, 56, 30] : [58, 82, 44]) }),
    turtle: Object.assign({}, S.turtle, { name: 'SNAPPING TURTLE', paint: (u, v, n) => (u < 0.14 ? [96, 96, 70] : Math.abs(v) > 0.86 ? [100, 92, 60] : n.a(u * 7, v * 3) > 0.5 ? [44, 46, 30] : [70, 70, 46]), extras: both(eyesAt(0, '#ffcc22'), spikes('#3a3a24')) }),
    catfish: Object.assign({}, S.catfish, { name: 'LAKE LORD', paint: (u, v, n) => (n.a(u * 5, v * 2) > 0.55 ? [40, 36, 34] : [70, 62, 54]), extras: whiskers(1.4, '#2a241e') }),
    reefShark: Object.assign({}, S.reefShark, { name: 'REEF SHARK' }),
    greatWhite: Object.assign({}, S.greatWhite, { name: 'GREAT WHITE', wide: 1.15 }),
    kraken: Object.assign({}, S.squid, { name: 'THE KRAKEN', paint: (u, v, n) => (n.c(u * 10, v * 3) > 0.6 ? [90, 16, 28] : [150, 34, 46]), under: tentacles(10, 0.03, '#8a1f2c'), extras: eyesAt(10, '#ffd24a') }),
    leviathan: Object.assign({}, S.serpent, { name: 'LEVIATHAN', fin: [60, 30, 90], tip: [200, 120, 255], paint: (u, v, n) => (n.c(u * 18, v * 3) > 0.68 ? [200, 130, 255] : [44, 24, 66]), extras: both(spikes('#2a1440'), eyesAt(0, '#ff5a8a')) }),
  };

  for (const k in S) { S[k].key = k; S[k].metal = S[k].metal || 0; }
  for (const k in BOSSES) { BOSSES[k].key = 'boss-' + k; BOSSES[k].metal = 0; }

  root.KoiSpecies = { S, BOSSES, PROFILES };
})(this);
