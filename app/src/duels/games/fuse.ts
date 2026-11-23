import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, label, paperRect, playerToken, rng, speedLines, table, tick, token } from "../draw";
import { board, clock, floor, pad, shake, shards as burstAt } from "./kit";
import { sfx } from "../../ui/sound";

// Hot potato. Tag your rival to hand over the lit bomb; whoever holds it when the fuse runs out loses.
// A tag knocks the two apart and leaves the new holder dazed for a beat, so the passer can get clear.
const A = { x: 100, y: 140, w: 1080, h: 530 };
const R = 34, BR = 24, SPEED = 300, DASH = 820, DASH_T = 0.16, DASH_CD = 1, IMMUNE = 0.6, DAZE = 0.3, KNOCK = 620;
interface Body { x: number; y: number; vx: number; vy: number; fx: number; fy: number; cd: number; dash: number; pop: number; daze: number; }
interface Shard { x: number; y: number; vx: number; vy: number; s: number; c: string; t0: number; }

const now = () => performance.now() / 1000;
// sounds only in a real duel, never from the landing's live previews
const loud = () => typeof document === "undefined" || !document.documentElement.classList.contains("on-home");
// a quick 0.15 s scale pop around (x, y)
const pop = (ctx: CanvasRenderingContext2D, t0: number, x: number, y: number, amt = 0.25) => {
  const a = now() - t0, k = a < 0.15 ? 1 + amt * Math.sin((a / 0.15) * Math.PI) : 1;
  ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y);
};
// cut-paper shards, timed on the wall clock so they keep flying while the runner pauses on the point
const burst = (x: number, y: number, n: number): Shard[] => Array.from({ length: n }, (_, k) => {
  const a = Math.random() * Math.PI * 2, v = 260 + Math.random() * 420;
  return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 7 + Math.random() * 10, c: [C.orange, C.cream, C.lime, C.ink][k % 4], t0: now() };
});
const drawShards = (ctx: CanvasRenderingContext2D, list: Shard[]) => {
  for (const s of list) {
    const age = now() - s.t0; if (age > 1) continue;
    const k = (1 - Math.exp(-age * 5)) / 5;
    ctx.save(); ctx.globalAlpha = Math.min(1, (1 - age) * 4);
    ctx.translate(s.x + s.vx * k, s.y + s.vy * k + 90 * age * age); ctx.rotate(s.vx + age * 7);
    ctx.beginPath(); ctx.moveTo(-s.s, -s.s * 0.4); ctx.lineTo(s.s, -s.s * 0.15); ctx.lineTo(-s.s * 0.2, s.s * 0.6); ctx.closePath();
    ctx.fillStyle = s.c; ctx.fill(); ctx.strokeStyle = s.c === C.ink ? C.cream : C.ink; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }
};

export const fuse: DuelDef = {
  id: "fuse",
  title: "Fuse",
  genre: "Brawl",
  line: "Pass the lit bomb before it blows.",
  firstTo: 3,
  goal: "Tag your rival to pass the bomb; don't be holding it when it blows. A tag knocks you both apart.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move" }, { keys: ["Space"], does: "dash" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move" }, { keys: ["Enter"], does: "dash" }],
  ],
  create(api) {
    const b: Body[] = [];
    let carrier: 0 | 1 = 0, total = 8, left = 8, immune = 0, said = false, passed = -9;
    let boom: { x: number; y: number; t0: number } | null = null, shards: Shard[] = [], tagAt = -9, tagX = 0, tagY = 0;
    const cpu = (i: 0 | 1): PadState => {
      const me = b[i], them = b[1 - i];
      if (!me || !them) return pad();
      const dx = them.x - me.x, dy = them.y - me.y, d = Math.hypot(dx, dy) || 1;
      let ax: number, ay: number;
      if (carrier === i) { ax = dx + them.vx * 0.25; ay = dy + them.vy * 0.25; }
      else { // flee, pulled back toward the middle when near a wall
        const cx = A.x + A.w / 2 - me.x, cy = A.y + A.h / 2 - me.y;
        const wall = Math.max(Math.abs(cx) / (A.w / 2), Math.abs(cy) / (A.h / 2));
        ax = -dx / d + (cx / 300) * wall * wall * 2.2 + (-dy / d) * 0.5; ay = -dy / d + (cy / 300) * wall * wall * 2.2 + (dx / d) * 0.5;
      }
      const l = Math.hypot(ax, ay) || 1;
      const hit = me.cd === 0 && d < (carrier === i ? 210 : 120) && Math.random() < 0.15;
      return pad({ right: ax / l > 0.3, left: ax / l < -0.3, down: ay / l > 0.3, up: ay / l < -0.3, action: hit, actionHit: hit });
    };
    // the bomb rides just above the holder, or beside them when they hug the top wall
    const bombAt = () => {
      const o = b[carrier];
      return o.y - R - 30 >= A.y + 70 ? { x: o.x, y: o.y - R - 30 } : { x: o.x + (o.x < 640 ? 1 : -1) * (R + 30), y: o.y + 6 };
    };
    return {
      cpu,
      resetRound() {
        b[0] = { x: A.x + 260, y: A.y + A.h / 2, vx: 0, vy: 0, fx: 1, fy: 0, cd: 0, dash: 0, pop: -9, daze: 0 };
        b[1] = { x: A.x + A.w - 260, y: A.y + A.h / 2, vx: 0, vy: 0, fx: -1, fy: 0, cd: 0, dash: 0, pop: -9, daze: 0 };
        carrier = Math.random() < 0.5 ? 0 : 1;
        total = left = 6 + Math.random() * 4; immune = 0; said = false; passed = -9; boom = null; shards = [];
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) {
          const o = b[i], p = pads[i];
          const ix = (p.right ? 1 : 0) - (p.left ? 1 : 0), iy = (p.down ? 1 : 0) - (p.up ? 1 : 0), l = Math.hypot(ix, iy);
          if (l) { o.fx = ix / l; o.fy = iy / l; }
          o.cd = Math.max(0, o.cd - dt); o.dash = Math.max(0, o.dash - dt); o.daze = Math.max(0, o.daze - dt);
          if (p.actionHit && o.cd === 0 && o.daze === 0) { o.cd = DASH_CD; o.dash = DASH_T; if (loud()) sfx.whoosh(); }
          const s = o.dash > 0 ? DASH : SPEED * (carrier === i ? 1.08 : 1) * (l ? 1 : 0);
          const ux = o.dash > 0 ? o.fx : l ? ix / l : 0, uy = o.dash > 0 ? o.fy : l ? iy / l : 0;
          // dazed after a tag: you slide with the knock and can barely steer
          const k = Math.min(1, dt * (o.daze > 0 ? 1.5 : o.dash > 0 ? 30 : 10));
          o.vx += (ux * s - o.vx) * k; o.vy += (uy * s - o.vy) * k;
          o.x = clamp(o.x + o.vx * dt, A.x + R, A.x + A.w - R); o.y = clamp(o.y + o.vy * dt, A.y + R, A.y + A.h - R);
        }
        const dx = b[1].x - b[0].x, dy = b[1].y - b[0].y, d = Math.hypot(dx, dy);
        immune = Math.max(0, immune - dt);
        if (d < R * 2 && d > 0.01) {
          const m = (R * 2 - d) / 2;
          b[0].x -= (dx / d) * m; b[0].y -= (dy / d) * m; b[1].x += (dx / d) * m; b[1].y += (dy / d) * m;
          if (immune === 0) {
            carrier = (1 - carrier) as 0 | 1; immune = IMMUNE; passed = b[carrier].pop = now();
            // the tag knocks both apart; the new holder is dazed for a beat
            const nx = dx / d, ny = dy / d;
            b[0].vx = -nx * KNOCK; b[0].vy = -ny * KNOCK; b[1].vx = nx * KNOCK; b[1].vy = ny * KNOCK;
            b[0].dash = b[1].dash = 0; b[carrier].daze = DAZE;
            tagAt = clock(); tagX = (b[0].x + b[1].x) / 2; tagY = (b[0].y + b[1].y) / 2;
            if (loud()) sfx.hit(0.8);
            if (left < 1.5 && !said) { said = true; api.say("Close one!"); }
          }
        }
        // the fuse ticks through its last three seconds, twice as fast in the final one
        const before = left;
        left -= dt;
        if (left < 3 && Math.floor(before * (left < 1 ? 4 : 2)) !== Math.floor(left * (left < 1 ? 4 : 2)) && loud()) sfx.tick();
        if (left <= 0) {
          const at = bombAt();
          boom = { ...at, t0: now() }; shards = burst(at.x, at.y, 18); b[carrier].pop = now();
          if (loud()) sfx.crash();
          api.point((1 - carrier) as 0 | 1, `Boom! ${PLAYER[carrier].name} held the bomb`);
          return;
        }
      },
      draw(ctx) {
        ctx.save();
        const [shx, shy] = boom ? shake(boom.t0, 14, 0.4) : shake(tagAt, 5, 0.18);
        ctx.translate(shx, shy);
        table(ctx, 31);
        board(ctx, A.x - 16, A.y - 16, A.w + 32, A.h + 32, 32);
        floor(ctx, A.x, A.y, A.w, A.h, "kraft", 33, 16);
        // chalk circles on the kraft floor
        ctx.save(); boil(ctx, 33, 640, A.y + A.h / 2, 0.4);
        ctx.strokeStyle = "rgba(243,230,207,0.6)"; ctx.lineWidth = 5;
        for (const [x, r] of [[640, 100], [A.x + 230, 70], [A.x + A.w - 230, 70]]) { ctx.beginPath(); ctx.arc(x, A.y + A.h / 2, r, 0, Math.PI * 2); ctx.stroke(); }
        ctx.beginPath(); ctx.moveTo(640, A.y + 16); ctx.lineTo(640, A.y + A.h - 16); ctx.stroke();
        ctx.restore();
        const f = clamp(left / total, 0, 1);
        for (const i of [0, 1] as const) {
          const o = b[i];
          ctx.save(); boil(ctx, 40 + i, o.x, o.y); pop(ctx, o.pop, o.x, o.y);
          if (o.daze > 0) { ctx.translate(o.x, o.y); ctx.rotate(Math.sin(now() * 40) * 0.2); ctx.translate(-o.x, -o.y); }
          speedLines(ctx, o.x, o.y, o.vx, o.vy, R, 500);
          // the holder's warning ring pulses faster as the fuse runs down
          if (i === carrier && !boom && f < 0.5) {
            const rr = R + 12 + Math.sin(now() * (5 + (1 - f) * 16)) * 4;
            ctx.globalAlpha = 0.5 + (0.5 - f);
            ctx.strokeStyle = C.cream; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(o.x, o.y + 3, rr, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = C.orange; ctx.lineWidth = 5; ctx.stroke();
            ctx.globalAlpha = 1;
          }
          playerToken(ctx, i, o.x, o.y, R);
          ctx.restore();
        }
        if (!boom) {
          // the bomb: ink-black paper ball with a cream shine, a cord that burns down, and a spark at its tip
          const { x: bx, y: by } = bombAt(), ny = by - BR - 6;
          ctx.save(); boil(ctx, 50, bx, by, 1 + (1 - f) * 2.5); pop(ctx, passed, bx, by, 0.3);
          if (immune > 0 && tick() % 2) ctx.globalAlpha = 0.75;
          const L = 8 + 52 * f, ex = bx + L * 0.75, ey = ny - L * 0.7;
          ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(bx, ny); ctx.quadraticCurveTo(bx, ey, ex, ey);
          ctx.strokeStyle = C.cream; ctx.lineWidth = 9; ctx.stroke();
          ctx.strokeStyle = C.ink; ctx.lineWidth = 5.5; ctx.stroke();
          ctx.strokeStyle = C.kraft; ctx.lineWidth = 3; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]);
          token(ctx, bx, by, BR, "night", undefined, 51);
          paperRect(ctx, bx - 8, by - BR - 8, 16, 10, "kraft", 52, false, { ink: 2, jag: 1 });
          ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(bx, by, BR * 0.62, Math.PI * 1.08, Math.PI * 1.45); ctx.stroke();
          ctx.fillStyle = C.cream; ctx.beginPath(); ctx.arc(bx - BR * 0.25, by - BR * 0.55, 2.5, 0, Math.PI * 2); ctx.fill();
          const r = rng(tick() * 31 + 7), sp = 9 + r() * 5;
          ctx.beginPath();
          for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 + r() * 0.3, rr = k % 2 ? sp * 0.42 : sp; ctx.lineTo(ex + Math.cos(a) * rr, ey + Math.sin(a) * rr); }
          ctx.closePath(); ctx.fillStyle = tick() % 2 ? C.orange : C.cream; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = C.cream;
          for (let k = 0; k < 3; k++) ctx.fillRect(ex + (r() - 0.5) * 34, ey - 6 - r() * 18, 3, 3);
          ctx.restore();
        } else {
          // the blast: a torn paper star, shards, and one word
          const age = now() - boom.t0, s = age < 0.25 ? 0.6 + (age / 0.25) * 0.55 : age < 0.4 ? 1.15 - ((age - 0.25) / 0.15) * 0.15 : 1;
          const x = clamp(boom.x, A.x + 90, A.x + A.w - 90), y = Math.max(A.y + 50, boom.y);
          ctx.save(); boil(ctx, 53, x, y, 1.5); ctx.translate(x, y); ctx.scale(s, s);
          ctx.beginPath();
          for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2, rr = k % 2 ? 40 : 78; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
          ctx.closePath(); ctx.lineJoin = "round";
          ctx.strokeStyle = C.ink; ctx.lineWidth = 10; ctx.stroke(); ctx.fillStyle = C.orange; ctx.fill();
          label(ctx, "Boom", 0, 2, 34, "cream", C.ink, { seed: 54, rot: -0.06 });
          ctx.restore();
        }
        drawShards(ctx, shards);
        burstAt(ctx, tagX, tagY, tagAt, 41, 7, 70);
        ctx.restore();
      },
    };
  },
};
