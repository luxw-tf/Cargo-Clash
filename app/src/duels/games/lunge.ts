import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, faceOf, label, paperRect, playerToken, speedLines, sticker, table, tape } from "../draw";
import { board, edges, floor, pad, shake } from "./kit";
import { sfx } from "../../ui/sound";

// Side-on fencing on a narrow strip. Lunge to touch your rival's body; lunge into a lunge and you both bounce.
const PY = 505, MINX = 190, MAXX = 1090, R = 42;
const SPEED = 300, LSPD = 950, LT = 0.18, REC = 0.45, BLADE = 70, LBLADE = 124, REACH = 2 * R + LBLADE;
/** Furthest gap a lunge can still land from: the blade's reach plus the ground the lunge covers. */
const RANGE = REACH + LSPD * LT;
/** Parry: a short guard (no stepping while it's up), then a cooldown; a lunge into it stuns the attacker. */
const GUARD = 0.28, GUARD_CD = 0.5, STUN = 0.75;
interface Fencer { x: number; kb: number; lunge: number; rec: number; pop: number; guard: number; gcd: number; parryAt: number }
/** Sound only from the duel being played, not from the landing's live previews. */
const live = () => typeof document !== "undefined" && !!document.querySelector?.(".duel:not([hidden])");
interface Shard { x: number; y: number; vx: number; vy: number; s: number; c: string; t0: number; }

const now = () => performance.now() / 1000;
// a quick 0.15 s scale pop around (x, y)
const pop = (ctx: CanvasRenderingContext2D, t0: number, x: number, y: number) => {
  const a = now() - t0, k = a < 0.15 ? 1 + 0.25 * Math.sin((a / 0.15) * Math.PI) : 1;
  ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y);
};
// cut-paper shards, timed on the wall clock so they keep flying while the runner pauses on the point
const burst = (x: number, y: number, n: number): Shard[] => Array.from({ length: n }, (_, k) => {
  const a = Math.random() * Math.PI * 2, v = 200 + Math.random() * 320;
  return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 5 + Math.random() * 8, c: [C.orange, C.lime, C.cream][k % 3], t0: now() };
});
const drawShards = (ctx: CanvasRenderingContext2D, list: Shard[]) => {
  for (const s of list) {
    const age = now() - s.t0; if (age > 0.8) continue;
    const k = (1 - Math.exp(-age * 5)) / 5;
    ctx.save(); ctx.globalAlpha = Math.min(1, (0.8 - age) * 4);
    ctx.translate(s.x + s.vx * k, s.y + s.vy * k + 90 * age * age); ctx.rotate(s.vx + age * 7);
    ctx.beginPath(); ctx.moveTo(-s.s, -s.s * 0.4); ctx.lineTo(s.s, -s.s * 0.15); ctx.lineTo(-s.s * 0.2, s.s * 0.6); ctx.closePath();
    ctx.fillStyle = s.c; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }
};

export const lunge: DuelDef = {
  id: "lunge",
  title: "Lunge",
  genre: "Reflex",
  line: "Fence on a strip. Lunge at the right moment.",
  firstTo: 5,
  goal: "Lunge to touch your rival; parry a lunge to stun them, and don't back off your end of the strip.",
  keys: [
    [{ keys: ["A", "D"], does: "step" }, { keys: ["Space"], does: "lunge" }, { keys: ["S"], does: "parry" }],
    [{ keys: ["←", "→"], does: "step" }, { keys: ["Enter"], does: "lunge" }, { keys: ["↓"], does: "parry" }],
  ],
  create(api) {
    const f: Fencer[] = [];
    const dir = (i: number) => (i ? -1 : 1);
    // computer player: hold a fighting distance, lunge from range, punish a missed lunge, and react to the rival's lunge
    // and now and then guess a lunge is coming and raise a parry
    const mind = [0, 1].map(() => ({ want: 320, t: 0, seen: false, plan: 0, wait: 0 }));
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const me = f[i], them = f[1 - i], m = mind[i];
      if (!me || !them || me.lunge > 0 || me.rec > 0 || me.guard > 0) return pad();
      const d = Math.abs(them.x - me.x), fwd = i ? "left" : "right", back = i ? "right" : "left";
      const room = i ? MAXX - me.x : me.x - MINX; // space behind me before my end of the strip
      if ((m.t -= dt) <= 0) { m.t = 0.8 + Math.random(); m.want = 310 + Math.random() * 130; }
      if (them.lunge > 0) {
        if (!m.seen) { m.seen = true; m.wait = 0.03 + Math.random() * 0.06; const r = Math.random(); m.plan = r < 0.3 ? 1 : r < 0.6 ? 2 : r < 0.85 && me.gcd <= 0 ? 3 : 0; }
        if ((m.wait -= dt) > 0 || !m.plan) return pad();
        if (m.plan === 1 && room < 40) m.plan = 2;
        return m.plan === 1 ? pad({ [back]: true }) : m.plan === 3 ? pad({ down: true }) : pad({ action: true, actionHit: true });
      }
      m.seen = false;
      if (them.rec > 0) return d < RANGE - 20 ? pad({ action: true, actionHit: true }) : pad({ [fwd]: true });
      if (them.guard > 0) return d < RANGE + 40 && room > 60 ? pad({ [back]: true }) : pad(); // wait the guard out
      if (d < RANGE - 5 && Math.random() < 0.45 * dt) return pad({ action: true, actionHit: true });
      if (d < RANGE + 30 && me.gcd <= 0 && Math.random() < 0.25 * dt) return pad({ down: true });
      if (d > m.want + 20 || room < 50) return pad({ [fwd]: true });
      if (d < m.want - 20 && room > 30) return pad({ [back]: true });
      return pad();
    };
    const e = edges();
    let shards: Shard[] = [], touche: { x: number; t0: number } | null = null, over = false, shakeAt = -9, shakeAmp = 0;
    const jolt = (amp: number) => { shakeAt = now(); shakeAmp = amp; };
    return {
      cpu,
      resetRound() {
        f[0] = { x: 640 - 230, kb: 0, lunge: 0, rec: 0, pop: -9, guard: 0, gcd: 0, parryAt: -9 };
        f[1] = { x: 640 + 230, kb: 0, lunge: 0, rec: 0, pop: -9, guard: 0, gcd: 0, parryAt: -9 };
        shards = []; touche = null; over = false; e.reset();
      },
      update(dt, pads) {
        if (over) return;
        e.step(pads);
        let off = 0;
        for (const i of [0, 1] as const) {
          const o = f[i], p = pads[i];
          o.gcd = Math.max(0, o.gcd - dt);
          if (o.lunge > 0) { o.x += dir(i) * LSPD * dt; if ((o.lunge -= dt) <= 0) { o.lunge = 0; o.rec = REC; } }
          else if (o.rec > 0) o.rec = Math.max(0, o.rec - dt);
          else if (o.guard > 0) { if ((o.guard -= dt) <= 0) { o.guard = 0; o.gcd = GUARD_CD; } }
          else {
            o.x += ((p.right ? 1 : 0) - (p.left ? 1 : 0)) * SPEED * dt;
            // stepping back over your own end line gives the point away (being knocked there doesn't)
            if (!off && (i ? o.x > MAXX + 4 : o.x < MINX - 4)) off = i + 1;
            if (p.actionHit) { o.lunge = LT; if (live()) sfx.whoosh(); }
            else if (e.hit(i, "down") && o.gcd <= 0) o.guard = GUARD;
          }
          o.x += o.kb * dt; o.kb *= Math.pow(0.004, dt);
        }
        if (off) {
          const i = (off - 1) as 0 | 1;
          f[i].x = i ? MAXX + 4 : MINX - 4; over = true; f[i].pop = now(); jolt(6);
          shards = burst(f[i].x, PY - 6, 9);
          if (live()) sfx.crash();
          api.point((1 - i) as 0 | 1, `${PLAYER[i].name} backs off the strip`);
          return;
        }
        // nobody passes through: separate, then keep both on the strip
        const gap = f[1].x - f[0].x;
        if (gap < 2 * R) { const m = (2 * R - gap) / 2; f[0].x -= m; f[1].x += m; }
        f[0].x = clamp(f[0].x, MINX, MAXX - 2 * R); f[1].x = clamp(f[1].x, f[0].x + 2 * R, MAXX); f[0].x = Math.min(f[0].x, f[1].x - 2 * R);
        const d = f[1].x - f[0].x, hit = [f[0].lunge > 0 && d <= REACH, f[1].lunge > 0 && d <= REACH];
        if (hit[0] && f[1].lunge > 0 || hit[1] && f[0].lunge > 0) {
          for (const i of [0, 1] as const) { f[i].lunge = 0; f[i].rec = REC; f[i].kb = -dir(i) * 900; f[i].pop = now(); }
          shards = burst((f[0].x + f[1].x) / 2, PY - 6, 7); jolt(5);
          if (live()) { sfx.bounce(); sfx.hit(0.5); }
          api.say("Blades cross!");
          return;
        }
        for (const i of [0, 1] as const) if (hit[i]) {
          const t = f[1 - i];
          if (t.guard > 0) {
            // parried: the attacker's blade is knocked aside and they're stuck in a long recovery
            const a = f[i];
            a.lunge = 0; a.rec = STUN; a.kb = -dir(i) * 750; a.pop = now();
            t.guard = 0; t.gcd = 0; t.parryAt = now(); t.pop = now();
            shards = burst(t.x + dir(1 - i) * R, PY - 6, 6); jolt(4);
            if (live()) { sfx.bounce(); sfx.hit(0.4); }
            api.say(`${PLAYER[1 - i].name} parries`);
            return;
          }
          const x = t.x - dir(i) * R;
          touche = { x, t0: now() }; shards = burst(x, PY - 6, 12); t.pop = now(); over = true; jolt(10);
          if (live()) sfx.hit(1);
          api.point(i, `${PLAYER[i].name} lands the touch`);
          return;
        }
      },
      draw(ctx) {
        const [sx, sy] = shake(shakeAt, shakeAmp, 0.25);
        ctx.save(); ctx.translate(sx, sy);
        table(ctx, 111);
        // the rivals stand behind the strip, watching each other
        sticker(ctx, faceOf(0).src, 330, 414, 280, -0.04);
        sticker(ctx, faceOf(1).src, 950, 414, 280, 0.04);
        board(ctx, 110, 385, 1060, 250, 112);
        floor(ctx, 128, 403, 1024, 214, "road", 113);
        // the piste: a long cream strip with an ink centre line, en garde marks and shaded warning ends
        ctx.save(); boil(ctx, 114, 640, PY, 0.5);
        const px0 = MINX - 70, px1 = MAXX + 70;
        paperRect(ctx, px0, PY - 40, px1 - px0, 80, "cream", 114, true, { lift: 7, grain: 0.15 });
        ctx.fillStyle = "rgba(22,18,15,0.13)";
        ctx.fillRect(px0 + 6, PY - 34, MINX - px0 + 10, 68); ctx.fillRect(MAXX - 16, PY - 34, px1 - MAXX + 10, 68);
        ctx.fillStyle = C.ink;
        ctx.fillRect(638, PY - 34, 4, 68);
        for (const x of [640 - 230, 640 + 230]) ctx.fillRect(x - 1.5, PY - 22, 3, 44);
        for (const x of [MINX - 6, MAXX + 6]) ctx.fillRect(x - 2.5, PY - 34, 5, 68);
        ctx.fillStyle = PLAYER[0].color; ctx.fillRect(px0 + 10, PY - 30, 10, 60);
        ctx.fillStyle = PLAYER[1].color; ctx.fillRect(px1 - 20, PY - 30, 10, 60);
        tape(ctx, px0 + 10, PY - 34, 90, -0.45, "a");
        tape(ctx, px1 - 10, PY + 34, 90, -0.45, "b");
        ctx.restore();
        // reach marks: a small notch in each fencer's colour where their lunge would land; it fills when the rival is inside it
        for (const i of [0, 1] as const) {
          const o = f[i], them = f[1 - i];
          if (!o || o.lunge > 0 || o.rec > 0) continue;
          const mx = o.x + dir(i) * RANGE, inRange = Math.abs(them.x - o.x) <= RANGE;
          ctx.beginPath(); ctx.moveTo(mx, PY + 30); ctx.lineTo(mx - 9, PY + 46); ctx.lineTo(mx + 9, PY + 46); ctx.closePath();
          ctx.lineJoin = "round"; ctx.lineWidth = 2.5; ctx.strokeStyle = C.ink;
          if (inRange) { ctx.fillStyle = PLAYER[i].color; ctx.fill(); }
          ctx.stroke();
        }
        for (const i of [0, 1] as const) {
          const o = f[i], s = dir(i), L = o.lunge > 0 ? LBLADE : BLADE;
          // the fast parts (lunge, knock-back) skip the 8 fps wobble so the motion stays smooth
          ctx.save(); if (o.lunge <= 0 && Math.abs(o.kb) < 60) boil(ctx, 120 + i, o.x, PY); pop(ctx, o.pop, o.x, PY);
          if (o.lunge > 0) speedLines(ctx, o.x, PY, s * LSPD, 0, R, 300);
          playerToken(ctx, i, o.x, PY, R);
          // stunned after a parry: little ink stars circling the head
          if (o.rec > REC) {
            ctx.save(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.beginPath();
            for (let k = 0; k < 3; k++) { const a = now() * 6 + k * 2.1, cx = o.x + Math.cos(a) * 30, cy = PY - R - 12 + Math.sin(a) * 7; ctx.moveTo(cx - 5, cy); ctx.lineTo(cx + 5, cy); ctx.moveTo(cx, cy - 5); ctx.lineTo(cx, cy + 5); }
            ctx.stroke(); ctx.restore();
          }
          // the blade: a long thin cream strip with an ink edge, raised en garde, level in the lunge, dipped in recovery, upright on guard
          ctx.save(); ctx.translate(o.x + s * (R - 2), PY + 2); ctx.scale(s, 1); ctx.rotate(o.lunge > 0 ? 0 : o.guard > 0 ? -1.15 : o.rec > 0 ? 0.3 : -0.14);
          const blade = () => { ctx.beginPath(); ctx.moveTo(0, -3); ctx.lineTo(L, -1.2); ctx.lineTo(L + 6, 0); ctx.lineTo(L, 1.2); ctx.lineTo(0, 3); ctx.closePath(); };
          ctx.save(); ctx.translate(2, 5); blade(); ctx.fillStyle = C.shadow; ctx.fill(); ctx.restore();
          blade(); ctx.fillStyle = C.cream; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.6; ctx.stroke();
          ctx.beginPath(); ctx.ellipse(2, 0, 5, 14, 0, 0, Math.PI * 2);
          ctx.fillStyle = PLAYER[i].color; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.stroke();
          ctx.restore();
          // the guard: a cream paper half-moon in front of the fencer while the parry is up
          if (o.guard > 0) {
            ctx.save(); ctx.beginPath(); ctx.arc(o.x, PY, R + 16, s > 0 ? -1.1 : Math.PI - 1.1, s > 0 ? 1.1 : Math.PI + 1.1);
            ctx.lineCap = "round"; ctx.strokeStyle = C.ink; ctx.lineWidth = 11; ctx.stroke();
            ctx.strokeStyle = C.cream; ctx.lineWidth = 6; ctx.stroke(); ctx.restore();
          }
          ctx.restore();
          if (now() - o.parryAt < 0.6) {
            const a = now() - o.parryAt, k = a < 0.15 ? 0.6 + (a / 0.15) * 0.55 : a < 0.3 ? 1.15 - ((a - 0.15) / 0.15) * 0.15 : 1;
            ctx.save(); ctx.globalAlpha = Math.min(1, (0.6 - a) * 5); ctx.translate(o.x, PY - 84); ctx.scale(k, k);
            label(ctx, "Parry", 0, 0, 28, PLAYER[i].paper, C.ink, { seed: 150 + i, rot: i ? 0.06 : -0.06 });
            ctx.restore();
          }
        }
        drawShards(ctx, shards);
        if (touche) {
          const a = now() - touche.t0, k = a < 0.15 ? 0.6 + (a / 0.15) * 0.55 : a < 0.3 ? 1.15 - ((a - 0.15) / 0.15) * 0.15 : 1;
          ctx.save(); ctx.translate(touche.x, PY - 92); ctx.scale(k, k);
          label(ctx, "Touché", 0, 0, 36, "cream", C.ink, { seed: 140, rot: -0.05 });
          ctx.restore();
        }
        ctx.restore();
      },
    };
  },
};
