// Retro synth sound for /play only (never /watch). Everything is generated with the Web Audio API: no audio files.
// Audio starts after the first click/keypress (autoplay rules). If Web Audio is missing or fails, every call is a no-op.
// Client code is plain browser JS inside String.raw: no backticks or "${" allowed.
export const SOUND_JS = String.raw`
window.BreachSound = (function () {
  "use strict";
  const KEY = "breach-sound";
  let on = localStorage.getItem(KEY) !== "off";
  let ctx = null, master = null, noiseBuf = null, nextBeep = 0, alarm = 0, live = false, liveUntil = 0, sirenAt = 0;
  const VOL = 0.4;
  const safe = (f) => function () { try { return f.apply(null, arguments); } catch (e) { /* never break the game */ } };

  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = on ? VOL : 0; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    ambient();
    setInterval(safe(alarmTick), 100);
    return true;
  }
  const now = () => ctx.currentTime;
  function env(g, t0, vol, a, dur) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }
  // One oscillator note with an optional pitch slide and filter.
  function tone(freq, at, dur, type, vol, freqEnd, lp) {
    const t0 = now() + (at || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || "square";
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    env(g, t0, vol, Math.min(0.01, dur / 4), dur);
    let out = o;
    if (lp) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp; o.connect(f); out = f; }
    out.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  // Filtered noise burst, filter frequency sweeping f0 -> f1.
  function noise(at, dur, vol, type, f0, f1) {
    const t0 = now() + (at || 0);
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type || "bandpass"; f.Q.value = 1.2;
    f.frequency.setValueAtTime(f0, t0);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = ctx.createGain(); env(g, t0, vol, 0.01, dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
  }
  const N = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI note -> Hz

  // ---- ambient: rain + low city hum + slow synthwave pad (very quiet) ----
  function ambient() {
    const rain = ctx.createBufferSource(); rain.buffer = noiseBuf; rain.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 1400;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 7000;
    const rg = ctx.createGain(); rg.gain.value = 0.035;
    rain.connect(hp); hp.connect(lp); lp.connect(rg); rg.connect(master); rain.start();
    const hum = ctx.createGain(); hum.gain.value = 0.03;
    const hf = ctx.createBiquadFilter(); hf.type = "lowpass"; hf.frequency.value = 180;
    for (const fq of [55, 55.4, 110]) { const o = ctx.createOscillator(); o.type = fq > 100 ? "triangle" : "sine"; o.frequency.value = fq; o.connect(hf); o.start(); }
    hf.connect(hum); hum.connect(master);
    const chords = [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]]; // Am F C G
    let i = 0;
    const padLp = ctx.createBiquadFilter(); padLp.type = "lowpass"; padLp.frequency.value = 900; padLp.connect(master);
    const pad = safe(function () {
      const t0 = now(), ch = chords[i++ % chords.length];
      for (const n of ch) for (const det of [-6, 6]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sawtooth"; o.frequency.value = N(n); o.detune.value = det;
        g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.007, t0 + 1.5); g.gain.linearRampToValueAtTime(0.0001, t0 + 4.4);
        o.connect(g); g.connect(padLp); o.start(t0); o.stop(t0 + 4.5);
      }
    });
    pad(); setInterval(pad, 4000);
  }

  // ---- alarm: soft beep that speeds up past 50 / 75; siren wail at 100 ----
  function alarmTick() {
    const t = performance.now() / 1000;
    if (!ctx || !on || !(live || t < liveUntil)) return;
    if (alarm >= 100) { if (t > sirenAt) { siren(); sirenAt = t + 2.6; } return; }
    if (alarm < 50) return;
    const gap = alarm >= 75 ? 0.55 : 1.4;
    if (t >= nextBeep) { tone(alarm >= 75 ? 988 : 880, 0, 0.07, "square", 0.05, null, 2500); nextBeep = t + gap; }
  }
  function siren() {
    const t0 = now();
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = "sawtooth"; f.type = "lowpass"; f.frequency.value = 1800;
    for (let k = 0; k < 4; k++) { o.frequency.setValueAtTime(k % 2 ? 1100 : 600, t0 + k * 0.6); o.frequency.linearRampToValueAtTime(k % 2 ? 600 : 1100, t0 + (k + 1) * 0.6); }
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.07, t0 + 0.2); g.gain.setValueAtTime(0.07, t0 + 2.2); g.gain.linearRampToValueAtTime(0.0001, t0 + 2.4);
    o.connect(f); f.connect(g); g.connect(master); o.start(t0); o.stop(t0 + 2.5);
  }

  // ---- effects ----
  const FX = {
    door() { tone(140, 0, 0.12, "square", 0.08, 70, 900); noise(0, 0.28, 0.22, "bandpass", 300, 1600); noise(0.18, 0.25, 0.08, "highpass", 4000); },
    cash() { [72, 76, 79, 84, 88].forEach((n, i) => { tone(N(n), i * 0.06, 0.14, "square", 0.07, null, 5000); tone(N(n + 12), i * 0.06 + 0.02, 0.1, "triangle", 0.05); }); },
    key() { tone(1760, 0, 0.25, "sine", 0.12); tone(2637, 0.07, 0.3, "sine", 0.08); tone(3520, 0.14, 0.2, "triangle", 0.04); },
    guard() { tone(90, 0, 0.35, "sine", 0.5, 38); noise(0, 0.12, 0.2, "lowpass", 400); tone(110, 0.05, 0.18, "sawtooth", 0.08, 95, 700); },
    trap() { tone(1900, 0, 0.38, "sawtooth", 0.09, 110, 4000); tone(2600, 0.02, 0.3, "square", 0.05, 180, 3000); },
    scan() { tone(500, 0, 0.45, "sine", 0.16, 1500); tone(1500, 0.4, 0.3, "sine", 0.05); tone(1500, 0.7, 0.3, "sine", 0.025); },
    escape() {
      [60, 64, 67, 72].forEach((n, i) => { tone(N(n), i * 0.12, 0.14, "square", 0.08, null, 3500); });
      [72, 76, 79].forEach((n) => { tone(N(n), 0.5, 0.7, "square", 0.05, null, 3000); tone(N(n), 0.5, 0.7, "triangle", 0.05); });
    },
    busted() { [67, 66, 65, 64].forEach((n, i) => tone(N(n), i * 0.32, i === 3 ? 0.9 : 0.3, "triangle", 0.13, i === 3 ? N(n) * 0.94 : null)); noise(1.0, 0.6, 0.05, "lowpass", 300); },
  };
  function play(name, at) {
    if (!ctx || !on) return;
    if (at) setTimeout(safe(() => FX[name]()), at * 1000); else FX[name]();
  }

  return {
    // Call on every user gesture: first one creates/resumes the audio context.
    gesture: safe(function () { if (!on) return; if (init() && ctx.state !== "running") ctx.resume(); }),
    isOn: () => on,
    // Dev check: run one effect without the safety net (throws if it is broken).
    _fx: function (n) { init(); FX[n](); siren(); return ctx.state; },
    setOn: safe(function (v) {
      on = !!v; localStorage.setItem(KEY, on ? "on" : "off");
      if (on) { if (init()) { ctx.resume(); master.gain.setTargetAtTime(VOL, now(), 0.05); } }
      else if (ctx) master.gain.setTargetAtTime(0, now(), 0.05);
    }),
    // Feed every new state; plays sounds for what changed since the previous one.
    state: safe(function (prev, s) {
      if (!s) return;
      alarm = s.status === "busted" ? 100 : s.alarm; live = !s.done;
      if (!prev || prev.run_id !== s.run_id || s.turn <= prev.turn) return;
      const e = s.last_event;
      if (!e) return;
      if (e.found === "scan") play("scan");
      else if (e.door) {
        play("door");
        play(e.found === "cash" ? "cash" : e.found === "key" ? "key" : e.found === "guard" ? "guard" : "trap", 0.85);
      }
      if (s.done && !prev.done) {
        if (s.status === "escaped") play("escape", 1.6);
        else if (s.status === "cashed_out") { play("cash"); play("escape", 0.4); }
        else { play("busted", e.door ? 1.7 : 0.3); liveUntil = performance.now() / 1000 + 5; } // siren wails a moment
      }
    }),
  };
})();
`;
