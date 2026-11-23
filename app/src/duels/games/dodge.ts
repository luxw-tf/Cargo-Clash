// Top-down dodgeball. Each player roams their own half and throws straight across; first clean hit wins.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, paperRect, playerToken, rng, speedLines, table, token } from "../draw";
import { board, floor, pad } from "./kit";

const F = { x: 130, y: 130, w: 1020, h: 540 };
const MID = F.x + F.w / 2, GAP = 50, PR = 36, BR = 14, SPEED = 460, THROW = 900, CD = 0.7;

const now = () => performance.now() / 1000;
/** Quick scale pop, about 0.15 s long, t seconds after a hit. */
const pop = (t: number, a = 0.18) => (t >= 0 && t < 0.15 ? 1 + a * Math.sin((t / 0.15) * Math.PI) : 1);
/** A few cut-paper shards flung out from (x, y), t seconds after a point. */
function burst(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, seed: number): void {
  if (t < 0 || t > 0.7) return;
  const r = rng(seed), cols = [C.orange, C.lime, C.cream], out = Math.min(1, t * 5);
  ctx.save(); ctx.globalAlpha = Math.min(1, (0.7 - t) * 4); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.lineJoin = "round";
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, dist = (50 + r() * 80) * out, s = 7 + r() * 8;
    ctx.save(); ctx.translate(x + Math.cos(a) * dist, y + Math.sin(a) * dist + t * t * 160); ctx.rotate(a + t * 5);
    ctx.fillStyle = cols[i % 3]; ctx.beginPath(); ctx.moveTo(-s, -s * 0.45); ctx.lineTo(s, 0); ctx.lineTo(-s * 0.4, s * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
/** A cream ball with two inked seams. */
function seamBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, spin: number): void {
  token(ctx, x, y, r, "cream", undefined, 9);
  ctx.save(); ctx.translate(x, y); ctx.rotate(spin); ctx.strokeStyle = C.ink; ctx.lineWidth = Math.max(1.5, r * 0.11); ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(-r * 1.35, 0, r, -0.75, 0.75); ctx.stroke();
  ctx.beginPath(); ctx.arc(r * 1.35, 0, r, Math.PI - 0.75, Math.PI + 0.75); ctx.stroke();
  ctx.restore();
}

interface Ball { x: number; y: number; live: boolean; }

export const dodge: DuelDef = {
  id: "dodge",
  title: "Dodge",
  genre: "Sport",
  line: "Throw straight across. Duck what comes back.",
  firstTo: 3,
  goal: "Hit your rival with a ball before they hit you.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move" }, { keys: ["Space"], does: "throw" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move" }, { keys: ["Enter"], does: "throw" }],
  ],
  create(api) {
    const p = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    const balls: Ball[] = [{ x: 0, y: 0, live: false }, { x: 0, y: 0, live: false }];
    const cd = [0, 0];
    let over = false, endAt = -9, hurt = 0, hx = 0, hy = 0;
    const throwAt = [-9, -9];
    const minX = (i: number) => (i === 0 ? F.x + PR : MID + GAP + PR);
    const maxX = (i: number) => (i === 0 ? MID - GAP - PR : F.x + F.w - PR);

    // computer: line up with the rival and throw; sidestep an incoming ball, but only sometimes in time
    const plan = [{ t: 0, y: 400, x: 300, dodge: false, saw: false }, { t: 0, y: 400, x: 980, dodge: false, saw: false }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const me = p[i], them = p[1 - i], inb = balls[1 - i], a = plan[i];
      a.t -= dt;
      if (inb.live && !a.saw) { a.saw = true; a.t = Math.min(a.t, 0.08 + Math.random() * 0.12); }
      if (!inb.live) a.saw = false;
      if (a.t <= 0 && !(a.dodge && inb.live)) {
        a.t = 0.14 + Math.random() * 0.16;
        a.dodge = inb.live && Math.abs(inb.y - me.y) < PR + BR + 10 && Math.random() < 0.4;
        a.y = a.dodge ? me.y + (me.y < F.y + F.h / 2 ? 1 : -1) * 120 : them.y + (Math.random() - 0.5) * 60;
        a.x = i === 0 ? MID - GAP - 200 - Math.random() * 220 : MID + GAP + 200 + Math.random() * 220;
      }
      const ey = a.y - me.y, ex = a.x - me.x;
      const fire = !balls[i].live && cd[i] === 0 && Math.abs(them.y - me.y) < 40 && Math.random() < 0.03;
      return pad({ up: ey < -8, down: ey > 8, left: ex < -12, right: ex > 12, actionHit: fire });
    };
    return {
      cpu,
      resetRound() {
        p[0].x = F.x + 180; p[1].x = F.x + F.w - 180;
        p[0].y = p[1].y = F.y + F.h / 2;
        balls[0].live = balls[1].live = false; cd[0] = cd[1] = 0; over = false; endAt = -9;
      },
      update(dt, pads) {
        if (over) return;
        for (const i of [0, 1] as const) {
          const q = pads[i], ix = (q.right ? 1 : 0) - (q.left ? 1 : 0), iy = (q.down ? 1 : 0) - (q.up ? 1 : 0);
          const l = Math.hypot(ix, iy) || 1;
          p[i].x = clamp(p[i].x + (ix / l) * SPEED * dt, minX(i), maxX(i));
          p[i].y = clamp(p[i].y + (iy / l) * SPEED * dt, F.y + PR, F.y + F.h - PR);
          cd[i] = Math.max(0, cd[i] - dt);
          if (q.actionHit && !balls[i].live && cd[i] === 0) {
            Object.assign(balls[i], { x: p[i].x + (i === 0 ? 1 : -1) * (PR + BR), y: p[i].y, live: true });
            cd[i] = CD; throwAt[i] = now();
          }
        }
        for (const i of [0, 1] as const) {
          const b = balls[i], o = (1 - i) as 0 | 1;
          if (!b.live) continue;
          b.x += (i === 0 ? 1 : -1) * THROW * dt;
          if (Math.hypot(b.x - p[o].x, b.y - p[o].y) < PR + BR) { over = true; endAt = now(); hurt = o; hx = b.x; hy = b.y; api.point(i, `${PLAYER[i].name} tags ${PLAYER[o].name}`); return; }
          if (b.x < F.x - BR || b.x > F.x + F.w + BR) b.live = false;
        }
      },
      draw(ctx) {
        table(ctx, 16);
        board(ctx, F.x - 20, F.y - 20, F.w + 40, F.h + 40, 16);
        floor(ctx, F.x, F.y, F.w, F.h, "kraft", 17, 14);
        const te = now() - endAt;
        ctx.save(); boil(ctx, 17, F.x + F.w / 2, F.y + F.h / 2, 0.4);
        // the no-go band: cream hatching between two cream lines
        ctx.save(); ctx.beginPath(); ctx.rect(MID - GAP, F.y + 14, GAP * 2, F.h - 28); ctx.clip();
        ctx.strokeStyle = "rgba(243,230,207,0.5)"; ctx.lineWidth = 5; ctx.beginPath();
        for (let y = F.y - GAP * 2; y < F.y + F.h + GAP * 2; y += 22) { ctx.moveTo(MID - GAP, y); ctx.lineTo(MID + GAP, y + GAP * 2); }
        ctx.stroke(); ctx.restore();
        ctx.strokeStyle = C.cream; ctx.lineWidth = 5;
        for (const x of [MID - GAP, MID + GAP]) { ctx.beginPath(); ctx.moveTo(x, F.y + 14); ctx.lineTo(x, F.y + F.h - 14); ctx.stroke(); }
        ctx.beginPath(); ctx.arc(MID, F.y + F.h / 2, 70, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        // set pieces: the taped centre strip and each player's back line in their paper
        paperRect(ctx, MID - 7, F.y - 12, 14, F.h + 24, "cream", 20, true, { rim: 3, ink: 3, lift: 6, jag: 1.5 });
        paperRect(ctx, F.x + 26, F.y + 30, 12, F.h - 60, PLAYER[0].paper, 19, true, { rim: 3, ink: 2.5, lift: 4, jag: 1.5 });
        paperRect(ctx, F.x + F.w - 38, F.y + 30, 12, F.h - 60, PLAYER[1].paper, 21, true, { rim: 3, ink: 2.5, lift: 4, jag: 1.5 });
        for (const i of [0, 1] as const) {
          const k = pop(now() - throwAt[i], 0.14) * (over && hurt === i ? pop(te, 0.3) : 1);
          ctx.save(); boil(ctx, 22 + i, p[i].x, p[i].y);
          // ready ring when you can throw
          if (!over && !balls[i].live && cd[i] === 0) {
            ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.setLineDash([9, 7]);
            ctx.beginPath(); ctx.arc(p[i].x, p[i].y + 4, PR + 12, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
          }
          ctx.translate(p[i].x, p[i].y); ctx.scale(k, k);
          playerToken(ctx, i, 0, 0, PR);
          // the tagged player flashes cream
          if (over && hurt === i && te < 0.6 && Math.floor(te * 14) % 2 === 0) { ctx.globalAlpha = 0.7; token(ctx, 0, 0, PR, "cream", undefined, 24); }
          ctx.restore();
        }
        for (const i of [0, 1] as const) {
          const b = balls[i];
          if (!b.live) continue;
          ctx.save(); boil(ctx, 26 + i, b.x, b.y);
          speedLines(ctx, b.x, b.y, (i === 0 ? 1 : -1) * THROW, 0, BR, 200);
          seamBall(ctx, b.x, b.y, BR, b.x / BR);
          ctx.restore();
        }
        if (over) burst(ctx, hx, hy, te, 30 + hurt);
      },
    };
  },
};
