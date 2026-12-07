// main.js - Koi main process: the wallpaper window, tray menu, settings, power,
// location, watchdog and CPU log.
'use strict';
const { app, BrowserWindow, Tray, Menu, screen, ipcMain, powerMonitor, shell, session, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const desk = require('./desktop');

app.setName('Koi');
app.setAppUserModelId('com.koi.koi');
// The wallpaper window sits behind everything, so Chromium must never decide it is "hidden".
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// dev only: KOI_FLAGS="switch-a switch-b=value" to try Chromium switches
for (const f of (process.env.KOI_FLAGS || '').split(/\s+/).filter(Boolean)) {
  const [k, ...v] = f.replace(/^--/, '').split('=');
  if (v.length) app.commandLine.appendSwitch(k, v.join('=')); else app.commandLine.appendSwitch(k);
}

const ICON = path.join(__dirname, 'assets', 'koi.ico');
const THEME_BG = { moonlit: '#04121c', biolum: '#010a10', twilight: '#0c0a22' };
const THEME_NAMES = { moonlit: 'Moonlit depths', biolum: 'Bioluminescent', twilight: 'Twilight' };

const DEFAULTS = {
  fishCount: 16,
  puffer: true,
  theme: 'moonlit', // 'moonlit' | 'biolum' | 'twilight'
  clickRipples: true,
  battery: 'onBattery', // 'onBattery' | 'always' | 'never'
  smoothness: 'light', // 'light' (calm 20 fps) | 'smooth' (calm 30 fps); dancing is always 30
  gameScreen: 'main', // a display id, or 'span'; anything else means the main screen
  danceToMusic: true,
  startAtLogin: null, // null = not decided yet (packaged builds default to on)
};

let settings = null;
let pondWin = null;
let gameWin = null; // Feeding Frenzy
let tray = null;
let geo = null; // virtual-desktop geometry (physical pixels) + screens as fractions
let attach = { mode: 'pending', parent: null, info: '' };
const sleepReasons = new Set();
let quitting = false;
const wd = { lastBeat: Date.now(), frames: -1, framesAt: Date.now(), reloads: 0 };

// ---------------------------------------------------------------- settings
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    settings = Object.assign({}, DEFAULTS, raw);
    if (!THEME_NAMES[settings.theme]) settings.theme = DEFAULTS.theme; // older light themes are gone
  } catch (_) {
    settings = JSON.parse(JSON.stringify(DEFAULTS));
  }
}
function saveSettings() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const tmp = settingsFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
    fs.renameSync(tmp, settingsFile());
  } catch (e) { log('settings save failed: ' + e.message); }
}
function set(key, value) {
  settings[key] = value;
  saveSettings();
  pushSettings();
  rebuildMenu();
}

function log(msg) {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'koi.log'), `${new Date().toISOString()} ${msg}\n`);
  } catch (_) {}
}

// ---------------------------------------------------------------- geometry
function computeGeometry() {
  const displays = screen.getAllDisplays();
  const primaryId = screen.getPrimaryDisplay().id;
  const phys = displays.map((d) => ({ d, r: screen.dipToScreenRect(null, d.bounds) }));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let dx0 = Infinity, dy0 = Infinity, dx1 = -Infinity, dy1 = -Infinity;
  for (const { d, r } of phys) {
    x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width); y1 = Math.max(y1, r.y + r.height);
    dx0 = Math.min(dx0, d.bounds.x); dy0 = Math.min(dy0, d.bounds.y);
    dx1 = Math.max(dx1, d.bounds.x + d.bounds.width); dy1 = Math.max(dy1, d.bounds.y + d.bounds.height);
  }
  const vw = x1 - x0, vh = y1 - y0;
  return {
    vx: x0, vy: y0, vw, vh,
    dip: { x: dx0, y: dy0, width: dx1 - dx0, height: dy1 - dy0 },
    screens: phys.map(({ d, r }) => ({
      id: d.id, primary: d.id === primaryId, scale: d.scaleFactor,
      x: (r.x - x0) / vw, y: (r.y - y0) / vh, w: r.width / vw, h: r.height / vh,
      px: r.width, py: r.height,
    })),
  };
}

// ---------------------------------------------------------------- the wallpaper window
function hwndOf(win) {
  const b = win.getNativeWindowHandle();
  return (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))).toString();
}

function send(ch, data) {
  if (pondWin && !pondWin.isDestroyed()) pondWin.webContents.send(ch, data);
}

function createPondWindow() {
  geo = computeGeometry();
  attach = { mode: 'pending', parent: null, info: '' };
  pondWin = new BrowserWindow({
    x: geo.dip.x, y: geo.dip.y, width: geo.dip.width, height: geo.dip.height,
    // resizable must stay true: Electron clamps a new window to one monitor's work area, and a
    // non-resizable window would then refuse the stretch across every monitor (WM_GETMINMAXINFO).
    // It has no frame, so the user still can't resize it.
    show: false, frame: false, transparent: false, resizable: true, movable: false,
    enableLargerThanScreen: true,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    focusable: false, hasShadow: false, thickFrame: false, title: 'Koi', icon: ICON,
    backgroundColor: THEME_BG[settings.theme] || THEME_BG.turquoise,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false, spellcheck: false,
    },
  });
  pondWin.setIgnoreMouseEvents(true);
  pondWin.setMenu(null);
  pondWin.loadFile('index.html');
  pondWin.once('ready-to-show', () => attachWindow());
  pondWin.webContents.on('render-process-gone', (_e, d) => { log('renderer gone: ' + d.reason); reloadPond('crash'); });
  pondWin.on('unresponsive', () => reloadPond('unresponsive'));
  pondWin.on('closed', () => {
    pondWin = null;
    if (!quitting) { log('pond window closed (Explorer restart?) - recreating'); setTimeout(createPondWindow, 2500); }
  });
}

async function attachWindow() {
  if (!pondWin) return;
  pondWin.setOpacity(0); // invisible while we reparent it (no flash over your windows)
  pondWin.showInactive();
  if (attach.mode !== 'progman' && attach.mode !== 'workerw') pondWin.setBounds(geo.dip); // undo the one-monitor clamp
  const hwnd = hwndOf(pondWin);
  let res;
  try { res = await desk.attachToDesktop(hwnd); } catch (e) { res = { ok: false, reason: e.message }; }
  if (!pondWin) return;
  if (res.ok) {
    attach = { mode: res.mode, parent: res.parent, info: `${res.mode} ${res.vw}x${res.vh}` };
    log(`attached behind desktop icons via ${res.mode} (${res.vw}x${res.vh} at ${res.vx},${res.vy})`);
  } else {
    attach = { mode: 'fallback', parent: null, info: res.reason };
    log('WorkerW attach failed (' + res.reason + ') - using bottom-most window fallback');
    pondWin.setAlwaysOnTop(false);
    pondWin.setBounds(geo.dip);
    desk.sendToBottom(hwnd);
    pondWin.on('focus', () => { pondWin.blur(); desk.sendToBottom(hwnd); });
  }
  pondWin.setOpacity(1);
  send('screens', geo.screens);
  if (clickWatch) { const c = clickWatch; clickWatch = null; c.stop(); }
  syncClicks();
  rebuildMenu();
}

// ---------------------------------------------------------------- Feeding Frenzy
// gameScreen: 'span', or a display id (as a string). Anything unknown falls back to the main screen.
function gameBounds() {
  if (settings.gameScreen === 'span') return { b: geo ? geo.dip : screen.getPrimaryDisplay().bounds, span: true };
  const d = screen.getAllDisplays().find((x) => String(x.id) === String(settings.gameScreen)) || screen.getPrimaryDisplay();
  return { b: d.bounds, span: false };
}
function gameScreenItems() {
  const primary = screen.getPrimaryDisplay().id;
  const list = screen.getAllDisplays().slice().sort((a, b) => (a.id === primary ? -1 : b.id === primary ? 1 : a.bounds.x - b.bounds.x));
  const chosen = list.some((d) => String(d.id) === String(settings.gameScreen)) || settings.gameScreen === 'span' ? settings.gameScreen : String(primary);
  const items = list.map((d, i) => {
    const px = screen.dipToScreenRect(null, d.bounds);
    return radio(`Screen ${i + 1} — ${px.width}×${px.height}${d.id === primary ? ' (main)' : ''}`, String(d.id) === String(chosen), () => set('gameScreen', String(d.id)));
  });
  if (list.length > 1) items.push(radio('All screens', chosen === 'span', () => set('gameScreen', 'span')));
  return items;
}

function startGame() {
  if (gameWin) { gameWin.show(); gameWin.focus(); return; }
  const { b, span } = gameBounds();
  gameWin = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    show: false, frame: false, resizable: true, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, hasShadow: false, thickFrame: false, enableLargerThanScreen: true,
    title: 'Feeding Frenzy', icon: ICON, backgroundColor: THEME_BG[settings.theme] || THEME_BG.turquoise,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
    },
  });
  gameWin.setMenu(null);
  gameWin.setAlwaysOnTop(true, 'screen-saver');
  gameWin.loadFile('game.html', { hash: span ? 'span' : '' });
  gameWin.once('ready-to-show', () => {
    if (!gameWin) return;
    gameWin.setBounds(b); // undo Electron's clamp to one monitor's work area
    gameWin.show(); gameWin.focus();
  });
  gameWin.webContents.on('render-process-gone', () => { if (gameWin) gameWin.close(); });
  gameWin.on('closed', () => {
    gameWin = null;
    send('cmd', { type: 'game', arg: false });
    log('Feeding Frenzy closed');
    rebuildMenu();
  });
  send('cmd', { type: 'game', arg: true }); // the pond stops listening: loopback would hear the game
  log('Feeding Frenzy started' + (span ? ' (all monitors)' : ''));
  rebuildMenu();
}
function stopGame() { if (gameWin) gameWin.close(); }

function reloadPond(why) {
  if (!pondWin || pondWin.isDestroyed()) return;
  wd.reloads++;
  log(`watchdog reload (${why}), #${wd.reloads}`);
  wd.lastBeat = Date.now(); wd.framesAt = Date.now(); wd.frames = -1;
  pondWin.webContents.reloadIgnoringCache();
}

let displayTimer = null;
function onDisplaysChanged() {
  clearTimeout(displayTimer);
  displayTimer = setTimeout(() => {
    if (!pondWin) return;
    const next = computeGeometry();
    // attaching itself can fire display-metrics-changed; ignore events that change nothing
    if (geo && JSON.stringify(next) === JSON.stringify(geo)) return;
    geo = next;
    log('displays changed: ' + geo.screens.map((s) => `${s.px}x${s.py}`).join(' + '));
    if (attach.mode === 'fallback') { pondWin.setBounds(geo.dip); send('screens', geo.screens); }
    else attachWindow();
  }, 1200);
}

// ---------------------------------------------------------------- click ripples
let clickWatch = null, clickRestarts = 0;
function syncClicks() {
  const want = settings.clickRipples !== false && pondWin && attach.mode !== 'pending' && !sleepReasons.size;
  if (want && !clickWatch) {
    clickWatch = desk.watchClicks(hwndOf(pondWin), (x, y) => {
      if (!geo) return;
      send('click', { x: (x - geo.vx) / geo.vw, y: (y - geo.vy) / geo.vh });
    }, () => {
      clickWatch = null;
      if (!quitting && clickRestarts++ < 5) setTimeout(syncClicks, 5000);
    });
  } else if (!want && clickWatch) { const c = clickWatch; clickWatch = null; c.stop(); }
}

// ---------------------------------------------------------------- cursor
let lastCur = { x: NaN, y: NaN };
function pollCursor() {
  if (!pondWin || sleepReasons.size || !geo) return;
  const p = screen.getCursorScreenPoint();
  if (p.x === lastCur.x && p.y === lastCur.y) return;
  lastCur = p;
  const ph = screen.dipToScreenPoint(p);
  send('cursor', { x: (ph.x - geo.vx) / geo.vw, y: (ph.y - geo.vy) / geo.vh });
}

// ---------------------------------------------------------------- power & sleep
function saverActive() {
  if (settings.battery === 'always') return true;
  if (settings.battery === 'never') return false;
  return powerMonitor.isOnBatteryPower();
}
function pushPower() { send('power', { saver: saverActive() }); }
function setSleep(reason, on) {
  const before = sleepReasons.size > 0;
  if (on) sleepReasons.add(reason); else sleepReasons.delete(reason);
  const after = sleepReasons.size > 0;
  if (before !== after) {
    send('sleep', after);
    syncClicks();
    log(after ? `sleep (${[...sleepReasons].join(',')})` : 'wake');
  }
}
function checkIdle() {
  const state = powerMonitor.getSystemIdleState(600);
  setSleep('lock', state === 'locked' || sleepReasons.has('lock-event'));
  // 10 min with no input: displays are usually off by now. Not while music plays: people
  // watch the fish dance without touching the mouse.
  const musicOn = musicState === 'listening' || musicState === 'demo';
  setSleep('idle', state === 'idle' && !musicOn);
}

// ---------------------------------------------------------------- location
function pushSettings() {
  send('settings', { ...settings });
}
// ---------------------------------------------------------------- tray menu
function radio(label, checked, click, extra) { return { label, type: 'radio', checked, click, ...(extra || {}) }; }

let demoDance = false;
function musicLabel() {
  if (gameWin) return 'Music: paused while Feeding Frenzy plays';
  return {
    listening: 'Music: listening ♪ (dancing)', quiet: 'Music: quiet (waiting for a song)',
    off: 'Music: off', failed: 'Music: can\'t hear the PC (capture failed)', demo: 'Music: demo beat',
  }[musicState] || 'Music: off';
}

function rebuildMenu() {
  if (!tray) return;
  const s = settings;
  const wallLabel = attach.mode === 'pending' ? 'Wallpaper: starting…'
    : attach.mode === 'fallback' ? 'Wallpaper: fallback window (WorkerW failed)'
    : 'Wallpaper: behind desktop icons';

  const menu = Menu.buildFromTemplate([
    { label: `Koi ${app.getVersion()}`, enabled: false },
    { label: wallLabel, enabled: false },
    { type: 'separator' },
    { label: 'Feed the fish', click: () => send('cmd', { type: 'feed' }) },
    {
      label: 'How many fish', submenu: [6, 10, 16, 24].map((n) => radio(String(n), s.fishCount === n, () => set('fishCount', n))),
    },
    { label: 'Pufferfish', type: 'checkbox', checked: s.puffer, click: (i) => set('puffer', i.checked) },
    { type: 'separator' },
    {
      label: 'Pond theme',
      submenu: Object.keys(THEME_NAMES).map((k) => radio(THEME_NAMES[k], s.theme === k, () => set('theme', k))),
    },
    { label: 'Ripples when I click the desktop', type: 'checkbox', checked: s.clickRipples !== false, click: (i) => { set('clickRipples', i.checked); syncClicks(); } },
    { type: 'separator' },
    { label: musicLabel(), enabled: false },
    ...(musicState === 'failed' ? [
      { label: 'Try listening again', click: () => send('cmd', { type: 'music-retry' }) },
      { label: 'Windows sound settings…', click: () => shell.openExternal('ms-settings:sound') },
    ] : []),
    { label: 'Dance to my music', type: 'checkbox', checked: s.danceToMusic !== false, click: (i) => set('danceToMusic', i.checked) },
    { label: 'Demo dance', type: 'checkbox', checked: demoDance, click: (i) => { demoDance = i.checked; send('cmd', { type: 'demo', arg: demoDance }); rebuildMenu(); } },
    gameWin ? { label: 'Stop Feeding Frenzy', click: stopGame } : { label: 'Play Feeding Frenzy', click: startGame },
    { label: 'Feeding Frenzy screen', submenu: gameScreenItems() },
    { type: 'separator' },
    {
      label: 'Battery saver', submenu: [
        radio('On battery', s.battery === 'onBattery', () => { set('battery', 'onBattery'); pushPower(); }),
        radio('Always', s.battery === 'always', () => { set('battery', 'always'); pushPower(); }),
        radio('Never', s.battery === 'never', () => { set('battery', 'never'); pushPower(); }),
      ],
    },
    {
      label: 'Smoothness', submenu: [
        radio('Light — 20 fps when calm (~2% CPU)', s.smoothness !== 'smooth', () => set('smoothness', 'light')),
        radio('Smooth — 30 fps always (~3% CPU)', s.smoothness === 'smooth', () => set('smoothness', 'smooth')),
      ],
    },
    { label: 'Start at login', type: 'checkbox', checked: !!s.startAtLogin, click: (i) => { applyLogin(i.checked); set('startAtLogin', i.checked); } },
    { label: 'Open log folder', click: () => shell.openPath(app.getPath('userData')) },
    { type: 'separator' },
    { label: 'Quit Koi', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(`Koi — ${THEME_NAMES[s.theme] || ''}`);
}

function applyLogin(on) {
  const opts = { openAtLogin: on };
  if (!app.isPackaged) { opts.path = process.execPath; opts.args = [app.getAppPath()]; }
  app.setLoginItemSettings(opts);
}

// ---------------------------------------------------------------- IPC
function setupIpc() {
  ipcMain.on('get-init', (e) => {
    if (!geo) geo = computeGeometry();
    e.returnValue = {
      version: app.getVersion(),
      settings: { ...settings },
      screens: geo.screens,
      saver: saverActive(),
      sleeping: sleepReasons.size > 0,
    };
  });
  ipcMain.on('heartbeat', (_e, d) => {
    wd.lastBeat = Date.now();
    wd.pageSleeping = !!(d && d.sleeping);
    if (d && typeof d.frames === 'number' && d.frames !== wd.frames) { wd.frames = d.frames; wd.framesAt = Date.now(); }
  });
  ipcMain.on('snapshot-data', (_e, d) => {
    if (!d || typeof d.path !== 'string' || typeof d.data !== 'string') return;
    if (!pendingSnapshots.has(d.path)) return; // only paths we asked for
    pendingSnapshots.delete(d.path);
    try {
      fs.writeFileSync(d.path, Buffer.from(d.data.replace(/^data:image\/png;base64,/, ''), 'base64'));
      log('snapshot written ' + d.path);
    } catch (e) { log('snapshot failed ' + e.message); }
  });
  ipcMain.on('log', (_e, msg) => log('[page] ' + String(msg).slice(0, 500)));
  ipcMain.on('game', (e, d) => {
    if (!gameWin || e.sender !== gameWin.webContents || !d) return;
    if (d.type === 'quit') stopGame();
  });
  ipcMain.on('music-state', (e, s) => {
    if (!pondWin || e.sender !== pondWin.webContents) return;
    if (!['listening', 'quiet', 'off', 'failed', 'demo'].includes(s) || s === musicState) return;
    musicState = s;
    log('music: ' + s);
    rebuildMenu();
  });
}

// ---------------------------------------------------------------- music capture
// The pond page asks for getDisplayMedia; we answer with the first screen plus Windows
// loopback audio (everything the PC plays). The page drops the video track at once.
let musicState = 'off';
function setupCapture() {
  session.defaultSession.setDisplayMediaRequestHandler((req, callback) => {
    const ok = pondWin && !pondWin.isDestroyed() && req.frame && req.frame === pondWin.webContents.mainFrame;
    if (!ok) { callback({}); return; }
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        if (!sources.length) { callback({}); return; }
        callback({ video: sources[0], audio: 'loopback' });
      })
      .catch((e) => { log('desktopCapturer failed: ' + e.message); callback({}); });
  });
}

// ---------------------------------------------------------------- dev commands
// `Koi.exe --snapshot=C:\x.png`, `--showcase=C:\x.png`, `--cmd=feed`, `--cmd=time:2026-11-30T17:10`,
// `--cmd=theme:night`, `--cmd=fish:24`. Sent to the running instance via second-instance.
const pendingSnapshots = new Set();
function handleArgs(argv) {
  for (const a of argv) {
    let m;
    if ((m = /^--(snapshot|showcase)=(.+)$/.exec(a))) {
      const p = path.resolve(m[2].replace(/^"|"$/g, ''));
      if (m[1] === 'snapshot') {
        if (pondWin) pondWin.webContents.capturePage().then((img) => { fs.writeFileSync(p, img.toPNG()); log('snapshot written ' + p); }).catch((e) => log('snapshot failed ' + e.message));
      } else { pendingSnapshots.add(p); send('cmd', { type: m[1], path: p }); }
    } else if ((m = /^--cmd=(.+)$/.exec(a))) {
      const [type, ...rest] = m[1].split(':');
      const arg = rest.join(':');
      if (type === 'theme' && THEME_NAMES[arg]) set('theme', arg);
      else if (type === 'fish' && [6, 10, 16, 24].includes(+arg)) set('fishCount', +arg);
      else if (type === 'reattach') attachWindow();
      else if (type === 'game') { if (arg === 'off') stopGame(); else startGame(); }
      else if (type === 'demo') { demoDance = arg !== 'off'; send('cmd', { type, arg: demoDance }); rebuildMenu(); }
      else send('cmd', { type, arg });
    }
  }
}

// ---------------------------------------------------------------- CPU log
function logCpu() {
  try {
    const metrics = app.getAppMetrics();
    const total = metrics.reduce((sum, m) => sum + (m.cpu ? m.cpu.percentCPUUsage : 0), 0);
    const file = path.join(app.getPath('userData'), 'cpu-log.txt');
    const state = sleepReasons.size ? 'asleep' : 'awake';
    const line = `${new Date().toISOString()}\t${(total / os.cpus().length).toFixed(2)}% of PC\t${total.toFixed(2)}% of one core\t${state}\n`;
    fs.appendFileSync(file, line);
    const st = fs.statSync(file);
    if (st.size > 200000) fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').slice(-1000).join('\n'));
  } catch (_) {}
}

// ---------------------------------------------------------------- boot
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => handleArgs(argv));
  app.on('window-all-closed', (e) => e.preventDefault && e.preventDefault());
  app.on('before-quit', () => { quitting = true; if (clickWatch) clickWatch.stop(); });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    loadSettings();
    if (settings.startAtLogin === null) {
      settings.startAtLogin = app.isPackaged;
      saveSettings();
      if (app.isPackaged) applyLogin(true);
    }
    log(`Koi ${app.getVersion()} starting (electron ${process.versions.electron})`);
    setupIpc();
    setupCapture();

    tray = new Tray(ICON);
    tray.setToolTip('Koi');
    rebuildMenu();

    createPondWindow();

    setInterval(pollCursor, 80);

    screen.on('display-added', onDisplaysChanged);
    screen.on('display-removed', onDisplaysChanged);
    screen.on('display-metrics-changed', onDisplaysChanged);

    powerMonitor.on('lock-screen', () => setSleep('lock-event', true) || setSleep('lock', true));
    powerMonitor.on('unlock-screen', () => { setSleep('lock-event', false); setSleep('lock', false); });
    powerMonitor.on('suspend', () => setSleep('suspend', true));
    powerMonitor.on('resume', () => { setSleep('suspend', false); onDisplaysChanged(); });
    powerMonitor.on('on-battery', pushPower);
    powerMonitor.on('on-ac', pushPower);
    setInterval(checkIdle, 15000);

    // watchdog: heartbeat every 5 s from the page; reload if silent or frozen for 20 s
    setInterval(() => {
      if (!pondWin || attach.mode === 'pending') return;
      const now = Date.now();
      if (now - wd.lastBeat > 20000) reloadPond('no heartbeat');
      else if (!sleepReasons.size && !wd.pageSleeping && wd.frames >= 0 && now - wd.framesAt > 20000) reloadPond('no drawing');
    }, 5000);

    // explorer restart check (fallback for when our window survives but loses its parent)
    setInterval(async () => {
      if (!pondWin || !attach.parent) return;
      try { if (!(await desk.isAttached(hwndOf(pondWin), attach.parent))) { log('lost desktop parent - reattaching'); attachWindow(); } } catch (_) {}
    }, 5 * 60000);

    setInterval(logCpu, 60000);
    setTimeout(() => handleArgs(process.argv), 4000);
  });
}
