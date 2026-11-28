// BREACH pixel-art scene: a cosy night sky, a dragon's tower cut open like a dollhouse, the thief and the HUD.
// Everything is drawn in code on a 640x360 canvas (16:9) and scaled up with crisp pixels. No image files.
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
  // Tower geometry
  const TX = 228, TW = 156, IX = 236, IW = 140, FT = 100, FH = 24;
  const floorTop = (f) => FT + (NF - f) * FH;
  const DOOR_X = { left: 268, middle: 302, right: 336 };
  const DOORS = ["left", "middle", "right"];
  const TORCH_X = [293, 327, 361];
  const THIEF_X = 246;

  // ---------- tiny pixel toolkit (works on whichever context X points at) ----------
  let X = null;
  const R = (x, y, w, h, c) => { X.fillStyle = c; X.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  function oval(cx, cy, rx, ry, c, maxY) {
    X.fillStyle = c;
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
    for (let n = 0; n < 999; n++) {
      X.fillRect(x0, y0, 1, 1);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  // Stepped (pixel) glow: three soft rings.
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
    "#": [10,10,31,10,31,10,10], "_": [0,0,0,0,0,0,31],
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
  // Wooden/stone UI panel
  function panel(x, y, w, h, fill, border) {
    R(x + 1, y, w - 2, h, border); R(x, y + 1, w, h - 2, border);
    R(x + 1, y + 1, w - 2, h - 2, fill);
    R(x + 2, y + 1, w - 4, 1, "rgba(255,255,255,0.08)");
  }

  // ---------- sprites ----------
  const HEART = [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."];
  const BOLT = ["...##", "..##.", ".##..", "#####", "..##.", ".##..", "##..."];
  function sprite(rows, x, y, c, hi) {
    X.fillStyle = c;
    rows.forEach((row, r) => { for (let i = 0; i < row.length; i++) if (row[i] === "#") X.fillRect(x + i, y + r, 1, 1); });
    if (hi) R(x + 1, y + 1, 1, 1, hi);
  }
  function coin(x, y) { oval(x + 3, y + 3, 3, 3, "#c98a2b"); oval(x + 3, y + 3, 2, 2, "#ffd76a"); R(x + 3, y + 2, 1, 3, "#c98a2b"); R(x + 2, y + 1, 1, 1, "#fff6c8"); }
  function keyIcon(x, y, c) {
    c = c || "#ffe680";
    R(x, y, 4, 1, c); R(x, y + 3, 4, 1, c); R(x, y, 1, 4, c); R(x + 3, y, 1, 4, c);
    R(x + 4, y + 1, 6, 2, c); R(x + 7, y + 3, 1, 2, c); R(x + 9, y + 3, 1, 2, c);
  }

  // Door contents, drawn inside a 16x16 doorway at (x, y).
  function drawContent(kind, x, y, t) {
    if (kind === "cash") {
      glow(x + 8, y + 11, 9, "255,200,80", 0.35);
      R(x + 3, y + 10, 10, 6, "#a86a24"); R(x + 3, y + 8, 10, 3, "#c98a2b"); R(x + 3, y + 8, 10, 1, "#e0a848");
      R(x + 5, y + 8, 1, 8, "#6a4220"); R(x + 10, y + 8, 1, 8, "#6a4220"); R(x + 7, y + 10, 2, 2, "#ffd76a");
      R(x + 5, y + 7, 6, 1, "#ffd76a"); R(x + 6, y + 6, 4, 1, "#ffe9a0");
      if (Math.floor(t * 3) % 2) R(x + 9, y + 5, 1, 1, "#ffffff"); else R(x + 6, y + 5, 1, 1, "#fff6c8");
    } else if (kind === "key") {
      const b = Math.round(Math.sin(t * 3));
      glow(x + 8, y + 8 + b, 9, "255,240,150", 0.45);
      keyIcon(x + 3, y + 6 + b, "#ffe680");
      R(x + 4, y + 6 + b, 1, 1, "#ffffff");
    } else if (kind === "guard") {
      R(x + 13, y + 1, 1, 15, "#d8dce8"); R(x + 12, y + 1, 3, 1, "#d8dce8"); R(x + 13, y, 1, 1, "#ffffff");
      R(x + 7, y, 2, 2, "#c0392b");
      R(x + 5, y + 2, 6, 5, "#b8c0d8"); R(x + 5, y + 2, 6, 1, "#dfe4f2"); R(x + 6, y + 4, 4, 1, "#1a1d2e");
      if (Math.floor(t * 1.5) % 3 === 0) R(x + 7, y + 4, 1, 1, "#ff5050");
      R(x + 4, y + 7, 8, 6, "#9aa3c0"); R(x + 4, y + 7, 8, 1, "#c8cfe4"); R(x + 4, y + 10, 8, 1, "#6a4220");
      R(x + 12, y + 8, 1, 3, "#9aa3c0");
      R(x + 5, y + 13, 2, 3, "#7a84a3"); R(x + 9, y + 13, 2, 3, "#7a84a3");
      R(x + 1, y + 8, 4, 6, "#7a2b2b"); R(x + 2, y + 9, 2, 4, "#a33a3a"); R(x + 2, y + 10, 1, 1, "#ffd76a");
    } else if (kind === "trap") {
      const p = 0.5 + 0.5 * Math.sin(t * 4);
      glow(x + 8, y + 7, 9, "255,60,90", 0.25 + 0.25 * p);
      const rc = p > 0.5 ? "#ff3b5c" : "#c23bff";
      // rune circle on the back wall
      R(x + 6, y + 2, 4, 1, rc); R(x + 6, y + 10, 4, 1, rc); R(x + 4, y + 4, 1, 4, rc); R(x + 11, y + 4, 1, 4, rc);
      R(x + 5, y + 3, 1, 1, rc); R(x + 10, y + 3, 1, 1, rc); R(x + 5, y + 9, 1, 1, rc); R(x + 10, y + 9, 1, 1, rc);
      R(x + 8, y + 4, 1, 5, rc); R(x + 6, y + 6, 5, 1, rc);
      for (let i = 0; i < 5; i++) {
        const sx = x + 1 + i * 3;
        R(sx, y + 15, 3, 1, "#8a8fa8"); R(sx + 1, y + 13, 1, 2, "#c8ccd8"); R(sx + 1, y + 12, 1, 1, "#ffffff");
      }
    }
  }

  // A wooden door in its stone frame. open: 0 closed .. 1 wide open. peek: hazard shown by a scan.
  function drawDoor(x, y, open, content, t, peek, hot) {
    R(x - 2, y - 2, 20, 18, "#6d7090"); R(x - 1, y - 3, 18, 1, "#6d7090"); R(x - 2, y - 2, 20, 1, "#8a8fb0");
    R(x, y, 16, 16, "#120a08"); R(x + 1, y - 1, 14, 1, "#120a08");
    if (content && (open > 0 || peek)) drawContent(content, x, y, t);
    const o = Math.max(open, peek ? 0.4 : 0);
    const pw = Math.max(2, Math.round(16 * (1 - 0.82 * o)));
    R(x, y, pw, 16, "#8a5a2b");
    for (let i = 3; i < pw; i += 4) R(x + i, y, 1, 16, "#6a4220");
    R(x, y + 3, pw, 2, "#3b3b4a"); R(x, y + 11, pw, 2, "#3b3b4a");
    if (o > 0) R(x + pw - 1, y, 1, 16, "#b07a44");
    if (pw > 8) { R(x + pw - 4, y + 7, 2, 2, "#e8c050"); R(x + pw - 4, y + 7, 1, 1, "#fff2b0"); }
    if (pw >= 14) R(x + 1, y - 1, 14, 1, "#8a5a2b");
    if (hot) {
      const on = Math.floor(t * 4) % 2 === 0;
      const c = content === "trap" ? "#ff3b5c" : "#ff8a2a";
      const fc = on ? c : "#7a1d2b";
      R(x - 2, y - 2, 20, 1, fc); R(x - 2, y - 2, 1, 18, fc); R(x + 17, y - 2, 1, 18, fc);
      // warning sign painted on the door: a red/orange diamond with "!"
      R(x + 2, y + 5, 5, 5, fc); R(x + 3, y + 4, 3, 7, fc); R(x + 1, y + 6, 7, 3, fc);
      R(x + 4, y + 5, 1, 3, "#fff"); R(x + 4, y + 9, 1, 1, "#fff");
    }
  }

  function drawTorch(x, y, t, big) {
    R(x, y + 9, 2, 4, "#5a3a1f"); R(x - 1, y + 12, 4, 1, "#3b3b4a");
    const f = Math.floor(t * 8 + x) % 3;
    glow(x + 1, y + 6, big ? 22 : 14, "255,170,60", big ? 0.32 : 0.2);
    R(x - 1, y + 6, 4, 3, "#ff5a1a");
    R(x, y + 4 - (f === 1 ? 1 : 0), 2, 4, "#ff8a2a");
    R(x + (f === 2 ? 1 : 0), y + 3 - f % 2, 1, 3, "#ffd04a");
    if (f === 0) R(x + 1, y + 2, 1, 1, "#fff2b0");
  }

  // Placeholder player: a small hooded thief with a lantern. Feet at (x, feetY). Swap this for the real character later.
  function drawThief(x, feetY, t, loot, caged) {
    const y = feetY - 11 - (Math.floor(t * 2) % 2);
    const fl = 0.28 + 0.06 * Math.sin(t * 9);
    glow(x + 10, y + 6, 18, "255,200,90", fl);
    if (loot > 0) { R(x - 2, y + 5, 3, 4, "#8a6a3a"); R(x - 1, y + 4, 1, 1, "#c9a060"); }
    R(x + 2, y, 4, 1, "#4a3b78"); R(x + 1, y + 1, 6, 4, "#4a3b78"); R(x, y + 2, 1, 2, "#4a3b78");
    R(x + 3, y + 2, 4, 3, "#15101f"); R(x + 4, y + 3, 1, 1, "#ffe9a8"); R(x + 6, y + 3, 1, 1, "#ffe9a8");
    R(x + 1, y + 5, 6, 5, "#3d2f66"); R(x + 1, y + 5, 1, 5, "#5a4a8a"); R(x, y + 9, 8, 1, "#3d2f66");
    R(x + 1, y + 7, 6, 1, "#6a4220"); R(x + 3, y + 7, 1, 1, "#ffd76a");
    R(x + 2, y + 10, 2, 2, "#22192f"); R(x + 5, y + 10, 2, 2, "#22192f");
    R(x + 7, y + 6, 2, 1, "#3d2f66");
    R(x + 9, y + 3, 1, 2, "#9a9a9a"); R(x + 8, y + 5, 3, 1, "#6a4a20"); R(x + 8, y + 6, 3, 2, "#ffcf5a"); R(x + 8, y + 8, 3, 1, "#6a4a20");
    R(x + 9, y + 6, 1, 1, "#fff6c8");
    if (caged) for (let i = -2; i < 14; i += 3) R(x + i, y - 3, 1, 15, "#9aa0b8");
  }

  // ---------- static layers (drawn once) ----------
  function layer(draw) {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const prev = X; X = c.getContext("2d"); draw(); X = prev;
    return c;
  }
  const SKY = ["#090d2a", "#0c1236", "#0f1742", "#131d4e", "#18245a", "#1e2c64", "#25356e", "#2c3e78"];
  function drawSky() {
    for (let y = 0; y < H; y++) {
      const f = (y / 300) * (SKY.length - 1);
      const i = Math.min(SKY.length - 1, Math.floor(f)), frac = f - i;
      for (let x = 0; x < W; x += 1) {
        // ordered dither between bands
        const next = Math.min(SKY.length - 1, i + 1);
        const th = ((x % 2) * 2 + (y % 2)) / 4 + 0.125;
        X.fillStyle = frac > th ? SKY[next] : SKY[i];
        X.fillRect(x, y, 1, 1);
      }
    }
  }
  function hill(base, amp, f1, f2, ph, color) {
    X.fillStyle = color;
    for (let x = 0; x < W; x++) {
      const h = Math.round(base - amp * (0.6 * Math.sin(x * f1 + ph) + 0.4 * Math.sin(x * f2 + ph * 2.3)));
      X.fillRect(x, h, 1, H - h);
    }
    return (x) => Math.round(base - amp * (0.6 * Math.sin(x * f1 + ph) + 0.4 * Math.sin(x * f2 + ph * 2.3)));
  }
  function pine(x, base, h, c) { for (let i = 0; i < h; i++) { const w = Math.max(1, Math.round(((i + 1) / h) * (h / 2.4))); R(x - w, base - h + i, w * 2 + 1, 1, c); } R(x, base, 1, 2, c); }
  function stoneWall(x, y, w, h, r) {
    R(x, y, w, h, "#545a7c");
    for (let yy = 0; yy < h; yy += 5) {
      R(x, y + yy, w, 1, "#3a3e58");
      const off = (yy / 5) % 2 ? 0 : 4;
      for (let xx = off; xx < w; xx += 8) R(x + xx, y + yy, 1, 5, "#3a3e58");
      if (r() < 0.5) R(x + 1, y + yy + 1, w - 2, 1, "#686e94");
    }
  }
  function drawFront() {
    const r = rng(42);
    const far = hill(262, 16, 0.012, 0.031, 1.2, "#151f4a");
    // little village lights on the far hill (cosy)
    for (const vx of [430, 446, 452, 470, 520, 560, 575, 600]) R(vx, far(vx) + 3 + (vx % 3), 1, 1, "#ffcf5a");
    const near = hill(300, 12, 0.019, 0.047, 2.4, "#0f1838");
    for (let i = 0; i < 40; i++) {
      const px = Math.floor(r() * W);
      if (px > 206 && px < 400) continue; // not behind the tower base
      pine(px, near(px) + 2, 8 + Math.floor(r() * 10), r() < 0.5 ? "#0b1230" : "#0d1534");
    }
    R(0, 338, W, H - 338, "#0b1129");
    for (let i = 0; i < 120; i++) { const gx = Math.floor(r() * W); R(gx, 338 + Math.floor(r() * 20), 1, 2, "#16224a"); }
    R(0, 338, W, 1, "#1a2a55");
    // tower: foundation
    R(220, 338, 172, 8, "#2b2f48"); R(220, 338, 172, 1, "#3d4262");
    for (let i = 222; i < 390; i += 9) R(i, 339, 1, 7, "#1f2238");
    // interiors (the cut-open front)
    for (let f = 1; f <= NF; f++) {
      const y = floorTop(f);
      R(IX, y, IW, 21, "#4b2f2a");
      for (let by = 0; by < 21; by += 4) {
        R(IX, y + by, IW, 1, "#3a2320");
        const off = (by / 4) % 2 ? 4 : 0;
        for (let bx = off; bx < IW; bx += 8) {
          R(IX + bx, y + by, 1, 4, "#3a2320");
          if (r() < 0.12) R(IX + bx + 1, y + by + 1, 7, 3, "#5a3a30");
        }
      }
      R(IX, y, IW, 2, "rgba(0,0,0,0.35)");
      R(IX, y + 21, IW, 1, "#8a5a34"); R(IX, y + 22, IW, 1, "#6b4428"); R(IX, y + 23, IW, 1, "#3a2418");
      for (let bx = IX + 5; bx < IX + IW; bx += 11) R(bx, y + 22, 1, 1, "#4a2e1a");
      // cobweb in a corner on some floors
      if (r() < 0.5) { line(IX + 1, y + 2, IX + 6, y + 2, "#8a7f8f"); line(IX + 1, y + 2, IX + 1, y + 7, "#8a7f8f"); line(IX + 1, y + 2, IX + 5, y + 6, "#a59bab"); }
      // small decor at the far right end
      const d = r();
      if (d < 0.35) { R(368, y + 14, 6, 7, "#6b4428"); R(368, y + 14, 6, 1, "#8a5a34"); R(370, y + 14, 1, 7, "#4a2e1a"); }
      else if (d < 0.6) { oval(371, y + 18, 3, 2, "#7a5a8a"); R(370, y + 15, 3, 1, "#7a5a8a"); }
    }
    // walls with stone blocks
    stoneWall(TX, FT - 4, 8, 244, r); stoneWall(376, FT - 4, 8, 244, r);
    R(TX - 1, FT - 4, 1, 244, "#1c1f33"); R(384, FT - 4, 1, 244, "#1c1f33");
    // broken stone edges along the cut
    for (let y = FT; y < 338; y += 3) {
      const a = Math.floor(r() * 3), b = Math.floor(r() * 3);
      if (a) R(IX, y, a, 3, "#4a5070");
      if (b) R(376 - b, y, b, 3, "#4a5070");
    }
    // stone slab ends between floors
    for (let f = 1; f <= NF; f++) R(TX, floorTop(f) + 21, 8, 3, "#3a3e58");
    // roof cornice
    R(222, 94, 168, 6, "#5d6386"); R(222, 94, 168, 1, "#7a80a8"); R(222, 99, 168, 1, "#3a3e58");
  }

  function create(canvas, opts) {
    opts = opts || {};
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    X = ctx;
    const skyL = layer(drawSky);
    const frontL = layer(drawFront);
    X = ctx;
    const r = rng(7);
    const stars = [];
    for (let i = 0; i < 110; i++) stars.push({ x: Math.floor(r() * W), y: Math.floor(r() * 250), p: r() * 6.28, s: r() < 0.12 ? 2 : 1, c: r() < 0.3 ? "#ffe9a8" : r() < 0.5 ? "#9fc3ff" : "#ffffff" });
    const clouds = [];
    for (let i = 0; i < 6; i++) clouds.push({ x: r() * (W + 120), y: 30 + r() * 150, v: 2 + r() * 4, s: 0.7 + r() * 0.6 });
    const fireworks = [];

    let st = null, prev = null;
    let opened = {};           // floor -> {door, found} seen while watching
    let anim = null;           // current door-swing animation
    let thief = { from: 1, to: 1, t0: 0 };
    let floaters = [];
    let roarT0 = null;
    let lastEventKey = null;
    const now = () => performance.now() / 1000;

    function update(s) {
      if (!s || !Array.isArray(s.doors)) return;
      const t = now();
      if (st && st.run_id !== s.run_id) { opened = {}; prev = null; st = null; anim = null; lastEventKey = null; }
      const e = s.last_event;
      const key = e ? s.turn + ":" + e.found + ":" + e.floor : null;
      if (key !== lastEventKey) {
        const fresh = lastEventKey !== null || (st && st.turn !== s.turn);
        if (e && e.door && e.found !== "scan") {
          opened[e.floor] = { door: e.door, found: e.found };
          if (fresh) {
            anim = { floor: e.floor, door: e.door, t0: t };
            const fx = DOOR_X[e.door] + 8, fy = floorTop(e.floor) - 2;
            const dl = prev ? s.loot - prev.loot : 0;
            const msg = e.found === "cash" ? (dl > 0 ? "+" + dl : "LOOT!") : e.found === "key" ? "KEY!" : e.found === "guard" ? "-1 HP" : "ALARM!";
            const col = e.found === "cash" || e.found === "key" ? "#ffd76a" : "#ff5a6e";
            floaters.push({ x: fx, y: fy, msg: msg, c: col, t0: t + 0.35 });
          }
        }
        lastEventKey = key || lastEventKey;
      }
      const curFloor = s.floor;
      const shownFrom = st ? (st.status === "playing" ? st.floor : st.floor) : curFloor;
      if (!st) thief = { from: curFloor, to: curFloor, t0: t };
      else if (curFloor !== st.floor) thief = { from: shownFrom, to: curFloor, t0: t + 0.6 };
      if (s.alarm >= 100 && roarT0 === null) roarT0 = t;
      if (s.alarm < 100) roarT0 = null;
      prev = st; st = s;
    }

    // ---- per-frame pieces ----
    function drawStars(t) {
      for (const s of stars) {
        const tw = Math.sin(t * 1.3 + s.p);
        if (tw < -0.6) continue;
        R(s.x, s.y, 1, 1, s.c);
        if (s.s === 2 && tw > 0.4) { R(s.x - 1, s.y, 3, 1, s.c); R(s.x, s.y - 1, 1, 3, s.c); }
      }
    }
    function drawMoon() {
      const mx = 418, my = 44;
      glow(mx, my, 34, "255,240,200", 0.18);
      oval(mx, my, 13, 13, "#f4e9c1");
      oval(mx + 3, my - 2, 11, 11, "#fbf3d6");
      oval(mx - 5, my + 4, 3, 2, "#dccf9f"); oval(mx + 4, my + 6, 2, 2, "#dccf9f"); oval(mx - 2, my - 6, 2, 1, "#e6d9ab");
    }
    function drawClouds(t) {
      for (const c of clouds) {
        const x = ((c.x + t * c.v) % (W + 140)) - 70, y = Math.round(c.y), s = c.s;
        oval(x, y + 3, Math.round(26 * s), Math.round(5 * s), "rgba(30,40,90,0.75)");
        oval(x - 10 * s, y, Math.round(12 * s), Math.round(6 * s), "rgba(52,67,127,0.85)");
        oval(x + 6 * s, y - 2, Math.round(15 * s), Math.round(8 * s), "rgba(52,67,127,0.85)");
        oval(x + 4 * s, y - 5, Math.round(10 * s), Math.round(4 * s), "rgba(74,91,154,0.8)");
      }
    }
    function drawFloors(t) {
      const s = st;
      const cur = s ? s.floor : 1;
      const done = s && s.done;
      for (let f = 1; f <= NF; f++) {
        const y = floorTop(f);
        const isCur = s && f === cur && !done;
        for (let i = 0; i < TORCH_X.length; i++) drawTorch(TORCH_X[i], y + 1, t + f * 0.37, isCur);
        for (const d of DOORS) {
          let open = 0, content = null, peek = false, hot = false;
          const op = opened[f];
          if (op && op.door === d) {
            content = op.found;
            open = anim && anim.floor === f && anim.door === d ? Math.min(1, (t - anim.t0) / 0.45) : 1;
          }
          if (isCur && s.doors) {
            const dd = s.doors.find((q) => q.door === d);
            if (dd && dd.revealed) { content = dd.revealed; peek = true; hot = true; }
          }
          drawDoor(DOOR_X[d], y + 5, open, content, t, peek, hot);
        }
        // floor number on the outer wall
        const lbl = String(f);
        text(lbl, 224 - textW(lbl), y + 8, isCur ? "#ffd76a" : "#7f88b8", 1, "#0b0f26");
      }
      // dim floors that are not the current one
      for (let f = 1; f <= NF; f++) {
        const y = floorTop(f);
        if (s && f === cur && !done) continue;
        const a = !s ? 0.45 : f > cur ? 0.55 : 0.38;
        R(IX, y, IW, 21, "rgba(6,8,28," + a + ")");
      }
      if (s && !done) {
        const y = floorTop(cur), p = Math.floor(t * 2) % 2;
        R(IX, y, IW, 21, "rgba(255,200,120,0.06)");
        const c = p ? "#ffd76a" : "#e0a848";
        R(IX, y, IW, 1, c); R(IX, y + 20, IW, 1, c); R(IX, y, 1, 21, c); R(IX + IW - 1, y, 1, 21, c);
        poly([[396, y + 6], [389, y + 10], [396, y + 14]], c);
        R(396, y + 9, 4, 3, c);
      }
    }
    function thiefFeet(t) {
      const k = Math.max(0, Math.min(1, (t - thief.t0) / 0.6));
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const a = floorTop(thief.from) + 20, b = floorTop(thief.to) + 20;
      return Math.round(a + (b - a) * e);
    }
    function dragonLevel() {
      const a = st ? st.alarm : 0;
      return a >= 100 ? 3 : a >= 75 ? 2 : a >= 50 ? 1 : 0;
    }
    function drawDragon(t) {
      const lvl = dragonLevel();
      const breathe = Math.round(Math.sin(t * (lvl ? 2.4 : 1.2)));
      const B = "#2f6b4f", Bh = "#3f8a63", Bd = "#22513b", HORN = "#e8dcc0";
      // tail, curling over the right edge of the tower
      const tail = [[356, 88, 6, 3], [366, 90, 5, 3], [374, 92, 4, 3], [380, 96, 3, 3], [383, 101, 3, 3], [384, 106, 2, 3], [383, 110, 2, 2]];
      for (const s of tail) oval(s[0], s[1], s[2], s[3], B);
      poly([[380, 112], [387, 112], [383, 118]], Bd);
      // body
      oval(318, 84 - breathe * 0.5, 40, 10, B, 94);
      oval(316, 80 - breathe * 0.5, 30, 4, Bh);
      R(284, 91, 66, 3, "#c9b46a");
      // back spikes
      for (let i = 0; i < 7; i++) {
        const x = 296 + i * 8, dx = (x - 318) / 40, top = Math.round(84 - 10 * Math.sqrt(Math.max(0, 1 - dx * dx)) - breathe * 0.5);
        R(x, top - 3, 1, 3, HORN); R(x - 1, top - 1, 3, 1, HORN);
      }
      // folded wing
      const wy = -breathe;
      poly([[296, 80], [306, 70 + wy], [318, 62 + wy], [330, 58 + wy], [338, 64 + wy], [346, 74 + wy], [352, 82], [344, 79], [337, 83], [329, 79], [321, 83], [313, 79], [305, 83]], Bd);
      line(330, 59 + wy, 303, 80, "#173a2a"); line(330, 59 + wy, 317, 81, "#173a2a"); line(330, 59 + wy, 333, 81, "#173a2a"); line(331, 59 + wy, 348, 80, "#173a2a");
      line(306, 70 + wy, 329, 58 + wy, "#2f6b4f");
      R(329, 56 + wy, 2, 3, HORN);
      // back legs / claws
      R(334, 91, 8, 3, B); R(334, 93, 1, 1, HORN); R(337, 93, 1, 1, HORN); R(340, 93, 1, 1, HORN);
      // neck + head
      const up = lvl === 3 ? -12 : 0, hx = lvl === 3 ? -2 : 0;
      oval(286, 85 + up / 3, 10, 6, B);
      if (lvl === 3) { oval(278, 78, 7, 5, B); oval(270, 73, 6, 5, B); }
      const X0 = 252 + hx, Y0 = 84 + up;
      oval(X0 + 6, Y0, 8, 6, B);
      oval(X0 + 6, Y0 - 3, 6, 2, Bh);
      // horns
      poly([[X0 + 9, Y0 - 4], [X0 + 20, Y0 - 11], [X0 + 13, Y0 - 2]], HORN);
      poly([[X0 + 4, Y0 - 5], [X0 + 10, Y0 - 12], [X0 + 8, Y0 - 4]], "#cfc3a6");
      // snout
      if (lvl === 3) {
        R(X0 - 12, Y0 - 3, 14, 4, B); R(X0 - 12, Y0 - 3, 14, 1, Bh);
        R(X0 - 12, Y0 + 1, 13, 4, "#7a1020");
        R(X0 - 11, Y0 + 5, 12, 3, B);
        for (let i = 0; i < 5; i++) { R(X0 - 11 + i * 3, Y0 + 1, 1, 2, "#ffffff"); R(X0 - 10 + i * 3, Y0 + 4, 1, 1, "#ffffff"); }
        // fire breath
        const fl = Math.floor(t * 10) % 2;
        poly([[X0 - 12, Y0 + 1], [X0 - 46, Y0 - 8 - fl * 2], [X0 - 52, Y0 + 4], [X0 - 46, Y0 + 14 + fl * 2], [X0 - 12, Y0 + 5]], "#ff5a1a");
        poly([[X0 - 12, Y0 + 2], [X0 - 38, Y0 - 3], [X0 - 42, Y0 + 4], [X0 - 38, Y0 + 9], [X0 - 12, Y0 + 4]], "#ff9a2a");
        poly([[X0 - 12, Y0 + 2], [X0 - 28, Y0 + 1], [X0 - 30, Y0 + 3], [X0 - 28, Y0 + 6], [X0 - 12, Y0 + 4]], "#ffe066");
      } else {
        R(X0 - 10, Y0 - 1, 12, 5, B); R(X0 - 10, Y0 - 1, 12, 1, Bh); R(X0 - 10, Y0 + 3, 10, 1, Bd);
        R(X0 - 9, Y0, 1, 1, "#0f2a1e");
        R(X0 - 4, Y0 + 4, 1, 1, "#ffffff");
        // front paws under the chin
        R(X0 - 4, Y0 + 5, 10, 3, B); R(X0 - 4, Y0 + 7, 1, 1, HORN); R(X0 - 1, Y0 + 7, 1, 1, HORN); R(X0 + 2, Y0 + 7, 1, 1, HORN);
      }
      // eye
      const ex = X0 + 3, ey = Y0 - 2;
      if (lvl === 0) R(ex - 1, ey + 1, 4, 1, "#0f2a1e");
      else {
        const blink = lvl === 1 && Math.floor(t * 0.7) % 6 === 0;
        if (blink) R(ex - 1, ey + 1, 4, 1, "#0f2a1e");
        else { R(ex - 1, ey, 4, 2, lvl === 3 ? "#ff5a1a" : "#ffd23f"); R(ex + 1, ey, 1, 2, "#111"); glow(ex + 1, ey + 1, 6, lvl === 3 ? "255,80,30" : "255,210,60", 0.35); }
      }
      // sleepy Zs / smoke
      if (lvl === 0) {
        for (let k = 0; k < 3; k++) {
          const ph = (t * 0.35 + k / 3) % 1;
          if (ph < 0.08) continue;
          text("Z", X0 + 18 + ph * 16, Y0 - 14 - ph * 26, "rgba(220,230,255," + (1 - ph).toFixed(2) + ")", ph > 0.6 ? 1 : 1);
        }
      }
      if (lvl >= 2 && lvl < 3) {
        for (let k = 0; k < 4; k++) {
          const ph = (t * 0.5 + k / 4) % 1;
          const rr = 2 + Math.round(ph * 4);
          const sx = X0 - 10 - ph * 10 + Math.sin(ph * 9 + k) * 3, sy = Y0 - 2 - ph * 30;
          oval(sx, sy, rr, rr, "rgba(120,120,140," + (0.85 * (1 - ph)).toFixed(2) + ")");
          oval(sx - 1, sy - 1, Math.max(1, rr - 2), Math.max(1, rr - 2), "rgba(215,215,230," + (0.9 * (1 - ph)).toFixed(2) + ")");
        }
      }
      if (lvl === 3) {
        const pulse = Math.floor(t * 6) % 2;
        text("ROAR!", X0 - 6, Y0 - 34, pulse ? "#ff3b3b" : "#ffd76a", 2, "#2a0508");
      }
    }
    function drawMerlons() {
      for (let i = 0; i < 12; i++) {
        const x = 224 + i * 14;
        R(x, 87, 8, 7, "#5d6386"); R(x, 87, 8, 1, "#7a80a8"); R(x + 7, 88, 1, 6, "#3a3e58");
      }
    }
    function drawFloaters(t) {
      floaters = floaters.filter((f) => t - f.t0 < 1.6);
      for (const f of floaters) {
        const k = t - f.t0;
        if (k < 0) continue;
        const w = textW(f.msg);
        text(f.msg, f.x - w / 2, f.y - k * 14, f.c, 1, "#120a08");
      }
    }
    function drawFireworks(t) {
      if (fireworks.length < 4 && Math.random() < 0.04) fireworks.push({ x: 250 + Math.random() * 160, y: 20 + Math.random() * 50, t0: t, c: ["#ffd76a", "#ff7ab6", "#7fd4ff", "#a0ff9a"][Math.floor(Math.random() * 4)] });
      for (let i = fireworks.length - 1; i >= 0; i--) {
        const f = fireworks[i], k = t - f.t0;
        if (k > 1.2) { fireworks.splice(i, 1); continue; }
        for (let a = 0; a < 12; a++) {
          const ang = (a / 12) * 6.283, d = k * 22;
          R(f.x + Math.cos(ang) * d, f.y + Math.sin(ang) * d + k * k * 6, 1, 1, f.c);
        }
      }
    }

    // ---- HUD ----
    function hud(t) {
      const s = st;
      if (!s) return;
      panel(6, 6, 200, 68, "rgba(14,12,34,0.88)", "#8a6a3a");
      text("FLOOR " + Math.min(s.floor, s.max_floors) + "/" + s.max_floors, 12, 11, "#ffd76a", 1, "#000");
      text("TURN " + s.turn, 200 - textW("TURN " + s.turn), 11, "#7f88b8");
      for (let i = 0; i < s.max_hp; i++) sprite(HEART, 12 + i * 9, 22, i < s.hp ? "#ff4d6d" : "#3a2433", i < s.hp ? "#ffb3c1" : null);
      const maxE = Math.max(SCENE_RULES.startEnergy, s.energy);
      for (let i = 0; i < maxE; i++) sprite(BOLT, 120 + i * 8, 21, i < s.energy ? "#ffd23f" : "#3b3550", null);
      coin(12, 32); text("LOOT " + s.loot, 22, 32, "#ffe9a0", 1, "#000");
      if (s.key) { keyIcon(150, 33, "#ffe680"); text("KEY", 164, 32, "#ffe680"); }
      const lbl = "ALARM " + s.alarm + "/" + s.alarm_limit;
      text(lbl, 12, 44, "#ffb0a0", 1, "#000");
      if (s.next_floor_alarm != null) text("NEXT " + s.next_floor_alarm, 200 - textW("NEXT " + s.next_floor_alarm), 44, "#7f88b8");
      const segs = 20, busting = !s.done && s.continuing_busts_you, flash = busting && Math.floor(t * 4) % 2 === 0;
      const filled = Math.round((Math.min(s.alarm, s.alarm_limit) / s.alarm_limit) * segs);
      for (let i = 0; i < segs; i++) {
        const v = (i + 1) * 5;
        const c = v <= 50 ? "#5ad16a" : v <= 75 ? "#ffd23f" : v <= 95 ? "#ff8a2a" : "#ff3b3b";
        R(12 + i * 9, 56, 8, 6, i < filled ? (flash ? "#ffffff" : c) : "#2a2440");
        if (i < filled) R(12 + i * 9, 56, 8, 1, "rgba(255,255,255,0.35)");
      }
      // dragon ticks at 50 and 75
      R(12 + 10 * 9 - 1, 54, 1, 10, "#c9b46a"); R(12 + 15 * 9 - 1, 54, 1, 10, "#c9b46a");

      // warning box
      let y = 80;
      if (s.warning) {
        const lines = wrap(s.warning, 29, 5);
        const h = lines.length * 9 + 9;
        const hot = busting;
        panel(6, y, 200, h, hot ? "rgba(58,10,22,0.92)" : "rgba(52,38,8,0.92)", hot ? (Math.floor(t * 3) % 2 ? "#ff4d6d" : "#9a2035") : "#ffd23f");
        lines.forEach((l, i) => text((i === 0 ? "! " : "  ") + l, 12, y + 5 + i * 9, hot ? "#ffd0d8" : "#ffe9a8", 1, "#000"));
        y += h + 4;
      }
      // cash preview
      if (!s.done) {
        const cashAt = (f) => SCENE_RULES.cashPerFloor * f * (f >= SCENE_RULES.bonusFloorsFrom ? SCENE_RULES.bonusMultiplier : 1);
        const a = "CASH HERE +" + cashAt(s.floor);
        const b = s.floor < s.max_floors ? "NEXT FLOOR +" + cashAt(s.floor + 1) + (s.floor + 1 >= SCENE_RULES.bonusFloorsFrom ? " (X2)" : "") : "CLEAR IT: LOOT X" + SCENE_RULES.escapeMultiplier;
        if (y + 26 < AVATAR_ZONE.y) {
          panel(6, y, 200, 26, "rgba(14,24,18,0.85)", "#3f7a4a");
          coin(12, y + 5); text(a, 22, y + 5, "#a8f0a0"); text(b, 12, y + 15, "#7fc58a");
        }
      }
      // title
      const title = "BREACH";
      text(title, 306 - textW(title, 2) / 2, 8, "#ffd76a", 2, "#3a1a08");
      const sub = (s.player || "") + (opts.live ? " - LIVE" : "");
      text(sub, 306 - textW(sub) / 2, 26, "#b8c0ff", 1, "#000");
    }
    function sidePanel(t) {
      const s = st;
      const x = 452, w = 182;
      if (opts.side === "crowd") {
        const c = s && s.crowd;
        const h = c ? 176 : 60;
        panel(x, 8, w, h, "rgba(14,12,34,0.88)", "#8a6a3a");
        text("CROWD VOTES", x + 8, 14, "#ffd76a", 1, "#000");
        if (!c) {
          text("VOTES OPEN ONLY", x + 8, 30, "#b8c0ff"); text("ON BYTE RUNS.", x + 8, 40, "#b8c0ff");
        } else {
          text("FLOOR " + c.floor, x + w - 8 - textW("FLOOR " + c.floor), 14, "#7f88b8");
          const max = Math.max(1, c.votes.left, c.votes.middle, c.votes.right);
          const total = c.votes.left + c.votes.middle + c.votes.right;
          DOORS.forEach((d, i) => {
            const yy = 30 + i * 34;
            // little door icon
            R(x + 8, yy, 8, 11, "#8a5a2b"); R(x + 10, yy, 1, 11, "#6a4220"); R(x + 13, yy, 1, 11, "#6a4220"); R(x + 8, yy + 3, 8, 1, "#3b3b4a"); R(x + 14, yy + 5, 1, 1, "#e8c050");
            text(d, x + 22, yy, "#ffffff");
            const cnt = c.votes[d] + "  T " + c.trusted_votes[d];
            text(cnt, x + w - 8 - textW(cnt), yy, "#b8c0ff");
            const bw = w - 38;
            R(x + 22, yy + 10, bw, 5, "#2a2440"); R(x + 22, yy + 10, Math.round((bw * c.votes[d]) / max), 5, "#6aa8ff");
            R(x + 22, yy + 17, bw, 4, "#2a2440"); R(x + 22, yy + 17, Math.round((bw * c.trusted_votes[d]) / max), 4, "#ffd23f");
          });
          if (!total) text("NO VOTES YET", x + 8, 132, "#7f88b8");
          R(x + 8, 146, 6, 4, "#6aa8ff"); text("ALL", x + 18, 144, "#b8c0ff");
          R(x + 50, 146, 6, 4, "#ffd23f"); text("TRUSTED", x + 60, 144, "#ffe9a0");
          text("THEY PLAYED THIS VAULT.", x + 8, 158, "#7f88b8"); text("THEY MAY HELP OR LIE.", x + 8, 168, "#7f88b8");
        }
        if (opts.qr && !(s && s.done)) {
          // Scan-to-vote QR, drawn module by module (2 px each) on a white quiet zone.
          const q = opts.qr, n = q.length, m = 2, qs = n * m + 8, qx = x, qy = 190;
          panel(qx, qy, w, qs + 6, "rgba(14,12,34,0.88)", "#8a6a3a");
          R(qx + 3, qy + 3, qs, qs, "#ffffff");
          X.fillStyle = "#0b0f26";
          for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (q[r][col] === "1") X.fillRect(qx + 7 + col * m, qy + 7 + r * m, m, m);
          const tx = qx + qs + 9;
          text("SCAN TO", tx, qy + 10, "#ffd76a", 1, "#000"); text("VOTE!", tx, qy + 20, "#ffd76a", 1, "#000");
          text("HELP BYTE", tx, qy + 38, "#b8c0ff"); text("OR LIE", tx, qy + 48, "#b8c0ff"); text("TO IT.", tx, qy + 58, "#b8c0ff");
        }
      } else if (opts.side === "keys") {
        panel(x, 8, w, 66, "rgba(14,12,34,0.88)", "#8a6a3a");
        text("YOUR MOVES", x + 8, 14, "#ffd76a", 1, "#000");
        text("1 2 3  OPEN A DOOR", x + 8, 28, "#ffffff"); text("F      SCAN (1 ENERGY)", x + 8, 40, "#ffffff"); text("C      CASH OUT", x + 8, 52, "#ffffff");
      }
      // last event
      if (s) {
        const e = s.last_event;
        const msg = e ? "FLOOR " + e.floor + ": " + e.effect : "AT THE VAULT ENTRANCE. PICK A DOOR.";
        const lines = wrap(msg, 28, 4);
        const top = 352 - (lines.length * 9 + 9);
        panel(x, top, w, lines.length * 9 + 9, "rgba(14,12,34,0.88)", "#5a5f8a");
        lines.forEach((l, i) => text(l, x + 8, top + 5 + i * 9, "#d8deff"));
        if (s.error) {
          const el = wrap("! " + s.error, 28, 3), eh = el.length * 9 + 9;
          panel(x, top - eh - 4, w, eh, "rgba(58,10,22,0.92)", "#ff4d6d");
          el.forEach((l, i) => text(l, x + 8, top - eh + 1 + i * 9, "#ffd0d8"));
        }
      }
    }
    function endBanner(t) {
      const s = st;
      if (!s || !s.done) return;
      const T = { escaped: ["ESCAPED!", "#ffd76a"], cashed_out: ["CASHED OUT", "#a8f0a0"], busted: ["BUSTED", "#ff5a6e"] }[s.status] || [String(s.status), "#fff"];
      const y = 176;
      panel(238, y, 136, 48, "rgba(60,36,18,0.96)", "#c98a2b");
      R(240, y + 2, 132, 1, "#8a5a2b");
      text(T[0], 306 - textW(T[0], 2) / 2, y + 7, T[1], 2, "#1a0c04");
      const sc = "SCORE " + s.score;
      text(sc, 306 - textW(sc) / 2, y + 26, "#ffffff", 1, "#000");
      const fl = "FLOORS " + (s.result ? s.result.floors_cleared : "?") + "/" + s.max_floors;
      text(fl, 306 - textW(fl) / 2, y + 36, "#d8c0a0");
    }

    function frame() {
      const t = now();
      X = ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const lvl = dragonLevel();
      const shake = lvl === 3 && roarT0 !== null && t - roarT0 < 1.2;
      if (shake) ctx.setTransform(1, 0, 0, 1, Math.round(Math.random() * 2 - 1), Math.round(Math.random() * 2 - 1));
      ctx.drawImage(skyL, 0, 0);
      drawStars(t);
      drawMoon();
      drawClouds(t);
      if (st && st.status === "escaped") drawFireworks(t);
      ctx.drawImage(frontL, 0, 0);
      drawFloors(t);
      const s = st;
      if (s) {
        if (s.status === "escaped" || s.status === "cashed_out") drawThief(404, 338, t, s.loot, false);
        else drawThief(THIEF_X, thiefFeet(t), t, s.loot, s.status === "busted");
      }
      drawDragon(t);
      drawMerlons();
      drawFloaters(t);
      if (lvl === 3) {
        const k = roarT0 !== null ? t - roarT0 : 9;
        const a = k < 2 ? 0.35 * Math.abs(Math.sin(k * 7)) : 0.1 + 0.05 * Math.sin(t * 3);
        R(0, 0, W, H, "rgba(255,20,20," + a.toFixed(3) + ")");
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      hud(t);
      sidePanel(t);
      endBanner(t);
      if (!st) {
        const msg = opts.idle || "LOADING...";
        panel(306 - textW(msg) / 2 - 8, 192, textW(msg) + 16, 19, "rgba(14,12,34,0.9)", "#8a6a3a");
        text(msg, 306 - textW(msg) / 2, 198, Math.floor(now() * 2) % 2 ? "#ffd76a" : "#ffffff", 1, "#000");
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // Click a door on the current floor (play page).
    if (opts.onDoor) {
      canvas.addEventListener("click", (ev) => {
        if (!st || st.done) return;
        const b = canvas.getBoundingClientRect();
        const px = ((ev.clientX - b.left) / b.width) * W, py = ((ev.clientY - b.top) / b.height) * H;
        const y = floorTop(st.floor) + 3;
        for (const d of DOORS) if (px >= DOOR_X[d] - 4 && px <= DOOR_X[d] + 20 && py >= y - 4 && py <= y + 22) opts.onDoor(d);
      });
    }
    return { update: update };
  }
  return { create: create, W: W, H: H };
})();
`;
