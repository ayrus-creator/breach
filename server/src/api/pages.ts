// Plain HTML pages. Styling is still basic (the neon look is build step 4).
// Rule numbers come from rules.ts, so the how-to box and cash preview never drift from the engine.
import { RULES } from "../engine/rules.js";

/** Safe way to drop a value into an inline <script>. */
const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

const R = RULES;
const PAGE_RULES = {
  cashPerFloor: R.cashPerFloor,
  bonusFloorsFrom: R.bonusFloorsFrom,
  bonusMultiplier: R.bonusMultiplier,
  alarmPerTrap: R.alarmPerTrap,
  alarmPerFloorEntered: R.alarmPerFloorEntered,
};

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
  .alarm-note { color: var(--bust); font-size: .85em; min-height: 1.1em; margin-top: 4px; }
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

const RENDER_JS = `
  const $ = (id) => document.getElementById(id);
  const RULES = ${js(PAGE_RULES)};
  const ICON = { cash: "💰", key: "🔑", guard: "👮", trap: "🚨", scan: "📡", cash_out: "🏃" };
  const cashAt = (floor) => RULES.cashPerFloor * floor * (floor >= RULES.bonusFloorsFrom ? RULES.bonusMultiplier : 1);

  function renderStats(s) {
    $("stats").innerHTML = [
      ["Floor", s.floor + " / " + s.max_floors], ["HP", "❤️".repeat(Math.max(0, s.hp)) + "🖤".repeat(Math.max(0, s.max_hp - s.hp))],
      ["Energy", "⚡".repeat(Math.max(0, s.energy)) || "0"], ["Loot", "💰 " + s.loot], ["Key", s.key ? "🔑 yes" : "—"], ["Turn", s.turn],
    ].map(([k, v]) => '<div class="stat">' + k + '<b>' + v + '</b></div>').join("");

    // Alarm bar: green, then yellow, orange, and pulsing red when one more trap would bust you.
    const pct = Math.min(100, (100 * s.alarm) / s.alarm_limit);
    const danger = !s.done && s.alarm + RULES.alarmPerTrap >= s.alarm_limit;
    $("alarmBar").className = "bar " + (danger ? "danger" : pct >= 60 ? "hot" : pct >= 35 ? "warn" : "");
    $("alarmBar").firstElementChild.style.width = pct + "%";
    $("alarmText").textContent = "🚨 Alarm " + s.alarm + " / " + s.alarm_limit;
    $("alarmNote").textContent = danger ? "One more trap and you're busted." : "";

    // Cash preview: what the cash door pays here, and on the next floor.
    if (s.done) $("cash").style.display = "none";
    else {
      $("cash").style.display = "";
      const next = s.floor < s.max_floors
        ? "Next floor: <b>+" + cashAt(s.floor + 1) + "</b>" + (s.floor + 1 >= RULES.bonusFloorsFrom ? " (×" + RULES.bonusMultiplier + " floor)" : "")
        : "Clear this floor to escape with loot ×1.5";
      $("cash").innerHTML = "💰 Cash door here: <b>+" + cashAt(s.floor) + "</b> · " + next;
    }

    const e = s.last_event;
    $("event").textContent = e ? (ICON[e.found] || "") + " Floor " + e.floor + ": " + e.effect : "🚪 You are at the vault entrance. Pick a door.";
    $("raw").textContent = JSON.stringify(s, null, 2);
  }
  function doorHtml(d) {
    const icon = d.revealed ? ICON[d.revealed] : "🚪";
    const hint = d.revealed ? d.revealed + "!" : "";
    return '<span class="icon">' + icon + '</span>' + d.door + '<span class="hint">' + hint + '</span>';
  }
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

export function playPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BREACH – play</title>
<style>${BASE_CSS}</style></head><body>
<h1>BREACH</h1>
${HOWTO}
<div class="row" id="startRow"><input id="name" placeholder="your name" maxlength="32" style="padding:8px">
<button class="act primary" id="start">Start run</button></div>
<div style="opacity:.6;font-size:.85em;margin-top:6px">Keys: 1 / 2 / 3 = doors, f = scan, c = cash out, Enter = play again</div>
<div id="game" style="display:none">
  <div class="stats" id="stats"></div>
  <div class="alarm-row"><span id="alarmText"></span></div>
  <div class="bar" id="alarmBar"><div></div></div>
  <div class="alarm-note" id="alarmNote"></div>
  <div class="cash" id="cash"></div>
  <div class="doors" id="doors"></div>
  <div class="row" id="actions"><button class="act" id="scan">📡 Scan · costs 1 ⚡</button><button class="act" id="cashBtn">🏃 Cash out</button></div>
  <div class="event" id="event"></div>
  <div class="error" id="err"></div>
  <div class="end" id="end" style="display:none"></div>
  <details class="raw"><summary>Full state JSON</summary><pre id="raw"></pre></details>
</div>
<script>
${RENDER_JS}
let run = null, token = null, busy = false;
const END = {
  escaped: { icon: "🏆", title: "ESCAPED!", line: (s) => "You cleared all " + s.max_floors + " floors. Loot " + s.loot + " × 1.5" },
  cashed_out: { icon: "🏃", title: "CASHED OUT", line: (s) => "You walked out on floor " + s.floor + " with your loot." },
  busted: { icon: "🚔", title: "BUSTED", line: (s) => (s.hp <= 0 ? "The guards got you" : "The alarm went off") + " on floor " + s.floor + ". All loot lost." },
};
function render(s) {
  run = s;
  $("game").style.display = "";
  $("startRow").style.display = "none";
  renderStats(s);
  $("doors").innerHTML = "";
  for (const d of s.doors) {
    const b = document.createElement("button");
    b.className = "door " + (d.revealed || "");
    b.innerHTML = doorHtml(d);
    b.disabled = s.done;
    b.onclick = () => move({ move: "open_door", door: d.door });
    $("doors").appendChild(b);
  }
  $("scan").disabled = !s.legal_moves.includes("scan");
  $("cashBtn").disabled = !s.legal_moves.includes("cash_out");
  $("actions").style.display = s.done ? "none" : "";
  $("doors").style.display = s.done ? "none" : "";
  $("err").textContent = s.error || "";
  if (s.done) {
    const e = END[s.status];
    $("end").className = "end " + s.status;
    $("end").innerHTML = '<div class="big">' + e.icon + '</div><h2>' + e.title + '</h2><div class="score">Score ' + s.score + '</div>' +
      '<div class="line"></div><div class="line">Floors cleared: ' + s.result.floors_cleared + ' / ' + s.max_floors + '</div>' +
      '<button class="act primary" id="again">Play again</button>';
    $("end").querySelector(".line").textContent = e.line(s);
    $("end").style.display = "";
    $("again").onclick = startRun;
    $("again").focus();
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
  } finally { busy = false; }
}
async function startRun() {
  if (busy) return;
  busy = true;
  try {
    const r = await fetch("/api/runs", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ player: $("name").value, mode: "human" }) });
    const s = await r.json();
    token = s.play_token; delete s.play_token;
    $("howto").open = false;
    render(s);
  } finally { busy = false; }
}
$("scan").onclick = () => move({ move: "scan" });
$("cashBtn").onclick = () => move({ move: "cash_out" });
$("start").onclick = startRun;
document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") { if (e.key === "Enter") startRun(); return; }
  if (run && run.done && e.key === "Enter") { e.preventDefault(); startRun(); return; }
  const k = { "1": "left", "2": "middle", "3": "right" }[e.key];
  if (k) move({ move: "open_door", door: k });
  if (e.key === "f") move({ move: "scan" });
  if (e.key === "c") move({ move: "cash_out" });
});
</script></body></html>`;
}

/** Spectator page for Byte's iframe. Watch-only, no login, no audio; polls even when the tab is hidden. */
export function watchPage(runId: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BREACH – watch</title>
<style>${BASE_CSS}</style></head><body>
<h1>BREACH <small style="font-size:.5em;opacity:.7">live</small></h1>
<div id="who"></div>
<div class="stats" id="stats"></div>
<div class="alarm-row"><span id="alarmText"></span></div>
<div class="bar" id="alarmBar"><div></div></div>
<div class="alarm-note" id="alarmNote"></div>
<div class="cash" id="cash"></div>
<div class="doors" id="doors"></div>
<div class="event" id="event">Loading…</div>
<div id="crowd"></div>
<div class="end" id="end" style="display:none"></div>
<details class="raw"><summary>Full state JSON</summary><pre id="raw"></pre></details>
<script>
${RENDER_JS}
const RUN_ID = ${js(runId)};
async function tick() {
  try {
    const r = await fetch("/api/runs/" + encodeURIComponent(RUN_ID));
    const s = await r.json();
    if (!r.ok) { $("event").textContent = s.error || "Run not found."; return; }
    $("who").textContent = s.player + " · vault " + s.day + " · " + s.mode;
    renderStats(s);
    $("doors").innerHTML = s.doors.map((d) => '<div class="door ' + (d.revealed || "") + '">' + doorHtml(d) + "</div>").join("");
    $("crowd").textContent = s.crowd ? "Crowd votes (floor " + s.crowd.floor + "): L " + s.crowd.votes.left + " · M " + s.crowd.votes.middle + " · R " + s.crowd.votes.right +
      "   trusted: L " + s.crowd.trusted_votes.left + " · M " + s.crowd.trusted_votes.middle + " · R " + s.crowd.trusted_votes.right : "";
    $("end").style.display = s.done ? "" : "none";
    if (s.done) { $("end").className = "end " + s.status; $("end").textContent = s.status.toUpperCase().replace("_", " ") + " · score " + s.score; }
  } catch (e) { /* network blip: keep polling */ }
}
tick();
setInterval(tick, 2000); // never paused on document.hidden (Byte spec)
</script></body></html>`;
}
