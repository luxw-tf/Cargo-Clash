import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, frameStrips, paperRect, playerToken, speedLines, table, tape, token } from "../draw";

// Air-table puck duel. Each striker stays in its own half; score in the other goal.
const T = { x: 120, y: 110, w: 1040, h: 570 };
const GOAL = 100; // half-height of the goal mouth
const SR = 36, PR = 20;
const ACCEL = 2600, MAXS = 620, FRICTION = 0.4, PUCK_MAX = 1150;

interface Body { x: number; y: number; vx: number; vy: number; }

export const puckRush: DuelDef = {
  id: "puck-rush",
  title: "Puck Rush",
  genre: "Sport",
  line: "Smack the puck into their goal.",
  firstTo: 5,
  goal: "Knock the puck into your rival's goal.",
  keys: [[{ keys: ["W", "A", "S", "D"], does: "move your striker" }], [{ keys: ["↑", "←", "↓", "→"], does: "move your striker" }]],
  create(api) {
    const s: Body[] = [{ x: 0, y: 0, vx: 0, vy: 0 }, { x: 0, y: 0, vx: 0, vy: 0 }];
    const puck: Body = { x: 0, y: 0, vx: 0, vy: 0 };
    let serveTo: 0 | 1 = Math.random() < 0.5 ? 0 : 1;
    const cy = T.y + T.h / 2;

    const steer = (b: Body, p: PadState, dt: number) => {
      const ix = (p.right ? 1 : 0) - (p.left ? 1 : 0), iy = (p.down ? 1 : 0) - (p.up ? 1 : 0);
      b.vx += ix * ACCEL * dt; b.vy += iy * ACCEL * dt;
      const f = Math.pow(FRICTION, dt * 6);
      if (!ix) b.vx *= f; if (!iy) b.vy *= f;
      const v = Math.hypot(b.vx, b.vy);
      if (v > MAXS) { b.vx *= MAXS / v; b.vy *= MAXS / v; }
    };

    // computer player: attack the puck from behind when it is on its side, otherwise guard the goal mouth.
    // It re-aims a few times a second (not every frame) so it feels like a person, not a wall.
    const aim: { x: number; y: number; t: number }[] = [{ x: 0, y: 0, t: 0 }, { x: 0, y: 0, t: 0 }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const me = s[i], a = aim[i];
      a.t -= dt;
      if (a.t <= 0) {
        a.t = 0.12 + Math.random() * 0.14;
        const mine = i === 0 ? puck.x < T.x + T.w / 2 : puck.x > T.x + T.w / 2;
        const goalX = i === 0 ? T.x + T.w + 40 : T.x - 40;          // the goal it attacks
        if (mine) {
          const dx = goalX - puck.x, dy = cy - puck.y, d = Math.hypot(dx, dy) || 1;
          a.x = puck.x - (dx / d) * (SR + PR - 6) + (Math.random() - 0.5) * 18;
          a.y = puck.y - (dy / d) * (SR + PR - 6) + (Math.random() - 0.5) * 18;
        } else {
          a.x = i === 0 ? T.x + 110 : T.x + T.w - 110;
          a.y = cy + clamp(puck.y - cy, -GOAL, GOAL) * 0.8;
        }
      }
      const ex = a.x - me.x, ey = a.y - me.y, dz = 10;
      return { up: ey < -dz, down: ey > dz, left: ex < -dz, right: ex > dz, action: false, actionHit: false, anyHit: false };
    };

    return {
      cpu,
      resetRound() {
        s[0] = { x: T.x + 140, y: cy, vx: 0, vy: 0 };
        s[1] = { x: T.x + T.w - 140, y: cy, vx: 0, vy: 0 };
        // Puck starts on the side of whoever conceded
        Object.assign(puck, { x: T.x + T.w / 2 + (serveTo === 0 ? -120 : 120), y: cy, vx: 0, vy: 0 });
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) {
          steer(s[i], pads[i], dt);
          s[i].x += s[i].vx * dt; s[i].y += s[i].vy * dt;
          const minX = i === 0 ? T.x + SR : T.x + T.w / 2 + SR;
          const maxX = i === 0 ? T.x + T.w / 2 - SR : T.x + T.w - SR;
          if (s[i].x < minX) { s[i].x = minX; s[i].vx = 0; }
          if (s[i].x > maxX) { s[i].x = maxX; s[i].vx = 0; }
          if (s[i].y < T.y + SR) { s[i].y = T.y + SR; s[i].vy = 0; }
          if (s[i].y > T.y + T.h - SR) { s[i].y = T.y + T.h - SR; s[i].vy = 0; }
        }

        // Puck
        puck.x += puck.vx * dt; puck.y += puck.vy * dt;
        const fr = Math.pow(0.82, dt); puck.vx *= fr; puck.vy *= fr;

        // Striker hits
        for (const b of s) {
          const dx = puck.x - b.x, dy = puck.y - b.y, d = Math.hypot(dx, dy);
          if (d < SR + PR && d > 0.01) {
            const nx = dx / d, ny = dy / d;
            puck.x = b.x + nx * (SR + PR); puck.y = b.y + ny * (SR + PR);
            const rel = (puck.vx - b.vx) * nx + (puck.vy - b.vy) * ny;
            if (rel < 0) { puck.vx -= 1.9 * rel * nx; puck.vy -= 1.9 * rel * ny; }
            puck.vx += b.vx * 0.35; puck.vy += b.vy * 0.35;
          }
        }
        const pv = Math.hypot(puck.vx, puck.vy);
        if (pv > PUCK_MAX) { puck.vx *= PUCK_MAX / pv; puck.vy *= PUCK_MAX / pv; }

        // Walls and goals
        if (puck.y < T.y + PR) { puck.y = T.y + PR; puck.vy = Math.abs(puck.vy); }
        if (puck.y > T.y + T.h - PR) { puck.y = T.y + T.h - PR; puck.vy = -Math.abs(puck.vy); }
        const inMouth = Math.abs(puck.y - cy) < GOAL;
        if (puck.x < T.x + PR) {
          if (inMouth && puck.x < T.x - PR) { serveTo = 0; api.point(1, `${PLAYER[1].name} scores!`); return; }
          if (!inMouth) { puck.x = T.x + PR; puck.vx = Math.abs(puck.vx); }
        }
        if (puck.x > T.x + T.w - PR) {
          if (inMouth && puck.x > T.x + T.w + PR) { serveTo = 1; api.point(0, `${PLAYER[0].name} scores!`); return; }
          if (!inMouth) { puck.x = T.x + T.w - PR; puck.vx = -Math.abs(puck.vx); }
        }
        puck.y = clamp(puck.y, T.y - 40, T.y + T.h + 40);
      },
      draw(ctx) {
        table(ctx, 2);
        const mx = T.x + T.w / 2;
        ctx.save(); boil(ctx, 3, 640, 400, 0.6);
        // cardboard rink, cream ice
        paperRect(ctx, T.x - 34, T.y - 30, T.w + 68, T.h + 60, "night", 3, true, { rim: 0, ink: 3, lift: 12 });
        frameStrips(ctx, T.x - 34, T.y - 30, T.w + 68, T.h + 60, 3);
        for (const i of [0, 1] as const) {
          // goal pockets: dark paper boxes with a cream string net
          const gx = i === 0 ? T.x - 40 : T.x + T.w - 2;
          paperRect(ctx, gx, cy - GOAL - 8, 42, GOAL * 2 + 16, PLAYER[i].paper, 40 + i, true, { rim: 3, ink: 3, lift: 4 });
          ctx.fillStyle = C.night; ctx.fillRect(gx + (i ? 2 : 10), cy - GOAL, 30, GOAL * 2);
          ctx.strokeStyle = "rgba(243,230,207,0.45)"; ctx.lineWidth = 2; ctx.beginPath();
          for (let k = 0; k <= 6; k++) { const yy = cy - GOAL + (k * GOAL * 2) / 6; ctx.moveTo(gx + (i ? 2 : 10), yy); ctx.lineTo(gx + (i ? 32 : 40), yy); }
          for (let k = 0; k <= 3; k++) { const xx = gx + (i ? 2 : 10) + k * 10; ctx.moveTo(xx, cy - GOAL); ctx.lineTo(xx, cy + GOAL); }
          ctx.stroke();
        }
        paperRect(ctx, T.x, T.y, T.w, T.h, "cream", 7, false, { ink: 3, jag: 3 });
        // markings in ink-pen orange
        ctx.strokeStyle = "rgba(255,90,31,0.75)"; ctx.lineWidth = 5; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(mx, T.y + 6); ctx.lineTo(mx, T.y + T.h - 6); ctx.stroke();
        ctx.beginPath(); ctx.arc(mx, cy, 84, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "rgba(255,90,31,0.75)"; ctx.beginPath(); ctx.arc(mx, cy, 9, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(T.x, cy, GOAL + 26, -Math.PI / 2, Math.PI / 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(T.x + T.w, cy, GOAL + 26, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
        // goal mouths cut through the board
        for (const i of [0, 1] as const) {
          const gx = i === 0 ? T.x - 4 : T.x + T.w - 4;
          ctx.fillStyle = C.night; ctx.fillRect(gx, cy - GOAL, 8, GOAL * 2);
          ctx.fillStyle = PLAYER[i].color; ctx.fillRect(gx + (i ? -4 : 8), cy - GOAL, 4, GOAL * 2);
        }
        tape(ctx, T.x - 10, T.y - 14, 120, -0.5, "a");
        tape(ctx, T.x + T.w + 10, T.y + T.h + 12, 120, -0.4, "b");
        tape(ctx, T.x + T.w + 6, T.y - 10, 100, 0.6, "lime");
        tape(ctx, T.x - 6, T.y + T.h + 10, 100, 0.5, "orange");
        ctx.restore();
        // pieces
        ctx.save(); boil(ctx, 9, puck.x, puck.y);
        speedLines(ctx, puck.x, puck.y, puck.vx, puck.vy, PR, 320);
        token(ctx, puck.x, puck.y, PR, "night", undefined, 17);
        ctx.restore();
        for (const i of [0, 1] as const) {
          ctx.save(); boil(ctx, 20 + i, s[i].x, s[i].y);
          playerToken(ctx, i, s[i].x, s[i].y, SR);
          ctx.restore();
        }
      },
    };
  },
};
