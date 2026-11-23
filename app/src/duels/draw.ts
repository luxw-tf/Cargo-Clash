// Cut-paper drawing kit for the duels: a charcoal table, torn sheets with an ink outline and a
// die-cut cream rim, punched tokens with the cast's faces, tape, and live-type paper labels.
// Shapes are seeded so they hold still; a shared 8 fps "boil" gives the stop-motion wobble.
// Everything here is self-contained so the landing's small live previews can call draw() too.

export const C = {
  night: "#08091a", night2: "#12142a", night3: "#1d2040",
  orange: "#ff5a1f", lime: "#c6ff2e", white: "#fff6ea", kraft: "#c8a27a", kraftDark: "#9c7a55",
  dim: "#b9b5c9",
  ink: "#16120f", cream: "#f3e6cf", table: "#0b0b0b", shadow: "rgba(0,0,0,0.45)",
};

/** Paper stocks backed by a real texture in /art/tex. A plain CSS colour also works as a fill. */
export type Paper = "night" | "kraft" | "cream" | "orange" | "lime" | "corrugated" | "road";
export type Fill = Paper | string;
const STOCK: Record<Paper, string> = {
  night: "#141414", kraft: "#c08a55", cream: "#f3e6cf", orange: "#ff5a1f", lime: "#c6ff2e", corrugated: "#b9844e", road: "#2a2a31",
};
const isPaper = (f: Fill): f is Paper => f in STOCK;

/** Seat colours: player 1 is orange, player 2 lime. The names follow whoever is in the seat (see cast.ts);
 *  by default Rush (P1) and Vex (P2). */
export const PLAYER: { name: string; color: string; dark: string; paper: Paper }[] = [
  { name: "Rush", color: C.orange, dark: "#c2400f", paper: "orange" },
  { name: "Vex", color: C.lime, dark: "#8fbf10", paper: "lime" },
];

export const DISPLAY = "'Bricolage Grotesque Variable', sans-serif";
export const TYPE = "'Special Elite', 'Courier New', monospace";
/** Heavy condensed caps, like the landing's titles. */
export const capsFont = (size: number) => `800 condensed ${Math.round(size)}px ${DISPLAY}`;
export const typeFont = (size: number) => `400 ${Math.round(size)}px ${TYPE}`;
if (typeof document !== "undefined" && document.fonts) {
  document.fonts.load(capsFont(40)).catch(() => {});
  document.fonts.load(typeFont(20)).catch(() => {});
}

/** Deterministic pseudo-random so torn edges don't shimmer between frames. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function clamp(v: number, a: number, b: number): number { return Math.max(a, Math.min(b, v)); }

// ---------- art ----------

const BASE = import.meta.env.BASE_URL;
const imgs = new Map<string, HTMLImageElement>();
const waiting = new Set<() => void>();
let pending = 0;

/** A picture from /art, or null until it has loaded (callers draw a plain fallback meanwhile). */
export function art(path: string): HTMLImageElement | null {
  let im = imgs.get(path);
  if (!im) {
    im = new Image();
    pending++;
    im.onload = im.onerror = () => { if (--pending === 0) { waiting.forEach((f) => f()); waiting.clear(); } };
    im.src = `${BASE}art/${path}`;
    imgs.set(path, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}

/** Runs once every picture asked for so far has loaded; a still frame can repaint then. */
export function onArtReady(cb: () => void): void { if (pending === 0) cb(); else waiting.add(cb); }

// start the shared paper loading as soon as any duel module is imported
for (const p of ["night", "kraft", "cream", "orange", "lime", "corrugated", "road"]) art(`tex/${p}.jpg`);
for (const p of ["cast/rush.webp", "cast/vex.webp", "ui/tape-a.webp", "ui/tape-b.webp"]) art(p);

const pats = new WeakMap<object, Map<string, CanvasPattern>>();
function pattern(ctx: CanvasRenderingContext2D, p: Paper): CanvasPattern | null {
  let m = pats.get(ctx);
  if (!m) pats.set(ctx, (m = new Map()));
  let pat = m.get(p);
  if (!pat) {
    const im = art(`tex/${p}.jpg`);
    if (!im) return null;
    pat = ctx.createPattern(im, "repeat")!;
    m.set(p, pat);
  }
  return pat;
}

/** Sets fillStyle to a paper stock anchored at (ox, oy), so the grain travels with the piece. */
export function paint(ctx: CanvasRenderingContext2D, f: Fill, ox = 0, oy = 0, scale = 0.5): void {
  if (!isPaper(f)) { ctx.fillStyle = f; return; }
  const pat = pattern(ctx, f);
  if (!pat) { ctx.fillStyle = STOCK[f]; return; }
  pat.setTransform(new DOMMatrix([scale, 0, 0, scale, ox, oy]));
  ctx.fillStyle = pat;
}

// ---------- stop-motion ----------

/** Current frame of the 8 fps boil. */
export const tick = () => Math.floor(performance.now() / 125);

/** Nudges the context a hair around (cx, cy), new pose 8 times a second. Wrap in save/restore. */
export function boil(ctx: CanvasRenderingContext2D, seed: number, cx: number, cy: number, amp = 1): void {
  const r = rng((seed * 7349 + tick() * 104729) >>> 0);
  r();
  ctx.translate(cx + (r() - 0.5) * 1.6 * amp, cy + (r() - 0.5) * 1.6 * amp);
  ctx.rotate((r() - 0.5) * 0.006 * amp);
  ctx.translate(-cx, -cy);
}

// ---------- shapes ----------

function tornPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, jag: number): void {
  const r = rng(seed);
  const step = clamp(Math.min(w, h) / 3, 8, 26);
  const nx = Math.max(2, Math.round(w / step)), ny = Math.max(2, Math.round(h / step));
  const j = () => (r() - 0.5) * jag;
  ctx.beginPath();
  ctx.moveTo(x + j() * 0.5, y + j() * 0.5);
  for (let i = 1; i <= nx; i++) ctx.lineTo(x + (w * i) / nx, y + j());
  for (let i = 1; i <= ny; i++) ctx.lineTo(x + w + j(), y + (h * i) / ny);
  for (let i = nx - 1; i >= 0; i--) ctx.lineTo(x + (w * i) / nx, y + h + j());
  for (let i = ny - 1; i >= 1; i--) ctx.lineTo(x + j(), y + (h * i) / ny);
  ctx.closePath();
}

function blobPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, seed: number, rough = 0.025): void {
  const rr = rng(seed);
  const n = clamp(Math.round(r / 2), 14, 36);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, k = r * (1 + (rr() - 0.5) * rough * 2);
    if (i) ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); else ctx.moveTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  ctx.closePath();
}

export interface PaperOpts {
  /** Width of the cream die-cut rim (0 = none). */
  rim?: number;
  /** Ink outline width (0 = none). */
  ink?: number;
  /** How ragged the torn edge is, in px. */
  jag?: number;
  /** Drop of the hard shadow under the sheet. */
  lift?: number;
  /** Multiply a paper grain over a flat colour fill (0..1). */
  grain?: number;
  /** Scale of the paper texture (default 0.5). */
  texScale?: number;
}

/** A sheet of paper: torn edge, ink outline, cream die-cut rim, hard shadow, real paper grain.
 *  Every sheet bigger than a stamp is painted once into a cached picture and copied after that: on laptop GPUs
 *  without fast multisampling (Intel) each torn, rimmed, inked edge is costly to fill, and a duel draws dozens. */
export function paperRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: Fill, seed = 1, shadow = true, o: PaperOpts = {}): void {
  if (w * h >= 1500 && typeof document !== "undefined" && texturesReady(fill, o)) {
    const sheet = cachedSheet(w, h, fill, seed, shadow, o);
    if (sheet) { ctx.drawImage(sheet.c, x - sheet.m, y - sheet.m, sheet.c.width, sheet.c.height); return; }
  }
  paperRectLive(ctx, x, y, w, h, fill, seed, shadow, o);
}

const texturesReady = (fill: Fill, o: PaperOpts) => (!isPaper(fill) || !!art(`tex/${fill}.jpg`)) && (!o.grain || !!art("tex/cream.jpg"));

/** Cached big sheets, keyed by size and look (not position, so a sheet that slides stays cached), oldest
 *  dropped first. A sheet is only cached once the same one has been asked for a few times: a sheet that
 *  changes size every frame (a shrinking arena) is drawn live instead of rebuilding a picture each frame. */
const sheets = new Map<string, { c: HTMLCanvasElement; m: number }>();
const asked = new Map<string, number>();
function cachedSheet(w: number, h: number, fill: Fill, seed: number, shadow: boolean, o: PaperOpts) {
  const key = `${Math.round(w)}|${Math.round(h)}|${fill}|${seed}|${shadow}|${o.rim}|${o.ink}|${o.jag}|${o.lift}|${o.grain}|${o.texScale}`;
  let s = sheets.get(key);
  if (s) { sheets.delete(key); sheets.set(key, s); return s; }
  const n = (asked.get(key) ?? 0) + 1;
  asked.set(key, n);
  if (asked.size > 2000) asked.clear();
  if (n < 3) return null;
  const m = 4 + (o.rim ?? 5) * 2 + (o.jag ?? 6) + (shadow ? o.lift ?? 8 : 0) + (o.ink ?? 3);
  const c = document.createElement("canvas");
  c.width = Math.ceil(w + m * 2); c.height = Math.ceil(h + m * 2);
  const cx = c.getContext("2d")!;
  cx.translate(m, m);
  paperRectLive(cx, 0, 0, w, h, fill, seed, shadow, o);
  s = { c, m };
  sheets.set(key, s);
  if (sheets.size > 320) sheets.delete(sheets.keys().next().value as string);
  return s;
}

function paperRectLive(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: Fill, seed = 1, shadow = true, o: PaperOpts = {}): void {
  const jag = o.jag ?? clamp(Math.min(w, h) / 14, 2, 6);
  const rim = o.rim ?? (shadow ? 5 : 0);
  const ink = o.ink ?? (shadow ? 3 : 0);
  const lift = shadow ? o.lift ?? 8 : 0;
  ctx.save();
  ctx.lineJoin = "round";
  if (lift) {
    tornPath(ctx, x, y + lift, w, h, seed, jag);
    ctx.fillStyle = C.shadow; ctx.fill();
    if (rim) { ctx.strokeStyle = C.shadow; ctx.lineWidth = rim * 2; ctx.stroke(); }
  }
  tornPath(ctx, x, y, w, h, seed, jag);
  if (rim) { ctx.strokeStyle = C.cream; ctx.lineWidth = rim * 2; ctx.stroke(); }
  paint(ctx, fill, x, y, o.texScale); ctx.fill();
  if (o.grain) grain(ctx, x, y, o.grain);
  if (ink) { ctx.strokeStyle = C.ink; ctx.lineWidth = ink; ctx.stroke(); }
  ctx.restore();
}

/** Multiplies cream paper fibres over the current path (for flat-colour sheets like felt). */
function grain(ctx: CanvasRenderingContext2D, ox: number, oy: number, a: number): void {
  const pat = pattern(ctx, "cream");
  if (!pat) return;
  ctx.save();
  ctx.globalCompositeOperation = "multiply"; ctx.globalAlpha = a;
  pat.setTransform(new DOMMatrix([0.5, 0, 0, 0.5, ox, oy]));
  ctx.fillStyle = pat; ctx.fill();
  ctx.restore();
}

/** A hand-punched paper disc: hard shadow, cream rim, ink ring, paper fill. */
export function token(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: Fill, label?: string, seed = 5): void {
  const rim = Math.max(2.5, r * 0.14), lift = Math.max(3, r * 0.16);
  ctx.save();
  blobPath(ctx, x, y + lift, r + rim, seed); ctx.fillStyle = C.shadow; ctx.fill();
  blobPath(ctx, x, y, r + rim, seed); ctx.fillStyle = C.cream; ctx.fill();
  blobPath(ctx, x, y, r, seed + 1); paint(ctx, fill, x - r, y - r); ctx.fill();
  ctx.strokeStyle = C.ink; ctx.lineWidth = Math.max(2, r * 0.09); ctx.stroke();
  if (label) {
    ctx.fillStyle = C.ink; ctx.font = capsFont(r * 1.05);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(label, x, y + r * 0.06);
  }
  ctx.restore();
}

/** Head crops (source px) of the cast stickers, for tokens and HUD faces. */
export const FACE = [
  { src: "cast/rush.webp", sx: 96, sy: 14, s: 236 },
  { src: "cast/vex.webp", sx: 104, sy: 40, s: 240 },
] as const;

export type Face = { src: string; sx: number; sy: number; s: number };
const seat: Face[] = [FACE[0], FACE[1]];
/** Seats a fighter's face (cast.ts does this when a duel starts). */
export function setFace(p: 0 | 1, f: Face): void { seat[p] = f; art(f.src); }
/** The face (and full sticker) currently used for player p. */
export function faceOf(p: 0 | 1): Face { return seat[p]; }

/** A player's punched token with their face cut into it. */
export function playerToken(ctx: CanvasRenderingContext2D, p: 0 | 1, x: number, y: number, r: number, seed = 11): void {
  token(ctx, x, y, r, PLAYER[p].paper, undefined, seed + p * 13);
  const f = faceOf(p), im = art(f.src);
  ctx.save();
  if (im) {
    blobPath(ctx, x, y, r * 0.86, seed + 1); ctx.clip();
    const d = r * 1.95;
    ctx.drawImage(im, f.sx, f.sy, f.s, f.s, x - d / 2, y - d * 0.5, d, d);
  } else {
    ctx.fillStyle = C.ink; ctx.font = capsFont(r * 1.05);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(PLAYER[p].name[0], x, y + r * 0.06);
  }
  ctx.restore();
}

/** A black copy of a sticker's shape, cached per picture, for its hard paper shadow. */
const silhouettes = new Map<string, HTMLCanvasElement>();
function silhouette(src: string, im: HTMLImageElement): HTMLCanvasElement {
  let c = silhouettes.get(src);
  if (!c) {
    c = document.createElement("canvas");
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const x = c.getContext("2d")!;
    x.drawImage(im, 0, 0);
    x.globalCompositeOperation = "source-in"; x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height);
    silhouettes.set(src, c);
  }
  return c;
}

/** Which way each fighter's cast art looks: Rush left, Vex right, Dot and Brick straight out. */
const LOOKS: Record<string, -1 | 0 | 1> = { rush: -1, vex: 1, dot: 0, brick: 0 };
/** True when a cast sticker drawn at x would look away from the middle of the table, so it should be mirrored. */
export function looksAway(src: string, x: number): boolean {
  const m = /^cast\/(\w+)\.webp$/.exec(src), look = m ? LOOKS[m[1]] ?? 0 : 0;
  return x < 640 ? look === -1 : look === 1;
}

/** A full cast sticker (already die-cut), standing with its feet at (x, y). Cast stickers turn to face the
 *  middle of the table, so the two rivals always look at each other. */
export function sticker(ctx: CanvasRenderingContext2D, src: string, x: number, y: number, h: number, rot = 0, flip = looksAway(src, x)): void {
  const im = art(src);
  if (!im) return;
  const w = (h * im.naturalWidth) / im.naturalHeight;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot); if (flip) ctx.scale(-1, 1);
  // the drop shadow is a black silhouette made once per picture (a canvas filter per frame was very slow)
  ctx.globalAlpha *= 0.45;
  ctx.drawImage(silhouette(src, im), -w / 2, -h + h * 0.025, w, h);
  ctx.globalAlpha /= 0.45;
  ctx.drawImage(im, -w / 2, -h, w, h);
  ctx.restore();
}

/** A strip of masking tape. */
export function tape(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, rot = 0, kind: "a" | "b" | "lime" | "orange" = "a"): void {
  const im = art(`ui/tape-${kind}.webp`);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  if (im) {
    const h = (w * im.naturalHeight) / im.naturalWidth;
    ctx.globalAlpha *= 0.95;
    ctx.drawImage(im, -w / 2, -h / 2, w, h);
  } else {
    ctx.fillStyle = "rgba(226,206,160,0.8)"; ctx.fillRect(-w / 2, -w * 0.13, w, w * 0.26);
  }
  ctx.restore();
}

export interface LabelOpts { rot?: number; seed?: number; font?: "caps" | "type"; padX?: number; padY?: number; rim?: number; ink?: number }

/** Live type on a torn paper label, centred on (x, y). Returns its size. */
export function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fill: Fill = "cream", color: string = C.ink, o: LabelOpts = {}): { w: number; h: number } {
  const caps = (o.font ?? "caps") === "caps";
  const t = caps ? text.toUpperCase() : text;
  ctx.save();
  ctx.font = caps ? capsFont(size) : typeFont(size);
  const tw = ctx.measureText(t).width;
  const w = tw + (o.padX ?? size * 0.45) * 2, h = size * (caps ? 0.95 : 1.1) + (o.padY ?? size * 0.22) * 2;
  ctx.translate(x, y); ctx.rotate(o.rot ?? 0);
  paperRect(ctx, -w / 2, -h / 2, w, h, fill, o.seed ?? 3, true, { rim: o.rim ?? Math.max(2.5, size * 0.07), ink: o.ink ?? Math.max(2, size * 0.05), lift: Math.max(3, size * 0.12), jag: Math.max(2, size * 0.09) });
  ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(t, 0, size * (caps ? 0.05 : 0.04));
  ctx.restore();
  return { w, h };
}

/** Plain condensed caps (no paper). */
export function caps(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "center"): void {
  ctx.fillStyle = color;
  ctx.font = capsFont(size);
  ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.fillText(text.toUpperCase(), x, y);
}

/** Strokes the current path as a braided paper rope with ink edges. */
export function ropeStroke(ctx: CanvasRenderingContext2D, lw: number): void {
  ctx.save();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = C.cream; ctx.lineWidth = lw + 8; ctx.stroke();
  ctx.strokeStyle = C.ink; ctx.lineWidth = lw + 3; ctx.stroke();
  ctx.strokeStyle = "#dcae6c"; ctx.lineWidth = lw; ctx.stroke();
  // the braid: short dark twists along the rope
  ctx.strokeStyle = "#7a5530"; ctx.lineWidth = lw * 0.62; ctx.lineCap = "butt"; ctx.setLineDash([lw * 0.22, lw * 0.4]); ctx.stroke();
  ctx.strokeStyle = "rgba(255,246,234,0.45)"; ctx.lineWidth = lw * 0.18; ctx.setLineDash([lw * 0.3, lw * 0.32]); ctx.lineDashOffset = lw * 0.15; ctx.stroke();
  ctx.restore();
}

/** A few short ink dashes trailing a fast piece (cartoon speed lines). */
export function speedLines(ctx: CanvasRenderingContext2D, x: number, y: number, vx: number, vy: number, r: number, min = 260): void {
  const v = Math.hypot(vx, vy);
  if (v < min) return;
  const ux = -vx / v, uy = -vy / v, nx = -uy, ny = ux, len = Math.min(3, v / 300) * r;
  ctx.save();
  ctx.strokeStyle = C.cream; ctx.lineCap = "round"; ctx.lineWidth = Math.max(2, r * 0.18);
  ctx.globalAlpha *= 0.8;
  for (const k of [-0.6, 0, 0.6]) {
    const sx = x + ux * (r * 1.4) + nx * k * r, sy = y + uy * (r * 1.4) + ny * k * r;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + ux * len * (k ? 0.7 : 1), sy + uy * len * (k ? 0.7 : 1)); ctx.stroke();
  }
  ctx.restore();
}

/** The black paper table every duel sits on, lit like the landing: a warm orange glow on Player 1's side,
 *  a lime one on Player 2's, falling off to dark at the edges. */
export function table(ctx: CanvasRenderingContext2D, _seed = 1): void {
  // It never changes, so it is painted once (at 1280x720) and then copied: repainting the texture and three
  // full-size gradients every frame cost ~65 ms a frame on a laptop GPU.
  const cached = tableCache();
  if (cached) { ctx.drawImage(cached, 0, 0, 1280, 720); return; }
  paintTable(ctx);
}

let tableCanvas: HTMLCanvasElement | null = null;
function tableCache(): HTMLCanvasElement | null {
  if (tableCanvas) return tableCanvas;
  if (typeof document === "undefined" || !art("tex/night.jpg")) return null; // texture not loaded yet: draw live
  const c = document.createElement("canvas");
  c.width = 1920; c.height = 1080; // 1.5x, so it stays crisp when a duel fills a large screen
  const x = c.getContext("2d")!;
  x.setTransform(1.5, 0, 0, 1.5, 0, 0);
  paintTable(x);
  return (tableCanvas = c);
}

function paintTable(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.fillStyle = C.table; ctx.fillRect(0, 0, 1280, 720);
  paint(ctx, "night", 0, 0, 0.62); ctx.fillRect(0, 0, 1280, 720);
  for (const [gx, col] of [[230, "255,110,40"], [1050, "198,255,46"]] as const) {
    const g = ctx.createRadialGradient(gx, 380, 20, gx, 380, 560);
    g.addColorStop(0, `rgba(${col},0.16)`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1280, 720);
  }
  const v = ctx.createRadialGradient(640, 380, 300, 640, 380, 860);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.6)");
  ctx.fillStyle = v; ctx.fillRect(0, 0, 1280, 720);
  ctx.restore();
}

/** Torn paper strips taped around a board, like the landing's comic frames: orange on Player 1's half,
 *  lime on Player 2's. Each edge is a run of strip pieces with a hard shadow. */
export function frameStrips(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed = 1, th = 18): void {
  const mx = x + w / 2;
  const edges: [number, number, number, number, 0 | 1][] = [
    [x - 6, y, mx + 4, y, 0], [mx - 4, y, x + w + 6, y, 1], [x + w, y - 6, x + w, y + h + 6, 1],
    [x + w + 6, y + h, mx - 4, y + h, 1], [mx + 4, y + h, x - 6, y + h, 0], [x, y + h + 6, x, y - 6, 0],
  ];
  const r = rng(seed * 13 + 5);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowOffsetX = 3; ctx.shadowOffsetY = 5;
  edges.forEach(([x1, y1, x2, y2, p], k) => {
    const im = art(`comic/strip-${p ? "lime" : "orange"}-${(k % 2) + 1}.webp`);
    if (!im) return;
    const len = Math.hypot(x2 - x1, y2 - y1), seg = 340;
    ctx.save();
    ctx.translate(x1, y1); ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
    for (let sx = 0; sx < len; sx += seg - 10) {
      const L = Math.min(seg, len - sx);
      ctx.save(); ctx.translate(sx, (r() - 0.5) * 2); ctx.rotate((r() - 0.5) * 0.012);
      ctx.drawImage(im, 0, 0, im.naturalWidth * (L / seg), im.naturalHeight, 0, -th / 2, L, th);
      ctx.restore();
    }
    ctx.restore();
  });
  ctx.restore();
}

/** Both players' full stickers standing either side of a centred board, feet on the table edge. */
export function rivals(ctx: CanvasRenderingContext2D, h = 430, inset = 170): void {
  sticker(ctx, faceOf(0).src, inset, 712, h, -0.03);
  sticker(ctx, faceOf(1).src, 1280 - inset, 712, h, 0.03);
}
