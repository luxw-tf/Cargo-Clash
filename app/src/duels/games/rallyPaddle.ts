import { DuelDef, PadState } from "../types";
const pad = (o: Partial<PadState> = {}): PadState => ({ up: false, down: false, left: false, right: false, action: false, actionHit: false, anyHit: false, ...o });

import { C, PLAYER, boil, clamp, frameStrips, paperRect, speedLines, table, tape, token } from "../draw";

// Paddle rally. Every hit speeds the ball up; where it hits the paddle sets the angle.
const F = { x: 110, y: 110, w: 1060, h: 570 };
const PH = 130, PW = 20, BR = 13, PSPEED = 560;

export const rallyPaddle: DuelDef = {
  id: "rally-paddle",
  title: "Rally Paddle",
  firstTo: 5,
  goal: "Return the ball until your rival misses.",
  keys: [[{ keys: ["W", "S"], does: "paddle up and down" }], [{ keys: ["↑", "↓"], does: "paddle up and down" }]],
  create(api) {
    const py = [0, 0];
    const ball = { x: 0, y: 0, vx: 0, vy: 0, speed: 420 };
    let serve: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    let hits = 0;
    const px = [F.x + 30, F.x + F.w - 30 - PW];

    // computer player: follow the ball when it is coming at you, drift home when it is not
    const aim = [0, 0], re = [0, 0];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      re[i] -= dt;
      if (re[i] <= 0) {
        re[i] = 0.1 + Math.random() * 0.12;
        const toward = i === 0 ? ball.vx < 0 : ball.vx > 0;
        aim[i] = (toward ? ball.y : F.y + F.h / 2) + (Math.random() - 0.5) * PH * 0.7;
      }
      const e = aim[i] - (py[i] + PH / 2);
      return pad({ down: e > 12, up: e < -12 });
    };
    return {
      cpu,
      resetRound() {
        py[0] = py[1] = F.y + F.h / 2 - PH / 2;
        Object.assign(ball, { x: F.x + F.w / 2, y: F.y + F.h / 2, speed: 420 });
        const a = (Math.random() - 0.5) * 0.7;
        ball.vx = Math.cos(a) * ball.speed * serve; ball.vy = Math.sin(a) * ball.speed;
        hits = 0;
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) {
          const dir = (pads[i].down ? 1 : 0) - (pads[i].up ? 1 : 0);
          py[i] = clamp(py[i] + dir * PSPEED * dt, F.y, F.y + F.h - PH);
        }
        ball.x += ball.vx * dt; ball.y += ball.vy * dt;
        if (ball.y < F.y + BR) { ball.y = F.y + BR; ball.vy = Math.abs(ball.vy); }
        if (ball.y > F.y + F.h - BR) { ball.y = F.y + F.h - BR; ball.vy = -Math.abs(ball.vy); }

        for (const i of [0, 1] as const) {
          const towards = i === 0 ? ball.vx < 0 : ball.vx > 0;
          const edge = i === 0 ? px[0] + PW : px[1];
          const crossing = i === 0 ? ball.x - BR <= edge && ball.x > px[0] : ball.x + BR >= edge && ball.x < px[1] + PW;
          if (towards && crossing && ball.y > py[i] - BR && ball.y < py[i] + PH + BR) {
            const off = clamp((ball.y - (py[i] + PH / 2)) / (PH / 2), -1, 1);
            ball.speed = Math.min(1200, ball.speed * 1.07);
            const a = off * 1.0;
            ball.vx = Math.cos(a) * ball.speed * (i === 0 ? 1 : -1);
            ball.vy = Math.sin(a) * ball.speed;
            ball.x = i === 0 ? edge + BR : edge - BR;
            hits++;
            if (hits % 6 === 0) api.say(`Rally ${hits}!`);
          }
        }
        if (ball.x < F.x - 30) { serve = -1; api.point(1, `${PLAYER[1].name} takes the point`); }
        else if (ball.x > F.x + F.w + 30) { serve = 1; api.point(0, `${PLAYER[0].name} takes the point`); }
      },
      draw(ctx) {
        table(ctx, 8);
        const mx = F.x + F.w / 2, my = F.y + F.h / 2;
        ctx.save(); boil(ctx, 11, 640, 400, 0.6);
        paperRect(ctx, F.x - 24, F.y - 24, F.w + 48, F.h + 48, "night", 11, true, { rim: 0, ink: 3, lift: 12 });
        frameStrips(ctx, F.x - 24, F.y - 24, F.w + 48, F.h + 48, 11);
        paperRect(ctx, F.x, F.y, F.w, F.h, "#1d1d1d", 5, false, { ink: 3, jag: 2.5, grain: 0.35 });
        // white table lines, cut from cream paper
        ctx.strokeStyle = C.cream; ctx.lineWidth = 6;
        ctx.strokeRect(F.x + 12, F.y + 12, F.w - 24, F.h - 24);
        ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(F.x + 12, my); ctx.lineTo(F.x + F.w - 12, my); ctx.stroke();
        // the net: a taped strip of cream mesh
        paperRect(ctx, mx - 8, F.y - 18, 16, F.h + 36, "cream", 19, true, { rim: 2, ink: 2.5, lift: 5, jag: 1.5 });
        ctx.strokeStyle = "rgba(22,18,15,0.45)"; ctx.lineWidth = 1.5; ctx.beginPath();
        for (let y = F.y - 14; y < F.y + F.h + 16; y += 9) { ctx.moveTo(mx - 6, y); ctx.lineTo(mx + 6, y + 6); }
        ctx.stroke();
        tape(ctx, mx, F.y - 16, 70, 0.1, "a");
        tape(ctx, mx, F.y + F.h + 16, 70, -0.1, "b");
        ctx.restore();
        for (const i of [0, 1] as const) {
          ctx.save(); boil(ctx, 22 + i, px[i] + PW / 2, py[i] + PH / 2);
          paperRect(ctx, px[i], py[i], PW, PH, PLAYER[i].paper, 20 + i, true, { rim: 4, ink: 3, lift: 6, jag: 2 });
          ctx.restore();
        }
        ctx.save(); boil(ctx, 30, ball.x, ball.y);
        speedLines(ctx, ball.x, ball.y, ball.vx, ball.vy, BR, 380);
        token(ctx, ball.x, ball.y, BR, "cream", undefined, 9);
        ctx.restore();
      },
    };
  },
};
