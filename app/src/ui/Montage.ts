// The landing's TV: five duels playing themselves (computer vs computer), cutting from one channel
// to the next. Only runs while the screen is visible. Picking a channel switches to it; the page
// decides what clicking the screen does (it opens that duel to play for real).
import { puckRush } from "../duels/games/puckRush";
import { headBall } from "../duels/games/headBall";
import { spikeRun } from "../duels/games/spikeRun";
import { stackUp } from "../duels/games/stackUp";
import { inkTanks } from "../duels/games/inkTanks";
import type { DuelDef, DuelInstance, PadState } from "../duels/types";
import { quiet } from "./sound";

// the five liveliest to watch: the newest duels, not the first ones built
export const CHANNELS: DuelDef[] = [puckRush, headBall, spikeRun, stackUp, inkTanks];
const HOLD = 15; // seconds on a channel before cutting to the next

export interface TvState { channel: number; score: [number, number]; scorer?: 0 | 1; cut: boolean }

const idle = (): PadState => ({ up: false, down: false, left: false, right: false, action: false, actionHit: false, anyHit: false });
/** Stand-in player for a duel without a computer player: holds a random direction, taps action now and then. */
function wanderer(): (dt: number) => PadState {
  let t = 0; const p = idle();
  return (dt) => {
    t -= dt; p.actionHit = p.anyHit = false;
    if (t <= 0) {
      t = 0.25 + Math.random() * 0.6;
      const r = Math.random(), s = Math.random();
      p.up = r < 0.25; p.down = r >= 0.25 && r < 0.5; p.left = s < 0.35; p.right = s >= 0.35 && s < 0.7;
      p.actionHit = p.anyHit = p.action = Math.random() < 0.45;
    }
    return p;
  };
}

export class Montage {
  private ctx: CanvasRenderingContext2D;
  private bots = [wanderer(), wanderer()];
  /** While pinned (someone is pointing at a listing), the set never cuts to the next channel. */
  pinned = false;
  /** Which channel comes after channel i when the set cuts by itself (default: the next one). */
  nextOf: (i: number) => number = (i) => i + 1;
  private game!: DuelInstance;
  channel = 0;
  score: [number, number] = [0, 0];
  private pause = 0;
  private onAir = 0;
  private raf = 0;
  private last = 0;
  private visible = false;
  private t0 = performance.now();
  onChange: (s: TvState) => void = () => {};

  constructor(canvas: HTMLCanvasElement, private still = false, readonly list: DuelDef[] = CHANNELS, private hold = HOLD) {
    this.ctx = canvas.getContext("2d")!;
    canvas.width = 1280; canvas.height = 720;
    this.tune(0, false);
    new IntersectionObserver(([e]) => {
      this.visible = e.intersectionRatio > 0.25;
      if (this.visible && !this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame((t) => this.frame(t)); }
    }, { threshold: [0, 0.25, 1] }).observe(canvas);
  }

  get current(): DuelDef { return this.list[this.channel]; }

  /** Switch to channel i (wraps around). */
  tune(i: number, cut = true): void {
    this.channel = (i + this.list.length) % this.list.length;
    this.score = [0, 0]; this.pause = 0; this.onAir = 0;
    this.game = this.list[this.channel].create({
      point: (p) => { this.score[p] += 1; this.pause = 1.1; this.emit(p); },
      say: () => {},
      time: () => (performance.now() - this.t0) / 1000,
    });
    quiet(() => this.game.resetRound());
    this.onChange({ channel: this.channel, score: [0, 0], cut });
    if (this.still) this.draw();
  }

  private emit(scorer?: 0 | 1): void { this.onChange({ channel: this.channel, score: [...this.score] as [number, number], scorer, cut: false }); }

  private draw(): void { this.ctx.clearRect(0, 0, 1280, 720); this.game.draw(this.ctx); }

  private frame(t: number): void {
    if (!this.visible) { this.raf = 0; return; }
    const dt = Math.min(0.033, (t - this.last) / 1000);
    this.last = t;
    if (!this.still) {
      this.onAir += dt;
      if (!this.pinned && this.onAir > this.hold && this.pause <= 0) { this.tune(this.nextOf(this.channel)); }
      else if (this.pause > 0) { this.pause -= dt; if (this.pause <= 0) quiet(() => this.game.resetRound()); }
      else quiet(() => this.game.update(dt, this.game.cpu ? [this.game.cpu(0, dt), this.game.cpu(1, dt)] : [this.bots[0](dt), this.bots[1](dt)]));
    }
    this.draw();
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
  }
}
