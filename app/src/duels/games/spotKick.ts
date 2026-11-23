// Penalty shootout. The aim marker sweeps the goal mouth by itself; the shooter picks the moment,
// the keeper slides along the line to read it. Roles swap every round, Rush shoots first.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, label, paperRect, playerToken, rng, speedLines, table, tape, token } from "../draw";
import { board, floor, pad } from "./kit";

const CY = 400, MH = 180, KR = 44, BR = 14, NET = 56;
const FLY = 0.45, AIM_SPEED = 600, KEEP_SPEED = 260, AUTO = 4;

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

export const spotKick: DuelDef = {
  id: "spot-kick",
  title: "Spot Kick",
  genre: "Sport",
  line: "Pick your moment from the spot. Swap and save.",
  firstTo: 3,
  goal: "Shoot past the keeper, then swap and keep your own goal.",
  keys: [
    [{ keys: ["Space"], does: "shoot at the marker" }, { keys: ["W", "S"], does: "slide in goal" }],
    [{ keys: ["Enter"], does: "shoot at the marker" }, { keys: ["↑", "↓"], does: "slide in goal" }],
  ],
  create(api) {
    let round = -1, t = 0, phase0 = 0, ky = CY, flying = false, ft = 0, ty = CY, over = false, saved = false;
    let wait = 1, react = 0.15, err = 0, kickAt = -9, endAt = -9;
    const shooter = () => (round % 2) as 0 | 1;
    const dir = () => (shooter() === 0 ? 1 : -1);
    const GX = () => (dir() > 0 ? 1090 : 190);
    const SX = () => GX() - dir() * 400;
    // triangle sweep across the mouth at a steady speed, too quick for the keeper to shadow
    const aimY = () => {
      const span = MH * 1.8, p = ((t * AIM_SPEED) / span + phase0) % 2;
      return CY - MH * 0.9 + (p < 1 ? p : 2 - p) * span;
    };

    // computer: the shooter waits a beat then fires away from the keeper; the keeper reacts late, a bit off
    const cpu = (i: 0 | 1): PadState => {
      if (i === shooter()) return pad({ actionHit: !flying && t > wait && (Math.abs(aimY() - ky) > 110 || t > wait + 1.2) });
      const target = flying && ft > react ? ty + err : CY + err * 0.5;
      return pad({ down: target - ky > 8, up: target - ky < -8 });
    };
    return {
      cpu,
      resetRound() {
        round++; t = 0; ft = 0; flying = false; over = false; saved = false; ky = CY; ty = CY; endAt = -9;
        phase0 = Math.random() * 2; wait = 0.7 + Math.random() * 1.9;
        react = 0.1 + Math.random() * 0.14; err = (Math.random() - 0.5) * 80;
      },
      update(dt, pads) {
        if (over) return;
        const s = shooter(), k = (1 - s) as 0 | 1;
        const kp = pads[k], mv = (kp.down ? 1 : 0) - (kp.up ? 1 : 0);
        ky = clamp(ky + mv * KEEP_SPEED * dt, CY - MH, CY + MH);
        if (!flying) {
          t += dt;
          if (pads[s].actionHit || t >= AUTO) { flying = true; ft = 0; ty = aimY(); kickAt = now(); if (t >= AUTO) api.say("Too slow, it goes anyway"); }
          return;
        }
        ft += dt;
        if (ft < FLY) return;
        over = true; endAt = now(); saved = Math.abs(ty - ky) < KR + BR + 6;
        if (saved) api.point(k, `${PLAYER[k].name} saves it`);
        else api.point(s, `${PLAYER[s].name} scores`);
      },
      draw(ctx) {
        table(ctx, 6);
        board(ctx, 110, 120, 1060, 560, 6);
        floor(ctx, 130, 140, 1020, 520, "kraft", 7);
        const d = dir(), gx = GX(), sx = SX(), s = shooter(), k = (1 - s) as 0 | 1, te = now() - endAt;
        // pitch markings in cream: goal line, the box, the spot and the arc
        ctx.save(); boil(ctx, 7, 640, 400, 0.4);
        ctx.strokeStyle = C.cream; ctx.lineWidth = 5; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(gx, 150); ctx.lineTo(gx, 650); ctx.stroke();
        ctx.strokeRect(Math.min(gx, gx - d * 520), 170, 520, 460);
        ctx.beginPath(); ctx.arc(sx, CY, 150, (d > 0 ? Math.PI : 0) - 0.64, (d > 0 ? Math.PI : 0) + 0.64); ctx.stroke();
        ctx.fillStyle = C.cream; ctx.beginPath(); ctx.arc(sx, CY, 7, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        // the goal: an ink mesh net that bulges where the ball hits, cream crossbar and posts in front
        const hit = !saved && te >= 0 && te < 0.6 ? 1 - te / 0.6 : 0;
        const back = (y: number) => gx + d * (NET + hit * 26 * Math.exp(-(((y - ty) / 70) ** 2)));
        ctx.save(); boil(ctx, 40, gx, CY, 0.6); ctx.translate(hit * Math.sin(te * 70) * 3, 0);
        const net = new Path2D(); net.moveTo(gx, CY - MH);
        for (let y = CY - MH; y <= CY + MH; y += 20) net.lineTo(back(y), y);
        net.lineTo(gx, CY + MH); net.closePath();
        ctx.fillStyle = "rgba(22,18,15,0.22)"; ctx.fill(net);
        ctx.save(); ctx.clip(net); ctx.strokeStyle = "rgba(22,18,15,0.7)"; ctx.lineWidth = 1.6; ctx.beginPath();
        for (let o = -120; o < MH * 2 + 120; o += 13) { ctx.moveTo(gx - 90, CY - MH + o - 90); ctx.lineTo(gx + 90, CY - MH + o + 90); ctx.moveTo(gx - 90, CY - MH + o + 90); ctx.lineTo(gx + 90, CY - MH + o - 90); }
        ctx.stroke(); ctx.restore();
        ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.stroke(net);
        paperRect(ctx, gx - 6, CY - MH, 12, MH * 2, "cream", 41, true, { rim: 3, ink: 3, lift: 6, jag: 1.5 });
        token(ctx, gx, CY - MH, 12, "cream", undefined, 3);
        token(ctx, gx, CY + MH, 12, "cream", undefined, 4);
        ctx.restore();
        // the aim target slides along the mouth; a paper strip under the shooter shrinks to the auto kick
        if (!flying) {
          const ay = aimY();
          ctx.save(); boil(ctx, 8, gx, ay);
          token(ctx, gx - d * 4, ay, 15, PLAYER[s].paper, undefined, 8);
          ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(gx - d * 4, ay, 8, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(gx - d * 4, ay, 3, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
          const tx = sx - d * 70, left = clamp(1 - t / AUTO, 0, 1);
          paperRect(ctx, tx - 44, CY + 62, 88, 13, "cream", 12, true, { rim: 0, ink: 2.5, lift: 4, jag: 1.5 });
          if (left > 0.02) paperRect(ctx, tx - 42, CY + 64, 84 * left, 9, PLAYER[s].paper, 13, false, { ink: 0, jag: 1 });
        }
        const sc = pop(now() - kickAt), px = sx - d * 70;
        ctx.save(); boil(ctx, 20 + s, px, CY); ctx.translate(px, CY); ctx.scale(sc, sc); playerToken(ctx, s, 0, 0, 40); ctx.restore();
        const ks = saved ? pop(te, 0.25) : 1;
        ctx.save(); boil(ctx, 22 + k, gx, ky); ctx.translate(gx, ky); ctx.scale(ks, ks); playerToken(ctx, k, 0, 0, KR); ctx.restore();
        const kk = flying ? Math.min(1, ft / FLY) : 0, by = CY + (ty - CY) * kk;
        const bx = over && !saved ? gx + d * NET * 0.6 : sx + (gx - sx) * kk;
        ctx.save(); boil(ctx, 30, bx, by);
        if (flying && !over) speedLines(ctx, bx, by, (gx - sx) / FLY, (ty - CY) / FLY, BR, 200);
        seamBall(ctx, bx, by, BR * (1 + 0.5 * Math.sin(Math.PI * kk)), kk * 9);
        ctx.restore();
        burst(ctx, gx, saved ? ky : ty, te, 60 + round);
        if (saved && te >= 0) {
          const ps = Math.min(1, te / 0.12) * pop(te - 0.05, 0.2);
          ctx.save(); ctx.translate(gx - d * 110, ky - 60); ctx.scale(ps, ps);
          label(ctx, "Saved", 0, 0, 30, PLAYER[k].paper, C.ink, { rot: d * 0.06, seed: 52 });
          ctx.restore();
        }
        const lx = d > 0 ? 330 : 950;
        label(ctx, `${PLAYER[s].name} shoots`, lx, 168, 22, PLAYER[s].paper, C.ink, { rot: -0.03, seed: 50 });
        tape(ctx, lx - 60, 152, 56, -0.5, "a");
      },
    };
  },
};
