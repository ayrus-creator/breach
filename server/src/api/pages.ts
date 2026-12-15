// HTML pages. /watch and /play draw the pixel-art city + tower from scene.ts; the rest is plain HTML.
// Rule numbers come from rules.ts, so the how-to box and cash preview never drift from the engine.
import { RULES } from "../engine/rules.js";
import { SCENE_JS } from "./scene.js";
import { SOUND_JS } from "./sound.js";
import QRCode from "qrcode";

/** QR code as rows of "1"/"0" so the scene can draw it as real pixels. */
export function qrRows(text: string): string[] {
  const q = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = q.modules.size, rows: string[] = [];
  for (let y = 0; y < n; y++) { let r = ""; for (let x = 0; x < n; x++) r += q.modules.get(y, x) ? "1" : "0"; rows.push(r); }
  return rows;
}

/** Safe way to drop a value into an inline <script>. */
const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

const R = RULES;

const BASE_CSS = `
  :root { color-scheme: dark; --ok: #3c6; --warn: #fc3; --hot: #f80; --bust: #e33; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, sans-serif; background: #111; color: #eee; max-width: 560px; margin: 0 auto; padding: 16px; }
  h1 { margin: 0 0 8px; letter-spacing: 2px; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 12px 0; }
  .stat { background: #222; padding: 8px; border-radius: 6px; text-align: center; font-size: .85em; }
  .stat b { display: block; font-size: 1.35em; margin-top: 2px; }
  .alarm-row { display: flex; justify-content: space-between; font-size: .9em; margin-bottom: 4px; }
  .bar { height: 12px; background: #333; border-radius: 6px; overflow: hidden; }
  .bar div { height: 100%; width: 0; background: var(--ok); transition: width .3s, background-color .3s; }
  .bar.warn div { background: var(--warn); } .bar.hot div { background: var(--hot); }
  .bar.danger div { background: var(--bust); animation: pulse .8s infinite alternate; }
  @keyframes pulse { from { opacity: 1; } to { opacity: .45; } }
  .warning { display: none; margin: 8px 0; padding: 8px 10px; border-radius: 6px; font-weight: bold; background: #2b2410; border: 1px solid var(--warn); color: var(--warn); }
  .warning.on { display: block; } .warning.bust { background: #2b1414; border-color: var(--bust); color: #f88; }
  .cash { background: #1d2a1d; border: 1px solid #2e4a2e; padding: 8px 10px; border-radius: 6px; margin: 10px 0; font-size: .95em; }
  .cash b { color: #7f7; }
  .doors { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 12px 0; }
  .door { padding: 18px 4px; font-size: 1em; border: 2px solid #555; background: #1b1b2b; color: #eee; border-radius: 10px; cursor: pointer; text-align: center; }
  .door .icon { display: block; font-size: 2.4em; line-height: 1.2; }
  .door .hint { display: block; font-size: .8em; opacity: .85; min-height: 1.2em; }
  .door:disabled { opacity: .5; cursor: default; }
  .door.guard { border-color: var(--hot); background: #2b1f12; } .door.trap { border-color: var(--bust); background: #2b1414; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  button.act { padding: 10px 14px; font-size: 1em; border-radius: 6px; border: 1px solid #666; background: #2a2a2a; color: #eee; cursor: pointer; }
  button.act:disabled { opacity: .4; cursor: default; }
  button.primary { background: #2d5; color: #041; border-color: #2d5; font-weight: bold; }
  .event { background: #222; padding: 10px; border-radius: 6px; min-height: 1.2em; margin: 8px 0; }
  .error { color: #f66; }
  .howto { background: #1a1a22; border: 1px solid #333; border-radius: 8px; padding: 4px 12px; margin: 10px 0; }
  .howto summary { cursor: pointer; padding: 6px 0; font-weight: bold; }
  .howto ul { padding-left: 18px; margin: 6px 0 10px; } .howto li { margin: 4px 0; }
  .end { text-align: center; background: #1a1a22; border: 2px solid #555; border-radius: 12px; padding: 18px; margin: 12px 0; }
  .end.escaped { border-color: var(--ok); } .end.busted { border-color: var(--bust); } .end.cashed_out { border-color: var(--warn); }
  .end .big { font-size: 2.6em; } .end h2 { margin: 6px 0; letter-spacing: 1px; }
  .end .score { font-size: 1.8em; font-weight: bold; margin: 6px 0; }
  .end .line { opacity: .85; margin-bottom: 12px; }
  pre { background: #000; padding: 8px; font-size: 11px; overflow-x: auto; max-height: 260px; }
  details.raw { margin-top: 12px; }
`;

const HOWTO = `
<details class="howto" id="howto" open>
  <summary>How to play</summary>
  <ul>
    <li>Get through 10 floors. Each floor has 3 doors: one 💰 cash (sometimes a 🔑 key), one 👮 guard and one 🚨 trap.</li>
    <li>💰 Cash = +${R.cashPerFloor} × floor number (×${R.bonusMultiplier} on floors ${R.bonusFloorsFrom}-${R.maxFloors}). 🔑 Key = the next guard lets you pass.</li>
    <li>👮 Guard = −1 ❤️. 🚨 Trap = +${R.alarmPerTrap} alarm. Every new floor also adds +${R.alarmPerFloorEntered} alarm.</li>
    <li>📡 Scan (costs 1 ⚡) shows where ONE danger door is on this floor.</li>
    <li>Busted at 0 ❤️ or ${R.alarmLimit} alarm: you lose everything. Escape floor ${R.maxFloors} for loot ×${R.escapeMultiplier}, or 🏃 cash out any time and keep what you have.</li>
  </ul>
</details>`;

/** Explorer cluster for receipt links, from the same RPC setting the chain writer uses. */
const cluster = () => (process.env.SOLANA_RPC_URL ?? "").includes("mainnet") ? "mainnet-beta" : "devnet";

/**
 * Human player page: the same city + tower as /watch, plus a big close-up of the current floor where you click
 * a door. Side by side on a wide screen, stacked on a phone. First visit shows a 3-step how-to. A run starts on its own.
 */
export function playPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BREACH – the Thief vs Argent Tower</title>
<style>${BASE_CSS}
  ${PX_CSS}
  html, body { height: 100%; }
  body { max-width: none; margin: 0; padding: 0; color: #e8e6ff; overflow: hidden;
    font-family: ui-monospace, "Cascadia Mono", "DejaVu Sans Mono", monospace;
    background: radial-gradient(ellipse at 40% 45%, #2a0f4a 0%, #12072a 45%, #05030f 100%); }
  canvas { display: block; image-rendering: pixelated; image-rendering: crisp-edges; }
  .app { display: grid; grid-template-columns: minmax(0, 1fr) clamp(300px, 28vw, 420px); gap: 10px; height: 100vh; padding: 10px; box-sizing: border-box; }
  .wrap { position: relative; min-width: 0; min-height: 0; display: flex; align-items: center; justify-content: center;
    background: radial-gradient(ellipse at center, #3a1260aa 0%, #14062800 70%); }
  .stage { position: relative; border: 2px solid #c04dff; box-shadow: 0 0 28px #c04dff66, 0 0 70px #ff4fa822, 0 0 0 2px #3ff0ff33; }
  .stage canvas { width: 100%; height: 100%; }
  .side { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 2px; }
  .thief { display: flex; align-items: center; gap: 8px; background: #0d0a24; border: 2px solid #ff4fa8; box-shadow: 0 0 14px #ff4fa844; padding: 6px 8px; }
  .thief label { color: #ff4fa8; font-weight: bold; letter-spacing: 2px; font-size: .85em; white-space: nowrap; }
  .thief input { font: inherit; flex: 1; min-width: 0; padding: 7px 8px; background: #05040f; color: #fff; border: 1px solid #5a2a7a; text-transform: uppercase; }
  .snd { font: inherit; font-size: 1.1em; background: #05040f; border: 1px solid #5a2a7a; color: #fff; padding: 4px 8px; cursor: pointer; }
  .close { border: 2px solid #3ff0ff; box-shadow: 0 0 18px #3ff0ff44; }
  .close canvas { width: 100%; cursor: pointer; }
  #receipt { position: absolute; display: none; }
  .doors3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .doors3 .px { padding: 12px 4px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; } .row .px { flex: 1; }
  .px { background: #1d1446; box-shadow: inset -3px -3px 0 #0e0a26, inset 3px 3px 0 #4a3a98, 0 0 0 2px #c04dff77; }
  .px.gold { background: #c99a1b; color: #201400; box-shadow: inset -3px -3px 0 #8a6a10, inset 3px 3px 0 #ffe066, 0 0 0 2px #120c22; }
  .warning { border-radius: 0; text-transform: uppercase; font-size: .85em; margin: 0; }
  .event { border-radius: 0; background: #0d0a24; border: 2px solid #3a2a6a; font-size: .85em; margin: 0; }
  .end { border-radius: 0; background: #0d0a24; margin: 0; } .end a { color: #3ff0ff; }
  .hint { opacity: .6; font-size: .75em; }
  .dev { font: inherit; font-size: .7em; background: none; color: #6a5a9a; border: 1px solid #3a2a6a; padding: 2px 8px; cursor: pointer; align-self: flex-start; }
  #raw { display: none; margin: 0; } #raw.on { display: block; }
  #howto { position: fixed; inset: 0; background: #05031ae0; display: none; align-items: center; justify-content: center; z-index: 9; padding: 14px; }
  #howto.on { display: flex; }
  #howto .box { background: #0d0a24; border: 2px solid #c04dff; box-shadow: 0 0 30px #c04dff66; max-width: 520px; padding: 18px; }
  #howto h2 { margin: 0 0 10px; color: #ff4fa8; letter-spacing: 2px; font-size: 1.1em; }
  #howto ol { padding-left: 22px; margin: 0 0 12px; line-height: 1.5; } #howto li { margin: 8px 0; }
  #howto .k { color: #ffd23f; font-weight: bold; } #howto .small { opacity: .7; font-size: .85em; line-height: 1.5; }
  @media (max-width: 760px), (max-aspect-ratio: 1/1) {
    body { overflow: auto; }
    .app { grid-template-columns: 1fr; height: auto; min-height: 100vh; }
    .side { overflow: visible; }
  }
</style></head><body>
<div class="app">
  <div class="wrap" id="wrap"><div class="stage" id="stage"><canvas id="scene" width="640" height="360" aria-label="BREACH: the Thief climbs Argent Tower"></canvas><a id="receipt" target="_blank" rel="noopener" aria-label="Run receipt on Solana explorer"></a></div></div>
  <div class="side">
    <div class="thief"><label for="thief">THIEF NAME</label><input id="thief" maxlength="32" placeholder="THE THIEF" autocomplete="nickname"><button class="snd" id="snd" aria-label="Sound on/off">🔊</button></div>
    <div class="close"><canvas id="closeup" width="204" height="152" aria-label="Close-up of the current floor: click a door"></canvas></div>
    <div id="game" style="display:none">
      <div class="doors3" id="doors">
        <button class="px" data-door="left">1 · Left</button>
        <button class="px" data-door="middle">2 · Mid</button>
        <button class="px" data-door="right">3 · Right</button>
      </div>
      <div class="row" id="actions"><button class="px" id="scan">F · Scan · costs 1 ⚡</button><button class="px gold" id="cashBtn">C · Cash out</button></div>
    </div>
    <div class="warning" id="warning"></div>
    <div class="event" id="event"></div>
    <div class="error" id="err"></div>
    <div class="end" id="end" style="display:none"></div>
    <div class="hint">Tap a door in the close-up. Keys: 1 / 2 / 3 doors · F scan · C cash out · Enter play again · <a href="#" id="help" style="color:#ff4fa8">how to play</a></div>
    <button class="dev" id="devBtn">dev</button>
    <pre id="raw"></pre>
  </div>
</div>
<div id="howto"><div class="box">
  <h2>HOW TO ROB ARGENT TOWER</h2>
  <ol>
    <li><span class="k">Pick a door.</span> Every floor has 3: one has credit chips (sometimes a keycard), one a guard, one a laser trap.</li>
    <li><span class="k">See what's behind it.</span> Chips = loot. Guard = −1 ❤ (a keycard gets you past). Lasers = +${R.alarmPerTrap} alarm, and each new floor adds +${R.alarmPerFloorEntered} alarm. Stuck? Scan (⚡) marks one danger door.</li>
    <li><span class="k">Go deeper or cash out.</span> Higher floors pay more. Busted at 0 ❤ or ${R.alarmLimit} alarm = lose it all. Clear floor ${R.maxFloors} for loot ×${R.escapeMultiplier}.</li>
  </ol>
  <div class="small">Everyone gets the same tower today: it was sealed on Solana before the first door opened, and your finished run gets a receipt on-chain. Set your THIEF NAME in the side panel.</div>
  <div class="row"><button class="px gold" id="go">Got it ▶</button></div>
</div></div>
<script>
${SCENE_JS}
${SOUND_JS}
const $ = (id) => document.getElementById(id);
const CLUSTER = ${js(cluster())};
let run = null, token = null, busy = false;
const thiefName = () => ($("thief").value || "").trim();
$("thief").value = localStorage.getItem("breach-player") || "";
$("thief").oninput = () => localStorage.setItem("breach-player", thiefName());
// Fit the 16:9 canvas into the free space (letterboxed); on phones it takes the full width.
function fit() {
  const w = $("wrap").clientWidth, h = $("wrap").clientHeight;
  const narrow = matchMedia("(max-width: 760px), (max-aspect-ratio: 1/1)").matches;
  let cw = w, ch = (w * 9) / 16;
  if (!narrow && ch > h) { ch = h; cw = (h * 16) / 9; }
  $("stage").style.width = Math.floor(cw) + "px"; $("stage").style.height = Math.floor(ch) + "px";
}
addEventListener("resize", fit); fit();
$("devBtn").onclick = () => $("raw").classList.toggle("on");
// Sound: starts on the first click/keypress, toggle remembered in localStorage, ?mute=1 starts muted. Music at 15%.
BreachSound.setMusic(0.15);
const paintSnd = () => { $("snd").textContent = BreachSound.isOn() ? "🔊" : "🔇"; };
paintSnd();
$("snd").onclick = (e) => { e.stopPropagation(); BreachSound.setOn(!BreachSound.isOn()); paintSnd(); };
for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => BreachSound.gesture(), true);
const scene = BreachScene.create($("scene"), { side: "keys", closeup: $("closeup"), link: $("receipt"), cluster: CLUSTER,
  name: (s) => (s.player && s.player !== "anon" ? s.player : thiefName()),
  idle: "STARTING YOUR HEIST...", onDoor: (d) => move({ move: "open_door", door: d }) });
const END = {
  escaped: { title: "ESCAPED!", line: (s) => "You cleared all " + s.max_floors + " floors and jumped onto a hover-car. Loot ×${R.escapeMultiplier}." },
  cashed_out: { title: "CASHED OUT", line: (s) => "You slipped out on floor " + s.floor + " with your loot." },
  busted: { title: "BUSTED", line: (s) => (s.hp <= 0 ? "Security took you down" : "The alarm locked the tower") + " on floor " + s.floor + ". All loot lost." },
};
function render(s) {
  if (!s || !Array.isArray(s.doors)) { $("err").textContent = (s && s.error) || "Something went wrong."; return; }
  BreachSound.state(run, s);
  run = s;
  scene.update(s);
  $("game").style.display = "";
  const danger = !s.done && s.continuing_busts_you;
  $("warning").textContent = s.warning ? "⚠ " + s.warning : "";
  $("warning").className = "warning" + (s.warning ? " on" : "") + (danger ? " bust" : "");
  const e = s.last_event;
  $("event").textContent = e ? "Floor " + e.floor + ": " + e.effect : "You're in the lobby of Argent Tower. Pick a door.";
  $("err").textContent = s.error || "";
  $("scan").disabled = !s.legal_moves.includes("scan");
  $("cashBtn").disabled = !s.legal_moves.includes("cash_out");
  $("doors").style.display = $("actions").style.display = s.done ? "none" : "";
  $("raw").textContent = JSON.stringify(s, null, 2);
  if (s.done) {
    const x = END[s.status];
    const tx = s.result && s.result.receipt_tx;
    $("end").className = "end " + s.status;
    $("end").innerHTML = '<h2></h2><div class="score">Score ' + s.score + '</div><div class="line"></div>' +
      '<div class="line">Floors cleared: ' + s.result.floors_cleared + ' / ' + s.max_floors + '</div>' +
      (tx ? '<div class="line"><a target="_blank" rel="noopener" id="rcpt">Receipt on Solana ↗</a></div>' : '<div class="line" style="opacity:.6">Writing your receipt to Solana…</div>') +
      '<div class="row"><button class="px gold" id="again">Play again</button></div>';
    $("end").querySelector("h2").textContent = x.title;
    $("end").querySelector(".line").textContent = x.line(s);
    if (tx) $("rcpt").href = "https://explorer.solana.com/tx/" + encodeURIComponent(tx) + "?cluster=" + CLUSTER;
    $("end").style.display = "";
    $("again").onclick = startRun;
  } else $("end").style.display = "none";
}
async function move(m) {
  if (busy || !run || run.done) return;
  busy = true;
  try {
    const r = await fetch("/api/runs/" + run.run_id + "/moves", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ ...m, turn: run.turn }),
    });
    render(await r.json());
  } catch (e) { $("err").textContent = "Network hiccup, try again."; } finally { busy = false; }
}
async function startRun() {
  if (busy) return;
  busy = true;
  try {
    const r = await fetch("/api/runs", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ player: thiefName() || "anon", mode: "human" }) });
    const s = await r.json();
    token = s.play_token; delete s.play_token;
    render(s);
  } catch (e) { $("err").textContent = "Could not start a run. Retrying…"; setTimeout(() => { busy = false; startRun(); }, 2000); return; }
  finally { busy = false; }
}
// Poll every second (never paused when hidden): picks up the Solana receipt after a run ends.
setInterval(async () => {
  if (!run || busy) return;
  if (run.done && run.result && run.result.receipt_tx) return;
  try {
    const r = await fetch("/api/runs/" + run.run_id);
    const s = await r.json();
    if (!busy && r.ok && s.run_id === run.run_id && s.turn >= run.turn && (s.turn > run.turn || (s.result && s.result.receipt_tx) !== (run.result && run.result.receipt_tx))) render(s);
  } catch (e) {}
}, 1000);
for (const b of document.querySelectorAll("#doors button")) b.onclick = () => move({ move: "open_door", door: b.dataset.door });
$("scan").onclick = () => move({ move: "scan" });
$("cashBtn").onclick = () => move({ move: "cash_out" });
function closeHowto() {
  localStorage.setItem("breach-howto", "1");
  $("howto").classList.remove("on");
}
$("go").onclick = closeHowto;
$("help").onclick = (e) => { e.preventDefault(); $("howto").classList.add("on"); };
if (!localStorage.getItem("breach-howto")) $("howto").classList.add("on");
document.addEventListener("keydown", (e) => {
  if ($("howto").classList.contains("on")) { if (e.key === "Enter" || e.key === "Escape") closeHowto(); return; }
  if (e.target.tagName === "INPUT") { if (e.key === "Enter" && run && run.done) startRun(); return; }
  if (run && run.done && e.key === "Enter") { e.preventDefault(); startRun(); return; }
  const k = { "1": "left", "2": "middle", "3": "right" }[e.key];
  if (k) move({ move: "open_door", door: k });
  if (e.key === "f" || e.key === "F") move({ move: "scan" });
  if (e.key === "c" || e.key === "C") move({ move: "cash_out" });
});
startRun(); // starts on its own
</script></body></html>`;
}

/** Chunky pixel buttons shared by /play and /vote. */
const PX_CSS = `
  .px { font: inherit; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; color: #fff; cursor: pointer;
    border: 0; padding: 12px 14px; background: #3a2a5e; box-shadow: inset -3px -3px 0 #24183e, inset 3px 3px 0 #5a4a8a, 0 0 0 3px #120c22; }
  .px:active:not(:disabled) { transform: translateY(2px); }
  .px:disabled { opacity: .4; cursor: default; }
  .px.gold { background: #c98a2b; color: #2a1404; box-shadow: inset -3px -3px 0 #8a5a1a, inset 3px 3px 0 #ffd76a, 0 0 0 3px #120c22; }
  .px.wood { background: #8a5a2b; box-shadow: inset -3px -3px 0 #5a3a1a, inset 3px 3px 0 #b07a44, 0 0 0 3px #120c22; }
  .px.green { background: #2f7a45; box-shadow: inset -3px -3px 0 #1d4f2c, inset 3px 3px 0 #5ad16a, 0 0 0 3px #120c22; }
`;

/** Full-frame 16:9 stage that holds the pixel canvas, letterboxed to fit any window. */
const STAGE_CSS = `
  .stage { position: relative; width: min(100vw, calc(100vh * 16 / 9)); aspect-ratio: 16 / 9; margin: 0 auto; background: #090d2a; }
  .stage canvas { display: block; width: 100%; height: 100%; image-rendering: pixelated; image-rendering: crisp-edges; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;

/**
 * Spectator page for Byte's iframe. Watch-only, no login; quiet music (8%, under Byte's voice) + effects, ?mute=1; polls every second, even when the tab is hidden.
 * The whole frame is one pixel-art canvas (scene.ts). Byte's avatar covers the bottom-left 30% x 30%, so the
 * scene only draws background there (AVATAR_ZONE); the floor close-up is top-left, crowd/QR/HUD on the right.
 * The hidden #warning / #crowd text mirrors the canvas for screen readers.
 */
export function watchPage(runId: string, voteUrl?: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BREACH – watch</title>
<style>
  html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
  body { display: flex; align-items: center; justify-content: center; background: radial-gradient(ellipse at center, #2a0f4a 0%, #05030f 100%); }
  ${STAGE_CSS}
  .snd { position: absolute; right: 0.6%; bottom: 1%; font-size: clamp(10px, 2.2vmin, 18px); background: #05040fcc; border: 1px solid #5a2a7a; color: #fff; padding: 2px 6px; cursor: pointer; opacity: .7; }
  .snd:hover { opacity: 1; }
</style></head><body>
<div class="stage" id="stage">
  <button class="snd" id="snd" aria-label="Sound on/off">🔊</button>
  <canvas id="scene" width="640" height="360" aria-label="BREACH live: the Thief robs Argent Tower"></canvas>
  <a id="receipt" target="_blank" rel="noopener" style="position:absolute;display:none" aria-label="Run receipt on Solana explorer"></a>
  <div class="sr" aria-live="polite"><span id="status">Loading…</span> <span id="warning"></span> <span id="crowd"></span></div>
</div>
<script>
${SCENE_JS}
${SOUND_JS}
const RUN_ID = ${js(runId)};
const $ = (id) => document.getElementById(id);
// Sound: music at 8% so Byte's voice stays on top; tries to start at once, else on the first click.
BreachSound.setMusic(0.08);
const paintSnd = () => { $("snd").textContent = BreachSound.isOn() ? "🔊" : "🔇"; };
paintSnd();
$("snd").onclick = (e) => { e.stopPropagation(); BreachSound.setOn(!BreachSound.isOn()); paintSnd(); };
for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => BreachSound.gesture(), true);
BreachSound.autostart();
let last = null;
// Byte sessions run heists back to back under one id. The scene draws one run at a time, so give it the run being
// played (current_run_id); during the break it shows that run's result plus the countdown (s.marathon).
function view(s) {
  if (!s.session) return s;
  const inter = s.status === "intermission", over = s.status === "session_over";
  const runStatus = s.result ? s.result.outcome : "playing";
  return { ...s, run_id: s.current_run_id, status: inter || over ? runStatus : s.status, done: inter || over ? runStatus !== "playing" || over : false,
    marathon: { ...s.session, intermission: inter, next_run_in: s.next_run_in, over: over } };
}
const scene = BreachScene.create($("scene"), { side: "crowd", live: true, link: $("receipt"), cluster: ${js(cluster())}, qr: ${js(voteUrl ? qrRows(voteUrl) : null)} });
async function tick() {
  try {
    const r = await fetch("/api/runs/" + encodeURIComponent(RUN_ID));
    const s = await r.json();
    if (!r.ok) { $("status").textContent = s.error || "Run not found."; return; }
    const v = view(s);
    BreachSound.state(last, v); last = v;
    scene.update(v);
    $("status").textContent = (s.session ? "Run " + s.session.run_number + ", total loot " + s.session.total_loot + ". " : "") +
      (s.status === "intermission" ? "Next run in " + s.next_run_in + "s. " : "") +
      s.player + ", floor " + s.floor + "/" + s.max_floors + ", " + s.status + ", loot " + s.loot + ", alarm " + s.alarm + ".";
    $("warning").textContent = s.warning || "";
    const c = s.crowd;
    $("crowd").textContent = c ? "Crowd: left " + c.votes.left + ", middle " + c.votes.middle + ", right " + c.votes.right + "." : "";
  } catch (e) { /* network blip: keep polling */ }
}
tick();
setInterval(tick, 1000); // every second; never paused on document.hidden (Byte spec)
</script></body></html>`;
}

/**
 * Phone page that viewers reach by scanning the QR on the watch page: pick the door Byte should open
 * (or mislead it). Votes are structured (left/middle/right), never free text. Polls every 2s.
 */
export function votePage(runId: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BREACH – vote</title>
<style>${BASE_CSS}
  ${PX_CSS}
  body { background: #090d2a; color: #e8e6ff; font-family: ui-monospace, "Cascadia Mono", "DejaVu Sans Mono", monospace; max-width: 480px; }
  h1 { color: #ffd76a; letter-spacing: 3px; text-shadow: 3px 3px 0 #3a1a08; margin-bottom: 0; }
  .sub { opacity: .8; margin-bottom: 14px; }
  .card { background: #14112a; border: 3px solid #8a6a3a; padding: 12px; margin: 12px 0; }
  input.name { font: inherit; width: 100%; padding: 11px; background: #120c22; color: #fff; border: 3px solid #5a4a8a; }
  .doors { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
  .doors .px { padding: 26px 4px; font-size: 1.05em; width: 100%; }
  .doors .px.mine { background: #c98a2b; color: #2a1404; box-shadow: inset -3px -3px 0 #8a5a1a, inset 3px 3px 0 #ffd76a, 0 0 0 3px #fff; }
  .count { text-align: center; margin-top: 6px; font-size: .9em; opacity: .85; }
  .msg { min-height: 1.4em; margin-top: 8px; color: #a8f0a0; } .msg.err { color: #ff8a9a; }
  .note { opacity: .65; font-size: .85em; line-height: 1.5; }
</style></head><body>
<h1>BREACH</h1>
<div class="sub">Byte is breaking into a fresh vault. Call a door: help it, or lie.</div>
<div class="card"><label>Your name<br><input class="name" id="name" maxlength="32" placeholder="your name"></label></div>
<div class="card">
  <div id="status">Loading…</div>
  <div class="doors" style="margin-top:10px">
    <div><button class="px wood" data-door="left">Left</button><div class="count" id="c-left"></div></div>
    <div><button class="px wood" data-door="middle">Middle</button><div class="count" id="c-middle"></div></div>
    <div><button class="px wood" data-door="right">Right</button><div class="count" id="c-right"></div></div>
  </div>
  <div class="msg" id="msg"></div>
</div>
<p class="note">One vote per floor; tap again to change it. Viewers who are usually right count as <b style="color:#ffd23f">trusted</b>, and Byte weighs them more.</p>
<script>
const RUN_ID = ${js(runId)};
const $ = (id) => document.getElementById(id);
$("name").value = localStorage.getItem("breach-voter") || "";
$("name").oninput = () => localStorage.setItem("breach-voter", $("name").value);
let st = null, mine = {};
function paint() {
  if (!st) return;
  const c = st.crowd;
  if (st.error && !st.floor) { $("status").textContent = st.error; return; }
  const k = (st.current_run_id || st.run_id) + ":" + st.floor; // votes reset every run
  const open = !st.done && st.status !== "intermission";
  $("status").innerHTML = st.status === "session_over" ? "The live is over. Thanks for playing along!"
    : st.status === "intermission" ? "Run " + st.session.run_number + " is over: <b>" + st.last_result.status.replace("_", " ") + "</b>, score " + st.last_result.score + ". A fresh vault opens in " + st.next_run_in + "s, then vote again."
    : st.done ? "The run is over: <b>" + st.status.replace("_", " ") + "</b>, score " + st.score + "."
    : (st.session ? "Run " + st.session.run_number + " · " : "") + "Byte is on <b>floor " + st.floor + " / " + st.max_floors + "</b> · alarm " + st.alarm + " · " + st.hp + " hp. Which door should it open?";
  for (const b of document.querySelectorAll("[data-door]")) {
    const d = b.dataset.door;
    b.disabled = !open || st.mode !== "byte";
    b.classList.toggle("mine", mine[k] === d);
    $("c-" + d).textContent = c ? c.votes[d] + " votes · " + c.trusted_votes[d] + " trusted" : "";
  }
}
async function tick() {
  try { const r = await fetch("/api/runs/" + encodeURIComponent(RUN_ID)); st = await r.json(); if (!r.ok) st = { error: st.error || "Run not found." }; paint(); } catch (e) {}
}
for (const b of document.querySelectorAll("[data-door]")) b.onclick = async () => {
  const voter = $("name").value.trim();
  if (!voter) { $("msg").className = "msg err"; $("msg").textContent = "Type your name first."; $("name").focus(); return; }
  const r = await fetch("/api/runs/" + encodeURIComponent(RUN_ID) + "/votes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voter, door: b.dataset.door }) });
  const out = await r.json();
  if (!r.ok) { $("msg").className = "msg err"; $("msg").textContent = out.error || "Vote failed."; return; }
  mine[(st.current_run_id || st.run_id) + ":" + st.floor] = b.dataset.door;
  $("msg").className = "msg"; $("msg").textContent = "Voted " + b.dataset.door + " for floor " + st.floor + ".";
  if (out.crowd && st) st.crowd = out.crowd;
  paint();
};
tick(); setInterval(tick, 2000);
</script></body></html>`;
}

/** Small landing page for GET / (200, not a redirect). */
export function homePage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BREACH – a heist game</title>
<style>${BASE_CSS} .links a { display: inline-block; margin: 6px 10px 6px 0; color: #7cf; } p { line-height: 1.5; }</style></head><body>
<h1>BREACH</h1>
<p>A heist game. 10 floors, 3 doors each, and every run is a fresh vault. Each day's seed is sealed on Solana before anyone plays, so every vault and score can be checked.
Open one door per floor, dodge guards and traps, and decide when to cash out.</p>
<p><a class="act primary" href="/play" style="text-decoration:none;display:inline-block;padding:10px 16px;border-radius:6px;background:#2d5;color:#041;font-weight:bold">▶ Play</a></p>
<div class="links"><a href="/api/days/today">Today's sealed seed</a><a href="/health">Health</a><a href="https://github.com/ayrus-creator/breach">Source on GitHub</a></div>
</body></html>`;
}
