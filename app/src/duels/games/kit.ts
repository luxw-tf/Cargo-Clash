// Small shared helpers for the duels: blank pad states, key edges, the framed night board most duels sit on.
import type { PadState } from "../types";
import { C, boil, frameStrips, paperRect, tape } from "../draw";
import type { Fill } from "../draw";

/** A pad with nothing pressed, plus any overrides (computer players build their presses with this). */
export const pad = (o: Partial<PadState> = {}): PadState => ({ up: false, down: false, left: false, right: false, action: false, actionHit: false, anyHit: false, ...o });

type Dir = "up" | "down" | "left" | "right";
/** Turns held direction keys into "pressed this frame" edges. Call `step(pads)` once per update. */
export function edges() {
  const prev: Record<Dir, boolean>[] = [{ up: false, down: false, left: false, right: false }, { up: false, down: false, left: false, right: false }];
  const hit: Record<Dir, boolean>[] = [{ up: false, down: false, left: false, right: false }, { up: false, down: false, left: false, right: false }];
  return {
    step(pads: [PadState, PadState]): void {
      for (const i of [0, 1] as const) for (const k of ["up", "down", "left", "right"] as Dir[]) {
        hit[i][k] = pads[i][k] && !prev[i][k];
        prev[i][k] = pads[i][k];
      }
    },
    /** True on the frame player i first pressed direction k. */
    hit: (i: 0 | 1, k: Dir) => hit[i][k],
    reset(): void { for (const i of [0, 1]) for (const k of ["up", "down", "left", "right"] as Dir[]) { prev[i][k] = hit[i][k] = false; } },
  };
}

/** The playing surface laid inside a board: a sheet of real paper stock (cream, kraft, corrugated, road)
 *  with an ink edge and grain, so the game never sits on bare black. `lines` draws cream court lines inset by it. */
export function floor(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, stock: Fill = "kraft", seed = 3, lines = 0): void {
  ctx.save(); boil(ctx, seed, x + w / 2, y + h / 2, 0.4);
  paperRect(ctx, x, y, w, h, stock, seed, false, { ink: 3, jag: 2.5, grain: 0.25 });
  if (lines) {
    ctx.strokeStyle = stock === "cream" ? "rgba(22,18,15,0.55)" : C.cream; ctx.lineWidth = 5;
    ctx.strokeRect(x + lines, y + lines, w - lines * 2, h - lines * 2);
  }
  ctx.restore();
}

/** The standard duel board: a charcoal sheet with torn orange (P1 side) and lime (P2 side) strips round it, taped down. */
export function board(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed = 1): void {
  ctx.save(); boil(ctx, seed, x + w / 2, y + h / 2, 0.6);
  paperRect(ctx, x, y, w, h, "night", seed, true, { rim: 0, ink: 3, lift: 12 });
  frameStrips(ctx, x, y, w, h, seed);
  tape(ctx, x + 30, y + 6, 100, -0.5, "a");
  tape(ctx, x + w - 30, y + h - 6, 100, -0.5, "b");
  ctx.restore();
}
