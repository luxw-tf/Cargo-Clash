import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, paperRect, playerToken, rng, table, tape } from "../draw";
import { board, floor, pad } from "./kit";

// Top-down tank duel on a paper map. Turn, drive, fire ink shells that bounce twice off walls and crates.
const A = { x: 100, y: 140, w: 1080, h: 530 };
const TR = 30, SR = 8, TURN = 3.2, FWD = 220, BACK = 150, SHOT = 560, CD = 0.5;
const BLOCKS = [
  { x: 420, y: 300, w: 70, h: 130 }, { x: 790, y: 380, w: 70, h: 130 },
  { x: 250, y: 520, w: 140, h: 60 }, { x: 890, y: 230, w: 140, h: 60 },
];
interface Tank { x: number; y: number; a: number; cd: number; tr: number; pop: number; }
interface Shell { x: number; y: number; vx: number; vy: number; b: number; o: 0 | 1; }
interface Shard { x: number; y: number; vx: number; vy: number; s: number; c: string; t0: number; }

const now = () => performance.now() / 1000;
const inBlock = (x: number, y: number, r: number) => BLOCKS.some((k) => x > k.x - r && x < k.x + k.w + r && y > k.y - r && y < k.y + k.h + r);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
// true when the straight line between two points clears every crate
const clear = (x1: number, y1: number, x2: number, y2: number, r = SR + 2) => {
  for (let k = 1; k < 24; k++) { const t = k / 24; if (inBlock(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, r)) return false; }
  return true;
};
// a quick 0.15 s scale pop around (x, y)
const pop = (ctx: CanvasRenderingContext2D, t0: number, x: number, y: number) => {
  const a = now() - t0, k = a < 0.15 ? 1 + 0.25 * Math.sin((a / 0.15) * Math.PI) : 1;
  ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y);
};
// cut-paper shards flying out from a hit, timed on the wall clock so they keep moving while the runner pauses
const burst = (x: number, y: number, n: number): Shard[] => Array.from({ length: n }, (_, k) => {
  const a = Math.random() * Math.PI * 2, v = 220 + Math.random() * 360;
  return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 6 + Math.random() * 8, c: [C.orange, C.lime, C.cream][k % 3], t0: now() };
});
const drawShards = (ctx: CanvasRenderingContext2D, list: Shard[]) => {
  for (const s of list) {
    const age = now() - s.t0; if (age > 0.9) continue;
    const k = (1 - Math.exp(-age * 5)) / 5;
    ctx.save(); ctx.globalAlpha = Math.min(1, (0.9 - age) * 4);
    ctx.translate(s.x + s.vx * k, s.y + s.vy * k + 90 * age * age); ctx.rotate(s.vx + age * 7);
    ctx.beginPath(); ctx.moveTo(-s.s, -s.s * 0.4); ctx.lineTo(s.s, -s.s * 0.15); ctx.lineTo(-s.s * 0.2, s.s * 0.6); ctx.closePath();
    ctx.fillStyle = s.c; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }
};

export const inkTanks: DuelDef = {
  id: "ink-tanks",
  title: "Ink Tanks",
  genre: "Brawl",
  line: "Bank ink shells off the walls to hit their tank.",
  firstTo: 3,
  goal: "Hit your rival's tank with an ink shell; shells bounce twice, and yours can hit you.",
  keys: [
    [{ keys: ["A", "D"], does: "turn" }, { keys: ["W", "S"], does: "drive" }, { keys: ["Space"], does: "fire" }],
    [{ keys: ["←", "→"], does: "turn" }, { keys: ["↑", "↓"], does: "drive" }, { keys: ["Enter"], does: "fire" }],
  ],
  create(api) {
    const t: Tank[] = [];
    let shells: Shell[] = [], shards: Shard[] = [], splats: { x: number; y: number; s: number }[] = [];
    // computer player: dodge incoming shells, line up a slow, slightly off shot on sight, otherwise detour
    // along the open top or bottom lane; wander a moment if stuck
    const mem = [0, 1].map(() => ({ px: 0, py: 0, t: 0, wx: 0, wy: 0, wt: 0, off: 0, lock: 0, need: 0.8, low: false }));
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const me = t[i], them = t[1 - i], m = mem[i];
      if (!me || !them) return pad();
      const fx = Math.cos(me.a), fy = Math.sin(me.a);
      for (const s of shells) {
        if (s.o === i && s.b === 0) continue;
        const rx = me.x - s.x, ry = me.y - s.y, v2 = s.vx * s.vx + s.vy * s.vy, tc = (rx * s.vx + ry * s.vy) / v2;
        const ox = rx - s.vx * tc, oy = ry - s.vy * tc;
        if (tc > 0 && tc < 0.7 && Math.hypot(ox, oy) < TR + 26) return pad(ox * fx + oy * fy >= 0 ? { up: true } : { down: true });
      }
      const see = clear(me.x, me.y, them.x, them.y);
      let tx = them.x, ty = them.y;
      if ((m.t += dt) > 1) {
        if (!see && Math.hypot(me.x - m.px, me.y - m.py) < 25) { m.wx = A.x + 80 + Math.random() * (A.w - 160); m.wy = A.y + 60 + Math.random() * (A.h - 120); m.wt = 1.2; }
        m.t = 0; m.px = me.x; m.py = me.y;
      }
      if (!see && (m.wt -= dt) > 0) { tx = m.wx; ty = m.wy; }
      else if (!see) {
        const top = A.y + 50, bot = A.y + A.h - 40;
        let lane = m.low ? bot : top;
        if (!clear(me.x, me.y, me.x, lane, TR)) lane = lane === top ? bot : top;
        tx = Math.abs(me.y - lane) > 30 ? me.x : them.x;
        ty = lane;
      }
      const d = Math.hypot(them.x - me.x, them.y - me.y);
      const diff = wrap(Math.atan2(ty - me.y, tx - me.x) - me.a + (see ? m.off : 0));
      m.lock = see && Math.abs(diff) < 0.06 ? m.lock + dt : 0;
      const fire = me.cd === 0 && m.lock > m.need;
      if (fire) { m.lock = 0; m.off = (Math.random() - 0.5) * 0.6; m.need = 0.9 + Math.random() * 0.8; }
      const go = Math.abs(diff) < 0.6 && (!see || d > 320);
      return pad({ left: diff < -0.05, right: diff > 0.05, up: go, down: see && d < 170, action: fire, actionHit: fire });
    };
    return {
      cpu,
      resetRound() {
        t[0] = { x: A.x + 80, y: A.y + A.h / 2, a: 0, cd: 0.4, tr: 0, pop: -9 };
        t[1] = { x: A.x + A.w - 80, y: A.y + A.h / 2, a: Math.PI, cd: 0.4, tr: 0, pop: -9 };
        shells = []; shards = []; splats = [];
        for (const m of mem) { m.low = Math.random() < 0.5; m.wt = m.lock = 0; m.need = 1 + Math.random() * 0.8; m.off = (Math.random() - 0.5) * 0.6; }
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) {
          const k = t[i], p = pads[i];
          k.a += ((p.right ? 1 : 0) - (p.left ? 1 : 0)) * TURN * dt;
          const v = p.up ? FWD : p.down ? -BACK : 0;
          k.tr += (v || (p.left || p.right ? 60 : 0)) * dt;
          k.x = clamp(k.x + Math.cos(k.a) * v * dt, A.x + TR, A.x + A.w - TR);
          k.y = clamp(k.y + Math.sin(k.a) * v * dt, A.y + TR, A.y + A.h - TR);
          for (const b of BLOCKS) { // push out of crates
            const nx = clamp(k.x, b.x, b.x + b.w), ny = clamp(k.y, b.y, b.y + b.h), dx = k.x - nx, dy = k.y - ny, d = Math.hypot(dx, dy);
            if (d < TR && d > 0.01) { k.x = nx + (dx / d) * TR; k.y = ny + (dy / d) * TR; }
          }
          k.cd = Math.max(0, k.cd - dt);
          if (p.actionHit && k.cd === 0 && shells.filter((s) => s.o === i).length < 2) {
            const bx = k.x + Math.cos(k.a) * (TR + 22), by = k.y + Math.sin(k.a) * (TR + 22);
            if (!inBlock(bx, by, SR)) { shells.push({ x: bx, y: by, vx: Math.cos(k.a) * SHOT, vy: Math.sin(k.a) * SHOT, b: 0, o: i }); k.cd = CD; }
          }
        }
        const dx = t[1].x - t[0].x, dy = t[1].y - t[0].y, d = Math.hypot(dx, dy);
        if (d < TR * 2 && d > 0.01) { const m = (TR * 2 - d) / 2; t[0].x -= (dx / d) * m; t[0].y -= (dy / d) * m; t[1].x += (dx / d) * m; t[1].y += (dy / d) * m; }
        for (const s of shells) {
          s.x += s.vx * dt;
          if (s.x < A.x + SR || s.x > A.x + A.w - SR || inBlock(s.x, s.y, SR)) { s.x -= s.vx * dt; s.vx = -s.vx; s.b++; }
          s.y += s.vy * dt;
          if (s.y < A.y + SR || s.y > A.y + A.h - SR || inBlock(s.x, s.y, SR)) { s.y -= s.vy * dt; s.vy = -s.vy; s.b++; }
          for (const i of [0, 1] as const) {
            if ((s.o !== i || s.b > 0) && Math.hypot(s.x - t[i].x, s.y - t[i].y) < TR + SR) {
              const w = (1 - i) as 0 | 1;
              splats.push({ x: s.x, y: s.y, s: Math.floor(Math.random() * 999) });
              shards = burst(s.x, s.y, 12); t[i].pop = now(); shells = [];
              api.point(w, s.o === i ? `${PLAYER[i].name} inked their own tank` : `${PLAYER[w].name} lands a shell`);
              return;
            }
          }
        }
        shells = shells.filter((s) => s.b <= 2);
      },
      draw(ctx) {
        table(ctx, 21);
        board(ctx, A.x - 16, A.y - 16, A.w + 32, A.h + 32, 22);
        floor(ctx, A.x, A.y, A.w, A.h, "cream", 23);
        // a paper map: faint ink grid, then any ink splats from this round
        ctx.save(); boil(ctx, 23, A.x + A.w / 2, A.y + A.h / 2, 0.4);
        ctx.strokeStyle = "rgba(22,18,15,0.12)"; ctx.lineWidth = 1.5; ctx.beginPath();
        for (let x = A.x + 54; x < A.x + A.w; x += 54) { ctx.moveTo(x, A.y + 4); ctx.lineTo(x, A.y + A.h - 4); }
        for (let y = A.y + 53; y < A.y + A.h; y += 53) { ctx.moveTo(A.x + 4, y); ctx.lineTo(A.x + A.w - 4, y); }
        ctx.stroke();
        ctx.fillStyle = C.ink;
        for (const sp of splats) {
          const r = rng(sp.s + 7);
          ctx.beginPath();
          for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2, rr = 26 * (0.55 + r() * 0.6); ctx.lineTo(sp.x + Math.cos(a) * rr, sp.y + Math.sin(a) * rr); }
          ctx.closePath(); ctx.fill();
          for (let k = 0; k < 6; k++) { const a = r() * Math.PI * 2, dd = 30 + r() * 24; ctx.beginPath(); ctx.arc(sp.x + Math.cos(a) * dd, sp.y + Math.sin(a) * dd, 2.5 + r() * 4, 0, Math.PI * 2); ctx.fill(); }
        }
        ctx.restore();
        // cardboard crates, taped shut
        BLOCKS.forEach((b, k) => {
          ctx.save(); boil(ctx, 30 + k, b.x + b.w / 2, b.y + b.h / 2, 0.5);
          paperRect(ctx, b.x, b.y, b.w, b.h, k % 2 ? "kraft" : "corrugated", 30 + k, true, { lift: 7, grain: 0.2 });
          ctx.strokeStyle = "rgba(22,18,15,0.35)"; ctx.lineWidth = 2;
          ctx.strokeRect(b.x + 8, b.y + 8, b.w - 16, b.h - 16);
          ctx.beginPath(); ctx.moveTo(b.x + 8, b.y + 8); ctx.lineTo(b.x + b.w - 8, b.y + b.h - 8); ctx.stroke();
          const tall = b.h > b.w;
          tape(ctx, b.x + b.w / 2, b.y + b.h / 2, (tall ? b.w : b.h) + 26, (tall ? 0 : Math.PI / 2) + 0.08, k % 2 ? "a" : "b");
          ctx.restore();
        });
        // shells: ink blots with a short wet trail, ringed in the shooter's colour
        ctx.lineCap = "round";
        for (const s of shells) {
          const v = Math.hypot(s.vx, s.vy), ux = s.vx / v, uy = s.vy / v;
          ctx.strokeStyle = "rgba(22,18,15,0.35)"; ctx.lineWidth = 9;
          ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - ux * 34, s.y - uy * 34); ctx.stroke();
          ctx.fillStyle = C.cream; ctx.beginPath(); ctx.arc(s.x, s.y, SR + 2.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(s.x, s.y, SR, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = PLAYER[s.o].color; ctx.lineWidth = 2.5; ctx.stroke();
        }
        for (const i of [0, 1] as const) {
          const k = t[i];
          ctx.save(); boil(ctx, 40 + i, k.x, k.y); pop(ctx, k.pop, k.x, k.y);
          ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(k.a);
          // treads: two dark strips with rolling cream cleats
          for (const sd of [-1, 1]) {
            paperRect(ctx, -TR - 4, sd * (TR - 3) - 7, TR * 2 + 8, 14, C.ink, 44 + i, false, { jag: 1 });
            ctx.strokeStyle = "rgba(243,230,207,0.45)"; ctx.lineWidth = 2; ctx.beginPath();
            for (let x = -TR + (k.tr % 9); x < TR + 2; x += 9) { ctx.moveTo(x, sd * (TR - 3) - 5); ctx.lineTo(x, sd * (TR - 3) + 5); }
            ctx.stroke();
          }
          ctx.restore();
          playerToken(ctx, i, k.x, k.y, TR);
          // the barrel sits on top so facing always reads
          ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(k.a);
          paperRect(ctx, TR * 0.55, -7, TR * 0.45 + 26, 14, "cream", 50 + i, true, { rim: 0, ink: 2.5, lift: 3, jag: 1.2 });
          ctx.fillStyle = C.ink; ctx.fillRect(TR + 18, -6, 7, 12);
          ctx.restore();
          ctx.restore();
        }
        drawShards(ctx, shards);
      },
    };
  },
};
