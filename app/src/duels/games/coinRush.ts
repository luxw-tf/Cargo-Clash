import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, paint, playerToken, speedLines, table, token } from "../draw";
import { board, clock, floor, pad, shake } from "./kit";
import { sfx } from "../../ui/sound";

// Coin grab. Coins pop up around the lot; bank 8 first. Dash into your rival to knock one of theirs loose
// (two when they have 5 or more, so the leader is the one at risk). Now and then a gold coin worth 2 drops in the middle.
const A = { x: 160, y: 150, w: 960, h: 520 };
const R = 32, CR = 14, SPEED = 320, DASH = 820, DASH_T = 0.16, DASH_CD = 1, GOAL = 8, MAX = 4, RICH = 5, GOLD_EVERY = 6;
interface Body { x: number; y: number; vx: number; vy: number; fx: number; fy: number; cd: number; dash: number; hit: boolean; pop: number; }
interface Coin { x: number; y: number; vx: number; vy: number; s: number; t0: number; gold: boolean; }
interface Shard { x: number; y: number; vx: number; vy: number; s: number; c: string; t0: number; }

const now = () => performance.now() / 1000;
// sounds only in a real duel, never from the landing's live previews
const loud = () => typeof document === "undefined" || !document.documentElement.classList.contains("on-home");
// a quick 0.15 s scale pop around (x, y)
const pop = (ctx: CanvasRenderingContext2D, t0: number, x: number, y: number) => {
  const a = now() - t0, k = a < 0.15 ? 1 + 0.25 * Math.sin((a / 0.15) * Math.PI) : 1;
  ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y);
};
// cut-paper shards, timed on the wall clock so they keep flying while the runner pauses
const burst = (x: number, y: number, n: number, cols: string[], v0 = 220): Shard[] => Array.from({ length: n }, (_, k) => {
  const a = Math.random() * Math.PI * 2, v = v0 + Math.random() * v0 * 1.5;
  return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 5 + Math.random() * 7, c: cols[k % cols.length], t0: now() };
});
const drawShards = (ctx: CanvasRenderingContext2D, list: Shard[]) => {
  for (const s of list) {
    const age = now() - s.t0; if (age > 0.7) continue;
    const k = (1 - Math.exp(-age * 5)) / 5;
    ctx.save(); ctx.globalAlpha = Math.min(1, (0.7 - age) * 4);
    ctx.translate(s.x + s.vx * k, s.y + s.vy * k + 90 * age * age); ctx.rotate(s.vx + age * 7);
    ctx.beginPath(); ctx.moveTo(-s.s, -s.s * 0.4); ctx.lineTo(s.s, -s.s * 0.15); ctx.lineTo(-s.s * 0.2, s.s * 0.6); ctx.closePath();
    ctx.fillStyle = s.c; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }
};
// one loose coin: a punched cream disc (orange for gold) with an embossed kraft ring and a glint,
// bright enough to read on the dark court
const coin = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, seed: number, gold = false) => {
  token(ctx, x, y, r, gold ? "orange" : "cream", undefined, 100 + (seed % 7));
  ctx.lineWidth = 2.5; ctx.strokeStyle = C.kraftDark; ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1.5; ctx.strokeStyle = C.cream; ctx.beginPath(); ctx.arc(x - 1, y - 1.5, r * 0.6, Math.PI * 1.05, Math.PI * 1.6); ctx.stroke();
  const g = 2.5 + Math.max(0, Math.sin(now() * 3 + seed)) * 3, gx = x - r * 0.42, gy = y - r * 0.45;
  ctx.fillStyle = gold ? C.cream : C.white; ctx.beginPath();
  ctx.moveTo(gx, gy - g); ctx.lineTo(gx + g * 0.3, gy); ctx.lineTo(gx, gy + g); ctx.lineTo(gx - g * 0.3, gy); ctx.closePath(); ctx.fill();
};

export const coinRush: DuelDef = {
  id: "coin-rush",
  title: "Coin Rush",
  genre: "Brawl",
  line: "Grab coins first. Dash to knock theirs loose.",
  firstTo: 3,
  goal: "Bank 8 coins first. Dash into your rival to knock coins loose; gold coins count double.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move" }, { keys: ["Space"], does: "dash and knock coins loose" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move" }, { keys: ["Enter"], does: "dash and knock coins loose" }],
  ],
  create(api) {
    const b: Body[] = [];
    const bank = [0, 0];
    let coins: Coin[] = [], spawn = 0, seed = 1, said = false, shards: Shard[] = [], gold = GOLD_EVERY, hitAt = -9;
    const banked = [-9, -9];
    const drop = (x: number, y: number, vx = 0, vy = 0, g = false) =>
      coins.push({ x: clamp(x, A.x + CR + 6, A.x + A.w - CR - 6), y: clamp(y, A.y + CR + 6, A.y + A.h - CR - 6), vx, vy, s: seed++, t0: now(), gold: g });
    // computer player: go for the coin it can reach before the rival; shoulder-charge a richer rival close by
    const cpu = (i: 0 | 1): PadState => {
      const me = b[i], them = b[1 - i];
      if (!me || !them) return pad();
      let tx = me.x, ty = me.y, best = Infinity;
      for (const c of coins) {
        const s = Math.hypot(c.x - me.x, c.y - me.y) * 1.4 - Math.hypot(c.x - them.x, c.y - them.y) * 0.4 - (c.gold ? 160 : 0);
        if (s < best) { best = s; tx = c.x; ty = c.y; }
      }
      const d = Math.hypot(them.x - me.x, them.y - me.y);
      const charge = bank[1 - i] > 0 && bank[1 - i] >= bank[i] && d < 200;
      if (charge) { tx = them.x; ty = them.y; }
      const ex = tx - me.x, ey = ty - me.y;
      const hit = me.cd === 0 && (charge ? d < 150 : Math.hypot(ex, ey) > 260) && Math.random() < 0.12;
      return pad({ right: ex > 6, left: ex < -6, down: ey > 6, up: ey < -6, action: hit, actionHit: hit });
    };
    return {
      cpu,
      resetRound() {
        b[0] = { x: A.x + 200, y: A.y + A.h / 2, vx: 0, vy: 0, fx: 1, fy: 0, cd: 0, dash: 0, hit: false, pop: -9 };
        b[1] = { x: A.x + A.w - 200, y: A.y + A.h / 2, vx: 0, vy: 0, fx: -1, fy: 0, cd: 0, dash: 0, hit: false, pop: -9 };
        bank[0] = bank[1] = 0; coins = []; spawn = 0.4; said = false; shards = []; gold = GOLD_EVERY;
        drop(640, A.y + A.h / 2);
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) {
          const o = b[i], p = pads[i];
          const ix = (p.right ? 1 : 0) - (p.left ? 1 : 0), iy = (p.down ? 1 : 0) - (p.up ? 1 : 0), l = Math.hypot(ix, iy);
          if (l) { o.fx = ix / l; o.fy = iy / l; }
          o.cd = Math.max(0, o.cd - dt); o.dash = Math.max(0, o.dash - dt);
          if (p.actionHit && o.cd === 0) { o.cd = DASH_CD; o.dash = DASH_T; o.hit = false; if (loud()) sfx.whoosh(); }
          const s = o.dash > 0 ? DASH : l ? SPEED : 0, ux = o.dash > 0 || !l ? o.fx : ix / l, uy = o.dash > 0 || !l ? o.fy : iy / l;
          const k = Math.min(1, dt * (o.dash > 0 ? 30 : 10));
          o.vx += (ux * s - o.vx) * k; o.vy += (uy * s - o.vy) * k;
          o.x = clamp(o.x + o.vx * dt, A.x + R, A.x + A.w - R); o.y = clamp(o.y + o.vy * dt, A.y + R, A.y + A.h - R);
        }
        const dx = b[1].x - b[0].x, dy = b[1].y - b[0].y, d = Math.hypot(dx, dy);
        if (d < R * 2 + 4 && d > 0.01) {
          const nx = dx / d, ny = dy / d, m = Math.max(0, (R * 2 - d) / 2);
          b[0].x -= nx * m; b[0].y -= ny * m; b[1].x += nx * m; b[1].y += ny * m;
          for (const i of [0, 1] as const) {
            const me = b[i], them = b[1 - i], sgn = i ? -1 : 1;
            if (me.dash > 0 && !me.hit) {
              me.hit = true; me.dash = 0;
              them.vx += nx * sgn * 600; them.vy += ny * sgn * 600;
              them.pop = now();
              shards.push(...burst((me.x + them.x) / 2, (me.y + them.y) / 2, 9, [C.orange, C.lime, C.cream], 260));
              hitAt = clock();
              if (loud()) sfx.hit(1);
              // the richer the rival, the more spills: two coins once they hold five or more
              const n = Math.min(bank[1 - i], bank[1 - i] >= RICH ? 2 : 1);
              for (let k = 0; k < n; k++) {
                bank[1 - i]--;
                const a = Math.random() * Math.PI * 2;
                drop(them.x + Math.cos(a) * 70, them.y + Math.sin(a) * 70, Math.cos(a) * 260, Math.sin(a) * 260);
              }
              if (n && !said) { said = true; api.say(`${PLAYER[i].name} knocks ${n === 2 ? "two coins" : "a coin"} loose`); }
            }
          }
        }
        // a gold coin, worth two, drops near the middle every few seconds when there isn't one out
        if ((gold -= dt) <= 0 && !coins.some((c) => c.gold)) {
          gold = GOLD_EVERY;
          drop(640 + (Math.random() - 0.5) * 360, A.y + A.h / 2 + (Math.random() - 0.5) * 240, 0, 0, true);
        }
        if ((spawn -= dt) <= 0 && coins.filter((c) => !c.gold).length < MAX) {
          spawn = 0.5 + Math.random() * 0.4;
          drop(A.x + 60 + Math.random() * (A.w - 120), A.y + 60 + Math.random() * (A.h - 120));
        }
        for (const c of coins) {
          c.x = clamp(c.x + c.vx * dt, A.x + CR, A.x + A.w - CR); c.y = clamp(c.y + c.vy * dt, A.y + CR, A.y + A.h - CR);
          const f = Math.pow(0.02, dt); c.vx *= f; c.vy *= f;
        }
        shards = shards.filter((sh) => now() - sh.t0 < 0.7);
        for (const i of [0, 1] as const) {
          const o = b[i];
          coins = coins.filter((c) => {
            // a coin still skidding can't be caught by the one who lost it in the same instant;
            // if both reach it on the same frame, the nearer one takes it
            const d = Math.hypot(c.x - o.x, c.y - o.y), other = b[1 - i];
            if (Math.hypot(c.vx, c.vy) > 120 || d > R + CR || Math.hypot(c.x - other.x, c.y - other.y) < d) return true;
            bank[i] = Math.min(GOAL, bank[i] + (c.gold ? 2 : 1)); banked[i] = o.pop = now();
            shards.push(...burst(c.x, c.y, c.gold ? 10 : 5, c.gold ? [C.orange, C.cream] : [C.kraft, C.cream], c.gold ? 220 : 160));
            if (loud()) sfx.pickup();
            return false;
          });
          if (bank[i] >= GOAL) { if (loud()) sfx.score(); api.point(i, `${PLAYER[i].name} banks ${GOAL} coins`); return; }
        }
      },
      draw(ctx) {
        ctx.save();
        const [shx, shy] = shake(hitAt, 7, 0.22);
        ctx.translate(shx, shy);
        table(ctx, 91);
        board(ctx, A.x - 14, A.y - 14, A.w + 28, A.h + 28, 92);
        floor(ctx, A.x, A.y, A.w, A.h, "road", 93, 16);
        // lot markings: a dashed cream centre line and two parking bays
        ctx.save(); boil(ctx, 93, 640, A.y + A.h / 2, 0.4);
        ctx.strokeStyle = "rgba(243,230,207,0.7)"; ctx.lineWidth = 5;
        ctx.setLineDash([30, 24]); ctx.beginPath(); ctx.moveTo(A.x + 40, A.y + A.h / 2); ctx.lineTo(A.x + A.w - 40, A.y + A.h / 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.lineWidth = 4; ctx.strokeStyle = "rgba(243,230,207,0.35)";
        for (const x of [A.x + 140, A.x + A.w - 140]) ctx.strokeRect(x - 60, A.y + A.h / 2 - 70, 120, 140);
        ctx.restore();
        for (const c of coins) {
          const y = c.y + Math.sin(now() * 4 + c.s) * 2.5;
          ctx.save(); boil(ctx, 100 + (c.s % 9), c.x, y); pop(ctx, c.t0, c.x, y);
          if (c.gold) {
            // gold: bigger, orange, with a slow cream halo so it reads from across the lot
            ctx.strokeStyle = C.cream; ctx.lineWidth = 3; ctx.globalAlpha = 0.5 + 0.3 * Math.sin(now() * 5);
            ctx.beginPath(); ctx.arc(c.x, y, CR * 1.35 + 9, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
          }
          coin(ctx, c.x, y, c.gold ? CR * 1.35 : CR, c.s, c.gold);
          ctx.restore();
        }
        for (const i of [0, 1] as const) {
          const o = b[i];
          ctx.save(); boil(ctx, 94 + i, o.x, o.y); pop(ctx, o.pop, o.x, o.y);
          speedLines(ctx, o.x, o.y, o.vx, o.vy, R, 500);
          playerToken(ctx, i, o.x, o.y, R);
          ctx.restore();
          // the count rides with the player too: eight small notches in an arc over the token
          for (let k = 0; k < GOAL; k++) {
            const a = -Math.PI / 2 + (k - (GOAL - 1) / 2) * 0.24, px = o.x + Math.cos(a) * (R + 13), py = o.y + Math.sin(a) * (R + 13);
            ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2);
            if (k < bank[i]) { ctx.fillStyle = C.kraft; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.stroke(); }
            else { ctx.fillStyle = "rgba(22,18,15,0.35)"; ctx.fill(); }
          }
          // the bank: a stack of coins beside the player's bottom corner, ghost slots for the ones still to win
          const sx = i ? A.x + A.w + 62 : A.x - 62, base = A.y + A.h - 12;
          ctx.save(); boil(ctx, 96 + i, sx, base, 0.6);
          ctx.fillStyle = C.shadow; ctx.beginPath(); ctx.ellipse(sx + 3, base + 8, 24, 9, 0, 0, Math.PI * 2); ctx.fill();
          for (let k = 0; k < GOAL; k++) {
            const y = base - k * 9;
            if (k >= bank[i]) {
              ctx.strokeStyle = "rgba(243,230,207,0.28)"; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
              ctx.beginPath(); ctx.ellipse(sx, y, 20, 7, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
              continue;
            }
            ctx.save(); if (k === bank[i] - 1) pop(ctx, banked[i], sx, y);
            ctx.fillStyle = C.kraftDark; ctx.strokeStyle = C.ink; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(sx, y + 5, 20, 7, 0, 0, Math.PI); ctx.lineTo(sx - 20, y); ctx.ellipse(sx, y, 20, 7, 0, Math.PI, 0, true); ctx.closePath(); ctx.fill(); ctx.stroke();
            paint(ctx, "kraft", sx - 20, y - 7); ctx.beginPath(); ctx.ellipse(sx, y, 20, 7, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.strokeStyle = C.kraftDark; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(sx, y, 12, 4, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.restore();
          }
          ctx.restore();
        }
        drawShards(ctx, shards);
        ctx.restore();
      },
    };
  },
};
