// The landing's TV: five duels playing themselves (computer vs computer), cutting from one channel
// to the next. Only runs while the screen is visible. Picking a channel switches to it; the page
// decides what clicking the screen does (it opens that duel to play for real).
import { puckRush } from "../duels/games/puckRush";
import { rallyPaddle } from "../duels/games/rallyPaddle";
import { ringOut } from "../duels/games/ringOut";
import { tugLine } from "../duels/games/tugLine";
import { quickDraw } from "../duels/games/quickDraw";
import type { DuelDef, DuelInstance } from "../duels/types";
import { swapFace, VEX_FACE } from "../duels/draw";

export const CHANNELS: DuelDef[] = [puckRush, rallyPaddle, ringOut, tugLine, quickDraw];
const HOLD = 15; // seconds on a channel before cutting to the next

export interface TvState { channel: number; score: [number, number]; scorer?: 0 | 1; cut: boolean }

export class Montage {
  private ctx: CanvasRenderingContext2D;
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

  constructor(canvas: HTMLCanvasElement, private still = false) {
    this.ctx = canvas.getContext("2d")!;
    canvas.width = 1280; canvas.height = 720;
    this.tune(0, false);
    new IntersectionObserver(([e]) => {
      this.visible = e.intersectionRatio > 0.25;
      if (this.visible && !this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame((t) => this.frame(t)); }
    }, { threshold: [0, 0.25, 1] }).observe(canvas);
  }

  get current(): DuelDef { return CHANNELS[this.channel]; }

  /** Switch to channel i (wraps around). */
  tune(i: number, cut = true): void {
    this.channel = (i + CHANNELS.length) % CHANNELS.length;
    this.score = [0, 0]; this.pause = 0; this.onAir = 0;
    this.game = CHANNELS[this.channel].create({
      point: (p) => { this.score[p] += 1; this.pause = 1.1; this.emit(p); },
      say: () => {},
      time: () => (performance.now() - this.t0) / 1000,
    });
    this.game.resetRound();
    this.onChange({ channel: this.channel, score: [0, 0], cut });
    if (this.still) this.draw();
  }

  private emit(scorer?: 0 | 1): void { this.onChange({ channel: this.channel, score: [...this.score] as [number, number], scorer, cut: false }); }

  // on the TV, player 2 is Vex (the real duels keep Brick)
  private draw(): void { this.ctx.clearRect(0, 0, 1280, 720); swapFace(1, VEX_FACE); this.game.draw(this.ctx); swapFace(1, null); }

  private frame(t: number): void {
    if (!this.visible) { this.raf = 0; return; }
    const dt = Math.min(0.033, (t - this.last) / 1000);
    this.last = t;
    if (!this.still) {
      this.onAir += dt;
      if (this.onAir > HOLD && this.pause <= 0) { this.tune(this.channel + 1); }
      else if (this.pause > 0) { this.pause -= dt; if (this.pause <= 0) this.game.resetRound(); }
      else this.game.update(dt, [this.game.cpu!(0, dt), this.game.cpu!(1, dt)]);
    }
    this.draw();
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
  }
}
