// BREACH pixel-art scene: "PHANTOM vs ARGENT TOWER". A neon cyberpunk night city, a 10-floor corporate bank tower
// cut open like a dollhouse, the Phantom (a silhouette thief with glowing eyes), police drones and the HUD.
// Everything is drawn in code on a 640x360 canvas (16:9) and scaled up with crisp pixels. No image files, our own art.
// The client code below is plain browser JS inside String.raw, so it must not use backticks or "${".
// Byte draws its avatar over the bottom-left 30% x 30% of the frame, so nothing but background goes there.
import { RULES } from "../engine/rules.js";

/** Bottom-left box (in canvas pixels) kept clear for Byte's avatar: 30% of width and of height. */
export const AVATAR_ZONE = { x: 0, y: 252, w: 192, h: 108 };

const SCENE_RULES = {
  maxFloors: RULES.maxFloors,
  startHp: RULES.start.hp,
  startEnergy: RULES.start.energy,
  cashPerFloor: RULES.cashPerFloor,
  bonusFloorsFrom: RULES.bonusFloorsFrom,
  bonusMultiplier: RULES.bonusMultiplier,
  escapeMultiplier: RULES.escapeMultiplier,
};

export const SCENE_JS =
  "const SCENE_RULES = " + JSON.stringify(SCENE_RULES) + ";\n" +
  "const AVATAR_ZONE = " + JSON.stringify(AVATAR_ZONE) + ";\n" +
  String.raw`
window.BreachScene = (function () {
  "use strict";
  const W = 640, H = 360;
  const NF = SCENE_RULES.maxFloors;
  const DOORS = ["left", "middle", "right"];
  // ---- geometry ----
  const TX = 228, TW = 196, TC = TX + TW / 2;          // tower body
  const IX = 236, IW = 180;                             // room interior
  const FT = 72, FH = 25;                               // top of floor 10, floor pitch
  const floorTop = (f) => FT + (NF - f) * FH;
  const STREET = 322;
  const MINI_X = { left: 290, middle: 326, right: 362 }; // mini doors in the tower rooms (12 wide)
  const PH_HOME = 244;
  const INSET = { x: 6, y: 36, w: 204, h: 118 };
  const PANEL = { x: 500, w: 136 };
  const COL = { cash: "#ffd23f", key: "#3ff0ff", guard: "#ff8a2a", trap: "#ff2d55" };
  const COL_RGB = { cash: "255,210,63", key: "63,240,255", guard: "255,138,42", trap: "255,45,85" };

  // ---------- tiny pixel toolkit (works on whichever context X points at) ----------
  let X = null;
  const R = (x, y, w, h, c) => { X.fillStyle = c; X.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  function oval(cx, cy, rx, ry, c, maxY) {
    X.fillStyle = c;
    rx = Math.round(rx); ry = Math.round(ry);
    for (let dy = -ry; dy <= ry; dy++) {
      const y = Math.round(cy + dy);
      if (maxY != null && y > maxY) continue;
      const hw = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry || 1))));
      X.fillRect(Math.round(cx - hw), y, hw * 2 + 1, 1);
    }
  }
  function poly(pts, c) {
    X.fillStyle = c;
    let y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
      const yc = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + ((yc - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const a = Math.round(xs[i]), b = Math.round(xs[i + 1]);
        if (b > a) X.fillRect(a, y, b - a, 1);
      }
    }
  }
  function line(x0, y0, x1, y1, c) {
    X.fillStyle = c;
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    for (let n = 0; n < 1400; n++) {
      X.fillRect(x0, y0, 1, 1);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  function glow(x, y, r, rgb, a) {
    for (let i = 3; i >= 1; i--) oval(x, y, Math.round((r * i) / 3), Math.round((r * i) / 3), "rgba(" + rgb + "," + (a / 3).toFixed(3) + ")");
  }
  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hh(n) {
    n = Math.imul((n | 0) ^ 0x5bd1e995, 0x27d4eb2d); n ^= n >>> 15; n = Math.imul(n, 0x85ebca6b); n ^= n >>> 13;
    return (n >>> 0) / 4294967296;
  }

  // ---------- 5x7 bitmap font (our own) ----------
  const FONT = {
    "0": [14,17,19,21,25,17,14], "1": [4,12,4,4,4,4,14], "2": [14,17,1,2,4,8,31], "3": [31,2,4,2,1,17,14],
    "4": [2,6,10,18,31,2,2], "5": [31,16,30,1,1,17,14], "6": [6,8,16,30,17,17,14], "7": [31,1,2,4,8,8,8],
    "8": [14,17,17,14,17,17,14], "9": [14,17,17,15,1,2,12],
    A: [14,17,17,31,17,17,17], B: [30,17,17,30,17,17,30], C: [14,17,16,16,16,17,14], D: [28,18,17,17,17,18,28],
    E: [31,16,16,30,16,16,31], F: [31,16,16,30,16,16,16], G: [14,17,16,23,17,17,15], H: [17,17,17,31,17,17,17],
    I: [14,4,4,4,4,4,14], J: [7,2,2,2,2,18,12], K: [17,18,20,24,20,18,17], L: [16,16,16,16,16,16,31],
    M: [17,27,21,21,17,17,17], N: [17,17,25,21,19,17,17], O: [14,17,17,17,17,17,14], P: [30,17,17,30,16,16,16],
    Q: [14,17,17,17,21,18,13], R: [30,17,17,30,20,18,17], S: [15,16,16,14,1,1,30], T: [31,4,4,4,4,4,4],
    U: [17,17,17,17,17,17,14], V: [17,17,17,17,17,10,4], W: [17,17,17,21,21,21,10], X: [17,17,10,4,10,17,17],
    Y: [17,17,10,4,4,4,4], Z: [31,1,2,4,8,16,31], " ": [0,0,0,0,0,0,0],
    "/": [1,1,2,4,8,16,16], ":": [0,12,12,0,12,12,0], ".": [0,0,0,0,0,12,12], ",": [0,0,0,0,12,4,8],
    "!": [4,4,4,4,4,0,4], "?": [14,17,1,2,4,0,4], "-": [0,0,0,31,0,0,0], "+": [0,4,4,31,4,4,0],
    "%": [24,25,2,4,8,19,3], "(": [2,4,8,8,8,4,2], ")": [8,4,2,2,2,4,8], "'": [4,4,8,0,0,0,0],
    ">": [8,4,2,1,2,4,8], "<": [2,4,8,16,8,4,2], "=": [0,0,31,0,31,0,0], "*": [0,4,21,14,21,4,0],
    "#": [10,10,31,10,31,10,10], "_": [0,0,0,0,0,0,31], "·": [0,0,0,12,12,0,0], "×": [0,17,10,4,10,17,0],
  };
  const textW = (s, k) => Math.max(0, String(s).length * 6 * (k || 1) - (k || 1));
  function text(str, x, y, c, k, shadow) {
    k = k || 1;
    str = String(str).toUpperCase();
    if (shadow) text(str, x + k, y + k, shadow, k, null);
    X.fillStyle = c;
    let cx = Math.round(x);
    for (const ch of str) {
      const g = FONT[ch];
      if (g) for (let r = 0; r < 7; r++) { const b = g[r]; if (b) for (let col = 0; col < 5; col++) if (b & (16 >> col)) X.fillRect(cx + col * k, Math.round(y) + r * k, k, k); }
      cx += 6 * k;
    }
  }
  const textC = (str, cx, y, c, k, sh) => text(str, cx - textW(str, k) / 2, y, c, k, sh);
  function wrap(str, n, maxLines) {
    const words = String(str).toUpperCase().split(/ +/);
    const out = [];
    let cur = "";
    for (const w of words) {
      if (!cur) cur = w;
      else if ((cur + " " + w).length <= n) cur += " " + w;
      else { out.push(cur); cur = w; }
    }
    if (cur) out.push(cur);
    if (maxLines && out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = out[maxLines - 1].slice(0, n - 2) + ".."; }
    return out;
  }
  // Neon UI panel
  function panel(x, y, w, h, fill, border) {
    R(x + 1, y, w - 2, h, border); R(x, y + 1, w, h - 2, border);
    R(x + 1, y + 1, w - 2, h - 2, fill);
    R(x + 2, y + 1, w - 4, 1, "rgba(255,255,255,0.07)");
  }
  const HEART = [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."];
  const BOLT = ["...##", "..##.", ".##..", "#####", "..##.", ".##..", "##..."];
  function sprite(rows, x, y, c, hi) {
    X.fillStyle = c;
    rows.forEach((row, r) => { for (let i = 0; i < row.length; i++) if (row[i] === "#") X.fillRect(x + i, y + r, 1, 1); });
    if (hi) R(x + 1, y + 1, 1, 1, hi);
  }
  function chip(x, y) { oval(x + 3, y + 3, 3, 3, "#b07a10"); oval(x + 3, y + 3, 2, 2, "#ffd23f"); R(x + 3, y + 3, 1, 1, "#fff1a8"); }
  function layer(w, h, draw) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const keep = X; X = c.getContext("2d"); draw(); X = keep;
    return c;
  }
  const hexRGB = {};
  function rgbOf(hex) {
    if (!hexRGB[hex]) hexRGB[hex] = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    return hexRGB[hex];
  }

  // ---------- THE PHANTOM: 32x32 (and 16x16 mini) silhouette, red/magenta + electric-blue rim light, glowing eyes ----------
  // Hand-placed 32x32 pixel grid. k/d = near-black body, R/r/m = red-magenta rim light, B/b/c = electric blue, w/e = eyes.
  const PH_ROWS = [
    "...........kRrmrRk..............",
    ".........kRrmrrRbcRrk...........",
    "........kRmrRrmRRbcRmRk.........",
    ".......kRmrRkRrmRRbcRmrRk.......",
    "......kRmrRkRmrrRkRbcRrmRk......",
    "......kRmrRmrRdddddkbcrmRk......",
    ".....kRmrRmRkdddddddkRbcRk......",
    ".....kRrmRBkdkkddkkdkRrbck......",
    ".....kRmrRRkdwwddwwdkRrmRk......",
    ".....kRrmRkkBddkddddkRmRk.......",
    ".....kRmrRk.RddddddbkRRk........",
    "......kRmrk..Rddddb...kRk.......",
    "......kRrk....Rddb.....Rk.......",
    ".......Rk.....bddk..............",
    "..............bddk..............",
    "..........kRrkdbbdkrRk..........",
    "........krrRkkdbcdkkBbbk........",
    ".......krRkkkkdcbdkkkkBbk.......",
    "......kRkkkkkkdbBdkkkkkkBk......",
    "......kRkkkkkkkdbdkkkkkkBk......",
    "......kRkkkkkkkkdkkkkkkkBk......",
    "......kRkkkkkkkkdkkkkkkkBk......",
    "......kRkkkkkkkkdkkkkkkkBk......",
    "......kRkkkkkkkkdkkkkkkkBk......",
    "......kRkkkkkkkkdkkkkkkkBk......",
    "......kRkkkkkkkkdkkkkkkkBk......",
    ".....kRkkkkkkkkkdkkkkkkkkBk.....",
    ".....kRkkkkkkkkkdkkkkkkkkBk.....",
    "...........kkkk..kkkk...........",
    "...........kkkk..kkkk...........",
    "...........kkkk..kkkk...........",
    "..........kkkkk..kkkkk..........",
  ];
  const PH_PAL = { k: "#0b0d1a", d: "#161a3a", R: "#8a1236", r: "#ff2d55", m: "#ff8aa8", B: "#1b3a9a", b: "#2f6bff", c: "#5aa0ff", w: "#ffffff", e: "#9fc3ff" };
  // Variant of the hand-drawn grid: hair sway, blink, walk frame, reaching arm.
  function phRows(sway, blink, walk, reach) {
    const rows = PH_ROWS.slice();
    if (sway) for (let y = 0; y < 5; y++) rows[y] = sway > 0 ? "." + rows[y].slice(0, 31) : rows[y].slice(1) + ".";
    if (blink) rows[8] = rows[8].replace(/[we]/g, "d");
    if (walk === 1 || walk === 3) {
      const a = walk === 1;
      rows[29] = a ? "..........kkkk....kkkk.........." : "............kkkk.kkkk...........";
      rows[30] = a ? ".........kkkk......kkkk........." : "............kkkk..kkkk..........";
      rows[31] = a ? "........kkkkk......kkkkk........" : "...........kkkkk..kkkkk.........";
    }
    if (reach) for (const y of [18, 19]) rows[y] = rows[y].slice(0, 26) + (y === 18 ? "kkkkBb" : "kkkkdk");
    return rows;
  }
  // 16x16 mini: 2x2 blocks, brightest colour wins hair/rim, eyes placed by hand.
  function phMini(rows) {
    const rank = { w: 9, e: 0, c: 6, m: 5, r: 5, b: 4, B: 2, R: 3, d: 1, k: 1 };
    const out = [];
    for (let y = 0; y < 16; y++) {
      let s = "";
      for (let x = 0; x < 16; x++) {
        const px = [rows[2 * y][2 * x], rows[2 * y][2 * x + 1], rows[2 * y + 1][2 * x], rows[2 * y + 1][2 * x + 1]];
        const solid = px.filter((p) => p !== ".");
        if (solid.length < 2) { s += "."; continue; }
        let best = "k", cnt = {};
        for (const p of solid) cnt[p] = (cnt[p] || 0) + 1;
        let sc = -1;
        for (const p in cnt) { const v = cnt[p] * 2 + (rank[p] || 0); if (v > sc) { sc = v; best = p; } }
        s += best === "w" || best === "e" ? "d" : best;
      }
      out.push(s);
    }
    const eye = rows[8].indexOf("w") >= 0 ? "w" : "d";
    out[4] = out[4].slice(0, 6) + "k" + eye + "dd" + eye + "k" + out[4].slice(12);
    return out;
  }
  const PH_CACHE = {};
  function phantom(N, sway, blink, walk, reach, tint) {
    const key = N + ":" + sway + ":" + (blink ? 1 : 0) + ":" + walk + ":" + (reach ? 1 : 0) + ":" + (tint || "");
    if (PH_CACHE[key]) return PH_CACHE[key];
    let rows = phRows(sway, blink, walk, reach);
    if (N === 16) rows = phMini(rows);
    const c = document.createElement("canvas"); c.width = N; c.height = N;
    const g = c.getContext("2d");
    const tv = tint ? rgbOf(tint) : null;
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const p = row[x];
        if (p === ".") continue;
        let col = PH_PAL[p];
        if (tv && p !== "w") { const v = rgbOf(col); col = "rgb(" + Math.round((v[0] + tv[0] * 1.3) / 2.3) + "," + Math.round((v[1] + tv[1] * 1.3) / 2.3) + "," + Math.round((v[2] + tv[2] * 1.3) / 2.3) + ")"; }
        g.fillStyle = col; g.fillRect(x, y, 1, 1);
      }
    });
    PH_CACHE[key] = c;
    return c;
  }
  // Draw the Phantom with feet at (x + N/2, feetY). act: idle | walk | reach | hit | laser | cash | key
  function drawPhantom(ctx, N, cx, feetY, t, act, actK, sc) {
    sc = sc || 1;
    const D = N * sc;
    const sway = act === "walk" ? 1 : Math.round(Math.sin(t * 2.2));
    const blink = act === "idle" && t % 4.2 < 0.14;
    const walk = act === "walk" ? Math.floor(t * 8) % 4 : -1;
    let tint = null;
    if (act === "hit" && Math.floor(actK * 10) % 2 === 0) tint = "#ff2d55";
    if (act === "laser" && Math.floor(actK * 14) % 2 === 0) tint = "#2f6bff";
    const img = phantom(N, sway, blink, walk, act === "reach", tint);
    const x = Math.round(cx - D / 2), y = Math.round(feetY - D);
    const keep = X; X = ctx;
    oval(cx + (D >= 32 ? 3 : 1), feetY, D * 0.55, Math.max(1, D / 14), "rgba(140,185,255,0.13)"); // the eyes light the floor
    ctx.drawImage(img, x, y, D, D);
    if (!blink) glow(cx, y + Math.round(D * 0.27), Math.max(3, D / 5), "120,170,255", 0.3);
    if (act === "laser" && Math.floor(actK * 14) % 2) for (let i = 0; i < D; i += 3) R(x, y + i, D, 1, "rgba(90,160,255,0.35)");
    if (act === "hit") { const a = 0.5 * (1 - actK); R(x - 2, y - 2, D + 4, D + 4, "rgba(255,30,60," + a.toFixed(2) + ")"); }
    if (act === "cash" || act === "key") {
      const c = act === "cash" ? "#ffe066" : "#9ff6ff";
      for (let i = 0; i < 11; i++) {
        const a = i * 0.7 + actK * 5, rr = D * (0.35 + actK * 0.5);
        const sx = cx + Math.cos(a) * rr, sy = y + D * 0.45 + Math.sin(a) * rr * 0.7 - actK * D * 0.3;
        if (hh(i * 7 + Math.floor(t * 12)) > 0.35) { R(sx, sy, 1, 1, c); if (D >= 32) { R(sx - 1, sy, 3, 1, c); R(sx, sy - 1, 1, 3, c); } }
      }
    }
    X = keep;
  }
  // Busted: the Phantom dissolves into smoke.
  const DIS = document.createElement("canvas");
  function drawDissolve(ctx, N, cx, feetY, t, k, sc) {
    sc = sc || 1;
    const D = N * sc;
    DIS.width = N; DIS.height = N;
    const g = DIS.getContext("2d");
    g.drawImage(phantom(N, 0, false, -1, false, k < 0.3 ? "#ff2d55" : null), 0, 0);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (hh(x * 131 + y * 7919) < k * 1.15 - (y / N) * 0.15) g.clearRect(x, y, 1, 1);
    const x0 = Math.round(cx - D / 2), y0 = Math.round(feetY - D);
    ctx.drawImage(DIS, x0, y0, D, D);
    const keep = X; X = ctx;
    for (let i = 0; i < 7; i++) {
      const ph = (k * 1.4 + i / 7) % 1;
      if (k > 0.95 && ph > 0.6) continue;
      const r = Math.max(1, Math.round((D / 10) * (1 + ph * 2)));
      oval(cx + Math.sin(i * 2.1 + ph * 4) * D * 0.3, y0 + D * 0.6 - ph * D * 0.9, r, r, "rgba(150,150,175," + (0.55 * (1 - ph) * Math.min(1, k * 4)).toFixed(2) + ")");
    }
    X = keep;
  }

  // ---------- door contents ----------
  function contentBig(kind, x, y, w, h, t) {
    // (x, y) top-left of a doorway w x h (about 36 x 54)
    const cx = x + w / 2, by = y + h;
    if (kind === "cash") {
      glow(cx, by - 12, 18, COL_RGB.cash, 0.45);
      const stacks = [[cx - 10, 5], [cx, 8], [cx + 10, 4]];
      for (const st of stacks) for (let i = 0; i < st[1]; i++) {
        const yy = by - 4 - i * 3;
        oval(st[0], yy, 5, 2, "#a06a0a"); oval(st[0], yy - 1, 5, 2, i === st[1] - 1 ? "#fff1a8" : "#ffd23f");
        R(st[0] - 1, yy - 1, 2, 1, "#3ff0ff");
      }
      if (Math.floor(t * 3) % 2) { R(cx + 6, by - 32, 1, 3, "#fff"); R(cx + 5, by - 31, 3, 1, "#fff"); }
    } else if (kind === "key") {
      const yy = y + h / 2 - 6 + Math.round(Math.sin(t * 3) * 2);
      glow(cx, yy + 6, 16, COL_RGB.key, 0.5);
      R(cx - 10, yy, 20, 13, "#1a9fb0"); R(cx - 9, yy + 1, 18, 11, "#3ff0ff");
      R(cx - 9, yy + 3, 18, 2, "#0d5f70"); R(cx - 7, yy + 6, 5, 4, "#ffd23f"); R(cx - 6, yy + 7, 3, 2, "#b07a10");
      R(cx + 1, yy + 7, 7, 1, "#0d5f70"); R(cx + 1, yy + 9, 5, 1, "#0d5f70");
      if (Math.floor(t * 4) % 2) R(cx + 7, yy + 1, 1, 1, "#ffffff");
    } else if (kind === "guard") {
      const g0 = by - 46, bob = Math.round(Math.sin(t * 2));
      glow(cx, g0 + 8, 12, COL_RGB.guard, 0.3);
      // helmet + glowing visor
      R(cx - 7, g0 + bob, 14, 11, "#3a4262"); R(cx - 6, g0 + bob - 1, 12, 1, "#56608a");
      R(cx - 7, g0 + 4 + bob, 14, 3, "#ff8a2a"); R(cx - 5, g0 + 5 + bob, 6, 1, "#ffe0a0");
      // shoulder pads, armour, belt
      R(cx - 13, g0 + 12, 26, 6, "#4a5478"); R(cx - 13, g0 + 12, 26, 1, "#6a76a8");
      R(cx - 10, g0 + 18, 20, 16, "#2c3350"); R(cx - 6, g0 + 20, 12, 8, "#3a4466"); R(cx - 1, g0 + 21, 2, 2, "#ff2d55");
      R(cx - 10, g0 + 33, 20, 2, "#1a1e30");
      R(cx - 14, g0 + 18, 4, 13, "#3a4262"); R(cx + 10, g0 + 18, 4, 13, "#3a4262");
      R(cx + 12, g0 + 26, 2, 14, "#1a1e30"); R(cx + 12, g0 + 26, 2, 3, Math.floor(t * 4) % 2 ? "#3ff0ff" : "#1a9fb0"); // stun baton
      R(cx - 8, g0 + 35, 6, 11, "#252b45"); R(cx + 2, g0 + 35, 6, 11, "#252b45");
    } else if (kind === "trap") {
      const on = Math.floor(t * 6) % 3 !== 0;
      const c = on ? "#ff2d55" : "#8a1030";
      R(x, y, w, h, on ? "rgba(255,30,70,0.12)" : "rgba(255,30,70,0.04)");
      for (let i = 0; i < 6; i++) R(x + 1, y + 6 + i * 8, w - 2, 1, c);
      line(x + 1, y + 2, x + w - 2, y + h - 3, c); line(x + w - 2, y + 2, x + 1, y + h - 3, c);
      for (let i = 0; i < 6; i++) { R(x, y + 5 + i * 8, 2, 3, "#ffd0d8"); R(x + w - 2, y + 5 + i * 8, 2, 3, "#ffd0d8"); }
    }
  }
  function contentMini(kind, x, y, t) {
    // 10 x 15 doorway
    if (kind === "cash") { glow(x + 5, y + 11, 6, COL_RGB.cash, 0.4); for (let i = 0; i < 3; i++) { R(x + 1, y + 12 - i * 2, 4, 2, i === 2 ? "#fff1a8" : "#ffd23f"); R(x + 5, y + 13 - i * 2, 4, 2, "#ffd23f"); } }
    else if (kind === "key") { glow(x + 5, y + 7, 6, COL_RGB.key, 0.5); R(x + 2, y + 5, 7, 5, "#3ff0ff"); R(x + 3, y + 7, 2, 2, "#ffd23f"); }
    else if (kind === "guard") { R(x + 3, y + 2, 5, 4, "#3a4262"); R(x + 3, y + 3, 5, 1, "#ff8a2a"); R(x + 1, y + 6, 9, 5, "#4a5478"); R(x + 3, y + 11, 2, 4, "#252b45"); R(x + 6, y + 11, 2, 4, "#252b45"); }
    else if (kind === "trap") { const c = Math.floor(t * 6) % 3 ? "#ff2d55" : "#7a1030"; for (let i = 0; i < 4; i++) R(x, y + 2 + i * 4, 10, 1, c); }
  }
  // Steel door. open 0..1 swings it on its left hinge. mark = colour of a scan mark (or null).
  function door(x, y, w, h, open, kind, t, mark, big) {
    R(x - 2, y - 2, w + 4, h + 2, "#454d88"); R(x - 2, y - 2, w + 4, 1, "#6a74b8");
    if (open > 0) {
      R(x, y, w, h, "#04050d");
      if (kind) (big ? contentBig : contentMini)(kind, x, y, w, h, t);
      const pw = Math.max(1, Math.round(w * (1 - open) + (open < 1 ? 0 : 2))), sk = Math.round(open * (big ? 6 : 2));
      poly([[x, y], [x + pw, y + sk], [x + pw, y + h - sk], [x, y + h]], "#2e3672");
      R(x + pw - 1, y + sk, 1, h - sk * 2, kind ? COL[kind] : "#5a6cff");
    } else {
      R(x, y, w, h, "#262c5e"); R(x, y, 1, h, "#39418a");
      R(x + Math.floor(w / 2), y, 1, h, "#171b40");
      const sy = y + Math.round(h * 0.42), neon = mark && Math.floor(t * 3) % 2 ? mark : "#5a6cff";
      R(x + 1, sy, w - 2, big ? 2 : 1, neon);
      if (big) { R(x + w - 7, sy + 6, 4, 6, "#14183a"); R(x + w - 6, sy + 7, 2, 1, mark ? "#ff2d55" : "#4dff9a"); }
      if (mark && kind) {
        if (big) { X.globalAlpha = 0.35; contentBig(kind, x, y, w, h, t); X.globalAlpha = 1; }
        const on = Math.floor(t * 3) % 2;
        if (on) { R(x - 3, y - 3, w + 6, 1, mark); R(x - 3, y + h, w + 6, 1, mark); R(x - 3, y - 3, 1, h + 4, mark); R(x + w + 2, y - 3, 1, h + 4, mark); }
      }
    }
  }

  // ---------- static layers ----------
  function drawSky() {
    const bands = ["#06071c", "#080a24", "#0a0c2c", "#0d0e33", "#110f3a", "#161041", "#1c1147", "#23124c", "#2b1350", "#341452", "#3d1654", "#461855"];
    const bh = Math.ceil(300 / bands.length);
    bands.forEach((c, i) => {
      R(0, i * bh, W, bh, c);
      if (i + 1 < bands.length) for (let x = (i % 2) * 2; x < W; x += 4) R(x, (i + 1) * bh - 1, 2, 1, bands[i + 1]);
    });
    R(0, 300, W, 60, "#461855");
  }
  let antennas = [], flickers = [];
  function drawBack() {
    const r = rng(42);
    let x = -20;
    antennas = []; flickers = [];
    while (x < W + 40) {
      const w = 26 + Math.floor(r() * 34), top = 120 + Math.floor(r() * 90);
      const c = r() < 0.5 ? "#110e2e" : "#140f35";
      R(x, top, w, STREET - top, c);
      R(x, top, 1, STREET - top, "#1e1a48");
      if (r() < 0.5) { R(x + w / 2 - 1, top - 14, 2, 14, c); antennas.push([x + w / 2 - 1, top - 15, r()]); }
      if (r() < 0.3) R(x + 3, top - 4, w - 6, 4, c);
      for (let wy = top + 5; wy < STREET - 4; wy += 6) for (let wx = x + 3; wx < x + w - 3; wx += 5) {
        const q = r();
        if (q < 0.18) R(wx, wy, 2, 3, q < 0.06 ? "#5a4a2a" : q < 0.1 ? "#2a4a6a" : "#241f50");
        else if (q > 0.985) flickers.push([wx, wy, r()]);
      }
      x += w + Math.floor(r() * 6);
    }
  }
  const SIGNS = [];
  function drawMid() {
    // left block (behind the billboard), right block (signs, cat ledge), plus the elevated track
    const B = "#191639", E = "#2a2560";
    R(0, 150, 214, STREET - 150, B); R(0, 150, 214, 2, E);
    for (let wy = 236; wy < STREET - 6; wy += 9) for (let wx = 196; wx < 210; wx += 6) R(wx, wy, 3, 4, "#2b2860");
    R(430, 80, 74, STREET - 80, "#1a1640"); R(430, 80, 74, 2, E); R(430, 80, 2, STREET - 80, E);
    for (let wy = 100; wy < 280; wy += 10) for (let wx = 436; wx < 466; wx += 7) R(wx, wy, 4, 5, (wx + wy) % 3 ? "#2b2860" : "#3b3050");
    R(440, 206, 34, 3, "#3a3470"); // the cat's ledge
    R(504, 120, 140, STREET - 120, "#16133a");
    // elevated train track
    R(0, 246, W, 3, "#2c2856"); R(0, 249, W, 1, "#0c0a22");
    for (let px = 8; px < W; px += 80) R(px, 249, 4, STREET - 249, "#1d1a44");
  }
  function drawTower() {
    // pillars, slabs, room walls, roof parapet
    R(TX, FT - 10, TW, STREET - FT + 10, "#1a1f44");
    R(TX, FT - 10, 8, STREET - FT + 10, "#2e3670"); R(TX + 1, FT - 10, 1, STREET - FT + 10, "#5a64a8");
    R(TX + TW - 8, FT - 10, 8, STREET - FT + 10, "#252c60"); R(TX + TW - 2, FT - 10, 1, STREET - FT + 10, "#3a4488");
    for (let f = 1; f <= NF; f++) {
      const y = floorTop(f);
      R(IX, y, IW, 22, f % 2 ? "#141a40" : "#161c46");
      for (let px = IX + 4; px < IX + IW; px += 14) R(px, y + 2, 1, 18, "#1c2354");
      R(IX, y + 18, IW, 4, "#0e1230"); R(IX, y + 18, IW, 1, "#262e66");
      R(TX, y + 22, TW, 3, "#2a3166"); R(TX, y + 22, TW, 1, "#4a54a0");
      // desk + plant + server rack to make each floor a real office
      R(IX + 150, y + 12, 22, 6, "#232a5a"); R(IX + 152, y + 9, 6, 3, "#1f6a8a");
      R(IX + 174, y + 6, 4, 12, "#10142e"); for (let k = 0; k < 4; k++) R(IX + 175, y + 7 + k * 3, 2, 1, k % 2 ? "#4dff9a" : "#2f6bff");
    }
    // ground-floor lobby slab
    R(TX - 4, STREET - 3, TW + 8, 3, "#3a4488");
    // roof
    R(TX - 6, FT - 12, TW + 12, 10, "#2a3166"); R(TX - 6, FT - 12, TW + 12, 1, "#6a74c0"); R(TX - 6, FT - 3, TW + 12, 1, "#141838");
    R(TC - 1, 30, 2, 18, "#3a4488");
    R(TC - 14, 46, 28, 14, "#2a3166");
  }
  function drawStreet() {
    R(0, STREET, W, 6, "#1c1838"); R(0, STREET, W, 1, "#3a3470");
    R(0, STREET + 6, W, H - STREET - 6, "#0a0a1c");
    for (let x = 0; x < W; x += 24) R(x, 341, 12, 1, "#2a2850");
  }

  // ---------- city actors ----------
  function create(canvas, opts) {
    opts = opts || {};
    const mode = opts.side === "crowd" ? "watch" : "play";
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const cc = opts.closeup || null;
    const CW = 204, CH = 152;
    let cctx = null;
    if (cc) { cc.width = CW; cc.height = CH; cctx = cc.getContext("2d"); cctx.imageSmoothingEnabled = false; }

    const skyL = layer(W, H, drawSky);
    const backL = layer(W + 40, H, drawBack);
    const midL = layer(W + 20, H, drawMid);
    const towerL = layer(W, H, drawTower);
    const streetL = layer(W, H, drawStreet);

    const r = rng(7);
    const stars = [];
    for (let i = 0; i < 90; i++) stars.push({ x: Math.floor(r() * W), y: Math.floor(r() * 150), p: r() * 6.28, c: r() < 0.3 ? "#ffe9a8" : r() < 0.5 ? "#9fc3ff" : "#ffffff" });
    const smog = [];
    for (let i = 0; i < 7; i++) smog.push({ x: r() * (W + 160), y: 60 + r() * 110, v: 1.5 + r() * 3, s: 0.8 + r() * 0.8 });
    const rain = [];
    for (let i = 0; i < 70; i++) rain.push({ x: r() * W, y: r() * H, v: 140 + r() * 80 });
    const cars = [];
    const CAR_COLS = ["#ff2d55", "#2f6bff", "#4dff9a", "#c04dff", "#e8e8f8"];
    for (let i = 0; i < 7; i++) {
      const dir = i % 2 ? -1 : 1;
      cars.push({ x: r() * (W + 80), dir: dir, v: 26 + r() * 40, y: dir > 0 ? 334 : 348, taxi: r() < 0.35, c: CAR_COLS[i % CAR_COLS.length], p: r() * 6 });
    }
    const skyCars = [];
    for (let i = 0; i < 4; i++) skyCars.push({ x: r() * W, dir: i % 2 ? -1 : 1, v: 18 + r() * 22, y: 100 + i * 24, c: CAR_COLS[(i + 2) % 5] });
    const peds = [];
    const UMB = ["#ff2d55", "#2f6bff", "#ffd23f", "#4dff9a", "#c04dff", "#3ff0ff"];
    for (let i = 0; i < 7; i++) peds.push({ x: 200 + r() * 420, dir: r() < 0.5 ? -1 : 1, v: 6 + r() * 6, u: UMB[i % UMB.length], p: r() * 6, look: -9 });

    let st = null, prev = null;
    let opened = {};            // floor -> {door, found} seen while watching
    let anim = null;            // { floor, door, found, t0 } the latest door opening
    let flashes = {};           // floor -> {c, t0} window flash
    let floaters = [];
    let lastEventKey = null;
    let doneT0 = null, doneFresh = false;
    let shownLoot = 0;
    let lastT = 0;
    const now = () => performance.now() / 1000;

    function update(s) {
      if (!s || !Array.isArray(s.doors)) return;
      const t = now();
      if (st && st.run_id !== s.run_id) { opened = {}; prev = null; st = null; anim = null; lastEventKey = null; flashes = {}; doneT0 = null; shownLoot = 0; }
      if (!st) shownLoot = s.done ? s.score : s.loot;
      const e = s.last_event;
      const key = e ? s.turn + ":" + e.found + ":" + e.floor : null;
      if (key !== lastEventKey) {
        const fresh = lastEventKey !== null || (st && st.turn !== s.turn);
        if (e && e.door && e.found !== "scan") {
          opened[e.floor] = { door: e.door, found: e.found };
          if (fresh) {
            anim = { floor: e.floor, door: e.door, found: e.found, t0: t };
            flashes[e.floor] = { c: COL_RGB[e.found], t0: t + 0.9 };
            const dl = st ? s.loot - st.loot : 0;
            const msg = e.found === "cash" ? (dl > 0 ? "+" + dl : "CASH!") : e.found === "key" ? "KEYCARD!" : e.found === "guard" ? (/key used/i.test(e.effect) ? "KEY USED" : "-1 HP") : "ALARM!";
            floaters.push({ floor: e.floor, door: e.door, msg: msg, c: COL[e.found], t0: t + 0.95 });
            if (e.found === "cash") {
              // a pedestrian looks up at the tower
              let best = null;
              for (const p of peds) if (p.x > 200 && p.x < 500 && (!best || Math.abs(p.x - TC) < Math.abs(best.x - TC))) best = p;
              if (best) best.look = t + 1;
            }
          } else anim = { floor: e.floor, door: e.door, found: e.found, t0: t - 10 };
        }
        lastEventKey = key || lastEventKey;
      }
      if (s.done && doneT0 === null) { doneT0 = t; doneFresh = !!st && !st.done; }
      if (!s.done) doneT0 = null;
      prev = st; st = s;
    }

    const alarmLevel = () => {
      if (!st) return 0;
      if (st.status === "busted") return 3;
      const a = st.alarm;
      return a >= 100 ? 3 : a >= 75 ? 2 : a >= 50 ? 1 : 0;
    };
    // Busted dissolve progress: -1 = not started yet (door reaction still playing), 0..1 = dissolving.
    function bustK(t) {
      if (!doneFresh) return 1;
      const start = doneT0 + (anim && Math.abs(anim.t0 - doneT0) < 0.5 ? 1.6 : 0);
      return t < start ? -1 : clamp((t - start) / 2, 0, 1);
    }
    const curFloor = () => (st ? clamp(st.floor, 1, NF) : 1);

    // Phantom position in the tower: walks to the door, reacts, then rides the stairs up.
    function towerPhantom(t) {
      if (!st) return null;
      let f = curFloor(), x = PH_HOME, act = "idle", k = 0;
      if (anim && t - anim.t0 < 2.2) {
        const a = t - anim.t0, dx = MINI_X[anim.door] - 8;
        if (a < 0.5) { f = anim.floor; x = PH_HOME + (dx - PH_HOME) * ease(a / 0.5); act = "walk"; }
        else if (a < 0.9) { f = anim.floor; x = dx; act = "reach"; }
        else if (a < 1.7) { f = anim.floor; x = dx; act = reactOf(anim.found); k = (a - 0.9) / 0.8; }
        else if (st.done) { f = anim.floor; x = dx; }
        else { const q = ease((a - 1.7) / 0.5); return { y: floorTop(anim.floor) + 22 + (floorTop(f) - floorTop(anim.floor)) * q, x: dx + (PH_HOME - dx) * q, act: "walk", k: 0 }; }
      }
      return { y: floorTop(f) + 22, x: x, act: act, k: k };
    }
    const reactOf = (found) => (found === "guard" ? "hit" : found === "trap" ? "laser" : found === "cash" ? "cash" : "key");

    // ---------- per-frame city ----------
    function drawStars(t) {
      for (const s of stars) { const tw = Math.sin(t * 1.3 + s.p); if (tw > -0.5) R(s.x, s.y, 1, 1, s.c); }
    }
    function drawMoon() {
      const mx = 470, my = 58;
      glow(mx, my, 34, "220,200,255", 0.16);
      oval(mx, my, 17, 17, "#e9e2ff"); oval(mx + 3, my - 2, 14, 14, "#f6f2ff");
      oval(mx - 6, my + 5, 3, 2, "#cfc6ea"); oval(mx + 5, my + 8, 2, 2, "#cfc6ea"); oval(mx - 2, my - 7, 3, 2, "#ddd6f2");
    }
    function drawSmog(t) {
      for (const c of smog) {
        const x = ((c.x + t * c.v) % (W + 160)) - 80, y = Math.round(c.y), s = c.s;
        oval(x, y, 34 * s, 5 * s, "rgba(90,50,120,0.22)");
        oval(x + 10 * s, y - 3, 20 * s, 5 * s, "rgba(120,70,150,0.18)");
      }
    }
    function drawBackLive(t, ox) {
      for (const a of antennas) if (Math.floor(t * 1.2 + a[2] * 4) % 3 === 0) { R(a[0] + ox, a[1], 2, 2, "#ff2d55"); glow(a[0] + ox + 1, a[1] + 1, 4, "255,45,85", 0.4); }
      for (let i = 0; i < flickers.length; i++) {
        const f = flickers[i];
        if (hh(i * 31 + Math.floor(t * 0.6 + f[2] * 9)) < 0.55) R(f[0] + ox, f[1], 2, 3, f[2] < 0.5 ? "#ffcf6a" : "#6ad0ff");
      }
    }
    function neon(str, x, y, c, k, t, seed, vertical) {
      const off = hh(seed * 97 + Math.floor(t * 9)) < 0.04 || (hh(seed + Math.floor(t * 0.5)) < 0.08 && Math.floor(t * 12) % 2);
      const col = off ? "#3a2a4a" : c;
      if (vertical) {
        for (let i = 0; i < str.length; i++) text(str[i], x, y + i * 9 * k, col, k);
      } else text(str, x, y, col, k);
      if (!off) {
        const w = vertical ? 5 * k : textW(str, k), h = vertical ? str.length * 9 * k : 7 * k;
        R(x - 2, y - 2, w + 4, h + 4, "rgba(" + rgbStr(c) + ",0.10)");
      }
      return !off;
    }
    const rgbStr = (hex) => rgbOf(hex).join(",");
    function drawSigns(t, mo) {
      neon("VOLT", 444 + mo, 88, "#ffe14d", 2, t, 3);
      neon("KAIJU", 488 + mo, 120, "#4dff9a", 1, t, 5, true);
      neon("BAR", 488 + mo, 172, "#4dff9a", 1, t, 6, true);
      neon("NOODLE 24", 18 + mo, 236, "#ff4fa8", 1, t, 7);
    }
    function drawBillboard(t, mo) {
      if (!st && mode === "watch") return;
      const x = 16 + mo, y = 164, w = 178, h = 62;
      const gl = hh(Math.floor(t * 4)) < 0.06 ? 2 : 0;
      R(x + gl, y, w, h, "rgba(40,200,255,0.10)");
      R(x + gl, y, w, 1, "rgba(120,240,255,0.7)"); R(x + gl, y + h - 1, w, 1, "rgba(120,240,255,0.7)");
      R(x + gl, y, 1, h, "rgba(120,240,255,0.5)"); R(x + gl + w - 1, y, 1, h, "rgba(120,240,255,0.5)");
      const day = st ? fmtDay(st.day) : "--";
      const loot = st ? (st.done ? st.score : Math.round(shownLoot)) : 0;
      text("VAULT DAY " + day, x + 6 + gl, y + 5, "#9ff6ff");
      text("· LOOT " + loot, x + 6 + gl, y + 15, "#ffe066");
      const c = st && st.crowd;
      if (c) {
        const max = Math.max(1, c.votes.left, c.votes.middle, c.votes.right);
        DOORS.forEach((d, i) => {
          const yy = y + 28 + i * 10;
          text(d[0], x + 6 + gl, yy, "#9ff6ff");
          R(x + 16 + gl, yy + 1, 120, 5, "rgba(120,240,255,0.15)");
          R(x + 16 + gl, yy + 1, Math.round((120 * c.votes[d]) / max), 5, "rgba(255,79,168,0.85)");
          text(String(c.votes[d]), x + 142 + gl, yy, "#ffffff");
        });
      } else {
        text("CROWD VOTES ON", x + 6 + gl, y + 30, "#9ff6ff"); text("BYTE RUNS", x + 6 + gl, y + 40, "#9ff6ff");
      }
      for (let yy = y + 1; yy < y + h; yy += 3) R(x + gl, yy, w, 1, "rgba(0,0,20,0.25)");
    }
    function drawTrain(t) {
      const per = 20, k = t % per, x = -260 + k * 130;
      if (x > W + 10) return;
      for (let i = 0; i < 4; i++) {
        const cx = x + i * 64;
        R(cx, 231, 60, 14, "#2a2f5e"); R(cx, 231, 60, 1, "#5a64a8"); R(cx, 243, 60, 2, "#14183a");
        for (let wx = cx + 4; wx < cx + 56; wx += 8) R(wx, 234, 5, 5, hh(wx * 3 + i) < 0.8 ? "#ffe9a8" : "#3a4070");
        R(cx, 240, 60, 1, "#ff2d55");
      }
      R(x + 252, 234, 3, 3, "#ffffff");
    }
    function drawCat(t, mo) {
      const x = 452 + mo, y = 206;
      R(x, y - 6, 6, 6, "#07060f"); R(x + 4, y - 9, 4, 4, "#07060f"); R(x + 4, y - 10, 1, 1, "#07060f"); R(x + 7, y - 10, 1, 1, "#07060f");
      const sw = Math.round(Math.sin(t * 1.6) * 2);
      R(x - 1, y - 1, 1, 4, "#07060f"); R(x - 2 + sw, y + 3, 2, 3, "#07060f");
      if (t % 5 > 0.15) { R(x + 5, y - 8, 1, 1, "#4dff9a"); R(x + 7, y - 8, 1, 1, "#4dff9a"); }
    }
    function drawRamen(t) {
      const x = 432, y = 296;
      R(x, y + 10, 56, 16, "#2a1830"); R(x, y + 10, 56, 1, "#5a3050");
      for (let i = 0; i < 7; i++) R(x - 2 + i * 8, y, 8, 6, i % 2 ? "#f4f0ff" : "#ff2d55");
      R(x - 2, y + 6, 60, 2, "#7a1030");
      R(x + 2, y + 8, 2, 4, "#3a2a40"); R(x + 52, y + 8, 2, 4, "#3a2a40");
      text("RAMEN", x + 14, y + 14, "#ffcf6a");
      R(x + 6, y + 22, 12, 4, "#3a3a4a");
      for (let i = 0; i < 4; i++) {
        const ph = (t * 0.45 + i / 4) % 1;
        const rr = 2 + Math.round(ph * 3);
        oval(x + 12 + Math.sin(ph * 7 + i) * 3, y + 20 - ph * 34, rr, rr, "rgba(220,220,240," + (0.4 * (1 - ph)).toFixed(2) + ")");
      }
      glow(x + 28, y + 14, 16, "255,200,120", 0.12);
    }
    function drawLamp(t) {
      const x = 212, y = 262;
      R(x, y, 2, STREET - y, "#2a2850"); R(x - 6, y, 8, 2, "#2a2850");
      const on = !(hh(Math.floor(t * 8)) < 0.12 || (t % 7 < 0.4 && Math.floor(t * 20) % 2));
      R(x - 7, y + 2, 4, 2, on ? "#fff0c0" : "#4a4458");
      if (on) poly([[x - 7, y + 4], [x - 3, y + 4], [x + 6, STREET], [x - 16, STREET]], "rgba(255,230,170,0.07)");
    }
    function drawReflections(t) {
      // wet road: neon and tower light shimmering in puddles
      const src = [[444, 46, "255,225,77"], [488, 6, "77,255,154"], [18, 54, "255,79,168"], [TX + 20, TW - 40, "90,140,255"], [432, 56, "255,45,85"]];
      const lvl = alarmLevel();
      if (lvl >= 2) src.push([TX - 60, 60, Math.floor(t * 4) % 2 ? "255,45,85" : "47,107,255"]);
      for (const s of src) for (let y = STREET + 8; y < H; y += 2) {
        const j = Math.round(Math.sin(y * 0.7 + t * 3) * 2), a = 0.05 + 0.05 * Math.sin(y * 1.3 + t * 2);
        R(s[0] + j, y, s[1], 1, "rgba(" + s[2] + "," + a.toFixed(3) + ")");
      }
    }
    function drawCar(x, y, dir, c, taxi, t, bob) {
      y += bob;
      R(x - 2, y + 7, 26, 1, "rgba(" + rgbStr(c === "#e8e8f8" ? "#3ff0ff" : c) + ",0.45)"); // hover glow
      R(x, y + 2, 22, 5, taxi ? "#ffc93a" : c); R(x, y + 6, 22, 1, "rgba(0,0,0,0.35)");
      R(x + 5, y, 12, 3, taxi ? "#c09020" : "#14183a"); R(x + 6, y + 1, 10, 1, "#9fd8ff");
      if (taxi) { R(x + 8, y - 2, 6, 2, "#ffffff"); }
      const fx = dir > 0 ? x + 21 : x, bx = dir > 0 ? x : x + 21;
      R(fx, y + 3, 1, 2, "#ffffff"); R(bx, y + 3, 1, 2, "#ff2d55");
      poly(dir > 0 ? [[x + 22, y + 3], [x + 46, y], [x + 46, y + 8]] : [[x, y + 3], [x - 24, y], [x - 24, y + 8]], "rgba(255,250,220,0.07)");
    }
    function drawSkyCars(dt) {
      for (const c of skyCars) {
        c.x += c.dir * c.v * dt;
        if (c.x > W + 30) c.x = -30; if (c.x < -30) c.x = W + 30;
        R(c.x, c.y, 8, 2, c.c); R(c.x + 2, c.y - 1, 4, 1, "#9fd8ff"); R(c.dir > 0 ? c.x + 8 : c.x - 1, c.y, 1, 1, "#ffffff");
      }
    }
    function drawTraffic(t, dt) {
      const lvl = alarmLevel(), slow = lvl >= 2 ? 0.3 : 1;
      for (const c of cars) {
        c.x += c.dir * c.v * slow * dt;
        if (c.x > W + 40) c.x = -60; if (c.x < -60) c.x = W + 40;
        drawCar(c.x, c.y, c.dir, c.c, c.taxi, t, Math.round(Math.sin(t * 2 + c.p)));
      }
    }
    function drawPeds(t, dt) {
      const lvl = alarmLevel(), run = lvl >= 2 ? 4 : 1;
      for (const p of peds) {
        const looking = t > p.look && t < p.look + 2.5;
        if (!looking) p.x += p.dir * p.v * run * dt;
        if (p.x > W + 10) p.x = -10; if (p.x < -10) p.x = W + 10;
        const x = Math.round(p.x), y = STREET + 4;
        const step = looking ? 0 : Math.floor(t * 6 * run + p.p) % 2;
        R(x - 1, y - 9, 3, 6, "#0b0a18"); R(x - 1, y - 3, 1, 3 - step, "#0b0a18"); R(x + 1, y - 3, 1, 2 + step, "#0b0a18");
        R(x - 1 + (looking ? 1 : 0), y - (looking ? 13 : 12), 3, 3, "#1a1830");
        if (!looking || run > 1) {
          oval(x, y - 15, 5, 2, p.u, y - 15); R(x - 5, y - 15, 11, 1, p.u); R(x, y - 14, 1, 5, "#3a3450");
        } else {
          R(x - 4, y - 17, 9, 1, p.u); text("!", x + 3, y - 26, "#ffffff");
        }
      }
    }
    function drawRain(t, dt) {
      X.fillStyle = "rgba(160,180,255,0.28)";
      for (const d of rain) {
        d.y += d.v * dt; d.x -= d.v * dt * 0.15;
        if (d.y > H) { d.y = -4; d.x = Math.random() * (W + 40); }
        X.fillRect(Math.round(d.x), Math.round(d.y), 1, 3);
      }
    }

    // ---------- the tower ----------
    function drawRooms(t) {
      const s = st, cur = curFloor(), done = s && s.done;
      for (let f = 1; f <= NF; f++) {
        const y = floorTop(f), isCur = s && f === cur && !done;
        for (const d of DOORS) {
          let open = 0, kind = null, mark = null;
          const op = opened[f];
          if (op && op.door === d) {
            kind = op.found;
            open = anim && anim.floor === f && anim.door === d ? clamp((t - anim.t0 - 0.5) / 0.4, 0, 1) : 1;
          }
          if (isCur && s.doors) {
            const dd = s.doors.find((q) => q.door === d);
            if (dd && dd.revealed && !open) { kind = dd.revealed; mark = COL[dd.revealed]; }
          }
          door(MINI_X[d], y + 5, 12, 17, open, kind, t, mark, false);
        }
        const lbl = String(f);
        text(lbl, TX - 4 - textW(lbl), y + 8, isCur ? "#3ff0ff" : "#5a64a8", 1, "#05061a");
      }
      for (let f = 1; f <= NF; f++) {
        const y = floorTop(f);
        const fl = flashes[f];
        if (fl && t > fl.t0 && t - fl.t0 < 1) R(IX, y, IW, 22, "rgba(" + fl.c + "," + (0.55 * (1 - (t - fl.t0))).toFixed(3) + ")");
        if (s && f === cur && !done) continue;
        const a = !s ? 0.5 : f > cur ? 0.6 : 0.35;
        R(IX, y, IW, 22, "rgba(4,5,20," + a + ")");
      }
      if (s && !done) {
        const y = floorTop(cur), p = 0.5 + 0.5 * Math.sin(t * 4);
        R(IX, y, IW, 22, "rgba(63,240,255," + (0.05 + p * 0.04).toFixed(3) + ")");
        const c = "rgba(63,240,255," + (0.6 + p * 0.4).toFixed(2) + ")";
        R(IX, y, IW, 1, c); R(IX, y + 21, IW, 1, c); R(IX, y, 1, 22, c); R(IX + IW - 1, y, 1, 22, c);
        glow(TX + TW + 2, y + 11, 6, "63,240,255", 0.3);
      }
    }
    function drawRoofSign(t) {
      const lvl = alarmLevel();
      const c = lvl >= 2 && Math.floor(t * 4) % 2 ? "#ff5a7a" : "#d8e0ff";
      textC("ARGENT TOWER", TC, FT - 10, c, 1);
      // the security eye
      const ec = lvl === 0 ? "#5aa0ff" : lvl === 1 ? "#ffd23f" : "#ff2d55";
      oval(TC, 53, 9, 5, "#3a4488"); oval(TC, 53, 7, 4, "#0a0c22");
      const look = Math.round(Math.sin(t * (lvl ? 2.2 : 0.7)) * 4);
      oval(TC + look, 53, 2, 2, ec); R(TC + look, 52, 1, 1, "#ffffff");
      glow(TC + look, 53, 8, rgbStr(ec), 0.4);
      // antenna light
      if (Math.floor(t * 1.5) % 2) { R(TC - 1, 28, 2, 2, "#ff2d55"); glow(TC, 29, 5, "255,45,85", 0.5); }
      if (lvl === 0) {
        // slow blue scan light from the eye
        const a = Math.sin(t * 0.5) * 1.0;
        const ax = TC + Math.sin(a) * 150, ay = 53 - Math.abs(Math.cos(a)) * 40 + 30;
        poly([[TC, 53], [ax - 18, ay], [ax + 18, ay]], "rgba(90,160,255,0.07)");
      }
      if (lvl >= 2) {
        const on = Math.floor(t * 5) % 2;
        R(TX - 4, FT - 16, 6, 4, on ? "#ff2d55" : "#2f6bff"); R(TX + TW - 2, FT - 16, 6, 4, on ? "#2f6bff" : "#ff2d55");
        glow(TX - 1, FT - 14, 10, on ? "255,45,85" : "47,107,255", 0.5); glow(TX + TW + 1, FT - 14, 10, on ? "47,107,255" : "255,45,85", 0.5);
      }
    }
    function drawSearchlights(t) {
      if (alarmLevel() < 1) return;
      const beams = [[TX + 6, FT - 12, 0.9], [TX + TW - 6, FT - 12, 1.3]];
      for (const b of beams) {
        const a = -Math.PI / 2 + Math.sin(t * b[2]) * 0.8, L = 340;
        const ex = b[0] + Math.cos(a) * L, ey = b[1] + Math.sin(a) * L;
        const nx = -Math.sin(a) * 26, ny = Math.cos(a) * 26;
        poly([[b[0], b[1]], [ex + nx, ey + ny], [ex - nx, ey - ny]], "rgba(255,250,210,0.08)");
        poly([[b[0], b[1]], [ex + nx * 0.4, ey + ny * 0.4], [ex - nx * 0.4, ey - ny * 0.4]], "rgba(255,250,210,0.06)");
      }
    }
    function sirensOnBuildings(t) {
      if (alarmLevel() < 2) return;
      const on = Math.floor(t * 4) % 2;
      const spots = [[30, 148], [120, 148], [446, 78], [492, 78], [560, 118]];
      spots.forEach((p, i) => {
        const red = (i + on) % 2 === 0;
        R(p[0], p[1], 5, 3, red ? "#ff2d55" : "#2f6bff");
        glow(p[0] + 2, p[1] + 1, 14, red ? "255,45,85" : "47,107,255", 0.45);
      });
    }
    function drone(x, y, t, i) {
      x = Math.round(x); y = Math.round(y);
      const red = (Math.floor(t * 6) + i) % 2 === 0;
      poly([[x - 3, y + 4], [x + 3, y + 4], [x + 18, y + 40], [x - 18, y + 40]], "rgba(255,255,230,0.05)");
      R(x - 5, y, 10, 4, "#1c2040"); R(x - 4, y + 1, 8, 1, "#3a4488");
      R(x - 8, y - 1, 4, 1, Math.floor(t * 20) % 2 ? "#8a90c0" : "#3a4070"); R(x + 4, y - 1, 4, 1, Math.floor(t * 20 + 1) % 2 ? "#8a90c0" : "#3a4070");
      R(x - 1, y - 2, 2, 2, red ? "#ff2d55" : "#2f6bff"); glow(x, y - 1, 6, red ? "255,45,85" : "47,107,255", 0.5);
      R(x - 1, y + 4, 2, 1, "#fff6c0");
    }
    function drones(t, front) {
      const lvl = alarmLevel(), n = [0, 1, 3, 8][lvl];
      for (let i = 0; i < n; i++) {
        const a = t * (lvl === 3 ? 1.1 : 0.55) + (i * 6.283) / n, behind = Math.sin(a) < 0;
        if (behind === front) continue;
        const rx = lvl === 3 ? 120 + (i % 3) * 14 : 135 + (i % 2) * 15;
        const y = (lvl === 1 ? 70 : 90 + (i % 4) * 40) + Math.sin(a) * 18 + Math.sin(t * 3 + i) * 2;
        drone(TC + Math.cos(a) * rx, y, t, i);
      }
    }

    // ---------- escape / cash-out / busted ----------
    // A hover-car swings by; the Phantom jumps on and it streaks away leaving a red/blue trail.
    function getaway(t) {
      const s = st;
      const k = doneFresh ? t - doneT0 : 99;
      const f = clamp(s.floor, 1, NF);
      const P0 = s.status === "escaped" ? { x: TC, y: FT - 12 } : { x: TX + TW + 6, y: floorTop(f) + 22 };
      const sp = 210, carY = P0.y - 2;
      const carX = -40 + sp * (k - 0.6);
      const kc = 0.6 + (P0.x - 11 + 40) / sp;
      if (k < kc - 0.4) drawPhantom(ctx, 16, P0.x, P0.y, t, "idle", 0);
      else if (k < kc) {
        const q = (k - (kc - 0.4)) / 0.4;
        drawPhantom(ctx, 16, P0.x, P0.y + (carY + 1 - P0.y) * q - Math.sin(q * Math.PI) * 18, t, "walk", 0);
      }
      if (carX > -40 && carX < W + 40) {
        for (let i = 1; i < 30; i++) {
          const tx = carX - i * 5;
          if (tx < -10) break;
          const a = (1 - i / 30).toFixed(2);
          R(tx, carY + 3, 5, 1, "rgba(255,45,85," + a + ")"); R(tx, carY + 5, 5, 1, "rgba(47,107,255," + a + ")");
        }
        drawCar(carX, carY, 1, "#c04dff", false, t, 0);
        if (k >= kc) drawPhantom(ctx, 16, carX + 11, carY + 1, t, "idle", 0);
      }
    }

    // ---------- the close-up room (inset on /watch, its own canvas on /play) ----------
    function insetFloor(t) {
      if (anim && (t - anim.t0 < 2.4 || (st && st.done && st.last_event && st.last_event.door))) return anim.floor;
      return curFloor();
    }
    const BIGX = (ox, i) => ox + 22 + i * 62;
    function drawCloseup(g, ox, oy, t) {
      const keep = X; X = g;
      const w = INSET.w, h = INSET.h;
      const s = st, f = insetFloor(t);
      const lvl = alarmLevel();
      panel(ox, oy, w, h, "#0d1030", lvl >= 2 && Math.floor(t * 4) % 2 ? "#ff2d55" : "#3ff0ff");
      // back wall
      R(ox + 2, oy + 12, w - 4, 70, "#151a44");
      for (let px = ox + 8; px < ox + w - 4; px += 16) R(px, oy + 12, 1, 70, "#1c2256");
      R(ox + 2, oy + 12, w - 4, 2, "#262e6a");
      // floor
      R(ox + 2, oy + 82, w - 4, h - 84, "#0b0e28"); R(ox + 2, oy + 82, w - 4, 1, "#3a4488");
      for (let px = ox + 6; px < ox + w; px += 20) R(px, oy + 86, 10, 1, "#141a44");
      const label = "FLOOR " + f + "/" + NF;
      text(label, ox + 6, oy + 3, "#3ff0ff");
      const op = opened[f];
      const animHere = anim && anim.floor === f;
      const a = animHere ? t - anim.t0 : 99;
      let status = "";
      const live = s && !s.done && f === curFloor() && !(animHere && a < 2.4);
      if (live) {
        const rv = s.doors.find((q) => q.revealed);
        status = rv ? "SCAN: " + rv.door + " = " + rv.revealed : "PICK A DOOR";
      } else if (op) status = op.door + ": " + op.found;
      text(status, ox + w - 6 - textW(status), oy + 3, live && status !== "PICK A DOOR" ? COL[s.doors.find((q) => q.revealed).revealed] : "#b8c0ff");
      DOORS.forEach((d, i) => {
        const dx = BIGX(ox, i), dy = oy + 24;
        let open = 0, kind = null, mark = null;
        if (op && op.door === d && !live) { kind = op.found; open = animHere ? clamp((a - 0.5) / 0.4, 0, 1) : 1; }
        if (live) {
          const dd = s.doors.find((q) => q.door === d);
          if (dd && dd.revealed) { kind = dd.revealed; mark = COL[dd.revealed]; }
        }
        door(dx, dy, 36, 58, open, kind, t, mark, true);
        text(String(i + 1), dx + 15, oy + 15, open ? COL[kind] : "#8a94d8");
        if (open && kind) R(dx, oy + 83, 36, 2, "rgba(" + COL_RGB[kind] + ",0.4)");
      });
      // the Phantom
      if (s) {
        const home = ox + w / 2;
        let x = home, act = "idle", k = 0;
        if (animHere && a < 2.4) {
          const tx = BIGX(ox, DOORS.indexOf(anim.door)) + 18;
          if (a < 0.5) { x = home + (tx - home) * ease(a / 0.5); act = "walk"; }
          else if (a < 0.9) { x = tx; act = "reach"; }
          else if (a < 1.9) { x = tx; act = reactOf(anim.found); k = (a - 0.9) / 1; }
          else { x = tx; }
        } else if (animHere && s.done) x = BIGX(ox, DOORS.indexOf(anim.door)) + 18;
        const feet = oy + h - 3, PN = 32;
        if (s.status === "busted") {
          const kk = bustK(t);
          if (kk < 0) drawPhantom(g, PN, x, feet, t, act, k, 2);
          else if (kk < 1) drawDissolve(g, PN, x, feet, t, kk, 2);
        } else if (s.done) {
          if (doneFresh && t - doneT0 < 1) drawPhantom(g, PN, x, feet, t, "walk", 0, 2);
          else { text(s.status === "escaped" ? "OUT THE ROOF!" : "OUT THE WINDOW!", ox + w / 2 - textW(s.status === "escaped" ? "OUT THE ROOF!" : "OUT THE WINDOW!") / 2, oy + 96, "#ffe066"); }
        } else drawPhantom(g, PN, x, feet, t, act, k, 2);
      } else textC("WAITING...", ox + w / 2, oy + 96, "#b8c0ff");
      // floaters
      floaters = floaters.filter((q) => t - q.t0 < 1.8);
      for (const q of floaters) {
        const kk = t - q.t0;
        if (kk < 0 || q.floor !== f) continue;
        const fx = BIGX(ox, DOORS.indexOf(q.door)) + 18;
        textC(q.msg, fx, oy + 40 - kk * 12, q.c, 1, "#000");
      }
      X = keep;
    }

    // ---------- HUD ----------
    function alarmMeter(x, y, w, h, t) {
      const s = st, segs = 20, sw = Math.floor(w / segs);
      const filled = Math.round((Math.min(s.alarm, s.alarm_limit) / s.alarm_limit) * segs);
      const busting = !s.done && s.continuing_busts_you, flash = busting && Math.floor(t * 4) % 2 === 0;
      for (let i = 0; i < segs; i++) {
        const v = i / (segs - 1);
        const c = v < 0.5 ? "#2f6bff" : v < 0.75 ? "#ffd23f" : "#ff2d55";
        R(x + i * sw, y, sw - 1, h, i < filled ? (flash ? "#ffffff" : c) : "#1e2048");
        if (i < filled) R(x + i * sw, y, sw - 1, 1, "rgba(255,255,255,0.35)");
      }
    }
    function lootTick(dt) {
      if (!st) return;
      const target = st.done ? st.score : st.loot;
      const d = target - shownLoot;
      shownLoot = Math.abs(d) < 1 ? target : shownLoot + d * Math.min(1, dt * 3) + Math.sign(d) * Math.min(Math.abs(d), dt * 40);
    }
    function sidePanel(t) {
      const s = st, x = PANEL.x, w = PANEL.w;
      // crowd votes
      const c = s && s.crowd;
      panel(x, 4, w, 82, "rgba(10,10,34,0.9)", "#ff4fa8");
      text("CROWD VOTE", x + 6, 9, "#ff4fa8", 1, "#000");
      if (c) {
        text("F" + c.floor, x + w - 6 - textW("F" + c.floor), 9, "#b8c0ff");
        const max = Math.max(1, c.votes.left, c.votes.middle, c.votes.right);
        DOORS.forEach((d, i) => {
          const yy = 21 + i * 21;
          text(d, x + 6, yy, "#ffffff");
          const cnt = c.votes[d] + " T" + c.trusted_votes[d];
          text(cnt, x + w - 6 - textW(cnt), yy, "#b8c0ff");
          const bw = w - 12;
          R(x + 6, yy + 9, bw, 4, "#1e2048"); R(x + 6, yy + 9, Math.round((bw * c.votes[d]) / max), 4, "#3ff0ff");
          R(x + 6, yy + 14, bw, 3, "#1e2048"); R(x + 6, yy + 14, Math.round((bw * c.trusted_votes[d]) / max), 3, "#ffd23f");
        });
      } else { text("VOTES OPEN", x + 6, 26, "#b8c0ff"); text("ON BYTE RUNS", x + 6, 36, "#b8c0ff"); }
      // QR
      let y = 90;
      if (opts.qr) {
        const q = opts.qr, n = q.length, m = n <= 33 ? 2 : 1, qs = n * m + 6;
        panel(x, y, w, qs + 6, "rgba(10,10,34,0.9)", "#3ff0ff");
        R(x + 3, y + 3, qs, qs, "#ffffff");
        X.fillStyle = "#06071c";
        for (let rr = 0; rr < n; rr++) for (let cl = 0; cl < n; cl++) if (q[rr][cl] === "1") X.fillRect(x + 6 + cl * m, y + 6 + rr * m, m, m);
        const tx = x + qs + 7;
        text("SCAN", tx, y + 8, "#3ff0ff"); text("TO", tx, y + 18, "#3ff0ff"); text("VOTE", tx, y + 28, "#3ff0ff");
        text("HELP", tx, y + 44, "#b8c0ff"); text("OR LIE", tx, y + 54, "#ff4fa8");
        y += qs + 10;
      }
      if (!s) return;
      // HUD
      const hh2 = 96;
      panel(x, y, w, hh2, "rgba(10,10,34,0.9)", "#5aa0ff");
      text("FLOOR " + Math.min(s.floor, s.max_floors) + "/" + s.max_floors, x + 6, y + 6, "#3ff0ff", 1, "#000");
      if (s.key) { R(x + w - 18, y + 6, 12, 8, "#3ff0ff"); R(x + w - 16, y + 9, 3, 3, "#ffd23f"); }
      for (let i = 0; i < s.max_hp; i++) sprite(HEART, x + 6 + i * 9, y + 18, i < s.hp ? "#ff2d55" : "#3a2440", i < s.hp ? "#ffb3c1" : null);
      const maxE = Math.max(SCENE_RULES.startEnergy, s.energy);
      for (let i = 0; i < maxE; i++) sprite(BOLT, x + w - 10 - i * 8, y + 17, i < s.energy ? "#ffe14d" : "#2a2850", null);
      chip(x + 6, y + 30); text(String(Math.round(shownLoot)), x + 16, y + 29, "#ffe066", 2, "#3a2a00");
      text("LOOT", x + w - 6 - textW("LOOT"), y + 34, "#a08a40");
      text("ALARM " + s.alarm + "/" + s.alarm_limit, x + 6, y + 50, s.alarm >= 75 ? "#ff5a7a" : s.alarm >= 50 ? "#ffe066" : "#9fc3ff", 1, "#000");
      alarmMeter(x + 6, y + 61, w - 12, 7, t);
      if (s.next_floor_alarm != null) text("NEXT FLOOR " + s.next_floor_alarm, x + 6, y + 73, "#6a74b8");
      if (s.done) text(s.status.replace("_", " "), x + 6, y + 84, s.status === "busted" ? "#ff2d55" : "#4dff9a");
      y += hh2 + 4;
      // warning
      if (s.warning && !s.done) {
        const hot = s.continuing_busts_you;
        const lines = wrap(s.warning, 20, Math.max(1, Math.floor((352 - y - 8) / 9)));
        const hgt = lines.length * 9 + 8;
        panel(x, y, w, hgt, hot ? "rgba(70,6,24,0.94)" : "rgba(52,40,6,0.92)", hot ? (Math.floor(t * 3) % 2 ? "#ff2d55" : "#8a1030") : "#ffd23f");
        lines.forEach((l, i) => text(l, x + 5, y + 5 + i * 9, hot ? "#ffd0d8" : "#ffe9a8"));
      }
    }
    function hudCompact(g, t) {
      // play page close-up header: hearts, bolts, loot, floor, alarm
      const keep = X; X = g;
      const s = st;
      R(0, 0, CW, 34, "#080a22"); R(0, 33, CW, 1, "#3ff0ff");
      if (s) {
        for (let i = 0; i < s.max_hp; i++) sprite(HEART, 4 + i * 9, 4, i < s.hp ? "#ff2d55" : "#3a2440", i < s.hp ? "#ffb3c1" : null);
        const maxE = Math.max(SCENE_RULES.startEnergy, s.energy);
        for (let i = 0; i < maxE; i++) sprite(BOLT, 4 + s.max_hp * 9 + 4 + i * 8, 3, i < s.energy ? "#ffe14d" : "#2a2850", null);
        const lt = String(Math.round(shownLoot));
        chip(CW - 10 - textW(lt), 3); text(lt, CW - 3 - textW(lt), 3, "#ffe066");
        if (s.key) { R(CW - 30 - textW(lt), 3, 12, 8, "#3ff0ff"); R(CW - 28 - textW(lt), 6, 3, 3, "#ffd23f"); }
        text("ALARM " + s.alarm, 4, 14, s.alarm >= 75 ? "#ff5a7a" : s.alarm >= 50 ? "#ffe066" : "#9fc3ff");
        alarmMeter(70, 14, 130, 7, t);
        if (s.next_floor_alarm != null) text("NEXT FLOOR ALARM " + s.next_floor_alarm, 4, 24, "#6a74b8");
      }
      X = keep;
    }
    function banner(t) {
      R(0, 0, mode === "watch" ? PANEL.x - 4 : W, 32, "rgba(6,6,24,0.78)");
      const bw = mode === "watch" ? PANEL.x - 4 : W;
      for (let x = 0; x < bw; x += 2) R(x, 32, 2, 1, x < bw / 2 ? "#ff2d55" : "#2f6bff");
      const day = st ? fmtDay(st.day) : "";
      const title = "PHANTOM VS ARGENT TOWER" + (day ? " · DAY " + day : "");
      const k = textW(title, 2) <= bw - 8 ? 2 : 1;
      textC(title, bw / 2, 3, "#ffffff", k, "#ff2d55");
      const line2 = wrap(statusLine(t), Math.floor((bw - 8) / 6), 1)[0] || "";
      textC(line2, bw / 2, 22, st && !st.done && st.continuing_busts_you ? (Math.floor(t * 3) % 2 ? "#ff5a7a" : "#ffffff") : "#9ff6ff");
    }
    function statusLine(t) {
      const s = st;
      if (!s) return opts.idle || "WAITING FOR THE PHANTOM...";
      const who = (s.player || "THE PHANTOM") + (opts.live ? "" : "");
      if (s.done) {
        if (s.status === "escaped") return who + " ESCAPED OVER THE ROOFTOPS · SCORE " + s.score;
        if (s.status === "cashed_out") return who + " SLIPPED OUT ON FLOOR " + s.floor + " · SCORE " + s.score;
        return "BUSTED ON FLOOR " + s.floor + " · " + (s.hp <= 0 ? "SECURITY TOOK THE PHANTOM DOWN" : "THE ALARM WOKE THE WHOLE TOWER") + " · LOOT LOST";
      }
      if (anim && t - anim.t0 < 3.5 && s.last_event) return "FLOOR " + s.last_event.floor + ": " + s.last_event.effect;
      if (s.last_event && s.last_event.found === "scan") return s.last_event.effect + " (" + s.energy + " SCANS LEFT)";
      const lvl = alarmLevel();
      const mood = lvl === 0 ? "THE TOWER IS CALM" : lvl === 1 ? "SEARCHLIGHTS ARE UP" : "SIRENS EVERYWHERE";
      const c = s.crowd;
      let crowd = "";
      if (c) {
        const tot = c.votes.left + c.votes.middle + c.votes.right;
        if (tot) { const best = DOORS.reduce((a, b) => (c.votes[b] > c.votes[a] ? b : a)); crowd = " · CROWD SAYS " + best; }
      }
      return who + " ON FLOOR " + s.floor + ", CHOOSING A DOOR · " + mood + crowd;
    }
    function fmtDay(d) {
      const s = String(d || "");
      if (s.length !== 8) return s;
      const M = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
      return Number(s.slice(6)) + " " + (M[Number(s.slice(4, 6)) - 1] || "");
    }
    // Big result card (+ positions the Solana receipt link over it).
    function resultCard(t) {
      const s = st;
      const link = opts.link;
      if (!s || !s.done) { if (link) link.style.display = "none"; return; }
      const delay = doneFresh ? (s.status === "busted" ? 2.4 : 4.2) : 0;
      if (t - doneT0 < delay) { if (link) link.style.display = "none"; return; }
      const T = { escaped: ["ESCAPED", "#4dff9a"], cashed_out: ["CASHED OUT", "#ffe066"], busted: ["BUSTED", "#ff2d55"] }[s.status] || [String(s.status).toUpperCase(), "#fff"];
      const cx = mode === "watch" ? 250 : W / 2, w = 252, h = 106, x = cx - w / 2, y = 112;
      panel(x, y, w, h, "rgba(8,8,28,0.95)", T[1]);
      R(x + 4, y + 4, w - 8, 1, "rgba(255,255,255,0.1)");
      textC(T[0], cx, y + 10, T[1], 3, "#000");
      textC("SCORE " + s.score, cx, y + 40, "#ffffff", 2, "#000");
      const fl = "FLOORS " + (s.result ? s.result.floors_cleared : "?") + "/" + s.max_floors + " · " + (s.player || "");
      textC(fl, cx, y + 62, "#b8c0ff");
      const tx = s.result && s.result.receipt_tx;
      if (tx) {
        const lbl = "RECEIPT ON SOLANA >";
        textC(lbl, cx, y + 80, "#3ff0ff"); R(cx - textW(lbl) / 2, y + 88, textW(lbl), 1, "#3ff0ff");
        if (link) {
          link.href = "https://explorer.solana.com/tx/" + encodeURIComponent(tx) + "?cluster=" + (opts.cluster || "devnet");
          const lw = textW(lbl) + 16;
          link.style.left = ((cx - lw / 2) / W) * 100 + "%"; link.style.top = ((y + 76) / H) * 100 + "%";
          link.style.width = (lw / W) * 100 + "%"; link.style.height = (16 / H) * 100 + "%";
          link.style.display = "block";
        }
      } else {
        textC(s.status === "busted" ? "THE TOWER KEEPS ITS GOLD" : t - doneT0 < 40 ? "WRITING RECEIPT TO SOLANA..." : "", cx, y + 82, "#6a74b8");
        if (link) link.style.display = "none";
      }
    }

    // ---------- frame loop (30 fps cap) ----------
    let lastDraw = 0;
    function frame(ms) {
      requestAnimationFrame(frame);
      if (ms - lastDraw < 32) return;
      lastDraw = ms;
      const t = now(), dt = Math.min(0.1, lastT ? t - lastT : 0.033);
      lastT = t;
      lootTick(dt);
      X = ctx;
      const lvl = alarmLevel();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const shake = lvl === 3 && doneT0 !== null && doneFresh && t - doneT0 < 2;
      if (shake) ctx.setTransform(1, 0, 0, 1, Math.round(Math.random() * 4 - 2), Math.round(Math.random() * 2 - 1));
      const sway = Math.sin(t * 0.07);
      const bo = -20 + Math.round(sway * 10), mo = -10 + Math.round(sway * 5) + 10;
      ctx.drawImage(skyL, 0, 0);
      drawStars(t);
      drawMoon();
      drawSearchlights(t);
      drawSmog(t);
      ctx.drawImage(backL, bo, 0);
      drawBackLive(t, bo);
      drawSkyCars(dt);
      ctx.drawImage(midL, mo - 10, 0);
      drawSigns(t, mo - 10);
      drawCat(t, mo - 10);
      sirensOnBuildings(t);
      drawBillboard(t, mo - 10);
      drawTrain(t);
      drones(t, false);
      ctx.drawImage(towerL, 0, 0);
      drawRooms(t);
      drawRoofSign(t);
      ctx.drawImage(streetL, 0, 0);
      drawReflections(t);
      drawLamp(t);
      drawRamen(t);
      drawTraffic(t, dt);
      drawPeds(t, dt);
      // the Phantom in the tower
      const s = st;
      if (s) {
        if (s.done && s.status !== "busted") {
          if (doneFresh) {
            const a = anim ? t - anim.t0 : 99;
            if (a < 1.7) { const p = towerPhantom(t); drawPhantom(ctx, 16, p.x, p.y, t, p.act, p.k); }
            else getaway(t);
          }
        } else if (s.status === "busted") {
          const p = towerPhantom(t);
          const k = bustK(t);
          if (k < 0) drawPhantom(ctx, 16, p.x, p.y, t, p.act, p.k);
          else if (k < 1) drawDissolve(ctx, 16, p.x, p.y, t, k);
        } else { const p = towerPhantom(t); drawPhantom(ctx, 16, p.x, p.y, t, p.act, p.k); }
      }
      drones(t, true);
      drawRain(t, dt);
      if (lvl === 3) {
        const on = Math.floor(t * 5) % 2;
        R(0, 0, W, H, on ? "rgba(255,30,60,0.16)" : "rgba(40,80,255,0.13)");
      } else if (lvl === 2) R(0, 0, W, H, "rgba(255,30,60," + (0.04 + 0.03 * Math.sin(t * 6)).toFixed(3) + ")");
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      banner(t);
      if (mode === "watch") { drawCloseup(ctx, INSET.x, INSET.y, t); sidePanel(t); }
      if (s && s.status === "busted" && lvl === 3 && (!doneFresh || t - doneT0 < 2.4) && Math.floor(t * 4) % 2) textC("BUSTED", mode === "watch" ? 250 : W / 2, 150, "#ff2d55", 4, "#000");
      resultCard(t);
      if (cctx) {
        cctx.setTransform(1, 0, 0, 1, 0, 0);
        X = cctx;
        R(0, 0, CW, CH, "#05061a");
        hudCompact(cctx, t);
        drawCloseup(cctx, 0, 34, t);
        X = ctx;
      }
    }
    requestAnimationFrame(frame);

    // Click a door in the close-up room (play page).
    if (opts.onDoor && cc) {
      cc.addEventListener("click", (ev) => {
        if (!st || st.done) return;
        const b = cc.getBoundingClientRect();
        const px = ((ev.clientX - b.left) / b.width) * CW, py = ((ev.clientY - b.top) / b.height) * CH;
        DOORS.forEach((d, i) => { const dx = BIGX(0, i); if (px >= dx - 6 && px <= dx + 42 && py >= 34 + 14 && py <= 34 + 112) opts.onDoor(d); });
      });
    }
    return { update: update };
  }
  return { create: create, W: W, H: H };
})();
`;
