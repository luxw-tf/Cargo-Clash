// Two players, one keyboard. Player 1: W A S D + Space. Player 2: arrows + Enter.
import type { PadState } from "./types";

type Held = keyof Omit<PadState, "actionHit" | "anyHit">;
const MAP: Record<string, [0 | 1, Held]> = {
  KeyW: [0, "up"], KeyS: [0, "down"], KeyA: [0, "left"], KeyD: [0, "right"], Space: [0, "action"],
  ArrowUp: [1, "up"], ArrowDown: [1, "down"], ArrowLeft: [1, "left"], ArrowRight: [1, "right"], Enter: [1, "action"],
};

const blank = (): PadState => ({ up: false, down: false, left: false, right: false, action: false, actionHit: false, anyHit: false });

export class Pads {
  readonly pads: [PadState, PadState] = [blank(), blank()];
  private hits: [boolean, boolean] = [false, false];
  private any: [boolean, boolean] = [false, false];
  /** Keys pressed since the last frame. A key tapped and let go before any frame saw it stays down for
   *  exactly one frame, so a very quick tap (Hand Off, Copycat, Dash) is never lost. */
  private fresh = new Set<string>();
  private releaseNext: [0 | 1, Held][] = [];
  private releaseAfter: [0 | 1, Held][] = [];
  enabled = false;

  constructor() {
    window.addEventListener("keydown", (e) => this.key(e, true));
    window.addEventListener("keyup", (e) => this.key(e, false));
    window.addEventListener("blur", () => this.clear());
  }

  private key(e: KeyboardEvent, down: boolean): void {
    if (!this.enabled) return;
    const m = MAP[e.code];
    if (!m) return;
    e.preventDefault();
    const [p, k] = m;
    if (down && !e.repeat) {
      this.any[p] = true;
      if (k === "action") this.hits[p] = true;
      this.fresh.add(e.code);
    }
    if (!down && this.fresh.has(e.code)) { this.releaseAfter.push([p, k]); return; }
    this.pads[p][k] = down;
  }

  /** Call once per frame before update: latches edge-triggered presses. */
  latch(): void {
    // taps that the previous frame saw held down are let go now
    for (const [p, k] of this.releaseNext) this.pads[p][k] = false;
    this.releaseNext = this.releaseAfter; this.releaseAfter = [];
    this.fresh.clear();
    for (const p of [0, 1] as const) {
      this.pads[p].actionHit = this.hits[p];
      this.pads[p].anyHit = this.any[p];
      this.hits[p] = false;
      this.any[p] = false;
    }
  }

  clear(): void {
    for (const p of this.pads) Object.assign(p, blank());
    this.hits = [false, false];
    this.any = [false, false];
    this.fresh.clear(); this.releaseNext = []; this.releaseAfter = [];
  }
}
