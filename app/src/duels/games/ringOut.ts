import { DuelDef, PadState } from "../types";
const pad = (o: Partial<PadState> = {}): PadState => ({ up: false, down: false, left: false, right: false, action: false, actionHit: false, anyHit: false, ...o });

import { C, PLAYER, boil, frameStrips, paint, paperRect, playerToken, rivals, ropeStroke, table, tape } from "../draw";

// Sumo push-out. Heavy bodies, a dash on the action key, first to shove the other off the mat.
const CX = 640, CY = 405, R = 255, BR = 40;
const ACCEL = 1300, MAXS = 360, DASH = 760, DASH_CD = 1.1;

interface Body { x: number; y: number; vx: number; vy: number; cd: number; fx: number; fy: number; }

export const ringOut: DuelDef = {
  id: "ring-out",
  title: "Ring Out",
  genre: "Arena",
  line: "Shove your rival off the mat. Dash to hit harder.",
  firstTo: 3,
  goal: "Shove your rival off the mat.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move" }, { keys: ["Space"], does: "dash for a big hit" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move" }, { keys: ["Enter"], does: "dash for a big hit" }],
  ],
  create(api) {
    const b: Body[] = [];
    const drive = (o: Body, p: PadState, dt: number) => {
      const ix = (p.right ? 1 : 0) - (p.left ? 1 : 0), iy = (p.down ? 1 : 0) - (p.up ? 1 : 0);
      const l = Math.hypot(ix, iy);
      if (l) { o.fx = ix / l; o.fy = iy / l; o.vx += o.fx * ACCEL * dt; o.vy += o.fy * ACCEL * dt; }
      const v = Math.hypot(o.vx, o.vy);
      if (v > MAXS && o.cd < DASH_CD - 0.25) { o.vx *= MAXS / v; o.vy *= MAXS / v; }
      o.cd = Math.max(0, o.cd - dt);
      if (p.actionHit && o.cd === 0) { o.vx += o.fx * DASH; o.vy += o.fy * DASH; o.cd = DASH_CD; }
      const f = Math.pow(0.12, dt); o.vx *= f; o.vy *= f;
    };
    // computer player: charge the rival and push them outward, dash when close, back off the edge
    const cpu = (i: 0 | 1): PadState => {
      const me = b[i], them = b[1 - i];
      if (!me || !them) return pad();
      let tx: number, ty: number;
      if (Math.hypot(me.x - CX, me.y - CY) > R * 0.72) { tx = CX; ty = CY; }
      else {
        const ox = them.x - CX, oy = them.y - CY, ol = Math.hypot(ox, oy) || 1;
        tx = them.x + (ox / ol) * 30; ty = them.y + (oy / ol) * 30;
      }
      const ex = tx - me.x, ey = ty - me.y;
      const close = Math.hypot(them.x - me.x, them.y - me.y) < 170;
      return pad({ right: ex > 8, left: ex < -8, down: ey > 8, up: ey < -8, actionHit: close && me.cd === 0 && Math.random() < 0.06 });
    };
    return {
      cpu,
      resetRound() {
        b[0] = { x: CX - 120, y: CY, vx: 0, vy: 0, cd: 0, fx: 1, fy: 0 };
        b[1] = { x: CX + 120, y: CY, vx: 0, vy: 0, cd: 0, fx: -1, fy: 0 };
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) { drive(b[i], pads[i], dt); b[i].x += b[i].vx * dt; b[i].y += b[i].vy * dt; }
        // Collision: equal masses, a little extra bounce so hits feel punchy
        const dx = b[1].x - b[0].x, dy = b[1].y - b[0].y, d = Math.hypot(dx, dy);
        if (d < BR * 2 && d > 0.01) {
          const nx = dx / d, ny = dy / d, push = (BR * 2 - d) / 2;
          b[0].x -= nx * push; b[0].y -= ny * push; b[1].x += nx * push; b[1].y += ny * push;
          const rel = (b[0].vx - b[1].vx) * nx + (b[0].vy - b[1].vy) * ny;
          if (rel > 0) {
            const j = rel * 1.15;
            b[0].vx -= j * nx; b[0].vy -= j * ny; b[1].vx += j * nx; b[1].vy += j * ny;
            if (rel > 500) api.say("Big hit!");
          }
        }
        for (const i of [0, 1] as const) {
          if (Math.hypot(b[i].x - CX, b[i].y - CY) > R + BR * 0.2) {
            const w = (1 - i) as 0 | 1;
            api.point(w, `${PLAYER[i].name} is out!`);
            return;
          }
        }
      },
      draw(ctx) {
        table(ctx, 4);
        // the two rivals stand either side of the mat, like the landing
        rivals(ctx);
        ctx.save(); boil(ctx, 5, CX, CY, 0.6);
        paperRect(ctx, CX - R - 74, CY - R - 44, (R + 74) * 2, (R + 44) * 2, "night", 9, true, { rim: 0, ink: 3, lift: 12 });
        frameStrips(ctx, CX - R - 74, CY - R - 44, (R + 74) * 2, (R + 44) * 2, 9);
        // the mat: a kraft disc inside a braided rope
        ctx.fillStyle = C.shadow; ctx.beginPath(); ctx.arc(CX, CY + 8, R + 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = C.cream; ctx.beginPath(); ctx.arc(CX, CY, R + 16, 0, Math.PI * 2); ctx.fill();
        paint(ctx, "cream", CX - R, CY - R); ctx.beginPath(); ctx.arc(CX, CY, R + 4, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(255,90,31,0.7)"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(CX, CY, R - 30, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(CX, CY, R, 0, Math.PI * 2); ropeStroke(ctx, 18);
        // start lines, inked on
        for (const sx of [-50, 50]) paperRect(ctx, CX + sx - 5, CY - 24, 10, 48, C.ink, 70 + sx, false, { jag: 1.5 });
        tape(ctx, CX - R - 40, CY - R - 30, 110, -0.6, "a");
        tape(ctx, CX + R + 40, CY + R + 30, 110, -0.5, "b");
        ctx.restore();
        for (const i of [0, 1] as const) {
          const o = b[i];
          ctx.save(); boil(ctx, 30 + i, o.x, o.y);
          // dash-ready ring: a dashed cream cut line
          if (o.cd === 0) {
            ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.setLineDash([9, 7]);
            ctx.beginPath(); ctx.arc(o.x, o.y + 4, BR + 14, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
          }
          // facing: a little paper arrowhead on the rim
          const ax = o.x + o.fx * (BR + 12), ay = o.y + o.fy * (BR + 12), px = -o.fy, py = o.fx;
          ctx.beginPath();
          ctx.moveTo(ax + o.fx * 16, ay + o.fy * 16); ctx.lineTo(ax + px * 13, ay + py * 13); ctx.lineTo(ax - px * 13, ay - py * 13); ctx.closePath();
          ctx.lineJoin = "round"; ctx.strokeStyle = C.cream; ctx.lineWidth = 7; ctx.stroke();
          ctx.fillStyle = PLAYER[i].color; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.stroke();
          playerToken(ctx, i, o.x, o.y, BR);
          ctx.restore();
        }
      },
    };
  },
};
