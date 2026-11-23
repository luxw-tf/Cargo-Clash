// Side-on head football. Run, jump and bump the ball into the low goal cut in your rival's wall.
// Rush defends the left goal, Vex the right.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, paperRect, playerToken, rng, speedLines, table, tape, token } from "../draw";
import { board, floor, pad } from "./kit";

const WL = 140, WR = 1140, TOP = 130, GY = 650, GTOP = GY - 210, BACK = 64;
const PR = 44, BR = 22, RUN = 430, JUMP = 820, PG = 1900, BG = 1100, BMAX = 1150;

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

interface Body { x: number; y: number; vx: number; vy: number; }

export const headBall: DuelDef = {
  id: "head-ball",
  title: "Head Ball",
  genre: "Sport",
  line: "Jump, head it, and bury it in their net.",
  firstTo: 3,
  goal: "Bump the ball into your rival's goal.",
  keys: [
    [{ keys: ["A", "D"], does: "run" }, { keys: ["W", "Space"], does: "jump" }],
    [{ keys: ["←", "→"], does: "run" }, { keys: ["↑", "Enter"], does: "jump" }],
  ],
  create(api) {
    const p: Body[] = [{ x: 0, y: 0, vx: 0, vy: 0 }, { x: 0, y: 0, vx: 0, vy: 0 }];
    const b: Body = { x: 0, y: 0, vx: 0, vy: 0 };
    let over = false, spin = 0, endAt = -9, side = 0;
    const landAt = [-9, -9], hitAt = [-9, -9];
    const ground = (o: Body) => o.y >= GY - PR - 0.5;

    // computer: get on the far side of the ball from the goal it attacks, jump when it drops near,
    // and hop over it when it has rolled behind
    const cpu = (i: 0 | 1): PadState => {
      const me = p[i], d = i === 0 ? 1 : -1, dx = b.x - me.x;
      const behind = dx * d < -10;
      const tx = b.x - d * (behind ? 80 : 30);
      const near = Math.abs(dx) < 110 && b.y < me.y - 20 && b.y > me.y - 280 && b.vy > -200;
      const hop = behind && Math.abs(dx) < 150 && Math.random() < 0.3;
      return pad({ right: tx - me.x > 12, left: tx - me.x < -12, up: ground(me) && (near && Math.random() < 0.15 || hop) });
    };
    return {
      cpu,
      resetRound() {
        p[0] = { x: 360, y: GY - PR, vx: 0, vy: 0 };
        p[1] = { x: 920, y: GY - PR, vx: 0, vy: 0 };
        Object.assign(b, { x: 640, y: 240, vx: (Math.random() - 0.5) * 240, vy: 0 });
        over = false; endAt = -9;
      },
      update(dt, pads) {
        if (over) return;
        for (const i of [0, 1] as const) {
          const o = p[i], q = pads[i];
          o.vx = ((q.right ? 1 : 0) - (q.left ? 1 : 0)) * RUN;
          if ((q.up || q.actionHit) && ground(o)) o.vy = -JUMP;
          o.vy += PG * dt; o.x += o.vx * dt; o.y += o.vy * dt;
          if (o.y > GY - PR) { if (o.vy > 300) landAt[i] = now(); o.y = GY - PR; o.vy = 0; }
          o.x = clamp(o.x, WL + PR, WR - PR);
        }
        // players shove each other apart sideways
        const sep = p[1].x - p[0].x, dy = p[1].y - p[0].y;
        if (Math.hypot(sep, dy) < PR * 2 && Math.abs(sep) < PR * 2) {
          const push = (PR * 2 - Math.abs(sep)) / 2 * Math.sign(sep || 1);
          p[0].x = clamp(p[0].x - push, WL + PR, WR - PR); p[1].x = clamp(p[1].x + push, WL + PR, WR - PR);
        }
        b.vy += BG * dt; b.x += b.vx * dt; b.y += b.vy * dt;
        for (const i of [0, 1] as const) {
          const o = p[i], dx = b.x - o.x, dy2 = b.y - o.y, dd = Math.hypot(dx, dy2);
          if (dd < PR + BR && dd > 0.01) {
            const nx = dx / dd, ny = dy2 / dd;
            b.x = o.x + nx * (PR + BR); b.y = o.y + ny * (PR + BR);
            const rel = (b.vx - o.vx) * nx + (b.vy - o.vy) * ny;
            if (rel < 0) { b.vx -= 1.7 * rel * nx; b.vy -= 1.7 * rel * ny; if (rel < -150) hitAt[i] = now(); }
            b.vx += o.vx * 0.45; b.vy += o.vy * 0.3 - 60;
          }
        }
        const v = Math.hypot(b.vx, b.vy);
        if (v > BMAX) { b.vx *= BMAX / v; b.vy *= BMAX / v; }
        if (b.y > GY - BR) { b.y = GY - BR; b.vy = -Math.abs(b.vy) * 0.72; b.vx *= Math.pow(0.5, dt); }
        if (b.y < TOP + BR) { b.y = TOP + BR; b.vy = Math.abs(b.vy) * 0.8; }
        // walls are open below the crossbar; the goal box has a back and a roof
        const low = b.y > GTOP + BR * 0.5;
        if (b.x < WL + BR && !low) { b.x = WL + BR; b.vx = Math.abs(b.vx) * 0.85; }
        if (b.x > WR - BR && !low) { b.x = WR - BR; b.vx = -Math.abs(b.vx) * 0.85; }
        if (b.x < BACK + BR) { b.x = BACK + BR; b.vx = Math.abs(b.vx) * 0.5; }
        if (b.x > 1280 - BACK - BR) { b.x = 1280 - BACK - BR; b.vx = -Math.abs(b.vx) * 0.5; }
        if ((b.x < WL || b.x > WR) && b.y < GTOP + BR) { b.y = GTOP + BR; b.vy = Math.abs(b.vy); }
        spin += (b.vx * dt) / BR;
        if (b.x < WL - BR) { over = true; endAt = now(); side = 0; api.point(1, `${PLAYER[1].name} scores`); }
        else if (b.x > WR + BR) { over = true; endAt = now(); side = 1; api.point(0, `${PLAYER[0].name} scores`); }
      },
      draw(ctx) {
        table(ctx, 14);
        board(ctx, 110, 118, 1060, 562, 14);
        const te = now() - endAt;
        // night sky: a faint cream moon and a few cut stars
        ctx.save(); boil(ctx, 80, 930, 250, 0.5); ctx.globalAlpha = 0.6;
        ctx.beginPath(); ctx.arc(930, 250, 62, 0.35 * Math.PI, 1.65 * Math.PI); ctx.arc(958, 238, 52, 1.55 * Math.PI, 0.45 * Math.PI, true); ctx.closePath();
        ctx.fillStyle = C.cream; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
        ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = C.cream;
        for (const [x, y, r] of [[300, 210, 9], [520, 170, 6], [760, 290, 7]]) {
          ctx.beginPath(); ctx.moveTo(x, y - r * 1.6); ctx.lineTo(x + r * 0.4, y); ctx.lineTo(x, y + r * 1.6); ctx.lineTo(x - r * 0.4, y); ctx.closePath(); ctx.fill();
          ctx.beginPath(); ctx.moveTo(x - r * 1.6, y); ctx.lineTo(x, y + r * 0.4); ctx.lineTo(x + r * 1.6, y); ctx.lineTo(x, y - r * 0.4); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
        // the ground: a kraft strip with a cream touchline and halfway mark
        floor(ctx, WL - 14, GY, WR - WL + 28, 26, "kraft", 66);
        ctx.save(); boil(ctx, 66, 640, GY + 13, 0.4); ctx.fillStyle = C.cream;
        ctx.fillRect(WL, GY + 3, WR - WL, 4); ctx.fillRect(637, GY + 3, 6, 18); ctx.restore();
        // goals: a cream backing, an ink mesh net, and a frame of the defender's paper; it shakes on a goal
        for (const i of [0, 1] as const) {
          const gx = i === 0 ? BACK : WR, gw = WL - BACK, shake = over && side === i && te < 0.5 ? (0.5 - te) * 10 : 0;
          ctx.save(); boil(ctx, 60 + i, gx + gw / 2, (GTOP + GY) / 2, 0.6); ctx.translate(Math.sin(te * 70) * shake, 0);
          paperRect(ctx, (i === 0 ? WL : WR) - 7, TOP, 14, GTOP - TOP, "kraft", 62 + i, true, { rim: 2, ink: 2.5, lift: 4, jag: 1.5 });
          paperRect(ctx, gx, GTOP, gw, GY - GTOP, "cream", 64 + i, false, { ink: 2, jag: 2 });
          ctx.save(); ctx.beginPath(); ctx.rect(gx, GTOP, gw, GY - GTOP); ctx.clip();
          ctx.strokeStyle = "rgba(22,18,15,0.6)"; ctx.lineWidth = 1.6; ctx.beginPath();
          for (let o = -gw; o < GY - GTOP + gw; o += 13) { ctx.moveTo(gx, GTOP + o); ctx.lineTo(gx + gw, GTOP + o + gw); ctx.moveTo(gx, GTOP + o + gw); ctx.lineTo(gx + gw, GTOP + o); }
          ctx.stroke(); ctx.restore();
          paperRect(ctx, (i === 0 ? gx : gx + gw) - 7, GTOP, 14, GY - GTOP, PLAYER[i].paper, 66 + i, true, { rim: 3, ink: 3, lift: 5, jag: 1.5 });
          paperRect(ctx, gx - 8, GTOP - 8, gw + 16, 16, PLAYER[i].paper, 68 + i, true, { rim: 3, ink: 3, lift: 5, jag: 1.5 });
          ctx.restore();
        }
        tape(ctx, WL + 40, GY + 14, 90, -0.3, "orange");
        tape(ctx, WR - 40, GY + 14, 90, 0.3, "lime");
        // players: a pop on a header, a short squash on landing (anchored at the feet)
        for (const i of [0, 1] as const) {
          const o = p[i], tl = now() - landAt[i], q = tl >= 0 && tl < 0.15 ? Math.sin((tl / 0.15) * Math.PI) * 0.2 : 0;
          const k = pop(now() - hitAt[i], 0.14);
          ctx.save(); boil(ctx, 70 + i, o.x, o.y);
          ctx.translate(o.x, o.y + PR); ctx.scale(k * (1 + q), k * (1 - q)); playerToken(ctx, i, 0, -PR, PR);
          ctx.restore();
        }
        ctx.save(); boil(ctx, 72, b.x, b.y);
        speedLines(ctx, b.x, b.y, b.vx, b.vy, BR, 420);
        seamBall(ctx, b.x, b.y, BR, spin);
        ctx.restore();
        if (over) burst(ctx, side === 0 ? (BACK + WL) / 2 : (WR + 1280 - BACK) / 2, (GTOP + GY) / 2, te, 90 + side);
      },
    };
  },
};
