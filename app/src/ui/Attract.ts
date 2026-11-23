// Attract mode for the landing: Puck Rush plays itself (computer vs computer) like an arcade cabinet.
// Space puts a person on Rush (W A S D), Enter puts one on Vex (arrows). Leave the keys alone for a
// while and the computer takes back over. Only runs while the screen is on screen.
import { puckRush } from "../duels/games/puckRush";
import { Pads } from "../duels/input";
import type { DuelInstance, PadState } from "../duels/types";
import { swapFace, VEX_FACE } from "../duels/draw";

const IDLE = 9; // seconds without a key before a joined player hands back to the computer

export class Attract {
  private ctx: CanvasRenderingContext2D;
  private game!: DuelInstance;
  private pads = new Pads();
  private human: [boolean, boolean] = [false, false];
  private idle: [number, number] = [0, 0];
  private score: [number, number] = [0, 0];
  private pause = 0;
  private raf = 0;
  private last = 0;
  private visible = false;
  private t0 = performance.now();
  onChange: (s: { score: [number, number]; human: [boolean, boolean]; scorer?: 0 | 1 }) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    canvas.width = 1280; canvas.height = 720;
    this.newGame();
    new IntersectionObserver(([e]) => {
      this.visible = e.intersectionRatio > 0.35;
      this.pads.enabled = this.visible && (this.human[0] || this.human[1]);
      if (this.visible && !this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame((t) => this.frame(t)); }
      if (!this.visible) this.handBack();
    }, { threshold: [0, 0.35, 1] }).observe(canvas);
  }

  /** Is a person playing right now? (the landing uses this to keep Space and arrows for the game) */
  get playing(): boolean { return this.visible && (this.human[0] || this.human[1]); }

  /** A person takes over player p. */
  join(p: 0 | 1): void {
    if (!this.visible) return;
    if (!this.human[0] && !this.human[1]) { this.score = [0, 0]; this.game.resetRound(); }
    this.human[p] = true; this.idle[p] = 0;
    this.pads.enabled = true; this.pads.clear();
    this.emit();
  }

  private handBack(): void {
    if (!this.human[0] && !this.human[1]) return;
    this.human = [false, false];
    this.pads.enabled = false; this.pads.clear();
    this.emit();
  }

  private newGame(): void {
    this.game = puckRush.create({
      point: (p) => {
        this.score[p] += 1; this.pause = 1.1;
        if (this.score[p] >= 5) this.score = [0, 0];
        this.emit(p);
      },
      say: () => {},
      time: () => (performance.now() - this.t0) / 1000,
    });
    this.game.resetRound();
  }

  private emit(scorer?: 0 | 1): void { this.onChange({ score: [...this.score] as [number, number], human: [...this.human] as [boolean, boolean], scorer }); }

  private frame(t: number): void {
    if (!this.visible) { this.raf = 0; return; }
    const dt = Math.min(0.033, (t - this.last) / 1000);
    this.last = t;
    this.pads.latch();
    if (this.pause > 0) {
      this.pause -= dt;
      if (this.pause <= 0) this.game.resetRound();
    } else {
      const pads: [PadState, PadState] = [this.pad(0, dt), this.pad(1, dt)];
      this.game.update(dt, pads);
    }
    this.ctx.clearRect(0, 0, 1280, 720);
    swapFace(1, VEX_FACE);          // on the landing, player 2 is Vex
    this.game.draw(this.ctx);
    swapFace(1, null);
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
  }

  private pad(p: 0 | 1, dt: number): PadState {
    if (this.human[p]) {
      const k = this.pads.pads[p];
      if (k.up || k.down || k.left || k.right || k.action) this.idle[p] = 0; else this.idle[p] += dt;
      if (this.idle[p] > IDLE) { this.human[p] = false; this.emit(); if (!this.human[0] && !this.human[1]) this.pads.enabled = false; }
      return k;
    }
    return this.game.cpu!(p, dt);
  }
}
