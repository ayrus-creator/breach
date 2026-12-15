// BREACH pixel-art scene: "THIEF vs ARGENT TOWER". A neon cyberpunk night city, a 10-floor corporate bank tower
// cut open like a dollhouse, the Thief (a cartoon burglar with a growing "$" sack), police drones and the HUD.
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

  // ---------- THE THIEF: our own pixel-art cartoon burglar ----------
  // Striped prison shirt, domino mask, black beanie, stubble, cheeky grin and a brown "$" money sack that grows with
  // the loot (0 empty, 1 small, 2 medium, 3 bulging with gold chips). Two sizes: a 64x64 close-up and a 16px-tall mini
  // for the tower rooms. Each pose is drawn once with integer rects, outlined, rim-lit purple (left) / cyan (right), cached.
  const TH = {
    out: "#140c1e", skin: "#f0bf96", skinD: "#c88a66", stub: "#b48a72", wht: "#eceff8", blk: "#1b1c2a",
    pant: "#2a2f48", pantD: "#1a1d30", shoe: "#0c0c12", shoeH: "#3a3a52", hat: "#15151e", hatH: "#2e2e40",
    hair: "#24160e", mask: "#07070b", eye: "#ffffff", sack: "#8e5c2e", sackD: "#5c3a1a", sackH: "#b98048",
    rope: "#e0b870", print: "#f6e4b4", gold: "#ffd23f", goldL: "#fff1a8", goldD: "#b07a10", card: "#3ff0ff",
    cardD: "#1a9fb0", cuff: "#cfd6e6", mouth: "#5a1020",
  };
  const RIM_L = [180, 77, 255], RIM_R = [63, 240, 255];
  const DOLLAR5 = ["..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."];
  const DOLLAR3 = [".#.", "###", "#..", "###", "..#", "###", ".#."];
  function glyph(rows, x, y, c) { rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === "#") R(x + i, y + j, 1, 1, c); }); }
  // Loot -> sack size.
  const sackLevel = (loot) => (loot <= 0 ? 0 : loot < 400 ? 1 : loot < 1500 ? 2 : 3);

  // What each action looks like (discrete frames, so every pose can be cached).
  function thiefPose(act, t, k, sack) {
    const p = { legs: "stand", f: 0, arm: "down", face: "grin", hat: "on", sack: sack, sdy: 0, bx: 0, by: 0, hx: 0, look: 0, floor: 0, card: 0 };
    if (act === "idle") { p.sdy = Math.sin(t * 3.2) > 0.2 ? -1 : 0; if (t % 4.2 < 0.14) p.face = "blink"; }
    else if (act === "walk") { p.legs = "tip"; p.f = Math.floor(t * 8) % 4; p.by = p.f % 2 ? -1 : 0; p.arm = "sneak"; p.sdy = p.f % 2; p.look = p.f < 2 ? -1 : 1; }
    else if (act === "run") { p.legs = "run"; p.f = Math.floor(t * 10) % 2; p.by = -1; p.arm = p.f ? "swingF" : "swingB"; p.sdy = p.f ? -1 : 1; p.look = 1; }
    else if (act === "jump") { p.legs = "jump"; p.arm = "up"; p.sdy = -1; }
    else if (act === "ride") { p.arm = Math.floor(t * 4) % 2 ? "up" : "wave"; p.sdy = Math.sin(t * 6) > 0 ? -1 : 0; }
    else if (act === "reach") { p.legs = "tip"; p.arm = "peek"; p.hx = 1; p.look = 1; p.face = "peek"; }
    else if (act === "cash") { const s = Math.floor(k * 6) % 2; p.arm = s ? "stuff2" : "stuff1"; p.face = "smug"; p.sdy = s; }
    else if (act === "key") { p.arm = "up"; p.card = 1; p.face = "smug"; }
    else if (act === "hit") { p.arm = "guard"; p.face = "wince"; p.bx = k < 0.3 ? -2 : -1; p.by = 1; }
    else if (act === "laser") { const on = Math.floor(k * 14) % 2; p.arm = "stiff"; p.face = "shock"; p.hat = "pop"; p.by = on ? -1 : 0; p.legs = on ? "zap" : "stand"; }
    else if (act === "handsup") { p.arm = "handsup"; p.face = "shock"; p.floor = 1; }
    else if (act === "cuffed") { p.arm = "cuffed"; p.face = "sad"; p.floor = 1; p.by = 1; }
    return p;
  }

  // Dark outline around the silhouette; its left edges glow purple and its right edges cyan (plus a softer inner rim).
  function rimLight(c, a) {
    const g = c.getContext("2d"), w = c.width, h = c.height;
    const im = g.getImageData(0, 0, w, h), d = im.data;
    const on = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) on[i] = d[i * 4 + 3] > 0 ? 1 : 0;
    const S = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : on[y * w + x]);
    const o = rgbOf(TH.out);
    const mix = (i, base, rim, k) => { for (let j = 0; j < 3; j++) d[i + j] = Math.round(base[j] * (1 - k) + rim[j] * k); d[i + 3] = 255; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!S(x, y)) {
        if (S(x + 1, y)) mix(i, o, RIM_L, a);
        else if (S(x - 1, y)) mix(i, o, RIM_R, a);
        else if (S(x, y + 1) || S(x, y - 1)) mix(i, o, x < w / 2 ? RIM_L : RIM_R, a * 0.45);
      } else {
        const px = [d[i], d[i + 1], d[i + 2]];
        if (!S(x - 1, y)) mix(i, px, RIM_L, a * 0.4);
        else if (!S(x + 1, y)) mix(i, px, RIM_R, a * 0.4);
      }
    }
    g.putImageData(im, 0, 0);
  }

  // Close-up Thief: 64x64, body centred on x 31.5, feet on the bottom row.
  function thiefBig(p) {
    const c = document.createElement("canvas"); c.width = 64; c.height = 64;
    const keep = X; X = c.getContext("2d");
    const bx = p.bx, by = p.by;
    const stripe = (y) => (((y - by - 28) >> 1) & 1 ? TH.blk : TH.wht);
    function limb(x0, y0, x1, y1) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let i = 0; i <= n; i++) {
        const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n);
        for (let yy = y - 1; yy <= y + 1; yy++) R(x - 1, yy, 3, 1, stripe(yy));
      }
    }
    function arm(sx, sy, ex, ey, hx, hy) {
      limb(sx + bx, sy + by, ex + bx, ey + by); limb(ex + bx, ey + by, hx + bx, hy + by);
      R(hx + bx - 1, hy + by - 1, 3, 3, TH.skin); R(hx + bx - 1, hy + by + 1, 3, 1, TH.skinD);
    }
    function sackBody(cx, cy, lvl) {
      const rx = [3, 5, 7, 9][lvl], ry = [5, 6, 8, 10][lvl];
      oval(cx, cy, rx + 1, ry + 1, TH.out);
      oval(cx, cy, rx, ry, TH.sackD);
      oval(cx - 1, cy - 1, rx - 1, ry - 1, TH.sack);
      oval(cx - Math.ceil(rx / 2), cy - Math.ceil(ry / 2), Math.max(1, rx >> 2), Math.max(1, ry >> 2), TH.sackH);
      if (lvl === 0) glyph(DOLLAR3, cx - 2, cy - 3, TH.print); else glyph(DOLLAR5, cx - 3, cy - 3, TH.print);
      return ry;
    }
    function sackTop(nx, ny, lvl) {
      if (lvl === 3) { // gold chips peeking out
        R(nx - 4, ny - 4, 4, 3, TH.goldD); R(nx - 4, ny - 4, 4, 2, TH.gold); R(nx - 3, ny - 4, 2, 1, TH.goldL);
        R(nx + 1, ny - 5, 4, 3, TH.goldD); R(nx + 1, ny - 5, 4, 2, TH.gold); R(nx + 2, ny - 5, 1, 1, "#ffffff");
      }
      R(nx - 2, ny - 3, 5, 3, TH.sackD); R(nx - 1, ny - 3, 3, 2, TH.sack); // the gathered cloth above the knot
      R(nx - 2, ny, 5, 1, TH.rope);
    }
    // sack carried over the shoulder, behind the body
    const NX = 42 + bx, NY = 26 + by;
    if (!p.floor) { const ry = [5, 6, 8, 10][p.sack]; sackBody(NX + [3, 5, 7, 9][p.sack] - 1, NY + ry + 2 + p.sdy, p.sack); sackTop(NX, NY + p.sdy, p.sack); }
    // legs: per leg x shift, lift (foot raised) and tiptoe
    let L = [0, 0, 0], Rr = [0, 0, 0];
    if (p.legs === "tip") { L = p.f === 1 ? [-1, 4, 1] : [0, 0, 1]; Rr = p.f === 3 ? [1, 4, 1] : [0, 0, 1]; }
    else if (p.legs === "run") { L = p.f ? [-3, 0, 0] : [-1, 6, 1]; Rr = p.f ? [1, 6, 1] : [3, 0, 0]; }
    else if (p.legs === "jump") { L = [-2, 6, 1]; Rr = [2, 6, 1]; }
    else if (p.legs === "zap") { L = [-2, 0, 0]; Rr = [2, 0, 0]; }
    const hip = 47 + by;
    function leg(x, s, left) {
      const lx = x + s[0], top = 60 - s[1];
      R(lx, hip, 7, top - hip, TH.pant); R(left ? lx : lx + 6, hip, 1, top - hip, TH.pantD);
      if (s[2]) { R(lx, top, 7, 3, TH.shoe); R(left ? lx : lx + 2, top + 3, 5, 1, TH.shoe); R(lx + 1, top, 3, 1, TH.shoeH); }
      else { R(left ? lx - 2 : lx, top, 9, 4, TH.shoe); R(left ? lx - 1 : lx + 5, top, 3, 1, TH.shoeH); }
    }
    leg(24, L, true); leg(33, Rr, false);
    R(24 + bx, hip, 16, 4, TH.pant); R(31 + bx, hip + 1, 2, 3, TH.pantD);
    // striped shirt, collar, belt
    const T0 = 28 + by;
    for (let y = T0; y <= 44 + by; y++) {
      const a = y === T0 ? 25 : y === T0 + 1 ? 23 : 22, b = y === T0 ? 38 : y === T0 + 1 ? 40 : 41;
      R(a + bx, y, b - a + 1, 1, stripe(y));
    }
    R(39 + bx, T0 + 2, 3, 15, "rgba(0,0,20,0.22)");
    R(29 + bx, T0, 6, 1, TH.skin); R(30 + bx, T0 + 1, 4, 1, TH.skin); R(31 + bx, T0 + 2, 2, 1, TH.skin);
    R(22 + bx, 45 + by, 20, 2, TH.shoe); R(30 + bx, 45 + by, 4, 2, TH.gold); R(31 + bx, 45 + by, 2, 1, TH.goldD);
    // head
    const HX = bx + p.hx, HY = by + (p.face === "sad" ? 1 : 0);
    const H = (x, y, w, h, col) => R(x + HX, y + HY, w, h, col);
    H(29, 25, 6, 4, TH.skin); H(29, 27, 6, 1, TH.skinD);
    H(26, 10, 12, 1, TH.skin); H(25, 11, 14, 13, TH.skin); H(26, 24, 12, 1, TH.skin); H(28, 25, 8, 1, TH.skin);
    H(37, 14, 2, 10, TH.skinD); H(24, 16, 1, 4, TH.skin); H(39, 16, 1, 4, TH.skinD);
    for (let y = 20; y <= 25; y++) for (let x = 25; x <= 38; x++) {
      const inF = y <= 23 ? true : y === 24 ? x >= 26 && x <= 37 : x >= 28 && x <= 35;
      if (inF && (x + y) % 2 === 0) H(x, y, 1, 1, TH.stub);
    }
    H(31, 19, 2, 2, TH.skinD); H(31, 19, 1, 1, "#f8d4b0");
    // mouth
    const mouth = {
      grin: [[28, 21, 1, 1, TH.out], [36, 20, 1, 1, TH.out], [35, 21, 1, 1, TH.out], [29, 22, 1, 1, TH.out], [30, 22, 5, 1, "#ffffff"], [35, 22, 1, 1, TH.out], [30, 23, 5, 1, TH.out]],
      peek: [[31, 22, 4, 1, TH.out], [35, 21, 1, 1, TH.out]],
      wince: [[28, 21, 8, 1, TH.out], [28, 22, 8, 1, "#ffffff"], [30, 22, 1, 1, TH.out], [33, 22, 1, 1, TH.out], [28, 23, 8, 1, TH.out]],
      shock: [[31, 21, 2, 1, TH.out], [30, 22, 1, 2, TH.out], [31, 22, 2, 2, TH.mouth], [33, 22, 1, 2, TH.out], [31, 24, 2, 1, TH.out]],
      sad: [[30, 22, 4, 1, TH.out], [29, 23, 1, 1, TH.out], [34, 23, 1, 1, TH.out]],
    }[p.face === "smug" || p.face === "blink" ? "grin" : p.face];
    for (const m of mouth) H(m[0], m[1], m[2], m[3], m[4]);
    // domino mask with eye holes + the knot tails
    H(25, 15, 14, 1, TH.mask); H(24, 16, 16, 2, TH.mask); H(25, 18, 6, 1, TH.mask); H(33, 18, 6, 1, TH.mask);
    H(21, 15, 3, 1, TH.mask); H(20, 17, 4, 1, TH.mask);
    for (const ex of [27, 34]) {
      const px = ex + 1 + p.look;
      if (p.face === "blink") { H(ex, 17, 3, 1, TH.skinD); }
      else if (p.face === "wince") { H(ex, 16, 3, 2, TH.skin); H(ex, 17, 3, 1, TH.out); H(ex === 27 ? 29 : 34, 16, 1, 1, TH.out); }
      else if (p.face === "shock") { H(ex, 15, 3, 3, TH.eye); H(ex + 1, 16, 1, 1, TH.out); }
      else if (p.face === "smug") { H(ex, 17, 3, 1, TH.eye); H(px, 17, 1, 1, TH.out); }
      else if (p.face === "sad") { H(ex, 16, 3, 2, TH.eye); H(ex + 1, 17, 1, 1, TH.out); }
      else { H(ex, 16, 3, 2, TH.eye); H(px, 16, 1, 2, TH.out); }
    }
    // beanie (popped up by the laser, hair standing on end)
    const hy = p.hat === "pop" ? -4 : 0;
    if (p.hat === "pop") {
      H(25, 12, 14, 2, TH.hair);
      for (let x = 25; x <= 38; x += 2) H(x, 6 + ((x >> 1) % 2), 1, 7, TH.hair);
    } else { H(25, 14, 1, 2, TH.hair); H(38, 14, 1, 2, TH.hair); }
    H(28, 4 + hy, 8, 1, TH.hat); H(26, 5 + hy, 12, 1, TH.hat); H(25, 6 + hy, 14, 4, TH.hat);
    H(28, 5 + hy, 3, 1, TH.hatH); H(26, 6 + hy, 2, 2, TH.hatH);
    H(24, 10 + hy, 16, 4, TH.hat);
    for (let x = 25; x <= 39; x += 2) H(x, 10 + hy, 1, 4, TH.hatH);
    // arms: [elbow x, y, hand x, y] from the shoulders at (23, 30) and (40, 30)
    const FREE = {
      down: [20, 37, 21, 44], sneak: [19, 35, 24, 33], up: [20, 22, 21, 12], wave: [17, 24, 14, 16],
      stuff1: [17, 33, 15, 27], stuff2: [27, 31, 38, 25], peek: [19, 27, 26, 14], guard: [20, 27, 28, 20],
      stiff: [17, 29, 11, 27], swingF: [19, 36, 16, 31], swingB: [22, 38, 24, 44],
    };
    if (p.arm === "handsup") { arm(23, 30, 19, 22, 20, 12); arm(40, 30, 44, 22, 43, 12); }
    else if (p.arm === "cuffed") {
      arm(23, 30, 22, 38, 30, 43); arm(40, 30, 41, 38, 33, 43);
      R(28 + bx, 42 + by, 7, 2, TH.cuff); R(31 + bx, 42 + by, 1, 2, TH.out); R(29 + bx, 42 + by, 1, 1, "#ffffff");
    } else {
      arm(40, 30, 45, 36, NX - 1, NY + 1 + p.sdy);
      const a = FREE[p.arm];
      arm(23, 30, a[0], a[1], a[2], a[3]);
      const hx = a[2] + bx, hy2 = a[3] + by;
      if (p.arm === "stuff1") { R(hx - 2, hy2 - 4, 4, 3, TH.goldD); R(hx - 2, hy2 - 4, 4, 2, TH.gold); R(hx - 1, hy2 - 4, 1, 1, TH.goldL); }
      if (p.card) { R(hx - 4, hy2 - 8, 9, 6, TH.cardD); R(hx - 3, hy2 - 7, 7, 4, TH.card); R(hx - 2, hy2 - 6, 2, 2, TH.gold); R(hx + 1, hy2 - 5, 3, 1, TH.cardD); }
    }
    // dropped on the floor when busted
    if (p.floor) {
      const ry = [5, 6, 8, 10][p.sack], cx = 52, cy = 63 - ry;
      sackBody(cx, cy, p.sack); sackTop(cx - 2, cy - ry, p.sack);
    }
    rimLight(c, 0.6);
    X = keep;
    return c;
  }

  // Mini Thief for the tower rooms: 16 px tall body in a 26x20 canvas (4 px headroom), body centred on x 12.5.
  function thiefMini(p) {
    const c = document.createElement("canvas"); c.width = 26; c.height = 20;
    const keep = X; X = c.getContext("2d");
    const bx = p.bx > 0 ? 1 : p.bx < 0 ? -1 : 0, by = p.by;
    const U = (x, y, w, h, col) => R(x + bx, y + by, w, h, col);
    const st = (y) => ((y & 1) ? TH.blk : TH.wht);
    function sack(cx, cy, lvl) {
      if (lvl === 0) { R(cx - 1, cy - 2, 2, 4, TH.sackD); R(cx - 1, cy - 2, 1, 3, TH.sack); return; }
      const rx = [0, 2, 3, 4][lvl], ry = [0, 3, 4, 5][lvl];
      oval(cx, cy, rx, ry, TH.sackD); oval(cx - 1, cy - 1, Math.max(1, rx - 1), ry - 1, TH.sack);
      if (lvl === 3) glyph(DOLLAR3, cx - 1, cy - 3, TH.print); else R(cx, cy - 1, 1, 2, TH.print);
    }
    if (!p.floor) {
      const lvl = p.sack, sx = [18, 19, 20, 21][lvl], sy = [9, 9, 10, 10][lvl];
      sack(sx + bx, sy + by + p.sdy, lvl);
      U(18, 5 + p.sdy, 1, 2, TH.sackD);
      if (lvl === 3) { U(17, 4 + p.sdy, 2, 1, TH.gold); U(19, 3 + p.sdy, 2, 1, TH.gold); }
    }
    // legs + shoes
    let L = [0, 0], Rr = [0, 0];
    if (p.legs === "tip") { L = [0, p.f === 1 ? 1 : 0]; Rr = [0, p.f === 3 ? 1 : 0]; }
    else if (p.legs === "run") { L = p.f ? [-1, 0] : [0, 2]; Rr = p.f ? [0, 2] : [1, 0]; }
    else if (p.legs === "jump") { L = [-1, 2]; Rr = [1, 2]; }
    else if (p.legs === "zap") { L = [-1, 0]; Rr = [1, 0]; }
    const tip = p.legs === "tip";
    R(9 + L[0], 14 + by, 3, 4 - L[1] - by, TH.pant); R(14 + Rr[0], 14 + by, 3, 4 - Rr[1] - by, TH.pant);
    R(8 + L[0] + (tip ? 1 : 0), 18 - L[1], tip ? 3 : 4, 2, TH.shoe); R(14 + Rr[0], 18 - Rr[1], tip ? 3 : 4, 2, TH.shoe);
    U(9, 14, 8, 1, TH.pant);
    // shirt + belt
    U(10, 8, 6, 1, st(8)); for (let y = 9; y <= 12; y++) U(9, y, 8, 1, st(y));
    U(9, 13, 8, 1, TH.shoe); U(12, 13, 2, 1, TH.gold);
    // head: beanie, mask, grin
    const hy = p.hat === "pop" ? -2 : 0;
    if (p.hat === "pop") { U(10, 5, 6, 1, TH.hair); U(10, 4, 1, 1, TH.hair); U(12, 4, 1, 1, TH.hair); U(14, 4, 1, 1, TH.hair); U(11, 3, 1, 1, TH.hair); U(13, 3, 1, 1, TH.hair); U(15, 3, 1, 1, TH.hair); }
    U(10, 4 + hy, 6, 1, TH.hat); U(9, 5 + hy, 8, 1, TH.hatH);
    U(10, 6, 6, 2, TH.skin); U(15, 6, 1, 2, TH.skinD);
    U(9, 6, 8, 1, TH.mask);
    const eye = p.face === "blink" || p.face === "wince" ? TH.mask : TH.eye;
    U(11, 6, 1, 1, eye); U(14, 6, 1, 1, eye);
    U(10, 7, 1, 1, TH.stub); U(15, 7, 1, 1, TH.stub);
    if (p.face === "shock") U(12, 7, 2, 1, TH.mouth); else if (p.face === "sad") U(12, 7, 2, 1, TH.skinD);
    else { U(12, 7, 2, 1, "#ffffff"); U(14, 7, 1, 1, TH.out); }
    // arms
    const A = (pts) => { pts.forEach((q, i) => U(q[0], q[1], 1, 1, i === pts.length - 1 ? TH.skin : st(q[1]))); };
    const FREE = {
      down: [[8, 9], [8, 10], [8, 11], [8, 12]], sneak: [[8, 9], [8, 10], [9, 11]], up: [[8, 8], [8, 7], [8, 6], [8, 5]],
      wave: [[8, 8], [7, 7], [7, 6], [6, 5]], stuff1: [[8, 9], [7, 8], [6, 7]], stuff2: [[10, 9], [12, 8], [14, 8], [16, 7]],
      peek: [[8, 8], [9, 7], [10, 5]], guard: [[8, 9], [9, 8], [10, 7]], stiff: [[8, 9], [7, 9], [6, 9], [5, 9]],
      swingF: [[8, 9], [8, 10], [7, 11]], swingB: [[8, 9], [9, 10], [9, 12]],
    };
    if (p.arm === "handsup") { A([[8, 8], [8, 7], [8, 6], [8, 5]]); A([[17, 8], [17, 7], [17, 6], [17, 5]]); }
    else if (p.arm === "cuffed") { A([[8, 9], [9, 10], [11, 12]]); A([[17, 9], [16, 10], [14, 12]]); U(12, 12, 2, 1, TH.cuff); }
    else {
      A([[17, 9], [17, 8], [17, 7 + p.sdy]]);
      const a = FREE[p.arm]; A(a);
      const h = a[a.length - 1];
      if (p.arm === "stuff1") U(h[0] - 1, h[1] - 1, 2, 1, TH.gold);
      if (p.card) { U(h[0] - 2, h[1] - 4, 5, 3, TH.cardD); U(h[0] - 1, h[1] - 3, 3, 1, TH.card); }
    }
    if (p.floor) sack(21, 20 - [2, 3, 4, 5][p.sack], p.sack);
    rimLight(c, 0.7);
    X = keep;
    return c;
  }

  const TH_CACHE = {};
  // N = 16: the tower mini. Anything else: the 64x64 close-up.
  function thief(N, p, tint, ta) {
    const key = N + "|" + [p.legs, p.f, p.arm, p.face, p.hat, p.sack, p.sdy, p.bx, p.by, p.hx, p.look, p.floor, p.card].join(",") + "|" + (tint || "") + ta;
    if (TH_CACHE[key]) return TH_CACHE[key];
    const c = N === 16 ? thiefMini(p) : thiefBig(p);
    if (tint) {
      const g = c.getContext("2d");
      g.globalCompositeOperation = "source-atop"; g.globalAlpha = ta; g.fillStyle = tint; g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    }
    TH_CACHE[key] = c;
    return c;
  }
  function star5(x, y, big) {
    if (!big) { R(x, y, 1, 1, "#ffe066"); return; }
    R(x - 1, y, 3, 1, "#ffe066"); R(x, y - 1, 1, 3, "#ffe066"); R(x, y, 1, 1, "#ffffff");
  }
  // Draw the Thief with feet at (cx, feetY).
  // act: idle | walk | reach | cash | key | hit | laser | run | jump | ride | handsup | cuffed. sack: 0..3
  function drawThief(ctx, N, cx, feetY, t, act, actK, sack) {
    const big = N !== 16, D = big ? 64 : 16;
    const p = thiefPose(act, t, actK || 0, sack || 0);
    let tint = null, ta = 0;
    if (act === "hit" && Math.floor(actK * 10) % 2 === 0) { tint = "#ff2d55"; ta = 0.4; }
    if (act === "laser" && Math.floor(actK * 14) % 2 === 0) { tint = "#2f6bff"; ta = 0.5; }
    const siren = act === "handsup" || act === "cuffed";
    if (siren) { tint = Math.floor(t * 4) % 2 ? "#ff2d55" : "#2f6bff"; ta = 0.22; }
    const img = thief(N, p, tint, ta);
    const x = Math.round(cx - img.width / 2), y = Math.round(feetY - img.height), top = feetY - D;
    const keep = X; X = ctx;
    oval(cx, feetY, D * 0.36, Math.max(1, D / 20), "rgba(180,77,255,0.16)"); // neon spill on the floor
    ctx.drawImage(img, x, y);
    const s = big ? 1 : 0.25; // close-up offsets are in 64-grid units; the mini is a quarter of that
    if (act === "cash" || act === "key") {
      const col = act === "cash" ? "#ffe066" : "#9ff6ff";
      const ox = act === "cash" ? 10 * s : -11 * s, oy = act === "cash" ? 38 * s : 55 * s;
      if (act === "key") glow(cx + ox, feetY - oy, big ? 12 : 4, COL_RGB.key, 0.45);
      for (let i = 0; i < 11; i++) {
        const a = i * 0.7 + actK * 5, rr = D * (0.12 + actK * 0.22);
        const sx = cx + ox + Math.cos(a) * rr, sy = feetY - oy + Math.sin(a) * rr * 0.7 - actK * D * 0.12;
        if (hh(i * 7 + Math.floor(t * 12)) > 0.35) { R(sx, sy, 1, 1, col); if (big) { R(sx - 1, sy, 3, 1, col); R(sx, sy - 1, 1, 3, col); } }
      }
      if (act === "cash") { // a chip arcs from the open door into the sack
        const q = (actK * 3) % 1, fx = cx - 22 * s + q * 32 * s, fy = feetY - 40 * s - Math.sin(q * Math.PI) * 14 * s;
        if (big) chip(fx - 3, fy - 3); else R(fx, fy, 1, 1, "#ffd23f");
      }
    }
    if (act === "hit") { // stars circling his head
      for (let i = 0; i < 3; i++) {
        const a = t * 6 + (i * 6.283) / 3;
        star5(cx + Math.cos(a) * (big ? 13 : 5), top + (big ? 4 : 0) + Math.sin(a) * (big ? 3 : 1), big);
      }
      glow(cx, top + D * 0.45, D * 0.4, "255,30,60", 0.3 * (1 - actK));
    }
    if (act === "laser") {
      if (Math.floor(actK * 14) % 2) for (let i = 0; i < D; i += 3) R(x, top + i, img.width, 1, "rgba(90,160,255,0.3)");
      const n = big ? 4 : 2;
      for (let b = 0; b < n; b++) {
        const seed = b * 17 + Math.floor(t * 15);
        let px = cx + (hh(seed) - 0.5) * D * 0.8, py = top + hh(seed + 1) * D * 0.8;
        if (!big) { R(px, py, 1, 1, "#9ff6ff"); continue; }
        for (let j = 0; j < 4; j++) { const nx = px + (hh(seed + j * 3) - 0.5) * 10, ny = py + 3 + hh(seed + j * 5) * 4; line(px, py, nx, ny, "#9ff6ff"); px = nx; py = ny; }
      }
    }
    if (siren) {
      const red = Math.floor(t * 4) % 2;
      glow(cx - D * 0.3, top + D * 0.2, D * 0.3, red ? "255,45,85" : "47,107,255", 0.35);
      glow(cx + D * 0.3, top + D * 0.2, D * 0.3, red ? "47,107,255" : "255,45,85", 0.35);
      if (act === "cuffed" && Math.floor(t * 2) % 3 === 0) R(cx - 1 * s * 4, feetY - 21 * s, 1, 1, "#ffffff"); // glint on the cuffs
    }
    X = keep;
  }
  // Busted: hands up under the sirens, then handcuffed (k 0..1, stays cuffed after).
  function drawBusted(ctx, N, cx, feetY, t, k, sack) {
    drawThief(ctx, N, cx, feetY, t, k < 0.45 ? "handsup" : "cuffed", k, sack);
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
    // Marathon (Byte sessions): s.marathon = { run_number, runs_completed, total_loot, best_score, escapes,
    // intermission, next_run_in, over }. nextAtT = when the next vault opens (our clock); fadeT0 = new run arrived.
    let nextAtT = null, fadeT0 = null;
    const now = () => performance.now() / 1000;

    function update(s) {
      if (!s || !Array.isArray(s.doors)) return;
      const t = now();
      if (st && st.run_id !== s.run_id && s.marathon) { fadeT0 = t; nextAtT = null; }
      if (s.marathon && s.marathon.intermission && s.marathon.next_run_in != null) {
        const at = t + s.marathon.next_run_in;
        if (nextAtT === null || at < nextAtT) nextAtT = at; // next_run_in is rounded up: keep the earliest estimate
      } else if (!s.marathon || !s.marathon.intermission) nextAtT = null;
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
    // Busted progress: -1 = not started yet (door reaction still playing), 0..1 = hands up, then handcuffed.
    function bustK(t) {
      if (!doneFresh) return 1;
      const start = doneT0 + (anim && Math.abs(anim.t0 - doneT0) < 0.5 ? 1.6 : 0);
      return t < start ? -1 : clamp((t - start) / 2, 0, 1);
    }
    const curFloor = () => (st ? clamp(st.floor, 1, NF) : 1);

    // Thief position in the tower: tiptoes to the door, reacts, then rides the stairs up.
    function towerThief(t) {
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
    const sackNow = () => sackLevel(shownLoot);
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
      R(x + gl, y, w, h, "rgba(150,60,255,0.16)");
      R(x + gl, y, w, 1, "rgba(220,140,255,0.9)"); R(x + gl, y + h - 1, w, 1, "rgba(220,140,255,0.9)");
      R(x + gl, y, 1, h, "rgba(220,140,255,0.6)"); R(x + gl + w - 1, y, 1, h, "rgba(220,140,255,0.6)");
      const day = st ? fmtDay(st.day) : "--";
      const loot = st ? (st.done ? st.score : Math.round(shownLoot)) : 0;
      text("VAULT DAY " + day, x + 6 + gl, y + 5, "#e6b8ff");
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
      const src = [[444, 46, "255,225,77"], [488, 6, "77,255,154"], [18, 54, "255,79,168"], [TX + 20, TW - 40, "90,140,255"], [432, 56, "255,45,85"],
        [TX - 3, 5, "192,77,255"], [TX + TW - 2, 5, "255,79,168"], [196, 9, "255,79,168"], [100, 70, "192,77,255"], [560, 50, "192,77,255"]];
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

    // ---------- purple neon layer ----------
    const KANJI = {};
    function kanji(seed) {
      if (KANJI[seed]) return KANJI[seed];
      const q = rng(seed * 7 + 3), g = [0, 0, 0, 0, 0, 0, 0];
      const top = q() < 0.6 ? 0 : 1; g[top] |= 31;
      const vc = q() < 0.5 ? 2 : q() < 0.5 ? 1 : 3; for (let r = top; r < 7; r++) g[r] |= 16 >> vc;
      for (let n = 0; n < 2 + Math.floor(q() * 2); n++) {
        const r = 2 + Math.floor(q() * 5);
        if (q() < 0.5) g[r] |= q() < 0.5 ? 31 : 14;
        else { const col = Math.floor(q() * 5), r0 = 2 + Math.floor(q() * 3); for (let rr = r0; rr < Math.min(7, r0 + 3); rr++) g[rr] |= 16 >> col; }
      }
      if (q() < 0.5) { g[6] |= 17; g[5] |= 10; }
      return (KANJI[seed] = g);
    }
    function glyph(gl, x, y, c, k) {
      X.fillStyle = c;
      for (let r = 0; r < 7; r++) for (let col = 0; col < 5; col++) if (gl[r] & (16 >> col)) X.fillRect(x + col * k, y + r * k, k, k);
    }
    function kanjiSign(x, y, n, seed, c, t) {
      const off = hh(seed * 13 + Math.floor(t * 8)) < 0.03;
      R(x - 2, y - 2, 9, n * 9 + 3, "rgba(20,6,30,0.85)");
      R(x - 2, y - 2, 9, 1, c); R(x - 2, y + n * 9, 9, 1, c);
      for (let i = 0; i < n; i++) glyph(kanji(seed + i), x, y + i * 9, off && i % 2 ? "#3a1a4a" : c, 1);
      if (!off) R(x - 4, y - 4, 13, n * 9 + 7, "rgba(" + rgbStr(c) + ",0.10)");
    }
    function skylineGlow(t) {
      const a = 0.10 + 0.06 * Math.sin(t * 0.6);
      for (let i = 0; i < 6; i++) R(0, 150 + i * 18, W, 18, "rgba(170,60,255," + (a * (i + 1) / 6).toFixed(3) + ")");
    }
    function skyBeams(t) {
      const beams = [[60, "192,77,255", 0.25], [560, "255,79,168", 0.18], [300, "63,240,255", 0.14], [610, "192,77,255", 0.32]];
      for (let i = 0; i < beams.length; i++) {
        const b = beams[i], a = Math.sin(t * b[2] + i) * 0.35, top = -10;
        const tx = b[0] + Math.sin(a) * 260;
        poly([[b[0] - 2, 300], [b[0] + 2, 300], [tx + 9, top], [tx - 9, top]], "rgba(" + b[1] + ",0.06)");
      }
    }
    const adDrones = [
      { x: 80, y: 118, v: 9, dir: 1, c: "#c04dff", s: 11 },
      { x: 520, y: 98, v: 7, dir: -1, c: "#ff4fa8", s: 23 },
      { x: 300, y: 148, v: 5, dir: 1, c: "#3ff0ff", s: 37 },
    ];
    function drawAdDrones(t, dt) {
      for (const d of adDrones) {
        d.x += d.v * d.dir * dt;
        if (d.x > W + 30) d.x = -30; if (d.x < -30) d.x = W + 30;
        const x = Math.round(d.x), y = Math.round(d.y + Math.sin(t * 1.3 + d.s) * 3);
        R(x - 3, y - 4, 6, 2, "#1c1a38"); R(x - 7, y - 5, 4, 1, Math.floor(t * 20) % 2 ? "#8a90c0" : "#3a4070"); R(x + 3, y - 5, 4, 1, Math.floor(t * 20 + 1) % 2 ? "#8a90c0" : "#3a4070");
        R(x - 9, y - 2, 18, 11, "#0a0616"); R(x - 8, y - 1, 16, 9, "rgba(" + rgbStr(d.c) + ",0.25)");
        const ph = Math.floor(t * 0.7 + d.s) % 3;
        if (ph === 0) { glyph(kanji(d.s + Math.floor(t * 0.7)), x - 7, y, d.c, 1); glyph(kanji(d.s + 5 + Math.floor(t * 0.7)), x + 1, y, d.c, 1); }
        else if (ph === 1) { for (let i = 0; i < 4; i++) { const hgt = 1 + ((i * 3 + Math.floor(t * 4)) % 6); R(x - 7 + i * 4, y + 7 - hgt, 3, hgt, d.c); } }
        else { R(x - 6, y + 1, 12, 5, d.c); R(x - 4, y + 2, 8, 3, "#0a0616"); }
        glow(x, y + 3, 14, rgbStr(d.c), 0.25);
        R(x, y + 9, 1, 2, "#ff2d55");
      }
    }
    function neonTube(x0, y0, x1, y1, c, a) {
      const col = "rgba(" + rgbStr(c) + "," + a.toFixed(2) + ")", halo = "rgba(" + rgbStr(c) + "," + (a * 0.18).toFixed(3) + ")";
      if (y0 === y1) { R(x0, y0 - 1, x1 - x0, 3, halo); R(x0, y0, x1 - x0, 1, col); }
      else { R(x0 - 1, y0, 3, y1 - y0, halo); R(x0, y0, 1, y1 - y0, col); }
    }
    function neonOutlines(t, mo) {
      const p = 0.75 + 0.25 * Math.sin(t * 1.7);
      const f = hh(Math.floor(t * 10)) < 0.03 ? 0.25 : 1;
      neonTube(0, 150, 214 + mo, 150, "#c04dff", p * f);
      neonTube(214 + mo, 150, 214 + mo, 300, "#ff4fa8", p * 0.8);
      neonTube(430 + mo, 80, 504 + mo, 80, "#c04dff", p);
      neonTube(430 + mo, 80, 430 + mo, 296, "#c04dff", p * 0.9 * f);
      neonTube(504 + mo, 120, 640, 120, "#ff4fa8", p * 0.7);
      kanjiSign(200 + mo, 160, 9, 101, "#ff4fa8", t);
      kanjiSign(436 + mo, 112, 8, 202, "#c04dff", t);
      kanjiSign(612 + mo, 132, 10, 303, "#3ff0ff", t);
    }
    function towerNeon(t) {
      const p = 0.8 + 0.2 * Math.sin(t * 2.1);
      neonTube(TX - 1, FT - 12, TX - 1, STREET - 3, "#c04dff", p);
      neonTube(TX + TW, FT - 12, TX + TW, STREET - 3, "#ff4fa8", p);
      neonTube(TX - 6, FT - 13, TX + TW + 6, FT - 13, "#c04dff", p);
    }
    function streetFog(t) {
      for (let i = 0; i < 5; i++) R(0, 282 + i * 9, W, 9, "rgba(150,60,230," + (0.015 + i * 0.012).toFixed(3) + ")");
      for (let i = 0; i < 6; i++) {
        const x = ((i * 137 + t * (4 + i)) % (W + 120)) - 60;
        oval(x, 318 + (i % 3) * 6, 46, 5, "rgba(190,90,255,0.07)");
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
    // A hover-car swings by; the Thief runs, leaps on with his sack and it streaks away leaving a red/blue trail.
    function getaway(t) {
      const s = st;
      const k = doneFresh ? t - doneT0 : 99;
      const f = clamp(s.floor, 1, NF);
      const P0 = s.status === "escaped" ? { x: TC, y: FT - 12 } : { x: TX + TW + 6, y: floorTop(f) + 22 };
      const sp = 210, carY = P0.y - 2;
      const carX = -40 + sp * (k - 0.6);
      const kc = 0.6 + (P0.x - 11 + 40) / sp;
      const sk = sackNow();
      if (k < kc - 1) drawThief(ctx, 16, P0.x - 14, P0.y, t, "idle", 0, sk);
      else if (k < kc - 0.4) drawThief(ctx, 16, P0.x - 14 + 14 * ((k - (kc - 1)) / 0.6), P0.y, t, "run", 0, sk);
      else if (k < kc) {
        const q = (k - (kc - 0.4)) / 0.4;
        drawThief(ctx, 16, P0.x + (carX + 11 - P0.x) * q, P0.y + (carY + 1 - P0.y) * q - Math.sin(q * Math.PI) * 18, t, "jump", 0, sk);
      }
      if (carX > -40 && carX < W + 40) {
        for (let i = 1; i < 30; i++) {
          const tx = carX - i * 5;
          if (tx < -10) break;
          const a = (1 - i / 30).toFixed(2);
          R(tx, carY + 3, 5, 1, "rgba(255,45,85," + a + ")"); R(tx, carY + 5, 5, 1, "rgba(47,107,255," + a + ")");
        }
        drawCar(carX, carY, 1, "#c04dff", false, t, 0);
        if (k >= kc) drawThief(ctx, 16, carX + 11, carY + 1, t, "ride", 0, sk);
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
      // the Thief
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
        const feet = oy + h - 3, PN = 64, sk = sackNow();
        if (s.status === "busted") {
          const kk = bustK(t);
          if (kk < 0) drawThief(g, PN, x, feet, t, act, k, sk);
          else drawBusted(g, PN, x, feet, t, kk, sk);
        } else if (s.done) {
          if (doneFresh && t - doneT0 < 1) drawThief(g, PN, x, feet, t, "run", 0, sk);
          else { text(s.status === "escaped" ? "OUT THE ROOF!" : "OUT THE WINDOW!", ox + w / 2 - textW(s.status === "escaped" ? "OUT THE ROOF!" : "OUT THE WINDOW!") / 2, oy + 96, "#ffe066"); }
        } else drawThief(g, PN, x, feet, t, act, k, sk);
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
      } else if (s && s.marathon && s.marathon.intermission) { text("NEW VOTES", x + 6, 26, "#b8c0ff"); text("WHEN THE NEXT", x + 6, 36, "#b8c0ff"); text("VAULT OPENS", x + 6, 46, "#b8c0ff"); }
      else { text("VOTES OPEN", x + 6, 26, "#b8c0ff"); text("ON BYTE RUNS", x + 6, 36, "#b8c0ff"); }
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
      const title = "THIEF VS ARGENT TOWER" + (day ? " · DAY " + day : "");
      const k = textW(title, 2) <= bw - 8 ? 2 : 1;
      textC(title, bw / 2, 3, "#ffffff", k, "#ff2d55");
      const line2 = wrap(statusLine(t), Math.floor((bw - 8) / 6), 1)[0] || "";
      textC(line2, bw / 2, 22, st && !st.done && st.continuing_busts_you ? (Math.floor(t * 3) % 2 ? "#ff5a7a" : "#ffffff") : "#9ff6ff");
    }
    function statusLine(t) {
      const s = st;
      if (!s) return opts.idle || "WAITING FOR THE THIEF...";
      const who = displayName(s);
      const mm = s.marathon;
      if (mm && mm.over) return "THE LIVE IS OVER · " + mm.runs_completed + " RUNS · TOTAL LOOT " + mm.total_loot + " · " + mm.escapes + " ESCAPES";
      if (mm && mm.intermission && nextAtT !== null) return "RUN #" + mm.run_number + " IS OVER · A FRESH VAULT OPENS IN " + Math.max(0, Math.ceil(nextAtT - t)) + "S";
      if (s.done) {
        if (s.status === "escaped") return who + " ESCAPED OVER THE ROOFTOPS · SCORE " + s.score;
        if (s.status === "cashed_out") return who + " SLIPPED OUT ON FLOOR " + s.floor + " · SCORE " + s.score;
        return "BUSTED ON FLOOR " + s.floor + " · " + (s.hp <= 0 ? "SECURITY TOOK THE THIEF DOWN" : "THE ALARM WOKE THE WHOLE TOWER") + " · LOOT LOST";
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
    function displayName(s) {
      const n = opts.name ? opts.name(s) : s.player;
      return n && n !== "anon" ? n : "THE THIEF";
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
      const mm = s.marathon;
      if (mm && mm.over) { overCard(mm); if (link) link.style.display = "none"; return; }
      // Marathon: the break is 8 s, so the card comes up sooner and carries the countdown.
      const delay = doneFresh ? (mm ? (s.status === "busted" ? 2 : 1.6) : s.status === "busted" ? 2.4 : 4.2) : 0;
      if (t - doneT0 < delay) { if (link) link.style.display = "none"; return; }
      const T = { escaped: ["ESCAPED", "#4dff9a"], cashed_out: ["CASHED OUT", "#ffe066"], busted: ["BUSTED", "#ff2d55"] }[s.status] || [String(s.status).toUpperCase(), "#fff"];
      const cx = mode === "watch" ? 250 : W / 2, w = 252, h = 106, x = cx - w / 2, y = 112;
      panel(x, y, w, h, "rgba(8,8,28,0.95)", T[1]);
      R(x + 4, y + 4, w - 8, 1, "rgba(255,255,255,0.1)");
      textC(T[0], cx, y + 10, T[1], 3, "#000");
      textC("SCORE " + s.score, cx, y + 40, "#ffffff", 2, "#000");
      const fl = mm ? "RUN #" + mm.run_number + " · FLOOR " + Math.min(s.floor, s.max_floors) + "/" + s.max_floors + " · " + displayName(s)
        : "FLOORS " + (s.result ? s.result.floors_cleared : "?") + "/" + s.max_floors + " · " + displayName(s);
      textC(fl, cx, y + 62, "#b8c0ff");
      if (mm && mm.intermission && nextAtT !== null) {
        const n = Math.max(0, Math.ceil(nextAtT - t));
        const lbl = n > 0 ? "NEXT RUN IN " + n + "..." : "NEW VAULT...";
        const pw = textW(lbl, 2) + 16;
        panel(cx - pw / 2, y + h + 4, pw, 22, "rgba(8,8,28,0.95)", Math.floor(t * 2) % 2 ? "#ffd23f" : "#ff4fa8");
        textC(lbl, cx, y + h + 8, "#ffd23f", 2, "#000");
      }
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

    function overCard(mm) {
      const cx = mode === "watch" ? 250 : W / 2, w = 252, h = 96, x = cx - w / 2, y = 112;
      panel(x, y, w, h, "rgba(8,8,28,0.95)", "#c04dff");
      textC("LIVE OVER", cx, y + 10, "#c04dff", 3, "#000");
      textC("TOTAL LOOT " + mm.total_loot, cx, y + 40, "#ffffff", 2, "#000");
      textC(mm.runs_completed + " RUNS · BEST " + mm.best_score + " · " + mm.escapes + " ESCAPES", cx, y + 64, "#b8c0ff");
      textC("THANKS FOR WATCHING", cx, y + 78, "#6a74b8");
    }
    // Watch page, Byte sessions: run number + stream scoreboard under the floor close-up (clear of the avatar box).
    function marathonHud() {
      const mm = st && st.marathon;
      if (!mm || mode !== "watch") return;
      const x = INSET.x, y = INSET.y + INSET.h + 4, w = INSET.w, h = 36;
      panel(x, y, w, h, "rgba(10,10,34,0.9)", "#ffd23f");
      text("RUN #" + mm.run_number, x + 6, y + 6, "#ffd23f", 2, "#3a2a00");
      const rows = [["TOTAL LOOT", mm.total_loot], ["BEST SCORE", mm.best_score], ["ESCAPES", mm.escapes]];
      rows.forEach((r, i) => {
        const yy = y + 4 + i * 10, v = String(r[1]);
        text(r[0], x + 92, yy, "#b8c0ff");
        text(v, x + w - 6 - textW(v), yy, "#ffffff");
      });
    }
    // Smooth hand-over between runs: dim to black as the countdown ends, then fade into the fresh vault.
    function runFade(t) {
      let a = 0;
      if (st && st.marathon && st.marathon.intermission && nextAtT !== null) a = clamp((t - (nextAtT - 0.6)) / 0.6, 0, 1) * 0.92;
      if (fadeT0 !== null) {
        const k = t - fadeT0;
        if (k < 1.4) a = Math.max(a, 0.92 * (1 - ease(clamp((k - 0.3) / 1.1, 0, 1))));
        else fadeT0 = null;
      }
      if (a <= 0) return;
      R(0, 0, W, H, "rgba(4,2,16," + a.toFixed(3) + ")");
      if (a > 0.5 && st && st.marathon) {
        const n = st.marathon.intermission ? st.marathon.run_number + 1 : st.marathon.run_number;
        textC("RUN #" + n, mode === "watch" ? 250 : W / 2, 150, "#ffd23f", 4, "#3a2a00");
        textC("A FRESH VAULT", mode === "watch" ? 250 : W / 2, 188, "#3ff0ff", 2, "#000");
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
      skyBeams(t);
      drawSearchlights(t);
      drawSmog(t);
      skylineGlow(t);
      ctx.drawImage(backL, bo, 0);
      drawBackLive(t, bo);
      drawAdDrones(t, dt);
      drawSkyCars(dt);
      ctx.drawImage(midL, mo - 10, 0);
      drawSigns(t, mo - 10);
      neonOutlines(t, mo - 10);
      drawCat(t, mo - 10);
      sirensOnBuildings(t);
      drawBillboard(t, mo - 10);
      drawTrain(t);
      drones(t, false);
      R(0, 0, W, H, "rgba(4,2,16,0.16)"); // dim the city a touch so the tower stays the brightest thing
      ctx.drawImage(towerL, 0, 0);
      towerNeon(t);
      drawRooms(t);
      drawRoofSign(t);
      ctx.drawImage(streetL, 0, 0);
      drawReflections(t);
      drawLamp(t);
      drawRamen(t);
      drawTraffic(t, dt);
      drawPeds(t, dt);
      // the Thief in the tower
      const s = st, sk = sackNow();
      if (s) {
        if (s.done && s.status !== "busted") {
          if (doneFresh) {
            const a = anim ? t - anim.t0 : 99;
            if (a < 1.7) { const p = towerThief(t); drawThief(ctx, 16, p.x, p.y, t, p.act, p.k, sk); }
            else getaway(t);
          }
        } else if (s.status === "busted") {
          const p = towerThief(t);
          const k = bustK(t);
          if (k < 0) drawThief(ctx, 16, p.x, p.y, t, p.act, p.k, sk);
          else drawBusted(ctx, 16, p.x, p.y, t, k, sk);
        } else { const p = towerThief(t); drawThief(ctx, 16, p.x, p.y, t, p.act, p.k, sk); }
      }
      streetFog(t);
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
      marathonHud();
      runFade(t);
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
