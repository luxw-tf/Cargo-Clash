import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, frameStrips, paint, paperRect, playerToken, rivals, ropeStroke, speedLines, table, tape } from "../draw";
import { clock, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

// Sumo push-out. Heavy bodies, a dash on the action key, first to shove the other off the mat.
// A dash hits hard but leaves you off balance for a moment, and the mat shrinks if the round drags.
const CX = 640, CY = 405, R = 255, BR = 40, R_MIN = 110, SHRINK_AT = 8, SHRINK_T = 20.5;
const ACCEL = 1300, MAXS = 360, DASH = 760, DASH_CD = 1.1, ACTIVE = 0.25, WOBBLE = 0.7;

interface Body { x: number; y: number; vx: number; vy: number; cd: number; fx: number; fy: number; since: number; pop: number; }

// sounds only in a real duel, never from the landing's live previews
const loud = () => typeof document === "undefined" || !document.documentElement.classList.contains("on-home");
// off balance: the stretch after a dash has spent itself, when a hit shoves you much further
const wobbly = (o: Body) => o.since >= ACTIVE && o.since < WOBBLE;

export const ringOut: DuelDef = {
  id: "ring-out",
  title: "Ring Out",
  genre: "Brawl",
  line: "Shove your rival off the mat. Dash to hit harder.",
  firstTo: 3,
  goal: "Shove your rival off the mat. A dash hits hard, but a miss leaves you wobbly.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move" }, { keys: ["Space"], does: "dash for a big hit" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move" }, { keys: ["Enter"], does: "dash for a big hit" }],
  ],
  create(api) {
    const b: Body[] = [];
    let time = 0, rad = R, hitAt = -9, hitX = 0, hitY = 0, amp = 0, said = -9, out = -9, outX = 0, outY = 0;
    const drive = (o: Body, p: PadState, dt: number) => {
      const ix = (p.right ? 1 : 0) - (p.left ? 1 : 0), iy = (p.down ? 1 : 0) - (p.up ? 1 : 0);
      const l = Math.hypot(ix, iy), grip = wobbly(o) ? 0.45 : 1;
      if (l) { o.fx = ix / l; o.fy = iy / l; o.vx += o.fx * ACCEL * grip * dt; o.vy += o.fy * ACCEL * grip * dt; }
      o.since += dt;
      const v = Math.hypot(o.vx, o.vy);
      if (v > MAXS && o.since > ACTIVE) { o.vx *= MAXS / v; o.vy *= MAXS / v; }
      o.cd = Math.max(0, o.cd - dt);
      if (p.actionHit && o.cd === 0) {
        o.vx += o.fx * DASH; o.vy += o.fy * DASH; o.cd = DASH_CD; o.since = 0;
        if (loud()) sfx.whoosh();
      }
      const f = Math.pow(0.12, dt); o.vx *= f; o.vy *= f;
    };
    // computer player: charge the rival and push them outward, dash when close and lined up, back off the edge
    const cpu = (i: 0 | 1): PadState => {
      const me = b[i], them = b[1 - i];
      if (!me || !them) return pad();
      let tx: number, ty: number;
      if (Math.hypot(me.x - CX, me.y - CY) > rad * 0.72) { tx = CX; ty = CY; }
      else {
        const ox = them.x - CX, oy = them.y - CY, ol = Math.hypot(ox, oy) || 1;
        tx = them.x + (ox / ol) * 30; ty = them.y + (oy / ol) * 30;
      }
      const ex = tx - me.x, ey = ty - me.y;
      const dx = them.x - me.x, dy = them.y - me.y, d = Math.hypot(dx, dy) || 1;
      const lined = (dx * me.fx + dy * me.fy) / d > 0.8;
      const go = me.cd === 0 && d < 170 && (lined || wobbly(them)) && Math.random() < 0.08;
      return pad({ right: ex > 8, left: ex < -8, down: ey > 8, up: ey < -8, action: go, actionHit: go });
    };
    return {
      cpu,
      resetRound() {
        b[0] = { x: CX - 120, y: CY, vx: 0, vy: 0, cd: 0, fx: 1, fy: 0, since: 9, pop: -9 };
        b[1] = { x: CX + 120, y: CY, vx: 0, vy: 0, cd: 0, fx: -1, fy: 0, since: 9, pop: -9 };
        time = 0; rad = R; said = -9;
      },
      update(dt, pads) {
        time += dt;
        const was = rad;
        rad = R - (R - R_MIN) * Math.min(1, Math.max(0, (time - SHRINK_AT) / SHRINK_T));
        if (was === R && rad < R) api.say("The mat is shrinking");
        for (const i of [0, 1] as const) { drive(b[i], pads[i], dt); b[i].x += b[i].vx * dt; b[i].y += b[i].vy * dt; }
        // Collision: equal masses, a little extra bounce so hits feel punchy; an off-balance body flies further
        const dx = b[1].x - b[0].x, dy = b[1].y - b[0].y, d = Math.hypot(dx, dy);
        if (d < BR * 2 && d > 0.01) {
          const nx = dx / d, ny = dy / d, push = (BR * 2 - d) / 2;
          b[0].x -= nx * push; b[0].y -= ny * push; b[1].x += nx * push; b[1].y += ny * push;
          const rel = (b[0].vx - b[1].vx) * nx + (b[0].vy - b[1].vy) * ny;
          if (rel > 0) {
            // two dashes meeting head-on cancel out into a softer clash
            const clash = b[0].since < ACTIVE && b[1].since < ACTIVE;
            const j = rel * (clash ? 0.55 : 1.15), k0 = wobbly(b[0]) ? 1.6 : 1, k1 = wobbly(b[1]) ? 1.6 : 1;
            b[0].vx -= j * k0 * nx; b[0].vy -= j * k0 * ny; b[1].vx += j * k1 * nx; b[1].vy += j * k1 * ny;
            if (rel > 220) {
              const t = clock();
              hitAt = t; hitX = b[0].x + nx * BR; hitY = b[0].y + ny * BR;
              // the one who got shoved harder pops
              b[k1 >= k0 ? 1 : 0].pop = t;
              if (loud()) sfx.hit(rel / 700);
              amp = rel > 520 ? Math.min(12, rel / 70) : 0;
              if (rel > 520 && t - said > 1.5) { said = t; api.say(clash ? "Clash!" : k0 > 1 || k1 > 1 ? "Caught off balance!" : "Big hit!"); }
            }
          }
        }
        // if a clash throws both out on the same frame, the one further past the rope loses
        const r0 = Math.hypot(b[0].x - CX, b[0].y - CY), r1 = Math.hypot(b[1].x - CX, b[1].y - CY);
        for (const i of (r1 > r0 ? [1, 0] : [0, 1]) as (0 | 1)[]) {
          const r = i ? r1 : r0;
          if (r > rad + BR * 0.2) {
            const w = (1 - i) as 0 | 1;
            out = clock(); outX = CX + ((b[i].x - CX) / r) * rad; outY = CY + ((b[i].y - CY) / r) * rad; b[i].pop = out;
            if (loud()) sfx.crash();
            api.point(w, `${PLAYER[i].name} is out!`);
            return;
          }
        }
      },
      draw(ctx) {
        ctx.save();
        const [sx, sy] = out > hitAt ? shake(out, 12, 0.35) : shake(hitAt, amp, 0.25);
        ctx.translate(sx, sy);
        table(ctx, 4);
        // the two rivals stand either side of the mat, like the landing
        rivals(ctx);
        ctx.save(); boil(ctx, 5, CX, CY, 0.6);
        paperRect(ctx, CX - R - 74, CY - R - 44, (R + 74) * 2, (R + 44) * 2, "night", 9, true, { rim: 0, ink: 3, lift: 12 });
        frameStrips(ctx, CX - R - 74, CY - R - 44, (R + 74) * 2, (R + 44) * 2, 9);
        // the mat: a kraft disc inside a braided rope
        ctx.fillStyle = C.shadow; ctx.beginPath(); ctx.arc(CX, CY + 8, R + 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = C.cream; ctx.beginPath(); ctx.arc(CX, CY, R + 16, 0, Math.PI * 2); ctx.fill();
        // the mat: packed kraft like a sumo ring's sand, each half leaning toward its player's colour
        paint(ctx, "kraft", CX - R, CY - R); ctx.beginPath(); ctx.arc(CX, CY, R + 4, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.16; ctx.fillStyle = C.orange; ctx.beginPath(); ctx.arc(CX, CY, R + 4, Math.PI / 2, Math.PI * 1.5); ctx.fill();
        ctx.fillStyle = C.lime; ctx.globalAlpha = 0.13; ctx.beginPath(); ctx.arc(CX, CY, R + 4, -Math.PI / 2, Math.PI / 2); ctx.fill();
        // the logo's burst, printed faintly in the middle of the mat
        ctx.globalAlpha = 0.12; ctx.fillStyle = C.ink; ctx.beginPath();
        for (let k = 0; k < 24; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 12, r = k % 2 ? 62 : 118; ctx.lineTo(CX + Math.cos(a) * r, CY + Math.sin(a) * r * 0.92); }
        ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
        // once the mat shrinks, the lost ring is inked over: off the mat is out
        if (rad < R) {
          ctx.fillStyle = "rgba(22,18,15,0.55)"; ctx.beginPath();
          ctx.arc(CX, CY, R + 4, 0, Math.PI * 2); ctx.arc(CX, CY, rad, 0, Math.PI * 2, true); ctx.fill();
        }
        ctx.strokeStyle = "rgba(255,90,31,0.7)"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(CX, CY, rad - 30, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(CX, CY, rad, 0, Math.PI * 2); ropeStroke(ctx, 18);
        // the rope flares orange where a body is close to going over
        for (const o of b) {
          if (!o) continue;
          const r = Math.hypot(o.x - CX, o.y - CY), k = (r - (rad - BR * 1.6)) / (BR * 1.8);
          if (k <= 0) continue;
          const a = Math.atan2(o.y - CY, o.x - CX);
          ctx.globalAlpha = Math.min(1, k) * (0.65 + 0.35 * Math.sin(clock() * 18));
          ctx.strokeStyle = C.orange; ctx.lineWidth = 12; ctx.lineCap = "round";
          ctx.beginPath(); ctx.arc(CX, CY, rad, a - 0.32, a + 0.32); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        // start lines, inked on
        for (const sx2 of [-50, 50]) paperRect(ctx, CX + sx2 - 5, CY - 24, 10, 48, C.ink, 70 + sx2, false, { jag: 1.5 });
        tape(ctx, CX - R - 40, CY - R - 30, 110, -0.6, "a");
        tape(ctx, CX + R + 40, CY + R + 30, 110, -0.5, "b");
        ctx.restore();
        for (const i of [0, 1] as const) {
          const o = b[i];
          // no boil on the moving bodies, so fast shoves stay smooth
          ctx.save();
          // a soft ground shadow keeps each fighter standing on the mat
          ctx.fillStyle = "rgba(22,18,15,0.32)"; ctx.beginPath(); ctx.ellipse(o.x + 4, o.y + BR * 0.72, BR * 0.95, BR * 0.34, 0, 0, Math.PI * 2); ctx.fill();
          speedLines(ctx, o.x, o.y, o.vx, o.vy, BR, 520);
          // dash-ready ring: a dashed cream cut line
          if (o.cd === 0) {
            ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.setLineDash([9, 7]);
            ctx.beginPath(); ctx.arc(o.x, o.y + 4, BR + 14, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
          }
          const k = popScale(o.pop, 0.22);
          ctx.translate(o.x, o.y); ctx.scale(k, k);
          // off balance: the token rocks
          if (wobbly(o)) ctx.rotate(Math.sin(clock() * 30) * 0.18);
          ctx.translate(-o.x, -o.y);
          // facing: a little paper arrowhead on the rim
          const ax = o.x + o.fx * (BR + 12), ay = o.y + o.fy * (BR + 12), px = -o.fy, py = o.fx;
          ctx.beginPath();
          ctx.moveTo(ax + o.fx * 16, ay + o.fy * 16); ctx.lineTo(ax + px * 13, ay + py * 13); ctx.lineTo(ax - px * 13, ay - py * 13); ctx.closePath();
          ctx.lineJoin = "round"; ctx.strokeStyle = C.cream; ctx.lineWidth = 7; ctx.stroke();
          ctx.fillStyle = PLAYER[i].color; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.stroke();
          playerToken(ctx, i, o.x, o.y, BR);
          if (wobbly(o)) {
            // three little cream wobble marks over the head
            ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.beginPath();
            for (const m of [-1, 0, 1]) { ctx.moveTo(o.x + m * 16, o.y - BR - 10 - (m ? 0 : 4)); ctx.lineTo(o.x + m * 20, o.y - BR - 22 - (m ? 0 : 4)); }
            ctx.stroke();
          }
          ctx.restore();
        }
        if (amp > 0) shards(ctx, hitX, hitY, hitAt, 7, 8, 80);
        shards(ctx, outX, outY, out, 13, 12, 120);
        ctx.restore();
      },
    };
  },
};
