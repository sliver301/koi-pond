// music.js - listens to whatever the PC is playing (Windows loopback audio through the
// screen-capture API), finds the beat, and keeps a beat clock locked to tempo and phase.
// Nothing is recorded or saved: the audio only feeds an AnalyserNode.
//
// Public API (window.KoiMusic):
//   start()            begin listening (retries at most 3 times, then gives up -> state 'failed')
//   stop()             release the capture completely
//   setDemo(on)        built-in 120 BPM beat, no audio needed
//   setPaused(on)      pause listening (e.g. while Feeding Frenzy plays its own soundtrack)
//   onState(fn)        fn(state) with state 'listening' | 'quiet' | 'off' | 'failed' | 'demo'
//   read(now)          -> the shared `out` object below (no allocation), updated by the analysis timer
(function (root) {
  'use strict';

  const out = {
    playing: false,   // music is on (with ~5 s of grace through quiet gaps)
    beats: 0,         // beat counter, increases by 1 on every beat
    phase: 0,         // 0..1 progress through the current beat
    period: 0.5,      // seconds per beat
    bpm: 120,
    level: 0,         // overall loudness 0..1 (smoothed)
    bass: 0,          // bass energy relative to its recent average (1 = average)
    hit: 0,           // counter that increases on every strong bass hit
    beatAt: 0,        // performance.now()/1000 of the last beat
  };

  const FFT = 1024;            // small FFT: ~21 ms window at 48 kHz
  const GRACE = 5;             // seconds of quiet before the music counts as stopped
  const START_NEEDED = 1.2;    // seconds of real sound before the music counts as started
  const SOUND_FLOOR = 0.012;   // RMS below this is silence
  const MIN_P = 60 / 175, MAX_P = 60 / 78; // beat period range

  let state = 'off', stateFn = null;
  let stream = null, actx = null, analyser = null, srcNode = null, sinkGain = null;
  let freq = null, prevMag = null, timeBuf = null;
  let timer = null, retries = 0, retryTimer = null, wanted = false, paused = false, demo = false;

  // onset detection state
  let bassAvg = 0.001, fluxAvg = 0.001, odfMean = 0, odfVar = 0, lastOnset = -1, lastHit = -1;
  const onsets = new Float64Array(48); let onsetN = 0, onsetHead = 0;
  // beat clock
  let nextBeat = 0, conf = 0, lastTempoFit = 0;
  // music on/off
  let soundSince = -1, lastSound = -100;

  function now() { return performance.now() / 1000; }
  function setState(s) { if (s !== state) { state = s; if (stateFn) try { stateFn(s); } catch (_) {} } }

  // ------------------------------------------------------------ capture
  async function open() {
    clearTimeout(retryTimer);
    if (!wanted || paused || demo || stream) return;
    try {
      // main.js answers this with { video: screen, audio: 'loopback' }
      const s = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
      s.getVideoTracks().forEach((t) => { t.stop(); s.removeTrack(t); }); // only the audio is used
      const at = s.getAudioTracks();
      if (!at.length) { s.getTracks().forEach((t) => t.stop()); throw new Error('no audio track'); }
      if (!wanted || paused || demo) { at.forEach((t) => t.stop()); return; }
      stream = s;
      actx = new AudioContext({ latencyHint: 'interactive' });
      srcNode = actx.createMediaStreamSource(stream);
      analyser = actx.createAnalyser();
      analyser.fftSize = FFT;
      analyser.smoothingTimeConstant = 0;
      // keep the graph pulled without making any sound
      sinkGain = actx.createGain(); sinkGain.gain.value = 0;
      srcNode.connect(analyser); analyser.connect(sinkGain); sinkGain.connect(actx.destination);
      freq = new Float32Array(analyser.frequencyBinCount);
      prevMag = new Float32Array(analyser.frequencyBinCount);
      timeBuf = new Float32Array(FFT);
      at[0].addEventListener('ended', () => { close(); scheduleRetry('track ended'); });
      retries = 0;
      setState('quiet');
      schedule();
    } catch (e) {
      close();
      scheduleRetry(e && e.message);
    }
  }

  function scheduleRetry(why) {
    if (!wanted || paused || demo) return;
    if (retries >= 3) { setState('failed'); log('music capture failed: ' + why); return; }
    const wait = [1500, 5000, 15000][retries++];
    log(`music capture retry ${retries} in ${wait} ms (${why})`);
    retryTimer = setTimeout(open, wait);
  }

  function close() {
    clearTimeout(timer); timer = null;
    try { if (stream) stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
    try { if (actx) actx.close(); } catch (_) {}
    stream = null; actx = null; analyser = null; srcNode = null; sinkGain = null;
    out.playing = false; out.level = 0; soundSince = -1;
  }

  function log(m) { try { root.koi && root.koi.send('log', m); } catch (_) {} }

  // ------------------------------------------------------------ analysis loop
  // 30 Hz while music plays (beats need it), 5 Hz while quiet (just listening for sound).
  function schedule() {
    clearTimeout(timer);
    const hz = demo ? 30 : out.playing || soundSince >= 0 ? 30 : 5;
    timer = setTimeout(tick, 1000 / hz);
  }

  function tick() {
    timer = null;
    const t = now();
    if (demo) { demoTick(t); schedule(); return; }
    if (!analyser) return;
    analyse(t);
    advanceClock(t);
    schedule();
  }

  function analyse(t) {
    // loudness
    analyser.getFloatTimeDomainData(timeBuf);
    let sq = 0;
    for (let i = 0; i < timeBuf.length; i++) sq += timeBuf[i] * timeBuf[i];
    const rms = Math.sqrt(sq / timeBuf.length);
    out.level += (Math.min(1, rms * 4) - out.level) * 0.3;

    // music on/off with grace
    if (rms > SOUND_FLOOR) {
      lastSound = t;
      if (soundSince < 0) soundSince = t;
      if (!out.playing && t - soundSince > START_NEEDED) { out.playing = true; conf = 0; setState('listening'); }
    } else if (t - lastSound > 0.8) soundSince = -1;
    if (out.playing && t - lastSound > GRACE) { out.playing = false; setState('quiet'); }

    // spectrum: bass energy (kicks) + spectral flux (how much the sound changed)
    analyser.getFloatFrequencyData(freq);
    const binHz = actx.sampleRate / FFT;
    const b0 = Math.max(1, Math.floor(40 / binHz)), b1 = Math.max(b0 + 1, Math.ceil(160 / binHz));
    const top = Math.min(freq.length, Math.ceil(8000 / binHz));
    let bass = 0, flux = 0;
    for (let i = 1; i < top; i++) {
      const m = freq[i] > -140 ? Math.pow(10, freq[i] / 20) : 0;
      if (i >= b0 && i <= b1) bass += m * m;
      const d = m - prevMag[i];
      if (d > 0) flux += d;
      prevMag[i] = m;
    }
    const bassDelta = Math.max(0, bass - bassAvg * 1.0);
    bassAvg += (bass - bassAvg) * 0.04;
    fluxAvg += (flux - fluxAvg) * 0.04;
    out.bass = bassAvg > 1e-9 ? bass / bassAvg : 0;
    const odf = 0.6 * (bassDelta / (bassAvg + 1e-9)) + 0.4 * (flux / (fluxAvg + 1e-9) - 1);

    // adaptive threshold: mean + 1.4 std of the onset function
    const dm = odf - odfMean;
    odfMean += dm * 0.06;
    odfVar += (dm * dm - odfVar) * 0.06;
    const thr = odfMean + 1.4 * Math.sqrt(odfVar) + 0.15;
    if (out.playing && odf > thr && t - lastOnset > 0.13) {
      lastOnset = t;
      onset(t, odf / (thr + 1e-9));
    }
    // strong bass hits drive the shockwave and the pufferfish
    if (out.playing && out.bass > 2.6 && bass > 1e-4 && t - lastHit > 0.45) { lastHit = t; out.hit++; }
  }

  // ------------------------------------------------------------ beat clock
  function onset(t, strength) {
    onsets[onsetHead] = t; onsetHead = (onsetHead + 1) % onsets.length; onsetN = Math.min(onsetN + 1, onsets.length);
    if (t - lastTempoFit > 1) { fitTempo(t); lastTempoFit = t; }
    const P = out.period;
    if (nextBeat <= 0) { nextBeat = t + P; return; }
    // error between this onset and the nearest predicted beat
    const prevBeat = nextBeat - P;
    let e = t - prevBeat;
    if (e > P / 2) e -= P;
    if (Math.abs(e) < P * 0.22) {
      // in step: pull phase and tempo gently toward the onset
      const k = conf < 0.5 ? 0.35 : 0.18;
      nextBeat += e * k;
      out.period = clampP(P + e * 0.04);
      conf = Math.min(1, conf + 0.08 * Math.min(2, strength));
    } else {
      conf = Math.max(0, conf - 0.04);
      if (conf < 0.15 && strength > 1.6) nextBeat = t + P; // lost: re-anchor on a clear onset
    }
  }

  function clampP(p) { return Math.min(MAX_P, Math.max(MIN_P, p)); }

  // tempo from the inter-onset intervals of the last ~8 s (a small histogram folded into range)
  const hist = new Float32Array(100);
  function fitTempo(t) {
    hist.fill(0);
    const n = onsetN;
    for (let a = 0; a < n; a++) {
      const ta = onsets[(onsetHead - 1 - a + onsets.length * 2) % onsets.length];
      if (t - ta > 8) break;
      for (let b = a + 1; b < Math.min(n, a + 6); b++) {
        const tb = onsets[(onsetHead - 1 - b + onsets.length * 2) % onsets.length];
        let iv = ta - tb;
        if (iv <= 0 || t - tb > 8) continue;
        while (iv > MAX_P) iv /= 2;
        while (iv < MIN_P) iv *= 2;
        const k = ((iv - MIN_P) / (MAX_P - MIN_P)) * (hist.length - 1);
        const i = Math.round(k);
        for (let j = -2; j <= 2; j++) if (i + j >= 0 && i + j < hist.length) hist[i + j] += [0.25, 0.6, 1, 0.6, 0.25][j + 2] / (b - a);
      }
    }
    let best = -1, bv = 0;
    for (let i = 0; i < hist.length; i++) {
      // gentle preference for 95..140 BPM, where most music sits
      const p = MIN_P + (i / (hist.length - 1)) * (MAX_P - MIN_P);
      const w = hist[i] * (1 - Math.min(0.35, Math.abs(60 / p - 118) / 200));
      if (w > bv) { bv = w; best = i; }
    }
    if (best < 0 || bv < 1.5) return;
    const p = MIN_P + (best / (hist.length - 1)) * (MAX_P - MIN_P);
    if (Math.abs(p - out.period) / out.period > 0.06) {
      out.period = conf > 0.6 ? out.period + (p - out.period) * 0.3 : p;
      conf *= 0.7;
    }
  }

  function advanceClock(t) {
    if (!out.playing) { nextBeat = 0; out.phase = 0; return; }
    if (nextBeat <= 0) nextBeat = t + out.period;
    // the clock keeps running through quiet kicks and busy parts
    while (t >= nextBeat) { out.beats++; out.beatAt = nextBeat; nextBeat += out.period; }
    out.phase = Math.min(1, Math.max(0, 1 - (nextBeat - t) / out.period));
    out.bpm = Math.round(60 / out.period);
  }

  // ------------------------------------------------------------ demo beat (no music needed)
  let demoStart = 0, demoLastBeat = -1;
  function demoTick(t) {
    const P = 0.5; // 120 BPM
    const b = (t - demoStart) / P;
    const whole = Math.floor(b);
    out.playing = true; out.period = P; out.bpm = 120; out.level = 0.5;
    out.phase = b - whole;
    if (whole !== demoLastBeat) {
      out.beats++; out.beatAt = demoStart + whole * P; demoLastBeat = whole;
      if (whole % 4 === 0) out.hit++; // a big hit on every bar
    }
    out.bass = whole % 4 === 0 && out.phase < 0.2 ? 3 : 1;
  }

  // ------------------------------------------------------------ public
  const api = {
    out,
    start() {
      wanted = true;
      if (demo) return;
      if (state === 'off' || state === 'failed') setState('quiet');
      retries = 0;
      open();
    },
    stop() { wanted = false; clearTimeout(retryTimer); close(); if (!demo) setState('off'); },
    retry() { retries = 0; if (wanted) { close(); open(); } },
    setPaused(on) {
      if (paused === !!on) return;
      paused = !!on;
      if (paused) { close(); clearTimeout(retryTimer); }
      else if (wanted && !demo) { retries = 0; open(); }
    },
    setDemo(on) {
      on = !!on;
      if (demo === on) return;
      demo = on;
      if (demo) {
        close(); clearTimeout(retryTimer);
        demoStart = now(); demoLastBeat = -1;
        setState('demo');
        schedule();
      } else {
        clearTimeout(timer); timer = null; out.playing = false;
        setState(wanted ? 'quiet' : 'off');
        if (wanted && !paused) { retries = 0; open(); }
      }
    },
    onState(fn) { stateFn = fn; },
    get state() { return state; },
    read() { return out; },
  };
  root.KoiMusic = api;
})(this);
