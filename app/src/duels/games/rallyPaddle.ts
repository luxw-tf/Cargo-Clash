import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, frameStrips, label, paperRect, playerToken, speedLines, table, tape, token } from "../draw";
import { clock, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

// Paddle rally. Every hit speeds the ball up; where it hits the paddle sets the angle, and moving the paddle
// as you hit adds a little spin. Space / Enter snaps the paddle forward: catch the ball mid-snap for a smash.
const F = { x: 110, y: 110, w: 1060, h: 570 };
const PH = 130, PW = 20, BR = 13, PSPEED = 560;
const SERVE = 440, RAMP = 1.07, VMAX = 1250, SMASH = 1.22, SMASH_MAX = 1450;
const SNAP = 0.16, SNAP_D = 30, SNAP_CD = 0.8;

export const rallyPaddle: DuelDef = {
  id: "rally-paddle",
  title: "Rally Paddle",
  genre: "Sport",
  line: "Keep the rally alive while it speeds up every hit.",
  firstTo: 5,
  goal: "Return the ball until your rival misses. Snap as it lands for a smash.",
  keys: [
    [{ keys: ["W", "S"], does: "paddle up and down" }, { keys: ["Space"], does: "snap to smash" }],
    [{ keys: ["↑", "↓"], does: "paddle up and down" }, { keys: ["Enter"], does: "snap to smash" }],
  ],
  create(api) {
    const py = [0, 0], pv = [0, 0], snap = [0, 0], cd = [0, 0], hitAt = [-9, -9];
    const ball = { x: 0, y: 0, vx: 0, vy: 0, speed: SERVE, last: -1 as -1 | 0 | 1, smash: 0 };
    let serve: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    /** The ball's last few spots, for a fading trail in the hitter's colour. */
    const trail: { x: number; y: number }[] = [];
    let hits = 0, hitsAt = -9, smashAt = -9, sx = 0, sy = 0, outAt = -9, outY = 0, outSide: 0 | 1 = 0, wallAt = -9;
    const px = [F.x + 30, F.x + F.w - 30 - PW];
    const fx = (i: 0 | 1) => px[i] + (i === 0 ? 1 : -1) * SNAP_D * Math.sin(Math.PI * clamp(1 - snap[i] / SNAP, 0, 1)) * (snap[i] > 0 ? 1 : 0);

    /** Where the ball will cross x, bouncing off the long walls (or null if it is going the other way). */
    const landY = (x: number): number | null => {
      if (Math.abs(ball.vx) < 1 || (x - ball.x) * ball.vx < 0) return null;
      const t = (x - ball.x) / ball.vx, lo = F.y + BR, span = F.h - 2 * BR;
      let y = ball.y + ball.vy * t - lo;
      y = ((y % (2 * span)) + 2 * span) % (2 * span);
      return lo + (y > span ? 2 * span - y : y);
    };

    // computer player: reads where the ball will land and goes there, a little less exactly the faster it
    // gets; drifts home when the ball is going away; snaps sometimes just before contact
    const aim = [0, 0], re = [0, 0];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      re[i] -= dt;
      const edge = i === 0 ? px[0] + PW : px[1];
      const toward = i === 0 ? ball.vx < 0 : ball.vx > 0;
      if (re[i] <= 0) {
        re[i] = 0.12 + Math.random() * 0.12;
        const ly = toward ? landY(edge) : null;
        const slop = PH * (0.6 + ball.speed / 600);
        aim[i] = ly === null ? F.y + F.h / 2 : ly + (Math.random() - 0.5) * slop;
      }
      const e = aim[i] - (py[i] + PH / 2);
      const eta = toward ? Math.abs((edge - ball.x) / (ball.vx || 1)) : 9;
      const swing = toward && eta < 0.09 && cd[i] <= 0 && Math.random() < 0.25;
      return pad({ down: e > 12, up: e < -12, action: swing, actionHit: swing });
    };
    return {
      cpu,
      resetRound() {
        py[0] = py[1] = F.y + F.h / 2 - PH / 2;
        snap[0] = snap[1] = cd[0] = cd[1] = 0;
        Object.assign(ball, { x: F.x + F.w / 2, y: F.y + F.h / 2, speed: SERVE, last: -1, smash: 0 });
        const a = (Math.random() - 0.5) * 0.7;
        ball.vx = Math.cos(a) * ball.speed * serve; ball.vy = Math.sin(a) * ball.speed;
        hits = 0; trail.length = 0;
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) {
          const dir = (pads[i].down ? 1 : 0) - (pads[i].up ? 1 : 0);
          const y0 = py[i];
          py[i] = clamp(py[i] + dir * PSPEED * dt, F.y, F.y + F.h - PH);
          pv[i] = (py[i] - y0) / dt;
          snap[i] = Math.max(0, snap[i] - dt); cd[i] = Math.max(0, cd[i] - dt);
          if (pads[i].actionHit && cd[i] <= 0) { snap[i] = SNAP; cd[i] = SNAP_CD; sfx.whoosh(); }
        }
        const ox = ball.x;
        ball.x += ball.vx * dt; ball.y += ball.vy * dt;
        trail.unshift({ x: ball.x, y: ball.y }); if (trail.length > 9) trail.pop();
        ball.smash = Math.max(0, ball.smash - dt);
        if (ball.y < F.y + BR || ball.y > F.y + F.h - BR) {
          ball.y = clamp(ball.y, F.y + BR, F.y + F.h - BR);
          ball.vy = ball.y < F.y + F.h / 2 ? Math.abs(ball.vy) : -Math.abs(ball.vy);
          if (clock() - wallAt > 0.05) { wallAt = clock(); sfx.bounce(); }
        }

        for (const i of [0, 1] as const) {
          const towards = i === 0 ? ball.vx < 0 : ball.vx > 0;
          const x0 = fx(i), edge = i === 0 ? x0 + PW : x0;
          // swept: the ball reached the paddle face, and was not already behind the paddle last frame
          // (so a fast ball on a slow frame can't skip through it)
          const crossing = i === 0 ? ball.x - BR <= edge && ox > x0 - BR : ball.x + BR >= edge && ox < x0 + PW + BR;
          if (towards && crossing && ball.y > py[i] - BR && ball.y < py[i] + PH + BR) {
            const off = clamp((ball.y - (py[i] + PH / 2)) / (PH / 2), -1, 1);
            const smash = snap[i] > 0;
            ball.speed = smash ? Math.min(SMASH_MAX, ball.speed * RAMP * SMASH) : Math.min(VMAX, Math.max(SERVE, ball.speed) * RAMP);
            // angle from where it hit, plus a little spin from the paddle's movement
            const a = clamp(off * (smash ? 1.1 : 1.0) + (pv[i] / PSPEED) * 0.22, -1.15, 1.15);
            ball.vx = Math.cos(a) * ball.speed * (i === 0 ? 1 : -1);
            ball.vy = Math.sin(a) * ball.speed;
            ball.x = i === 0 ? edge + BR : edge - BR;
            ball.last = i;
            hits++; hitsAt = hitAt[i] = clock();
            if (smash) {
              ball.smash = 0.5; smashAt = clock(); sx = ball.x; sy = ball.y; snap[i] = 0;
              sfx.hit(1.1); api.say(`${PLAYER[i].name} smashes`);
            } else sfx.hit(0.35 + ball.speed / 2000);
            if (hits % 6 === 0) api.say(`Rally ${hits}!`);
          }
        }
        const out = ball.x < F.x - 30 ? 1 : ball.x > F.x + F.w + 30 ? 0 : -1;
        if (out >= 0) {
          outAt = clock(); outY = ball.y; outSide = (1 - out) as 0 | 1;
          sfx.hit(0.6); // the runner plays the score chime
          serve = out === 1 ? -1 : 1;
          api.point(out as 0 | 1, hits >= 8 ? `${PLAYER[out].name} wins a ${hits}-hit rally` : `${PLAYER[out].name} takes the point`);
        }
      },
      draw(ctx) {
        table(ctx, 8);
        const mx = F.x + F.w / 2;
        const [ax, ay] = shake(outAt, 10, 0.3), [bx, by] = shake(smashAt, 6, 0.16);
        ctx.save(); ctx.translate(ax + bx, ay + by);
        ctx.save(); boil(ctx, 11, 640, 400, 0.6);
        paperRect(ctx, F.x - 24, F.y - 24, F.w + 48, F.h + 48, "night", 11, true, { rim: 0, ink: 3, lift: 12 });
        frameStrips(ctx, F.x - 24, F.y - 24, F.w + 48, F.h + 48, 11);
        paperRect(ctx, F.x, F.y, F.w, F.h, "kraft", 5, false, { ink: 3, jag: 2.5, grain: 0.25 }); // a kraft table, cream lines
        // each half leans toward its player's colour, so you always know which end is yours
        ctx.globalAlpha = 0.13; ctx.fillStyle = C.orange; ctx.fillRect(F.x, F.y, F.w / 2, F.h);
        ctx.fillStyle = C.lime; ctx.globalAlpha = 0.11; ctx.fillRect(mx, F.y, F.w / 2, F.h); ctx.globalAlpha = 1;
        // table lines, cut from cream paper; they run orange once the rally is really flying
        const hot = clamp((ball.speed - 800) / 350, 0, 1);
        ctx.strokeStyle = hot > 0.5 ? C.orange : C.cream; ctx.lineWidth = 6 + hot * 2;
        ctx.strokeRect(F.x + 12, F.y + 12, F.w - 24, F.h - 24);
        ctx.setLineDash([18, 14]); ctx.lineWidth = 3; ctx.globalAlpha = 0.7;
        ctx.beginPath(); ctx.moveTo(F.x + 12, F.y + F.h / 2); ctx.lineTo(F.x + F.w - 12, F.y + F.h / 2); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
        // the net: a taped strip of cream mesh
        paperRect(ctx, mx - 8, F.y - 18, 16, F.h + 36, "cream", 19, true, { rim: 2, ink: 2.5, lift: 5, jag: 1.5 });
        ctx.strokeStyle = "rgba(22,18,15,0.45)"; ctx.lineWidth = 1.5; ctx.beginPath();
        for (let y = F.y - 14; y < F.y + F.h + 16; y += 9) { ctx.moveTo(mx - 6, y); ctx.lineTo(mx + 6, y + 6); }
        ctx.stroke();
        tape(ctx, mx, F.y + F.h + 16, 70, -0.1, "b");
        ctx.restore();
        // the rally count on a tag at the top of the net: it pops every hit, so you can feel it speeding up
        if (hits > 0) {
          const k = popScale(hitsAt, 0.3);
          ctx.save(); ctx.translate(mx, F.y - 22); ctx.scale(k, k);
          label(ctx, `${hits}`, 0, 0, 26, hits >= 10 ? "orange" : "cream", C.ink, { rot: -0.04, seed: 70 + Math.min(hits, 9) });
          ctx.restore();
        } else tape(ctx, mx, F.y - 16, 70, 0.1, "a");
        // a miss: the scorer's shards burst where the ball left the table
        if (outAt > 0) shards(ctx, outSide === 0 ? F.x : F.x + F.w, clamp(outY, F.y, F.y + F.h), outAt, 12 + outSide, 11, 110);
        // paddles: snap toward the net, pop on contact, a charge tick under each while the snap recharges
        for (const i of [0, 1] as const) {
          const x = fx(i), k = popScale(hitAt[i], 0.22);
          ctx.save(); boil(ctx, 22 + i, x + PW / 2, py[i] + PH / 2, 0.6);
          ctx.translate(x + PW / 2, py[i] + PH / 2); ctx.scale(k, 2 - k);
          paperRect(ctx, -PW / 2, -PH / 2, PW, PH, PLAYER[i].paper, 20 + i, true, { rim: 4, ink: 3, lift: 6, jag: 2 });
          ctx.restore();
          // the player's face on a medallion riveted to the middle of the bat
          playerToken(ctx, i, x + PW / 2, py[i] + PH / 2, 21, 30);
          const ready = cd[i] <= 0, cx = px[i] + PW / 2 + (i === 0 ? -24 : 24);
          ctx.fillStyle = ready ? PLAYER[i].color : "rgba(243,230,207,0.3)";
          ctx.fillRect(cx - 3, py[i] + PH / 2 - 22, 6, ready ? 44 : 44 * (1 - cd[i] / SNAP_CD));
        }
        // the ball: no boil (it moves fast); a fading trail in the hitter's colour, then the ball itself
        trail.forEach((t, k) => {
          if (k === 0) return;
          ctx.globalAlpha = 0.42 * (1 - k / trail.length);
          ctx.fillStyle = ball.last >= 0 ? PLAYER[ball.last].color : C.cream;
          ctx.beginPath(); ctx.arc(t.x, t.y, BR * (1 - k / (trail.length + 2)), 0, Math.PI * 2); ctx.fill();
        });
        ctx.globalAlpha = 1;
        speedLines(ctx, ball.x, ball.y, ball.vx, ball.vy, BR, 380);
        if (ball.last >= 0) {
          ctx.fillStyle = PLAYER[ball.last].color; ctx.globalAlpha = ball.smash > 0 ? 0.95 : 0.5;
          ctx.beginPath(); ctx.arc(ball.x, ball.y + 2, BR + (ball.smash > 0 ? 9 : 5), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
        }
        token(ctx, ball.x, ball.y, BR + 3, "cream", undefined, 9);
        shards(ctx, sx, sy, smashAt, 9, 6, 55);
        ctx.restore();
      },
    };
  },
};
