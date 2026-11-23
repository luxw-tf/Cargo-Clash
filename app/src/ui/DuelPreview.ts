// Live previews: each duel tile on the landing runs the real duel, drawn small, with two
// "attract mode" players pressing keys on their own. Only tiles on screen run, at ~30 fps.
// (The proper AI opponents replace these wandering inputs later.)

import type { DuelDef, DuelInstance, PadState } from "../duels/types";
import { W, H } from "../duels/types";
import { onArtReady } from "../duels/draw";
import { quiet } from "./sound";

const blank = (): PadState => ({ up: false, down: false, left: false, right: false, action: false, actionHit: false, anyHit: false });

/** A player that wanders: holds a random direction for a while, taps action now and then. */
class Wanderer {
  pad = blank();
  private t = 0;
  update(dt: number): void {
    this.t -= dt;
    this.pad.actionHit = false; this.pad.anyHit = false;
    if (this.t <= 0) {
      this.t = 0.25 + Math.random() * 0.6;
      const r = Math.random();
      this.pad.up = r < 0.25; this.pad.down = r >= 0.25 && r < 0.5;
      const s = Math.random();
      this.pad.left = s < 0.35; this.pad.right = s >= 0.35 && s < 0.7;
      if (Math.random() < 0.45) { this.pad.actionHit = true; this.pad.anyHit = true; }
      this.pad.action = this.pad.actionHit;
    }
  }
}

interface Live { def: DuelDef; game: DuelInstance; ctx: CanvasRenderingContext2D; canvas: HTMLCanvasElement; bots: [Wanderer, Wanderer]; on: boolean; pause: number; started: number; gated: boolean; awake: boolean }

export class DuelPreviews {
  private lives: Live[] = [];
  private last = performance.now();
  private acc = 0;

  /** gated: the tile shows a still frame and only plays while `wake(canvas, true)` (hover/focus). */
  add(canvas: HTMLCanvasElement, def: DuelDef, gated = false): void {
    const ctx = canvas.getContext("2d")!;
    const live: Live = { def, game: null as unknown as DuelInstance, ctx, canvas, bots: [new Wanderer(), new Wanderer()], on: false, pause: 0, started: performance.now(), gated, awake: false };
    live.game = def.create({
      point: () => { live.pause = 0.6; },
      say: () => {},
      time: () => (performance.now() - live.started) / 1000,
    });
    quiet(() => live.game.resetRound());
    // run a few seconds unseen, so the still frame shows a match in progress, not an empty start
    quiet(() => { for (let i = 0; i < 90; i++) { live.bots[0].update(1 / 30); live.bots[1].update(1 / 30); live.game.update(1 / 30, live.game.cpu ? [live.game.cpu(0, 1 / 30), live.game.cpu(1, 1 / 30)] : [live.bots[0].pad, live.bots[1].pad]); } });
    this.lives.push(live);
    new IntersectionObserver((es) => { live.on = es[0].isIntersecting; }, { rootMargin: "100px" }).observe(canvas);
    this.paint(live);
  }

  wake(canvas: HTMLCanvasElement, on: boolean): void {
    const l = this.lives.find((x) => x.canvas === canvas);
    if (l) l.awake = on;
  }

  start(): void {
    onArtReady(() => this.lives.forEach((l) => this.paint(l)));
    requestAnimationFrame((t) => this.frame(t));
  }

  private paint(l: Live): void {
    const c = l.canvas, w = c.clientWidth || 320, h = c.clientHeight || 180, dpr = Math.min(devicePixelRatio, 2);
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const s = Math.min(c.width / W, c.height / H);
    l.ctx.setTransform(s, 0, 0, s, (c.width - W * s) / 2, (c.height - H * s) / 2);
    l.ctx.clearRect(0, 0, W, H);
    l.game.draw(l.ctx);
  }

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.acc += dt;
    if (this.acc < 1 / 30) return;
    const step = Math.min(0.05, this.acc); this.acc = 0;
    if (document.documentElement.classList.contains("on-home") === false) return;
    for (const l of this.lives) {
      if (!l.on || (l.gated && !l.awake)) continue;
      if (l.pause > 0) {
        l.pause -= step;
        if (l.pause <= 0) quiet(() => l.game.resetRound());
      } else {
        l.bots[0].update(step); l.bots[1].update(step);
        quiet(() => l.game.update(step, l.game.cpu ? [l.game.cpu(0, step), l.game.cpu(1, step)] : [l.bots[0].pad, l.bots[1].pad]));
      }
      this.paint(l);
    }
  }
}
