// preload.js - the only bridge between pages and the main process.
// Pages get window.koi with allow-listed channels; no Node access.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const FROM_MAIN = new Set(['cursor', 'click', 'settings', 'screens', 'power', 'sleep', 'cmd', 'game']);
const TO_MAIN = new Set(['heartbeat', 'snapshot-data', 'log', 'game', 'music-state']);

contextBridge.exposeInMainWorld('koi', {
  init: ipcRenderer.sendSync('get-init'),
  on(channel, fn) {
    if (!FROM_MAIN.has(channel) || typeof fn !== 'function') return;
    ipcRenderer.on(channel, (_e, data) => fn(data));
  },
  send(channel, data) {
    if (TO_MAIN.has(channel)) ipcRenderer.send(channel, data);
  },
});
