// Small shared helpers for the duels: blank pad states, key edges, the framed night board most duels sit on.
import type { PadState } from "../types";
import { C, boil, frameStrips, paperRect, rng, tape } from "../draw";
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

/** Seconds on the real clock (keeps effects moving during the runner's pause after a point). */
export const clock = () => performance.now() / 1000;

/** A quick scale "pop" for something that just happened at time `at` (clock seconds): 1 -> 1.25 -> 1 over 0.18 s. */
export function popScale(at: number, amount = 0.25): number {
  const k = (clock() - at) / 0.18;
  return k < 0 || k > 1 ? 1 : 1 + amount * Math.sin(k * Math.PI);
}

/** A burst of cut-paper shards (orange, lime, cream with ink edges) flung out from (x, y), started at `at`. */
export function shards(ctx: CanvasRenderingContext2D, x: number, y: number, at: number, seed = 1, n = 9, reach = 90): void {
  const t = clock() - at;
  if (t < 0 || t > 0.7) return;
  const r = rng(seed), out = Math.min(1, t * 5), cols = [C.orange, C.lime, C.cream];
  ctx.save(); ctx.globalAlpha *= Math.min(1, (0.7 - t) * 4); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.lineJoin = "round";
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = (reach * 0.4 + r() * reach * 0.6) * out, s = 6 + r() * 7;
    ctx.save(); ctx.translate(x + Math.cos(a) * d, y + Math.sin(a) * d + t * t * 160); ctx.rotate(a + t * 5);
    ctx.fillStyle = cols[i % 3]; ctx.beginPath(); ctx.moveTo(-s, -s * 0.45); ctx.lineTo(s, 0); ctx.lineTo(-s * 0.4, s * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** Camera shake offset for a shake started at `at`, lasting `dur` seconds: apply with ctx.translate(...). */
export function shake(at: number, amp = 8, dur = 0.25): [number, number] {
  const t = clock() - at;
  if (t < 0 || t > dur) return [0, 0];
  const k = (1 - t / dur) * amp, f = Math.floor(clock() * 60);
  return [Math.sin(f * 12.9) * k, Math.cos(f * 7.3) * k];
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
