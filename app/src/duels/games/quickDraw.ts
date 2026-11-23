import { DuelDef, PadState } from "../types";
const pad = (o: Partial<PadState> = {}): PadState => ({ up: false, down: false, left: false, right: false, action: false, actionHit: false, anyHit: false, ...o });

import { C, PLAYER, boil, caps, faceOf, label as tag, paperRect, sticker, table, tape } from "../draw";

// Reaction duel. Wait for DRAW, then hit your key first. Jump early and you lose the round.
export const quickDraw: DuelDef = {
  id: "quick-draw",
  title: "Quick Draw",
  genre: "Reflex",
  line: "Wait for the signal. Too early and you lose the point.",
  firstTo: 5,
  goal: "Wait for DRAW, then hit your key first; too early loses the point.",
  keys: [[{ keys: ["Space"], does: "draw (only after DRAW!)" }], [{ keys: ["Enter"], does: "draw (only after DRAW!)" }]],
  create(api) {
    let t = 0, fireAt = 0, fakeAt = -1, state: "wait" | "fire" | "done" = "wait", reaction = 0, who: 0 | 1 | -1 = -1;
    // computer player: draw after a human reaction time; very rarely jump the gun
    const react = [0, 0], fired = [false, false];
    let seenRound = -1;
    const cpu = (i: 0 | 1): PadState => {
      if (seenRound !== fireAt) { seenRound = fireAt; react[0] = 0.17 + Math.random() * 0.25; react[1] = 0.17 + Math.random() * 0.25; fired[0] = fired[1] = false; }
      if (fired[i] || state === "done") return pad();
      if (state === "fire" && t - fireAt >= react[i]) { fired[i] = true; return pad({ actionHit: true }); }
      if (state === "wait" && Math.random() < 0.0006) { fired[i] = true; return pad({ actionHit: true }); }
      return pad();
    };
    return {
      cpu,
      resetRound() {
        t = 0; state = "wait"; who = -1; reaction = 0;
        fireAt = 1.4 + Math.random() * 3.2;
        fakeAt = Math.random() < 0.45 ? 0.6 + Math.random() * (fireAt - 1) : -1; // sometimes a bait flash
      },
      update(dt, pads) {
        t += dt;
        if (state === "wait" && t >= fireAt) state = "fire";
        for (const i of [0, 1] as const) {
          if (!pads[i].actionHit || state === "done") continue;
          const other = (1 - i) as 0 | 1;
          if (state === "wait") { state = "done"; who = other; api.point(other, `${PLAYER[i].name} jumped early`); return; }
          state = "done"; who = i; reaction = Math.round((t - fireAt) * 1000);
          api.point(i, `${PLAYER[i].name} drew in ${reaction} ms`);
          return;
        }
      },
      draw(ctx) {
        const firing = state === "fire" || (state === "done" && who !== -1 && reaction > 0);
        table(ctx, 14);
        if (firing) {
          ctx.save(); boil(ctx, 2, 640, 360, 0.5);
          paperRect(ctx, 36, 40, 1208, 640, "orange", 43, true, { rim: 6, ink: 4, lift: 10, jag: 7 });
          ctx.restore();
        }
        // the gunslingers: full cast stickers, swapping to win / lose poses when the round ends
        for (const i of [0, 1] as const) {
          const face = faceOf(i), name = face.src.slice(5, -5); // "cast/vex.webp" -> "vex"
          const src = state === "done" && who !== -1 ? `poses/${name}-${who === i ? "win" : "lose"}.webp` : face.src;
          const x = i === 0 ? 220 : 1060;
          ctx.save(); boil(ctx, 60 + i, x, 600);
          sticker(ctx, src, x, 690, 410, i ? 0.03 : -0.03);
          ctx.restore();
        }
        const baiting = state === "wait" && fakeAt > 0 && t > fakeAt && t < fakeAt + 0.18;
        // blank until the round starts (the runner's countdown shows on top); the winner by the face on screen
        const winner = who === 0 || who === 1 ? faceOf(who).src.slice(5, -5) : "";
        const label = state === "wait" ? (t === 0 ? "" : baiting ? "Wait…" : "Steady") : state === "fire" ? "Draw!" : winner ? winner[0].toUpperCase() + winner.slice(1) : "";
        ctx.save(); boil(ctx, 41, 640, 320, firing ? 2 : 0.8);
        paperRect(ctx, 400, 200, 480, 220, baiting ? "lime" : state === "done" && who !== -1 ? PLAYER[who].paper : "cream", 41, true, { rim: 7, ink: 4, lift: 12, jag: 6 });
        tape(ctx, 430, 210, 120, -0.55, "a");
        tape(ctx, 850, 210, 120, 0.55, "b");
        caps(ctx, label, 640, 314, label.length > 6 ? 104 : 124, C.ink);
        ctx.restore();
        if (state === "done" && reaction > 0) tag(ctx, `${reaction} ms`, 640, 486, 40, "cream", C.ink, { rot: -0.03, seed: 4 });
      },
    };
  },
};
