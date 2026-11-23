import { DuelDef, PadState } from "../types";
const pad = (o: Partial<PadState> = {}): PadState => ({ up: false, down: false, left: false, right: false, action: false, actionHit: false, anyHit: false, ...o });

import { C, PLAYER, boil, faceOf, frameStrips, label, paperRect, playerToken, ropeStroke, sticker, table, tape, token } from "../draw";

// Rhythm tug of war. Pull on the beat to gain ground; off-beat pulls slip. Mashing loses.
const BEAT = 0.5, WINDOW = 0.13, GAIN = 0.075, SLIP = 0.04;

export const tugLine: DuelDef = {
  id: "tug-line",
  title: "Tug Line",
  genre: "Mash",
  line: "Pull on the beat. Off-beat pulls slip.",
  firstTo: 3,
  goal: "Pull on the beat to drag the flag over your line.",
  keys: [[{ keys: ["Space"], does: "pull, on the beat" }], [{ keys: ["Enter"], does: "pull, on the beat" }]],
  create(api) {
    let m = 0, t = 0;
    const flash = [0, 0], miss = [0, 0];
    // computer player: pull on the beat, not every beat, and now and then off it
    const lastBeat = [-1, -1];
    const cpu = (i: 0 | 1): PadState => {
      const beat = Math.round(t / BEAT), phase = t % BEAT, off = Math.min(phase, BEAT - phase);
      if (beat !== lastBeat[i] && off <= WINDOW * 0.7) {
        lastBeat[i] = beat;
        return pad({ actionHit: Math.random() < 0.8 });
      }
      return pad({ actionHit: Math.random() < 0.004 });
    };
    return {
      cpu,
      resetRound() { m = 0; t = 0; flash[0] = flash[1] = miss[0] = miss[1] = 0; },
      update(dt, pads) {
        t += dt;
        const phase = t % BEAT;
        const off = Math.min(phase, BEAT - phase); // distance to nearest beat
        for (const i of [0, 1] as const) {
          flash[i] = Math.max(0, flash[i] - dt * 3); miss[i] = Math.max(0, miss[i] - dt * 3);
          if (pads[i].actionHit) {
            const dirn = i === 0 ? -1 : 1;
            if (off <= WINDOW) { m += dirn * GAIN; flash[i] = 1; }
            else { m -= dirn * SLIP; miss[i] = 1; }
          }
        }
        if (m <= -1) api.point(0, `${PLAYER[0].name} drags it over`);
        else if (m >= 1) api.point(1, `${PLAYER[1].name} drags it over`);
      },
      draw(ctx) {
        table(ctx, 12);
        const beatK = 1 - ((t % BEAT) / BEAT);
        // beat lamp: a paper sun that pops on every beat
        ctx.save(); boil(ctx, 3, 640, 200);
        ctx.globalAlpha = 0.35 + beatK * 0.65;
        token(ctx, 640, 200, 30 + beatK * 18, beatK > 0.7 ? "#fff6ea" : "kraft", undefined, 4); // neutral: the beat belongs to both
        ctx.restore();
        // the rivals dig in either side, behind the strip
        sticker(ctx, faceOf(0).src, 300, 352, 250, -0.06);
        sticker(ctx, faceOf(1).src, 980, 352, 250, 0.06);
        ctx.save(); boil(ctx, 31, 640, 430, 0.6);
        paperRect(ctx, 120, 330, 1040, 200, "night", 31, true, { rim: 0, ink: 3, lift: 12 });
        paperRect(ctx, 140, 348, 1000, 164, "kraft", 35, false, { ink: 3, jag: 2, grain: 0.25 });
        frameStrips(ctx, 120, 330, 1040, 200, 31);
        // win lines: strips of each player's paper
        paperRect(ctx, 326, 338, 14, 184, PLAYER[0].paper, 32, true, { rim: 3, ink: 2.5, lift: 4, jag: 2 });
        paperRect(ctx, 940, 338, 14, 184, PLAYER[1].paper, 33, true, { rim: 3, ink: 2.5, lift: 4, jag: 2 });
        tape(ctx, 150, 336, 100, -0.4, "a");
        tape(ctx, 1130, 524, 100, -0.4, "b");
        ctx.restore();
        const shift = m * 306;
        ctx.beginPath(); ctx.moveTo(170 + shift, 430); ctx.lineTo(1110 + shift, 430); ropeStroke(ctx, 14);
        // flag tied to the middle of the rope
        ctx.save(); boil(ctx, 34, 640 + shift, 400);
        ctx.fillStyle = C.ink; ctx.fillRect(636 + shift, 352, 8, 84);
        ctx.beginPath(); ctx.moveTo(644 + shift, 354); ctx.lineTo(700 + shift, 372); ctx.lineTo(644 + shift, 392); ctx.closePath();
        ctx.lineJoin = "round"; ctx.strokeStyle = C.cream; ctx.lineWidth = 6; ctx.stroke();
        ctx.fillStyle = m < 0 ? C.orange : m > 0 ? C.lime : C.cream; ctx.fill();
        ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.restore();
        for (const i of [0, 1] as const) {
          const x = (i === 0 ? 170 : 1110) + shift;
          ctx.save(); boil(ctx, 40 + i, x, 430);
          playerToken(ctx, i, x, 430, 44 + flash[i] * 8);
          ctx.restore();
          if (miss[i] > 0) { ctx.save(); ctx.globalAlpha = miss[i]; label(ctx, "Slip", x, 352, 26, "cream", C.ink, { rot: i ? 0.08 : -0.08, seed: 50 + i }); ctx.restore(); }
        }
      },
    };
  },
};
