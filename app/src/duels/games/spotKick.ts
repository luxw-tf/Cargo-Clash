// Penalty shootout. The aim marker sweeps the goal mouth by itself; the shooter picks the moment,
// the keeper slides along the line to read it and can throw a dive (fast, but then they're down for a beat).
// Roles swap every round, Rush shoots first. The marker sweeps a little faster every pair of kicks.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, label, paperRect, playerToken, speedLines, table, tape, token } from "../draw";
import { board, clock, floor, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

const CY = 400, MH = 180, KR = 44, BR = 14, NET = 56;
const FLY = 0.36, AIM_SPEED = 600, KEEP_SPEED = 260, AUTO = 4;
const DIVE = 0.2, DIVE_SPEED = 560, DOWN = 0.5, STRETCH = 10;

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
  goal: "Shoot past the keeper, then swap and keep your own goal. A dive is quick but leaves you down.",
  keys: [
    [{ keys: ["Space"], does: "shoot, or dive in goal" }, { keys: ["W", "S"], does: "slide in goal" }],
    [{ keys: ["Enter"], does: "shoot, or dive in goal" }, { keys: ["↑", "↓"], does: "slide in goal" }],
  ],
  create(api) {
    let round = -1, t = 0, phase0 = 0, ky = CY, flying = false, ft = 0, ty = CY, over = false, saved = false;
    let wait = 1, react = 0.15, err = 0, kickAt = -9, endAt = -9, dive = 0, down = 0, ddir = 0, landAt = -9, cpuDived = false;
    const shooter = () => (round % 2) as 0 | 1;
    const dir = () => (shooter() === 0 ? 1 : -1);
    const GX = () => (dir() > 0 ? 1090 : 190);
    const SX = () => GX() - dir() * 400;
    const aimSpeed = () => AIM_SPEED * Math.min(1.4, 1 + 0.1 * Math.floor(Math.max(0, round) / 2));
    // triangle sweep across the mouth at a steady speed, too quick for the keeper to shadow
    const aimY = () => {
      const span = MH * 1.8, p = ((t * aimSpeed()) / span + phase0) % 2;
      return CY - MH * 0.9 + (p < 1 ? p : 2 - p) * span;
    };
    const reach = () => KR + BR + 6 + (dive > 0 || down > 0 ? STRETCH : 0);

    // computer: the shooter waits a beat then fires away from the keeper; the keeper reacts late, a bit off,
    // and dives when the shot is out of sliding reach
    const cpu = (i: 0 | 1): PadState => {
      if (i === shooter()) return pad({ actionHit: !flying && t > wait && (Math.abs(aimY() - ky) > 110 || t > wait + 1.2) });
      const target = flying && ft > react ? ty + err : CY + err * 0.5;
      const far = flying && ft > react && !cpuDived && Math.abs(target - ky) > 70 && Math.random() < 0.5;
      if (flying && ft > react) cpuDived = true;
      return pad({ down: target - ky > 8, up: target - ky < -8, action: far, actionHit: far });
    };
    return {
      cpu,
      resetRound() {
        round++; t = 0; ft = 0; flying = false; over = false; saved = false; ky = CY; ty = CY; endAt = -9;
        dive = down = ddir = 0; cpuDived = false;
        phase0 = Math.random() * 2; wait = 0.7 + Math.random() * 1.9;
        react = 0.14 + Math.random() * 0.16; err = (Math.random() - 0.5) * 80;
        if (round > 0 && round % 2 === 0 && round / 2 <= 4) api.say("The marker speeds up");
      },
      update(dt, pads) {
        if (over) return;
        const s = shooter(), k = (1 - s) as 0 | 1;
        const kp = pads[k], mv = (kp.down ? 1 : 0) - (kp.up ? 1 : 0);
        // the keeper: slide, or dive (in the held direction, else toward the ball) and then lie there a moment
        if (kp.actionHit && dive <= 0 && down <= 0) {
          ddir = mv || (flying ? Math.sign(ty - ky) : 0);
          if (ddir) { dive = DIVE; sfx.whoosh(); }
        }
        if (dive > 0) {
          ky += ddir * DIVE_SPEED * dt; dive -= dt;
          if (dive <= 0) { down = DOWN; landAt = clock(); sfx.hit(0.4); }
        } else if (down > 0) down -= dt;
        else ky += mv * KEEP_SPEED * dt;
        ky = clamp(ky, CY - MH - 10, CY + MH + 10);
        if (!flying) {
          t += dt;
          if (pads[s].actionHit || t >= AUTO) {
            flying = true; ft = 0; ty = aimY(); kickAt = clock(); sfx.whoosh();
            if (t >= AUTO) api.say("Too slow, it goes anyway");
          }
          return;
        }
        ft += dt;
        // the save is checked the moment the ball reaches the line
        if (ft < FLY) return;
        over = true; endAt = clock(); saved = Math.abs(ty - ky) < reach();
        if (saved) { sfx.hit(1); api.point(k, dive > 0 || down > 0 ? `${PLAYER[k].name} dives and saves` : `${PLAYER[k].name} saves it`); }
        else {
          sfx.crash(); // the runner plays the score chime
          api.point(s, Math.abs(ty - CY) > MH * 0.7 ? `${PLAYER[s].name} picks the corner` : `${PLAYER[s].name} scores`);
        }
      },
      draw(ctx) {
        table(ctx, 6);
        const [shx, shy] = shake(endAt, saved ? 7 : 11, 0.3);
        ctx.save(); ctx.translate(shx, shy);
        board(ctx, 110, 120, 1060, 560, 6);
        floor(ctx, 130, 140, 1020, 520, "kraft", 7);
        const d = dir(), gx = GX(), sx = SX(), s = shooter(), k = (1 - s) as 0 | 1, te = clock() - endAt;
        // pitch markings in cream: goal line, the box, the spot and the arc
        ctx.save(); boil(ctx, 7, 640, 400, 0.4);
        ctx.strokeStyle = C.cream; ctx.lineWidth = 5; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(gx, 150); ctx.lineTo(gx, 650); ctx.stroke();
        ctx.strokeRect(Math.min(gx, gx - d * 520), 170, 520, 460);
        ctx.beginPath(); ctx.arc(sx, CY, 150, (d > 0 ? Math.PI : 0) - 0.64, (d > 0 ? Math.PI : 0) + 0.64); ctx.stroke();
        ctx.fillStyle = C.cream; ctx.beginPath(); ctx.arc(sx, CY, 7, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        // the goal: an ink mesh net that bulges where the ball hits, cream crossbar and posts in front
        const hit = over && !saved && te >= 0 && te < 0.6 ? 1 - te / 0.6 : 0;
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
        // the aim target slides along the mouth with a dashed shot line from the spot; a paper strip under
        // the shooter shrinks to the auto kick
        if (!flying) {
          const ay = aimY();
          ctx.save(); ctx.strokeStyle = "rgba(243,230,207,0.55)"; ctx.lineWidth = 3; ctx.setLineDash([10, 10]);
          ctx.beginPath(); ctx.moveTo(sx, CY); ctx.lineTo(gx - d * 18, ay); ctx.stroke(); ctx.restore();
          token(ctx, gx - d * 4, ay, 15, PLAYER[s].paper, undefined, 8);
          ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(gx - d * 4, ay, 8, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(gx - d * 4, ay, 3, 0, Math.PI * 2); ctx.fill();
          const tx = sx - d * 70, left = clamp(1 - t / AUTO, 0, 1);
          paperRect(ctx, tx - 44, CY + 62, 88, 13, "cream", 12, true, { rim: 0, ink: 2.5, lift: 4, jag: 1.5 });
          if (left > 0.02) paperRect(ctx, tx - 42, CY + 64, 84 * left, 9, left < 0.3 && Math.floor(t * 8) % 2 ? "cream" : PLAYER[s].paper, 13, false, { ink: 0, jag: 1 });
        }
        const sc = popScale(kickAt, 0.18), px = sx - d * 70;
        ctx.save(); boil(ctx, 20 + s, px, CY); ctx.translate(px, CY); ctx.scale(sc, sc); playerToken(ctx, s, 0, 0, 40); ctx.restore();
        // the keeper: tilts and stretches in a dive, stays tipped over while down
        const ks = saved ? popScale(endAt, 0.25) : 1, lying = dive > 0 || down > 0;
        ctx.save(); boil(ctx, 22 + k, gx, ky); ctx.translate(gx, ky);
        if (lying) { ctx.rotate(ddir * d * 0.55); ctx.scale(0.88, 1.18); }
        ctx.scale(ks, ks); playerToken(ctx, k, 0, 0, KR); ctx.restore();
        shards(ctx, gx, ky + ddir * KR, landAt, 70 + round, 5, 40);
        const kk = flying ? Math.min(1, ft / FLY) : 0, by = CY + (ty - CY) * kk;
        const bx = over && !saved ? gx + d * NET * 0.6 : over && saved ? gx - d * (KR + BR) : sx + (gx - sx) * kk;
        if (flying && !over) speedLines(ctx, bx, by, (gx - sx) / FLY, (ty - CY) / FLY, BR, 200);
        seamBall(ctx, bx, by, BR * (1 + 0.5 * Math.sin(Math.PI * kk)), kk * 9);
        shards(ctx, gx, saved ? ky : ty, endAt, 60 + round);
        if (over && te >= 0) {
          const ps = Math.min(1, te / 0.12) * popScale(endAt + 0.05, 0.2);
          ctx.save(); ctx.translate(gx - d * 110, (saved ? ky : ty) - 60); ctx.scale(ps, ps);
          label(ctx, saved ? "Saved" : "Goal", 0, 0, 30, PLAYER[saved ? k : s].paper, C.ink, { rot: d * 0.06, seed: 52 });
          ctx.restore();
        }
        const lx = d > 0 ? 330 : 950;
        label(ctx, `${PLAYER[s].name} shoots`, lx, 168, 22, PLAYER[s].paper, C.ink, { rot: -0.03, seed: 50 });
        tape(ctx, lx - 60, 152, 56, -0.5, "a");
        ctx.restore();
      },
    };
  },
};
