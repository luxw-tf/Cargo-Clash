// The hero slot machine's three reels, in HTML so every word stays crisp type.
//  left   P1: you and your keys
//  middle the duel: each face is the real game running live (DuelPreviews)
//  right  P2: your rival (the computer opponent and invite links (soon) are on the strip)
// A strip is its faces repeated; a spin jumps to a far copy and scrolls down to the target.

import { GAMES } from "../shop/games";
import { duelById } from "../duels/registry";
import type { DuelPreviews } from "./DuelPreview";
import { ART } from "./paper";

const COPIES = 4;

const kid = (who: string) => `<img class="rf-kid" src="${ART(`cast/${who}.webp`)}" alt="" draggable="false">`;
const LEFT = [
  `${kid("rush")}<b class="rf-big">You</b><small>W A S D + Space</small>`,
  `<b class="rf-huge">P1</b><small>left hand</small>`,
  `<b class="rf-big">W A S D</b><small>to move</small>`,
  `<b class="rf-big">Space</b><small>to act</small>`,
];
const RIGHT = [
  `${kid("vex")}<b class="rf-big">Rival</b><small>Arrows + Enter</small>`,
  `${kid("brick")}<b class="rf-big">Computer</b><small class="rf-soon">pick it on any duel</small>`,
  `${kid("dot")}<b class="rf-big">Friend</b><small class="rf-soon">by link, soon</small>`,
  `<b class="rf-huge">P2</b><small>right hand</small>`,
];

const duelFace = (id: string, live: boolean) => {
  const g = GAMES.find((x) => x.id === id)!;
  const screen = !live
    ? `<span class="rf-screen rf-blank"></span>`
    : id === "cargo-clash"
      ? `<span class="rf-screen"><img data-cover="cargo-clash" alt=""></span>`
      : `<span class="rf-screen"><canvas data-reel-duel="${id}"></canvas></span>`;
  return `${screen}<b class="rf-title">${g.title}</b>`;
};

interface Reel { el: HTMLElement; strip: HTMLElement; n: number; copies: number; idx: number; fh: number; anim?: Animation }

export class Reels {
  private reels: Reel[] = [];
  readonly ids = GAMES.map((g) => g.id);
  spinning = false;
  onLanded: (duel: string) => void = () => {};
  onStart: () => void = () => {};

  constructor(private root: HTMLElement, previews: DuelPreviews) {
    const wins = root.querySelectorAll<HTMLElement>(".reel");
    const sets: [string[], string[]][] = [
      [LEFT, LEFT],
      [this.ids.map((id) => duelFace(id, true)), this.ids.map((id) => duelFace(id, false))],
      [RIGHT, RIGHT],
    ];
    wins.forEach((el, i) => {
      const [live, copy] = sets[i];
      const strip = el.querySelector<HTMLElement>(".strip")!;
      const face = (h: string) => `<div class="rf">${h}</div>`;
      // every reel travels about the same distance, however many faces it has
      const copies = Math.max(COPIES, Math.ceil((COPIES * 8) / live.length));
      strip.innerHTML = live.map(face).join("") + Array.from({ length: copies - 1 }, () => copy.map(face).join("")).join("");
      this.reels.push({ el, strip, n: live.length, copies, idx: i === 1 ? 1 : 0, fh: 0 });
    });
    root.querySelectorAll<HTMLCanvasElement>("canvas[data-reel-duel]").forEach((c) => {
      const d = duelById(c.dataset.reelDuel!);
      if (d) previews.add(c, d);
    });
    new ResizeObserver(() => this.layout()).observe(root);
    this.layout();
  }

  /** Each face is most of its window tall, so the neighbours peek above and below. */
  private layout(): void {
    for (const r of this.reels) {
      const h = r.el.clientHeight;
      r.fh = Math.round(h * 0.8);
      r.el.style.setProperty("--fh", `${r.fh}px`);
      if (!r.anim || r.anim.playState !== "running") r.strip.style.transform = `translateY(${this.y(r, r.idx)}px)`;
    }
  }
  private y(r: Reel, k: number): number { return r.el.clientHeight / 2 - r.fh / 2 - k * r.fh; }

  spin(): void {
    if (this.spinning) return;
    this.spinning = true;
    this.root.classList.add("spinning");
    this.onStart();
    let pick = Math.floor(Math.random() * this.ids.length);
    if (pick === this.reels[1].idx) pick = (pick + 1 + Math.floor(Math.random() * (this.ids.length - 1))) % this.ids.length;
    const targets = [0, pick, 0];
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let done = 0;
    this.reels.forEach((r, i) => {
      const from = this.y(r, r.idx + (r.copies - 1) * r.n), to = this.y(r, targets[i]);
      r.strip.classList.add("moving");
      r.anim = r.strip.animate(
        [{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }],
        { duration: reduce ? 300 : 1300 + i * 550, easing: "cubic-bezier(.18,.72,.26,1.08)", fill: "forwards" },
      );
      setTimeout(() => r.strip.classList.remove("moving"), reduce ? 0 : 900 + i * 550);
      r.anim.onfinish = () => {
        r.idx = targets[i];
        r.strip.style.transform = `translateY(${to}px)`;
        r.anim?.cancel();
        r.el.classList.remove("landed"); void r.el.offsetWidth; r.el.classList.add("landed");
        if (++done === 3) {
          this.spinning = false;
          this.root.classList.remove("spinning");
          this.onLanded(this.ids[pick]);
        }
      };
    });
  }

  current(): string { return this.ids[this.reels[1].idx]; }
}
