// Dev tool: render a Koi page in a hidden Electron window and save a screenshot.
//   electron tools/capture.js "game.html#zone=6&boss" out.png [width] [height] [waitMs]
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const [page, out, w = '1600', h = '900', wait = '2500'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
app.setPath('userData', path.join(app.getPath('temp'), 'koi-capture'));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: +w, height: +h, show: false, frame: false, useContentSize: true,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  win.webContents.setFrameRate(30);
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('[page]', msg); });
  const [file, hash] = page.split('#');
  await win.loadFile(path.join(__dirname, '..', file), { hash: hash || '' });
  await new Promise((r) => setTimeout(r, +wait));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(out, img.toPNG());
  console.log('saved', out, img.getSize());
  app.exit(0);
});
