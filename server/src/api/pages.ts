// Plain HTML pages. Styling is deliberately basic for now (the neon look is build step 4).

/** Safe way to drop a value into an inline <script>. */
const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

const BASE_CSS = `
  :root { color-scheme: dark; }
  body { font-family: system-ui, sans-serif; background: #111; color: #eee; max-width: 560px; margin: 0 auto; padding: 16px; }
  h1 { margin: 0 0 8px; letter-spacing: 2px; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 12px 0; }
  .stat { background: #222; padding: 8px; border-radius: 6px; text-align: center; }
  .stat b { display: block; font-size: 1.3em; }
  .bar { height: 10px; background: #333; border-radius: 5px; overflow: hidden; }
  .bar div { height: 100%; background: #e33; transition: width .3s; }
  .doors { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 12px 0; }
  .door { padding: 28px 4px; font-size: 1.1em; border: 2px solid #555; background: #1b1b2b; color: #eee; border-radius: 8px; cursor: pointer; }
  .door:disabled { opacity: .5; cursor: default; }
  .door.guard { border-color: #f80; } .door.trap { border-color: #e33; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  button.act { padding: 10px 14px; font-size: 1em; border-radius: 6px; border: 1px solid #666; background: #2a2a2a; color: #eee; cursor: pointer; }
  button.act:disabled { opacity: .4; cursor: default; }
  .event { background: #222; padding: 10px; border-radius: 6px; min-height: 1.2em; margin: 8px 0; }
  .error { color: #f66; }
  .done { font-size: 1.3em; font-weight: bold; }
  pre { background: #000; padding: 8px; font-size: 11px; overflow-x: auto; max-height: 260px; }
  details { margin-top: 12px; }
`;

const RENDER_JS = `
  const $ = (id) => document.getElementById(id);
  function renderStats(s) {
    $("stats").innerHTML = [
      ["Floor", s.floor + " / " + s.max_floors], ["HP", "❤".repeat(Math.max(0, s.hp)) + "·".repeat(Math.max(0, s.max_hp - s.hp))],
      ["Energy", s.energy], ["Loot", s.loot], ["Key", s.key ? "🔑 yes" : "no"], ["Turn", s.turn],
    ].map(([k, v]) => '<div class="stat">' + k + '<b>' + v + '</b></div>').join("");
    $("alarmText").textContent = "Alarm " + s.alarm + " / " + s.alarm_limit;
    $("alarmBar").style.width = Math.min(100, (100 * s.alarm) / s.alarm_limit) + "%";
    $("event").textContent = s.last_event ? "Floor " + s.last_event.floor + ": " + s.last_event.effect : "You are at the vault entrance. Pick a door.";
    $("raw").textContent = JSON.stringify(s, null, 2);
  }
  function doorLabel(d) { return d.door + (d.revealed ? "\\n(" + d.revealed + "!)" : ""); }
`;

export function playPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>BREACH – play</title>
<style>${BASE_CSS}</style></head><body>
<h1>BREACH</h1>
<div>10 floors, 3 doors each: one cash (or key), one guard (−1 hp), one trap (+25 alarm). Each new floor adds +5 alarm.
Bust at 0 hp or 100 alarm. Clear floor 10 to escape with loot ×1.5.</div>
<div class="row" style="margin-top:10px"><input id="name" placeholder="your name" maxlength="32" style="padding:8px">
<button class="act" id="start">New run</button></div>
<div style="opacity:.6;font-size:.85em;margin-top:6px">Keys: 1 / 2 / 3 = doors, f = scan, c = cash out</div>
<div id="game" style="display:none">
  <div class="stats" id="stats"></div>
  <div id="alarmText"></div><div class="bar"><div id="alarmBar" style="width:0"></div></div>
  <div class="doors" id="doors"></div>
  <div class="row"><button class="act" id="scan">Scan (−1 energy)</button><button class="act" id="cash">Cash out</button></div>
  <div class="event" id="event"></div>
  <div class="error" id="err"></div>
  <div class="done" id="done"></div>
  <details><summary>Full state JSON</summary><pre id="raw"></pre></details>
</div>
<script>
${RENDER_JS}
let run = null, token = null, busy = false;
function render(s) {
  run = s;
  $("game").style.display = "";
  renderStats(s);
  $("doors").innerHTML = "";
  for (const d of s.doors) {
    const b = document.createElement("button");
    b.className = "door " + (d.revealed || "");
    b.style.whiteSpace = "pre-line";
    b.textContent = doorLabel(d);
    b.disabled = s.done;
    b.onclick = () => move({ move: "open_door", door: d.door });
    $("doors").appendChild(b);
  }
  $("scan").disabled = !s.legal_moves.includes("scan");
  $("cash").disabled = !s.legal_moves.includes("cash_out");
  $("err").textContent = s.error || "";
  $("done").textContent = s.done
    ? ({ escaped: "ESCAPED! ", cashed_out: "Cashed out. ", busted: "BUSTED. " }[s.status]) + "Score: " + s.score + " (floors cleared " + s.result.floors_cleared + ")"
    : "";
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
$("scan").onclick = () => move({ move: "scan" });
$("cash").onclick = () => move({ move: "cash_out" });
$("start").onclick = async () => {
  const r = await fetch("/api/runs", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ player: $("name").value, mode: "human" }) });
  const s = await r.json();
  token = s.play_token; delete s.play_token;
  render(s);
};
document.addEventListener("keydown", (e) => {
  const k = { "1": "left", "2": "middle", "3": "right" }[e.key];
  if (e.target.tagName === "INPUT") return;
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
<div id="alarmText"></div><div class="bar"><div id="alarmBar" style="width:0"></div></div>
<div class="doors" id="doors"></div>
<div class="event" id="event">Loading…</div>
<div id="crowd"></div>
<div class="done" id="done"></div>
<details><summary>Full state JSON</summary><pre id="raw"></pre></details>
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
    $("doors").innerHTML = s.doors.map((d) => '<div class="door ' + (d.revealed || "") + '" style="white-space:pre-line;text-align:center">' + doorLabel(d) + "</div>").join("");
    $("crowd").textContent = s.crowd ? "Crowd votes (floor " + s.crowd.floor + "): L " + s.crowd.votes.left + " · M " + s.crowd.votes.middle + " · R " + s.crowd.votes.right +
      "   trusted: L " + s.crowd.trusted_votes.left + " · M " + s.crowd.trusted_votes.middle + " · R " + s.crowd.trusted_votes.right : "";
    $("done").textContent = s.done ? s.status.toUpperCase() + " · score " + s.score : "";
  } catch (e) { /* network blip: keep polling */ }
}
tick();
setInterval(tick, 2000); // never paused on document.hidden (Byte spec)
</script></body></html>`;
}
