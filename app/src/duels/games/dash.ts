// Sprint race. Wait for the starter's GO, then alternate your left and right keys to take a stride. The same
// key twice (or both at once) is a stumble, and going before GO is a false start that holds you back.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, label, paperRect, playerToken, speedLines, table, tape } from "../draw";
import { board, clock as now, edges, floor, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

const STEPS = 36, X0 = 250, X1 = 1070, LANE = [340, 520], R = 40, SP = (X1 - X0) / STEPS;
/** Seconds frozen after a stumble, and after a false start (counted from GO). */
const STUMBLE = 0.2, FALSE_START = 0.8;
/** Sound only from the duel being played, not from the landing's live previews. */
const live = () => typeof document !== "undefined" && !!document.querySelector?.(".duel:not([hidden])");
export const dash: DuelDef = {
  id: "dash",
  title: "Dash",
  genre: "Mash",
  line: "Alternate left and right to sprint to the line.",
  firstTo: 3,
  goal: "Wait for GO, then alternate left and right to cross the line first; the same key twice stumbles, and going early is a false start.",
  keys: [[{ keys: ["A", "D"], does: "alternate to run (after GO)" }], [{ keys: ["←", "→"], does: "alternate to run (after GO)" }]],
  create(api) {
    const e = edges();
    const steps = [0, 0], shown = [0, 0], last: ("left" | "right" | "")[] = ["", ""];
    const frozen = [0, 0], stumbleAt = [-9, -9], falseAt = [-9, -9], stepAt = [-9, -9];
    let over = false, endAt = -9, won = 0, t = 0, goAt = 1, goWall = -9, rounds = 0;
    // computer: waits for GO (now and then twitching early), then taps the keys in turn at its own pace and fumbles the odd one
    const rate = [8, 8], gap = [0, 0], next: ("left" | "right")[] = ["left", "left"], react = [0.2, 0.2];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      if (over) return pad();
      if (t < goAt) return Math.random() < 0.05 * dt ? pad({ [next[i]]: true }) : pad();
      if (t < goAt + react[i]) return pad();
      gap[i] -= dt;
      if (gap[i] > 0) return pad();
      gap[i] = 1 / rate[i];
      const k = next[i];
      if (Math.random() > 0.06) next[i] = k === "left" ? "right" : "left";
      return pad({ [k]: true });
    };
    return {
      cpu,
      resetRound() {
        steps[0] = steps[1] = shown[0] = shown[1] = 0; last[0] = last[1] = ""; over = false; endAt = -9; e.reset();
        // the first round starts on the runner's own countdown; after each point the starter calls Set… GO!
        t = 0; goAt = rounds++ ? 0.9 + Math.random() * 1.1 : 0; goWall = -9;
        for (const i of [0, 1]) {
          rate[i] = 6.5 + Math.random() * 3; gap[i] = 0; react[i] = 0.15 + Math.random() * 0.2;
          frozen[i] = 0; stumbleAt[i] = falseAt[i] = stepAt[i] = -9;
        }
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) shown[i] += (steps[i] - shown[i]) * Math.min(1, dt * 14);
        if (over) return;
        e.step(pads);
        const before = t < goAt;
        t += dt;
        if (before && t >= goAt && goAt > 0) { goWall = now(); if (live()) sfx.bang(); }
        for (const i of [0, 1] as const) {
          const L = e.hit(i, "left"), Rt = e.hit(i, "right");
          if (!L && !Rt) continue;
          if (t < goAt) {
            // jumped the gun: held in the blocks for a moment after GO (once per round)
            if (frozen[i] === 0) { frozen[i] = goAt + FALSE_START; falseAt[i] = now(); if (live()) sfx.crash(); api.say(`${PLAYER[i].name} false start`); }
            continue;
          }
          if (t < frozen[i]) continue;
          const k = L && Rt ? "" : L ? "left" : "right";
          if (k === "" || k === last[i]) {
            // both keys at once, or the same key twice: a stumble
            frozen[i] = t + STUMBLE; stumbleAt[i] = now(); last[i] = "";
            if (live()) sfx.bounce();
            continue;
          }
          last[i] = k; steps[i]++; stepAt[i] = now();
          if (live()) sfx.tick();
          if (steps[i] === STEPS / 2 && steps[1 - i] < STEPS / 2) api.say(`${PLAYER[i].name} hits halfway first`);
        }
        for (const i of [0, 1] as const) {
          if (steps[i] >= STEPS) {
            over = true; endAt = now(); won = i;
            const by = steps[i] - steps[1 - i];
            if (live()) sfx.hit(1);
            api.point(i, by <= 1 ? `${PLAYER[i].name} wins by a nose` : `${PLAYER[i].name} breaks the tape by ${by} strides`);
            return;
          }
        }
      },
      draw(ctx) {
        const [sx, sy] = shake(endAt, 9, 0.3);
        ctx.save(); ctx.translate(sx, sy);
        table(ctx, 40);
        board(ctx, 110, 190, 1060, 480, 40);
        floor(ctx, 130, 210, 1020, 440, "road", 41);
        ctx.save(); boil(ctx, 41, 640, 430, 0.4);
        // cream lane lines, a start line, and a distance tick every stride (longer every sixth)
        ctx.fillStyle = C.cream;
        for (const y of [250, 430, 610]) ctx.fillRect(140, y - 2.5, 1000, 5);
        ctx.fillRect(X0 - 50, 250, 5, 360);
        for (const ly of LANE) for (let s = 1; s < STEPS; s++) ctx.fillRect(X0 + SP * s - 1.5, ly + 90 - (s % 6 ? 10 : 20), 3, s % 6 ? 10 : 20);
        ctx.restore();
        // start blocks and key chips at the head of each lane
        for (const i of [0, 1] as const) {
          for (const dy of [-16, 16]) paperRect(ctx, X0 - 88, LANE[i] + dy - 8, 26, 16, "kraft", 50 + i * 2 + (dy > 0 ? 1 : 0), true, { rim: 2, ink: 2.5, lift: 4, jag: 1.5 });
          label(ctx, i === 0 ? "A  D" : "←  →", X0 - 78, LANE[i] - 56, 22, PLAYER[i].paper, C.ink, { seed: 54 + i, rot: i ? 0.04 : -0.04 });
        }
        // the finish: a chequered paper strip across both lanes, taped at each end
        ctx.save(); boil(ctx, 43, X1 + 23, 430, 0.6);
        paperRect(ctx, X1 + 8, 250, 30, 360, "cream", 44, true, { rim: 4, ink: 3, lift: 7, jag: 1.5 });
        ctx.fillStyle = C.ink;
        for (let r = 0; r < 24; r++) ctx.fillRect(X1 + 8 + (r % 2) * 15, 250 + r * 15, 15, 15);
        tape(ctx, X1 + 23, 248, 70, 0.25, "a");
        tape(ctx, X1 + 23, 612, 70, -0.25, "b");
        ctx.restore();
        for (const i of [0, 1] as const) {
          const x = X0 + SP * shown[i], y = LANE[i] - Math.abs(Math.sin(shown[i] * Math.PI)) * 8, k = popScale(stepAt[i], 0.08);
          // runners move every frame, so no stop-motion wobble on them
          ctx.save();
          speedLines(ctx, x, y, (steps[i] - shown[i]) * 14 * SP, 0, R, 150);
          ctx.translate(x, y + R); ctx.scale(k, 2 - k); ctx.translate(-x, -y - R);
          playerToken(ctx, i, x, y, R);
          ctx.restore();
          const st = now() - stumbleAt[i], fs = now() - falseAt[i];
          if (fs < 1.4) label(ctx, "False start", x + 90, y - 58, 22, "night", C.dim, { seed: 64 + i, rot: i ? 0.05 : -0.05, font: "type" });
          else if (st < 0.45) label(ctx, "Stumble", x + 70, y - 58, 22, "cream", C.ink, { seed: 62 + i, rot: i ? 0.06 : -0.06 });
        }
        // the starter: Set… then GO!
        if ((t > 0 && t < goAt) || now() - goWall < 0.5) {
          const go = t >= goAt, k = go ? popScale(goWall, 0.3) : 1;
          ctx.save(); ctx.translate(640, 430); ctx.scale(k, k);
          label(ctx, go ? "Go!" : "Set…", 0, 0, go ? 64 : 48, "cream", C.ink, { seed: 66, rot: -0.03 });
          ctx.restore();
        }
        if (over) shards(ctx, X1 + 23, LANE[won], endAt, 60 + won, 10, 120);
        ctx.restore();
      },
    };
  },
};
