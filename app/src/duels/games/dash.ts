// Sprint race. Alternate your left and right keys to take a stride; the same key twice goes nowhere.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, label, paperRect, playerToken, rng, speedLines, table, tape } from "../draw";
import { board, edges, floor, pad } from "./kit";

const STEPS = 36, X0 = 250, X1 = 1070, LANE = [340, 520], R = 40, SP = (X1 - X0) / STEPS;

const now = () => performance.now() / 1000;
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
export const dash: DuelDef = {
  id: "dash",
  title: "Dash",
  genre: "Mash",
  line: "Alternate left and right to sprint to the line.",
  firstTo: 3,
  goal: "Alternate left and right as fast as you can to cross the line first.",
  keys: [[{ keys: ["A", "D"], does: "alternate to run" }], [{ keys: ["←", "→"], does: "alternate to run" }]],
  create(api) {
    const e = edges();
    const steps = [0, 0], shown = [0, 0], last: ("left" | "right" | "")[] = ["", ""];
    let over = false, endAt = -9, won = 0;
    // computer: taps the keys in turn at its own pace, and fumbles the odd one
    const rate = [8, 8], gap = [0, 0], next: ("left" | "right")[] = ["left", "left"];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      gap[i] -= dt;
      if (gap[i] > 0) return pad();
      gap[i] = 1 / rate[i];
      const k = next[i];
      if (Math.random() > 0.08) next[i] = k === "left" ? "right" : "left";
      return pad({ [k]: true });
    };
    return {
      cpu,
      resetRound() {
        steps[0] = steps[1] = shown[0] = shown[1] = 0; last[0] = last[1] = ""; over = false; endAt = -9; e.reset();
        for (const i of [0, 1]) { rate[i] = 6.5 + Math.random() * 3; gap[i] = Math.random() * 0.2; }
      },
      update(dt, pads) {
        if (over) return;
        e.step(pads);
        for (const i of [0, 1] as const) {
          for (const k of ["left", "right"] as const) {
            if (e.hit(i, k) && last[i] !== k) {
              last[i] = k; steps[i]++;
              if (steps[i] === STEPS / 2 && steps[1 - i] < STEPS / 2) api.say(`${PLAYER[i].name} hits halfway first`);
            }
          }
          shown[i] += (steps[i] - shown[i]) * Math.min(1, dt * 14);
        }
        for (const i of [0, 1] as const) {
          if (steps[i] >= STEPS) { over = true; endAt = now(); won = i; api.point(i, `${PLAYER[i].name} breaks the tape`); return; }
        }
      },
      draw(ctx) {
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
          const x = X0 + SP * shown[i], y = LANE[i] - Math.abs(Math.sin(shown[i] * Math.PI)) * 8;
          ctx.save(); boil(ctx, 46 + i, x, y);
          speedLines(ctx, x, y, (steps[i] - shown[i]) * 14 * SP, 0, R, 150);
          playerToken(ctx, i, x, y, R);
          ctx.restore();
        }
        if (over) burst(ctx, X1 + 23, LANE[won], now() - endAt, 60 + won);
      },
    };
  },
};
