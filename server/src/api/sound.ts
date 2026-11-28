// Sound for /play and /watch. Everything is generated with the Web Audio API: no audio files, no samples, no songs.
//  - effects: 6 door variants (random, never the same twice in a row), loot/key/guard/trap/scan, alarm beeps,
//    escape jingle, and on BUSTED a two-tone police siren + drone swarm (~3 s) before the busted tones.
//  - music: an original generative loop at 70 bpm (D minor: Dm9, Bbmaj7, Gm9, Asus4, two bars each):
//    evolving detuned pads, a filtered "ahh" choir, a sub-bass pulse and glitchy sparkles. It follows the alarm:
//    calm < 50, heartbeat kick at 50+, brighter tension layer at 75+, cut to the siren on bust, swell on escape.
// Volumes: effects 0.4 (as before); music level is set per page (BreachSound.setMusic: 0.15 /play, 0.08 /watch).
// Audio starts after the first click/keypress (autoplay rules); ?mute=1 starts muted. Any failure is a no-op.
// Client code is plain browser JS inside String.raw: no backticks or "${" allowed.
export const SOUND_JS = String.raw`
window.BreachSound = (function () {
  "use strict";
  const KEY = "breach-sound";
  const forcedMute = /[?&]mute=1\b/.test(location.search);
  let on = !forcedMute && localStorage.getItem(KEY) !== "off";
  let ctx = null, master = null, fxBus = null, noiseBuf = null;
  let nextBeep = 0, alarm = 0, live = false, lastDoor = -1, musicVol = 0.15;
  const FX_VOL = 0.4;
  const safe = (f) => function () { try { return f.apply(null, arguments); } catch (e) { /* never break the game */ } };

  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = on ? 1 : 0; master.connect(ctx.destination);
    fxBus = ctx.createGain(); fxBus.gain.value = FX_VOL; fxBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    Music.init();
    setInterval(safe(tick), 100);
    return true;
  }
  const now = () => ctx.currentTime;
  const N = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI note -> Hz
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  function env(g, t0, vol, a, dur) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }
  // One oscillator note with an optional pitch slide and lowpass. "out" defaults to the effects bus.
  function tone(freq, at, dur, type, vol, freqEnd, lp, out) {
    const t0 = now() + (at || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || "square";
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    env(g, t0, vol, Math.min(0.01, dur / 4), dur);
    let src = o;
    if (lp) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp; o.connect(f); src = f; }
    src.connect(g); g.connect(out || fxBus);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  // Filtered noise burst, filter frequency sweeping f0 -> f1.
  function noise(at, dur, vol, type, f0, f1, q, out) {
    const t0 = now() + (at || 0);
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type || "bandpass"; f.Q.value = q || 1.2;
    f.frequency.setValueAtTime(f0, t0);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = ctx.createGain(); env(g, t0, vol, Math.min(0.04, dur / 3), dur);
    s.connect(f); f.connect(g); g.connect(out || fxBus);
    s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
  }
  // Struck metal: a few inharmonic sine partials with fast decays.
  function clank(at, base, vol) {
    [1, 2.76, 4.07, 5.4, 6.9].forEach((m, i) => tone(base * m, at, 0.5 / (1 + i * 0.6), "sine", vol / (1 + i * 0.5)));
    noise(at, 0.04, vol * 1.4, "highpass", 2500);
  }

  // ---- six door sounds (each <= ~0.8 s; the reveal sound plays at 0.85 s) ----
  const DOORS = [
    function vaultSlide() { // heavy vault slide: rumble + grinding + final thunk
      noise(0, 0.75, 0.35, "lowpass", 160, 520, 2);
      tone(52, 0, 0.75, "sawtooth", 0.09, 46, 260);
      noise(0.05, 0.6, 0.06, "bandpass", 900, 1300, 6);
      tone(85, 0.72, 0.25, "sine", 0.5, 38); noise(0.72, 0.1, 0.2, "lowpass", 300);
    },
    function hydraulic() { // hydraulic hiss: latch clunk, piston hum, long falling hiss
      tone(120, 0, 0.1, "square", 0.08, 60, 700);
      noise(0.06, 0.7, 0.22, "highpass", 6500, 2200, 0.8);
      tone(180, 0.08, 0.55, "sawtooth", 0.04, 240, 900);
      noise(0.62, 0.12, 0.12, "lowpass", 500);
    },
    function metalClank() { // metallic clank: bolt hit, then a smaller rattle
      clank(0, 310, 0.16); clank(0.22, 410, 0.08); clank(0.34, 380, 0.04);
      tone(70, 0, 0.2, "sine", 0.35, 45);
    },
    function keypadSlide() { // electronic unlock: two beeps, a chirp, then a smooth slide
      tone(1320, 0, 0.06, "square", 0.06, null, 4000); tone(1760, 0.09, 0.08, "square", 0.06, null, 4000);
      tone(2200, 0.2, 0.05, "sine", 0.06, 3300);
      noise(0.26, 0.42, 0.18, "bandpass", 700, 2600, 2);
      tone(95, 0.64, 0.12, "sine", 0.25, 60);
    },
    function creaky() { // creaky old door: jittery, resonant scrape, then a wooden thud
      const t0 = now(), o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = "sawtooth"; f.type = "bandpass"; f.frequency.value = 1100; f.Q.value = 7;
      const curve = new Float32Array(32);
      for (let i = 0; i < 32; i++) curve[i] = 150 + i * 6 + Math.random() * 90 + (i % 5 === 0 ? 120 : 0);
      o.frequency.setValueCurveAtTime(curve, t0, 0.7);
      g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.11, t0 + 0.08);
      g.gain.setValueAtTime(0.11, t0 + 0.55); g.gain.linearRampToValueAtTime(0.0001, t0 + 0.7);
      o.connect(f); f.connect(g); g.connect(fxBus); o.start(t0); o.stop(t0 + 0.75);
      tone(110, 0.68, 0.18, "sine", 0.35, 55); noise(0.68, 0.08, 0.12, "lowpass", 600);
    },
    function glassSwoosh() { // glass panel swoosh: airy sweep + glassy shimmer
      noise(0, 0.45, 0.25, "bandpass", 450, 6000, 4);
      noise(0.1, 0.35, 0.08, "highpass", 8000, 5000);
      [2349, 3136, 3951].forEach((f, i) => tone(f, 0.32 + i * 0.04, 0.4, "sine", 0.03));
    },
  ];
  function door() {
    let i = Math.floor(Math.random() * (DOORS.length - 1));
    if (i >= lastDoor && lastDoor >= 0) i++; // never the same twice in a row
    if (lastDoor < 0) i = Math.floor(Math.random() * DOORS.length);
    lastDoor = i; DOORS[i]();
  }

  // ---- busted: two-tone siren rising in + police drone swarm, ~3 s ----
  function sirenSwarm() {
    const t0 = now(), T = 3.1;
    const g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = 2600;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 1.2);
    g.gain.setValueAtTime(0.12, t0 + T - 0.4); g.gain.linearRampToValueAtTime(0.0001, t0 + T);
    for (const [type, mul] of [["sawtooth", 1], ["square", 1.005]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(960 * 0.82 * mul, t0);
      // hi-lo two-tone, every 0.45 s, with a short glide; the whole wail rises in pitch as it arrives
      for (let k = 0, t = t0; t < t0 + T; k++, t += 0.45) {
        const rise = 0.82 + 0.18 * Math.min(1, (t - t0) / 1.4);
        o.frequency.setTargetAtTime((k % 2 ? 740 : 960) * rise * mul, t, 0.03);
      }
      o.connect(f); o.start(t0); o.stop(t0 + T + 0.05);
    }
    f.connect(g); g.connect(fxBus);
    // drones: detuned buzzing rotors drifting past, plus a whine of filtered noise
    for (let i = 0; i < 5; i++) {
      const o = ctx.createOscillator(), am = ctx.createOscillator(), amg = ctx.createGain(), dg = ctx.createGain();
      const base = 150 + i * 37 + Math.random() * 20;
      o.type = "sawtooth"; o.frequency.setValueAtTime(base * 0.9, t0); o.frequency.linearRampToValueAtTime(base * 1.08, t0 + T);
      const amp = ctx.createGain(); amp.gain.value = 0.55; // rotor buzz: 0.1..1.0 amplitude wobble
      am.frequency.value = 22 + i * 7; amg.gain.value = 0.45;
      dg.gain.setValueAtTime(0.0001, t0 + i * 0.25); dg.gain.linearRampToValueAtTime(0.022, t0 + 0.9 + i * 0.25);
      dg.gain.setValueAtTime(0.022, t0 + T - 0.4); dg.gain.linearRampToValueAtTime(0.0001, t0 + T);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1200;
      am.connect(amg); amg.connect(amp.gain);
      o.connect(lp); lp.connect(amp); amp.connect(dg); dg.connect(fxBus);
      o.start(t0); am.start(t0); o.stop(t0 + T + 0.05); am.stop(t0 + T + 0.05);
    }
    noise(0, T, 0.05, "bandpass", 2600, 3400, 10);
  }

  // ---- alarm beeps: speed up past 50 / 75 (only during a live run) ----
  function tick() {
    if (!ctx || !on) return;
    Music.schedule();
    if (!live || alarm < 50 || alarm >= 100) return;
    const t = performance.now() / 1000;
    if (t >= nextBeep) { tone(alarm >= 75 ? 988 : 880, 0, 0.07, "square", 0.05, null, 2500); nextBeep = t + (alarm >= 75 ? 0.55 : 1.4); }
  }

  // ---- generative music ----
  const Music = (function () {
    const BEAT = 60 / 70, CHORD = BEAT * 8; // 70 bpm, two 4/4 bars per chord
    const PROG = [
      { root: 38, pad: [50, 53, 57, 64], choir: [65, 69] }, // Dm9
      { root: 34, pad: [46, 50, 53, 57], choir: [62, 65] }, // Bbmaj7
      { root: 31, pad: [43, 46, 50, 57], choir: [62, 67] }, // Gm9
      { root: 33, pad: [45, 50, 52, 57], choir: [62, 64] }, // Asus4
    ];
    const SPARK = [74, 77, 79, 81, 84, 86, 89, 91, 93]; // D minor pentatonic, high
    let out, mix, rev, padLp, choirIn, sparkIn, nextBeat = 0, beatN = 0, cut = false;
    function impulse(sec) {
      const len = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
      return b;
    }
    function init() {
      out = ctx.createGain(); out.gain.value = musicVol; out.connect(master);
      mix = ctx.createGain(); mix.gain.value = 1; mix.connect(out);
      rev = ctx.createConvolver(); rev.buffer = impulse(4);
      const revG = ctx.createGain(); revG.gain.value = 0.5; rev.connect(revG); revG.connect(mix);
      // pads: lowpass that slowly breathes (LFO), opened up by the tension level
      padLp = ctx.createBiquadFilter(); padLp.type = "lowpass"; padLp.frequency.value = 700; padLp.Q.value = 0.7;
      const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.045; lfoG.gain.value = 350;
      lfo.connect(lfoG); lfoG.connect(padLp.frequency); lfo.start();
      padLp.connect(mix); padLp.connect(rev);
      // choir: detuned saws through three "ahh" formant filters
      choirIn = ctx.createGain();
      const choirOut = ctx.createGain(); choirOut.gain.value = 0.9; choirOut.connect(mix); choirOut.connect(rev);
      for (const [fq, q, gv] of [[800, 6, 1], [1150, 8, 0.6], [2900, 10, 0.25]]) {
        const bp = ctx.createBiquadFilter(), g = ctx.createGain(); bp.type = "bandpass"; bp.frequency.value = fq; bp.Q.value = q; g.gain.value = gv;
        choirIn.connect(bp); bp.connect(g); g.connect(choirOut);
      }
      // sparkles: dotted echo into the reverb
      sparkIn = ctx.createGain();
      const dl = ctx.createDelay(2), fb = ctx.createGain(); dl.delayTime.value = BEAT * 0.75; fb.gain.value = 0.38;
      sparkIn.connect(mix); sparkIn.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(mix); sparkIn.connect(rev); dl.connect(rev);
    }
    // Slow-swelling voice: oscillator with attack/hold/release envelope.
    function voice(freq, t0, len, type, vol, detune, dest, atk, rel) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq; o.detune.value = detune || 0;
      g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + atk);
      g.gain.setValueAtTime(vol, t0 + len); g.gain.linearRampToValueAtTime(0.0001, t0 + len + rel);
      o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + len + rel + 0.05);
      return o;
    }
    function chord(c, t0) {
      for (const n of c.pad) for (const d of [-7, 7]) voice(N(n), t0, CHORD, "sawtooth", 0.03, d, padLp, 2.2, 2.4);
      const vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 4.6; vg.gain.value = 7;
      vib.connect(vg); vib.start(t0); vib.stop(t0 + CHORD + 3);
      for (const n of c.choir) for (const d of [-11, 0, 11]) vg.connect(voice(N(n), t0 + 0.4, CHORD - 0.6, "sawtooth", 0.035, d, choirIn, 2.6, 2.6).detune);
    }
    function kick(t, vol) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.connect(g); g.connect(mix); o.start(t); o.stop(t + 0.35);
    }
    function beat(t, lvl) {
      const c = PROG[Math.floor(beatN / 8) % PROG.length], b = beatN % 8;
      if (b === 0) chord(c, t);
      // sub-bass pulse: soft swell on each beat, accented on the bar
      for (const [n, v] of [[c.root, 0.32], [c.root - 12, 0.22]]) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine"; o.frequency.value = N(n);
        const pk = v * (b % 4 === 0 ? 1 : 0.6);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(pk, t + 0.09); g.gain.exponentialRampToValueAtTime(0.0001, t + BEAT * 0.95);
        o.connect(g); g.connect(mix); o.start(t); o.stop(t + BEAT);
      }
      // sparkles + glitches
      if (Math.random() < (lvl >= 2 ? 0.5 : 0.32)) {
        const at = t + pick([0, 0.25, 0.5, 0.75]) * BEAT, n = pick(SPARK);
        tone(N(n), at - now(), 0.3, pick(["sine", "triangle"]), 0.05, null, null, sparkIn);
      }
      if (Math.random() < 0.12) { // glitch: tiny stutter or a falling blip
        const at = t + 0.5 * BEAT - now(), n = pick(SPARK) + 12;
        if (Math.random() < 0.6) for (let k = 0; k < 3 + Math.floor(Math.random() * 3); k++) tone(N(n), at + k * 0.035, 0.025, "square", 0.018, null, 6000, sparkIn);
        else tone(N(n), at, 0.12, "square", 0.02, N(n) / 4, 5000, sparkIn);
      }
      // 50+: heartbeat (lub-dub) on every beat
      if (lvl >= 1) { kick(t, 0.5); kick(t + 0.2, 0.28); }
      // 75+: brighter tension layer: 8th-note ostinato + ticking hats
      if (lvl >= 2) for (let k = 0; k < 2; k++) {
        const at = t + k * BEAT / 2 - now(), n = c.pad[1 + ((b * 2 + k) % 3)] + 12;
        tone(N(n), at, 0.16, "square", 0.04, null, 2400, mix);
        noise(at + BEAT / 4, 0.03, 0.05, "highpass", 8000, null, 1, mix);
      }
    }
    return {
      init: init,
      level: () => (live ? (alarm >= 75 ? 2 : alarm >= 50 ? 1 : 0) : 0),
      schedule: function () {
        if (cut || ctx.state !== "running") return;
        const t = now(), lvl = this.level();
        padLp.frequency.setTargetAtTime(lvl >= 2 ? 1500 : lvl >= 1 ? 950 : 700, t, 1.5);
        if (nextBeat < t) nextBeat = t + 0.05;
        while (nextBeat < t + 1.2) { beat(nextBeat, lvl); nextBeat += BEAT; beatN++; }
      },
      setVol: (v) => { musicVol = v; if (out) out.gain.setTargetAtTime(v, now(), 0.1); },
      cutAt: function (sec) { // fade the music out (bust)
        setTimeout(safe(function () { cut = true; mix.gain.setTargetAtTime(0, now(), 0.12); }), sec * 1000);
      },
      resume: function () { // new run after a bust: fade back in from the top of the loop
        if (!cut) return;
        cut = false; beatN = 0; nextBeat = now() + 0.1;
        mix.gain.cancelScheduledValues(now()); mix.gain.setValueAtTime(0.0001, now()); mix.gain.linearRampToValueAtTime(1, now() + 3);
      },
      swell: function () { // escape: duck the loop, a bright D major swell rises over it, then the loop returns
        const t0 = now(), T = 3.2;
        mix.gain.setTargetAtTime(0.25, t0, 0.3); mix.gain.setTargetAtTime(1, t0 + T, 1.2);
        const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(400, t0); f.frequency.exponentialRampToValueAtTime(5000, t0 + T * 0.7);
        const g = ctx.createGain(); g.gain.value = 1.6; f.connect(g); g.connect(out); g.connect(rev);
        for (const n of [50, 54, 57, 62, 66, 69]) for (const d of [-8, 8]) voice(N(n), t0, T * 0.6, "sawtooth", 0.03, d, f, T * 0.5, 1.6);
        for (const n of [69, 74, 78]) for (const d of [-10, 10]) voice(N(n), t0 + 0.6, T * 0.4, "sawtooth", 0.03, d, choirIn, 1.2, 1.8);
        [74, 78, 81, 86, 90, 93].forEach((n, i) => tone(N(n), 1.2 + i * 0.13, 0.5, "triangle", 0.05, null, null, sparkIn));
      },
    };
  })();

  // ---- effects ----
  const FX = {
    door: door,
    cash() { [72, 76, 79, 84, 88].forEach((n, i) => { tone(N(n), i * 0.06, 0.14, "square", 0.07, null, 5000); tone(N(n + 12), i * 0.06 + 0.02, 0.1, "triangle", 0.05); }); },
    key() { tone(1760, 0, 0.25, "sine", 0.12); tone(2637, 0.07, 0.3, "sine", 0.08); tone(3520, 0.14, 0.2, "triangle", 0.04); },
    guard() { tone(90, 0, 0.35, "sine", 0.5, 38); noise(0, 0.12, 0.2, "lowpass", 400); tone(110, 0.05, 0.18, "sawtooth", 0.08, 95, 700); },
    trap() { tone(1900, 0, 0.38, "sawtooth", 0.09, 110, 4000); tone(2600, 0.02, 0.3, "square", 0.05, 180, 3000); },
    scan() { tone(500, 0, 0.45, "sine", 0.16, 1500); tone(1500, 0.4, 0.3, "sine", 0.05); tone(1500, 0.7, 0.3, "sine", 0.025); },
    escape() {
      [60, 64, 67, 72].forEach((n, i) => { tone(N(n), i * 0.12, 0.14, "square", 0.08, null, 3500); });
      [72, 76, 79].forEach((n) => { tone(N(n), 0.5, 0.7, "square", 0.05, null, 3000); tone(N(n), 0.5, 0.7, "triangle", 0.05); });
    },
    swell() { Music.swell(); },
    siren: sirenSwarm,
    busted() { [67, 66, 65, 64].forEach((n, i) => tone(N(n), i * 0.32, i === 3 ? 0.9 : 0.3, "triangle", 0.13, i === 3 ? N(n) * 0.94 : null)); noise(1.0, 0.6, 0.05, "lowpass", 300); },
  };
  function play(name, at) {
    if (!ctx || !on) return;
    if (at) setTimeout(safe(() => FX[name]()), at * 1000); else FX[name]();
  }

  return {
    // Call on every user gesture: first one creates/resumes the audio context.
    gesture: safe(function () { if (!on) return; if (init() && ctx.state !== "running") ctx.resume(); }),
    // Try to start without a gesture (works where autoplay is allowed, e.g. an iframe with allow="autoplay").
    autostart: safe(function () { if (on && init() && ctx.state !== "running") ctx.resume(); }),
    isOn: () => on,
    setMusic: safe(function (v) { musicVol = v; if (ctx) Music.setVol(v); }),
    // Dev check: run one effect without the safety net (throws if it is broken).
    _fx: function (n) { init(); FX[n](); return ctx.state; },
    setOn: safe(function (v) {
      on = !!v; localStorage.setItem(KEY, on ? "on" : "off");
      if (on) { if (init()) { ctx.resume(); master.gain.setTargetAtTime(1, now(), 0.05); } }
      else if (ctx) master.gain.setTargetAtTime(0, now(), 0.05);
    }),
    // Feed every new state; plays sounds for what changed since the previous one.
    state: safe(function (prev, s) {
      if (!s) return;
      alarm = s.status === "busted" ? 100 : s.alarm; live = !s.done;
      if (live && ctx) Music.resume();
      if (!prev || prev.run_id !== s.run_id || s.turn <= prev.turn) return;
      const e = s.last_event;
      if (!e) return;
      if (e.found === "scan") play("scan");
      else if (e.door) {
        play("door");
        play(e.found === "cash" ? "cash" : e.found === "key" ? "key" : e.found === "guard" ? "guard" : "trap", 0.85);
      }
      if (s.done && !prev.done) {
        if (s.status === "escaped") { play("escape", 1.6); play("swell", 1.6); }
        else if (s.status === "cashed_out") { play("cash"); play("escape", 0.4); }
        else { // busted: music cuts to the siren + drones for ~3 s, then the busted tones
          const at = e.door ? 1.2 : 0.2;
          if (ctx && on) Music.cutAt(at);
          play("siren", at); play("busted", at + 3.1);
        }
      }
    }),
  };
})();
`;
