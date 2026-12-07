// chip.js - Feeding Frenzy's original 8-bit soundtrack and sound effects, made live with the
// Web Audio API: a square-wave lead, a triangle bass and noise drums, looping at 150 BPM.
(function (root) {
  'use strict';

  const BPM = 150;
  const STEP = 60 / BPM / 4; // one 16th note
  let actx = null, master = null, musicBus = null, sfxBus = null, noise = null;
  let playing = false, muted = false, nextTime = 0, step = 0, timer = null;
  let transpose = 0, bossMode = false; // each zone plays in its own key; bosses add drive

  // ---------------------------------------------------------- the tune (original)
  // A minor: Am - F - C - G, eight bars. Lead notes are [step in bar, midi note, length in steps].
  const LEAD = [
    [[0, 69, 2], [2, 72, 2], [4, 76, 2], [6, 74, 1], [7, 72, 1], [8, 74, 2], [10, 72, 2], [12, 69, 4]],
    [[0, 65, 2], [2, 69, 2], [4, 72, 2], [6, 74, 2], [8, 72, 2], [10, 69, 2], [12, 67, 2], [14, 65, 2]],
    [[0, 67, 2], [2, 72, 2], [4, 76, 3], [7, 79, 1], [8, 76, 2], [10, 74, 2], [12, 72, 4]],
    [[0, 71, 2], [2, 74, 2], [4, 79, 2], [6, 77, 1], [7, 76, 1], [8, 74, 4], [12, 71, 2], [14, 74, 2]],
    [[0, 76, 1], [1, 76, 1], [2, 81, 2], [4, 79, 2], [6, 76, 2], [8, 74, 1], [9, 76, 1], [10, 72, 2], [12, 81, 4]],
    [[0, 77, 2], [2, 76, 2], [4, 74, 2], [6, 72, 2], [8, 74, 3], [11, 72, 1], [12, 69, 4]],
    [[0, 72, 1], [1, 74, 1], [2, 76, 2], [4, 79, 2], [6, 84, 2], [8, 83, 2], [10, 79, 2], [12, 76, 4]],
    [[0, 74, 2], [2, 79, 2], [4, 83, 2], [6, 81, 1], [7, 79, 1], [8, 76, 8]],
  ];
  const ROOTS = [45, 41, 48, 43, 45, 41, 48, 43];
  const BASS = [0, 0, 12, 0, 7, 0, 12, 7]; // eighth notes, intervals over the bar's root
  const KICK = [0, 6, 8], SNARE = [4, 12];

  function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function ensure() {
    if (actx) return true;
    try {
      actx = new AudioContext({ latencyHint: 'interactive' });
      master = actx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(actx.destination);
      musicBus = actx.createGain(); musicBus.gain.value = 0.55; musicBus.connect(master);
      sfxBus = actx.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
      noise = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return true;
    } catch (_) { return false; }
  }

  function tone(type, freq, t, len, vol, bus, slideTo) {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.setValueAtTime(vol, t + Math.max(0.006, len - 0.03));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(bus || musicBus);
    o.start(t); o.stop(t + len + 0.02);
  }

  function hiss(t, len, vol, filterType, freq, bus) {
    const s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
    s.buffer = noise;
    f.type = filterType; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f); f.connect(g); g.connect(bus || musicBus);
    s.start(t, Math.random() * 0.5); s.stop(t + len + 0.02);
  }

  function scheduleStep(i, t) {
    const bar = Math.floor(i / 16) % 8, s = i % 16;
    for (const n of LEAD[bar]) if (n[0] === s) tone('square', hz(n[1] + transpose), t, n[2] * STEP * 0.92, 0.07);
    if (s % 2 === 0 || bossMode) tone('triangle', hz(ROOTS[bar] + BASS[(s >> 1) % 8] + transpose - (bossMode ? 12 : 0)), t, STEP * (bossMode ? 0.9 : 1.8), 0.22);
    if (KICK.includes(s) || (bossMode && s % 4 === 0)) tone('sine', 150, t, 0.12, 0.5, musicBus, 40);
    if (SNARE.includes(s)) hiss(t, 0.14, 0.28, 'bandpass', 1800);
    if (s % 2 === 0 || bossMode) hiss(t, 0.035, 0.07, 'highpass', 7000);
  }

  function pump() {
    // schedule a little ahead so timing stays tight even if the page hiccups
    while (nextTime < actx.currentTime + 0.15) {
      scheduleStep(step, nextTime);
      step = (step + 1) % (16 * 8);
      nextTime += STEP;
    }
  }

  const Chip = {
    start() {
      if (!ensure()) return;
      if (actx.state === 'suspended') actx.resume();
      if (playing) return;
      playing = true; step = 0; nextTime = actx.currentTime + 0.06;
      pump();
      timer = setInterval(pump, 25);
    },
    stop() {
      playing = false; clearInterval(timer); timer = null;
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, actx.currentTime, 0.02);
      return muted;
    },
    get muted() { return muted; },
    setZone(z) { transpose = [0, 2, -3, 5, -2, -5, -7][z] || 0; },
    setBoss(on) { bossMode = !!on; },
    sfx(name) {
      if (!ensure() || muted) return;
      const t = actx.currentTime + 0.005;
      if (name === 'eat') {
        tone('square', 520, t, 0.07, 0.12, sfxBus, 1100);
        hiss(t, 0.06, 0.06, 'lowpass', 1600, sfxBus); // the slurp
      } else if (name === 'grow') {
        [72, 76, 79, 84].forEach((m, i) => tone('square', hz(m), t + i * 0.07, 0.09, 0.12, sfxBus));
      } else if (name === 'hurt') {
        tone('square', 330, t, 0.3, 0.16, sfxBus, 70);
        hiss(t, 0.2, 0.2, 'lowpass', 900, sfxBus);
      } else if (name === 'over') {
        [69, 65, 62, 57, 45].forEach((m, i) => tone('triangle', hz(m), t + i * 0.16, 0.2, 0.3, sfxBus));
      } else if (name === 'combo') {
        tone('square', 660, t, 0.06, 0.12, sfxBus, 1500);
        tone('square', 990, t + 0.05, 0.06, 0.1, sfxBus, 1800);
      } else if (name === 'power') {
        [76, 79, 83, 88].forEach((m, i) => tone('triangle', hz(m), t + i * 0.05, 0.08, 0.25, sfxBus));
      } else if (name === 'dash') {
        hiss(t, 0.4, 0.3, 'bandpass', 600, sfxBus);
        tone('sawtooth', 90, t, 0.35, 0.12, sfxBus, 50);
      } else if (name === 'hit') {
        tone('square', 200, t, 0.12, 0.2, sfxBus, 90);
        hiss(t, 0.12, 0.25, 'lowpass', 2500, sfxBus);
      } else if (name === 'bossDown') {
        [64, 60, 55, 52, 48, 45, 40].forEach((m, i) => tone('square', hz(m), t + i * 0.09, 0.12, 0.14, sfxBus));
        hiss(t, 1.2, 0.2, 'lowpass', 900, sfxBus);
      } else if (name === 'dive') {
        tone('sine', 520, t, 2.6, 0.2, sfxBus, 70);
        hiss(t, 2.4, 0.12, 'lowpass', 500, sfxBus);
      } else if (name === 'boss') {
        [69, 72, 76, 81, 84, 88].forEach((m, i) => tone('square', hz(m), t + i * 0.06, 0.1, 0.12, sfxBus));
      }
    },
    close() { Chip.stop(); try { if (actx) actx.close(); } catch (_) {} actx = null; },
  };
  root.KoiChip = Chip;
})(this);
