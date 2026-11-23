// Runs one duel: how-to-play card (both players ready up), countdown, play to `firstTo`,
// point pauses, final card. Used standalone (play one duel) and by the Cup (best of five).
// The HUD is cut paper in the DOM; the arena itself is drawn by each duel on the canvas.

import { DuelApi, DuelDef, DuelInstance, H, KeyHint, W } from "./types";
import { Pads } from "./input";
import { PLAYER, faceOf, looksAway } from "./draw";
import { torn } from "../ui/paper";
import { sfx, soundOn, setSound, onSoundChange } from "../ui/sound";
import { Opponent, opponent, setOpponent } from "./opponent";
import type { PadState } from "./types";

type Phase = "intro" | "countdown" | "playing" | "point" | "done";

export interface RunOptions {
  /** Called when someone reaches firstTo. */
  onFinish?: (winner: 0 | 1) => void;
  /** Label on the final card's main button. Default "Rematch". */
  nextLabel?: string;
  /** Hide Rematch/Back on the final card (the Cup drives what happens next). */
  managed?: boolean;
  /** Skip the how-to-play card and go straight to the countdown. */
  skipIntro?: boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = "") => {
  const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e;
};
const ART = (p: string) => `${import.meta.env.BASE_URL}art/${p}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Natural widths of the cast stickers, so CSS can crop the head the same way the canvas does. */
const NAT_W: Record<string, number> = { "cast/rush.webp": 374, "cast/dot.webp": 468, "cast/brick.webp": 412, "cast/vex.webp": 449 };
const READY_KEY = ["Space", "Enter"] as const;
const PAPER = ["orange", "lime"] as const;

/** A round cut-out of a player's face (cropped from their cast sticker). */
function face(p: 0 | 1, cls = ""): string {
  const f = faceOf(p), nw = NAT_W[f.src] ?? 412;
  return `<span class="duel-face ${PAPER[p]} ${cls}" aria-hidden="true"><i style="background-image:url(${ART(f.src)});background-size:calc(var(--s) * ${(nw / f.s * 1.02).toFixed(3)}) auto;background-position:calc(var(--s) * ${(-f.sx / f.s).toFixed(3)}) calc(var(--s) * ${(-f.sy / f.s).toFixed(3)})"></i></span>`;
}

/** Either set of keys: a solo player against the computer can use whichever hand they like. */
const either = (a: PadState, b: PadState): PadState => ({
  up: a.up || b.up, down: a.down || b.down, left: a.left || b.left, right: a.right || b.right,
  action: a.action || b.action, actionHit: a.actionHit || b.actionHit, anyHit: a.anyHit || b.anyHit,
});

const kbd = (k: string) => `<kbd${k.length > 1 && !/^[↑↓←→]$/.test(k) ? ' class="wide"' : ""}>${esc(k)}</kbd>`;
const keyRows = (rows: KeyHint[]) => rows.map((r) => `<li><span class="how-keys">${r.keys.map(kbd).join("")}</span><span class="how-does">${esc(r.does)}</span></li>`).join("");

export class DuelRunner {
  readonly root = el("div", "duel");
  private canvas = el("canvas", "duel-canvas") as HTMLCanvasElement;
  private ctx = this.canvas.getContext("2d")!;
  private snd = el("button", "duel-back duel-snd", "");
  private back = el("button", "duel-back", `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>Arcade`);
  private bar = el("div", "duel-bar");
  private title = el("div", "duel-title");
  private strip = el("div", "duel-strip");
  private card = el("div", "duel-card");
  private how = el("div", "duel-how");
  private big = el("div", "duel-big");
  private pads = new Pads();
  private def: DuelDef | null = null;
  private game: DuelInstance | null = null;
  private scores: [number, number] = [0, 0];
  private phase: Phase = "intro";
  private phaseT = 0;
  private started = 0;
  private opts: RunOptions = {};
  private raf = 0;
  private last = 0;
  private ready: [boolean, boolean] = [false, false];
  private timers: number[] = [];
  /** The computer plays Vex in this duel (only when the duel has a computer player). */
  private cpu = false;

  constructor(parent: HTMLElement, private onExit: () => void) {
    this.back.type = "button";
    this.back.setAttribute("aria-label", "Back to the duels");
    this.back.addEventListener("click", () => this.exit());
    // sound switch: the same setting as the landing's nav, so it can be turned on mid-game too
    this.snd.type = "button";
    const showSnd = (v: boolean) => { this.snd.innerHTML = `Sound <b>${v ? "on" : "off"}</b>`; this.snd.setAttribute("aria-pressed", String(v)); };
    showSnd(soundOn()); onSoundChange(showSnd);
    this.snd.addEventListener("click", () => { setSound(!soundOn()); if (soundOn()) sfx.tick(); this.snd.blur(); });
    this.root.append(this.canvas, this.bar, this.title, this.strip, this.back, this.snd, this.big, this.how, this.card);
    this.root.hidden = true;
    parent.append(this.root);
    this.canvas.width = W; this.canvas.height = H;
    window.addEventListener("keydown", (e) => {
      if (this.root.hidden || this.phase !== "intro" || e.key !== "Escape") return;
      e.preventDefault();
      this.countdown();
    });
  }

  start(def: DuelDef, opts: RunOptions = {}): void {
    this.clearTimers();
    this.def = def; this.opts = opts;
    this.scores = [0, 0];
    const api: DuelApi = {
      point: (p, reason) => this.point(p, reason),
      say: (t) => this.say(t),
      time: () => (performance.now() - this.started) / 1000,
    };
    this.game = def.create(api);
    this.game.resetRound();
    this.cpu = opponent() === "cpu" && !!this.game.cpu;
    this.root.hidden = false;
    this.back.hidden = !!opts.managed;
    this.card.style.display = "none";
    this.big.className = "duel-big";
    this.pads.enabled = true;
    this.pads.clear();
    this.renderBar();
    this.title.innerHTML = `<span class="duel-title-tag caps">${esc(def.title)}</span>`;
    this.strip.replaceChildren();
    if (opts.skipIntro) this.countdown(); else this.intro();
    cancelAnimationFrame(this.raf);
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.clearTimers();
    this.pads.enabled = false;
    this.root.hidden = true;
    this.card.style.display = "none";
    this.how.style.display = "none";
    this.root.classList.remove("is-how");
  }

  private exit(): void { this.stop(); this.onExit(); }

  private later(fn: () => void, ms: number): void { this.timers.push(window.setTimeout(fn, ms)); }
  private clearTimers(): void { this.timers.forEach(clearTimeout); this.timers = []; }

  // ---------- phases ----------

  /** How to play: the duel, its goal, each player's keys, and both players ready up. */
  private intro(): void {
    const d = this.def!;
    this.phase = "intro";
    this.ready = [false, false];
    this.root.classList.add("is-how");
    const cpu = this.cpu, canCpu = !!this.game!.cpu;
    // Vex's side carries the opponent switch: a friend on the arrows, or the computer
    const pick = canCpu ? `<div class="how-vs-pick" role="radiogroup" aria-label="Who plays ${PLAYER[1].name}">
        ${(["friend", "cpu"] as Opponent[]).map((o) => `<button type="button" role="radio" aria-checked="${(o === "cpu") === cpu}" data-o="${o}">${o === "cpu" ? "Computer" : "Friend"}</button>`).join("")}
      </div>` : "";
    const side = (p: 0 | 1) => {
      const bot = p === 1 && cpu;
      return `
      <section class="how-side ${PAPER[p]}${bot ? " is-cpu" : ""}" data-p="${p}" style="--clip:${torn(31 + p * 17, 6)}">
        <img class="how-cast${looksAway(faceOf(p).src, p ? 1280 : 0) ? " flip" : ""}" src="${ART(faceOf(p).src)}" alt="">
        <div class="how-side-body">
          ${p === 1 ? pick : ""}
          <p class="how-who"><span class="caps">${PLAYER[p].name}</span><small>${bot ? "The computer" : `Player ${p + 1}`}</small></p>
          ${bot ? `<p class="how-bot">Plays itself. You can use either set of keys.</p><span class="how-practice">Practice · nothing at stake</span>` : `<ul class="how-list">${keyRows(d.keys[p])}</ul>`}
          <p class="how-ready"><span class="how-wait">${bot ? "Waiting for you" : `Press ${kbd(READY_KEY[p])} when ready`}</span><span class="how-stamp caps">Ready</span></p>
        </div>
      </section>`;
    };
    this.how.innerHTML = `
      <div class="how-sheet" role="dialog" aria-modal="false" aria-labelledby="how-title" style="--clip:${torn(7, 7)}">
        <span class="how-tape" aria-hidden="true"></span>
        <p class="how-kicker">How to play · first to ${d.firstTo}</p>
        <h2 class="how-title caps" id="how-title"><span>${esc(d.title)}</span></h2>
        <p class="how-goal">${esc(d.goal)}</p>
        <div class="how-sides">${side(0)}<span class="how-vs caps" aria-hidden="true">vs</span>${side(1)}</div>
        <div class="how-foot">
          <p class="how-note">${cpu ? `Press ${kbd("Space")} or ${kbd("Enter")} to start.` : "Both players press their key to start."}</p>
          <button type="button" class="pill small cream" data-a="skip">Skip <kbd>Esc</kbd></button>
        </div>
        <p class="sr-only" aria-live="polite" data-live></p>
      </div>`;
    this.how.querySelector<HTMLButtonElement>("[data-a=skip]")!.addEventListener("click", () => this.countdown());
    this.how.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => b.addEventListener("click", () => {
      const o = b.dataset.o as Opponent;
      if ((o === "cpu") === this.cpu) return;
      setOpponent(o); this.cpu = o === "cpu"; sfx.tick();
      this.renderBar(); this.intro();
      this.how.querySelector<HTMLButtonElement>(`[data-o="${o}"]`)?.focus();
    }));
    this.how.style.display = "grid";
  }

  private readyUp(p: 0 | 1): void {
    if (this.ready[p]) return;
    this.ready[p] = true;
    this.how.querySelector(`.how-side[data-p="${p}"]`)?.classList.add("is-ready");
    const live = this.how.querySelector("[data-live]");
    if (live) live.textContent = `${PLAYER[p].name} is ready`;
    if (this.ready[0] && this.ready[1]) this.later(() => { if (this.phase === "intro") this.countdown(); }, 650);
  }

  private countdown(): void {
    this.clearTimers();
    this.card.style.display = "none";
    this.how.style.display = "none";
    this.root.classList.remove("is-how");
    this.pads.clear();
    this.phase = "countdown"; this.phaseT = 0;
    this.started = performance.now();
  }

  private point(p: 0 | 1, reason?: string): void {
    if (this.phase !== "playing") return;
    this.scores[p] += 1;
    this.renderBar(p);
    this.say(reason ?? `${PLAYER[p].name} scores`);
    if (this.scores[p] >= this.def!.firstTo) {
      this.finish(p);
      sfx.win();
    } else {
      this.phase = "point"; this.phaseT = 0;
      this.flash(`${PLAYER[p].name} +1`, PAPER[p]);
      sfx.score();
    }
  }

  private finish(p: 0 | 1): void {
    this.phase = "done";
    this.flash(`${PLAYER[p].name} wins`, PAPER[p], true, `poses/${PLAYER[p].name.toLowerCase()}-win.webp`);
    this.later(() => {
      if (this.opts.managed) { this.opts.onFinish?.(p); return; }
      this.big.className = "duel-big";
      const loser = (1 - p) as 0 | 1;
      this.showCard(`
        <div class="duel-sheet" style="--clip:${torn(13, 7)}">
          <span class="how-tape" aria-hidden="true"></span>
          <div class="duel-win-poses" aria-hidden="true">
            <img class="duel-win-pose win" src="${ART(`poses/${PLAYER[p].name.toLowerCase()}-win.webp`)}" alt="">
            <img class="duel-win-pose lose" src="${ART(`poses/${PLAYER[loser].name.toLowerCase()}-lose.webp`)}" alt="">
          </div>
          <h2 class="duel-win-title caps"><span class="${PAPER[p]}">${PLAYER[p].name} wins</span></h2>
          <p class="duel-win-line">${esc(this.def!.title)} · <b>${this.scores[0]} – ${this.scores[1]}</b>${this.cpu ? " · practice vs the computer" : ""}</p>
          <div class="duel-actions"><button class="pill" data-a="again">${esc(this.opts.nextLabel ?? "Rematch")}</button><button class="pill ghost" data-a="back">Back</button></div>
        </div>`);
      this.opts.onFinish?.(p);
    }, 1400);
  }

  private showCard(html: string): void {
    this.card.innerHTML = html;
    this.card.style.display = "grid";
    this.card.querySelectorAll<HTMLButtonElement>("[data-a]").forEach((b) =>
      b.addEventListener("click", () => {
        const a = b.dataset.a;
        if (a === "again") this.start(this.def!, { ...this.opts, skipIntro: true });
        else if (a === "back") this.exit();
      }));
    setTimeout(() => this.card.querySelector<HTMLButtonElement>(".pill")?.focus(), 30);
  }

  /** The big stop-motion banner: countdown numbers, points, the win. */
  private flash(text: string, paper: "cream" | "orange" | "lime", hold = false, pose?: string): void {
    this.big.innerHTML = `${pose ? `<img class="big-pose" src="${ART(pose)}" alt="">` : ""}<span class="big-paper ${paper}" style="--clip:${torn(text.length * 7 + 3, 8)}">${esc(text)}</span>`;
    this.big.className = "duel-big";
    void this.big.offsetWidth;
    this.big.classList.add(hold ? "hold" : "show");
  }

  private say(text: string): void {
    const line = el("div", "duel-say");
    line.textContent = text;
    line.style.setProperty("--clip", torn(text.length * 3 + this.strip.children.length, 4));
    this.strip.prepend(line);
    while (this.strip.children.length > 3) this.strip.lastElementChild!.remove();
    setTimeout(() => line.classList.add("old"), 2500);
  }

  private renderBar(pop?: 0 | 1): void {
    const plate = (p: 0 | 1) => `<div class="duel-plate p${p + 1}">${face(p)}<span class="duel-name caps ${PAPER[p]}" style="--clip:${torn(5 + p, 5)}">${PLAYER[p].name}</span><small class="duel-keys">${p === 1 && this.cpu ? "<kbd>Computer · practice</kbd>" : (this.def?.keys[p] ?? []).flatMap((k) => k.keys).map((k) => `<kbd>${esc(k)}</kbd>`).join("")}</small></div>`;
    this.bar.innerHTML = `
      ${plate(0)}
      <div class="duel-mid"><div class="duel-tally caps" style="--clip:${torn(9, 5)}" aria-label="Score: ${PLAYER[0].name} ${this.scores[0]}, ${PLAYER[1].name} ${this.scores[1]}"><b class="${pop === 0 ? "pop" : ""}">${this.scores[0]}</b><i>–</i><b class="${pop === 1 ? "pop" : ""}">${this.scores[1]}</b></div><small class="duel-first">first to ${this.def!.firstTo}</small></div>
      ${plate(1)}`;
  }

  // ---------- loop ----------

  private frame(t: number): void {
    const dt = Math.min(0.033, (t - this.last) / 1000);
    this.last = t;
    this.pads.latch();
    const g = this.game!;

    const [k0, k1] = this.pads.pads;
    if (this.phase === "intro") {
      if (this.cpu) { if (k0.actionHit || k1.actionHit) { this.readyUp(0); this.readyUp(1); } }
      else for (const p of [0, 1] as const) if (this.pads.pads[p].actionHit) this.readyUp(p);
    } else if (this.phase === "countdown") {
      this.phaseT += dt;
      const n = 3 - Math.floor(this.phaseT / 0.6);
      if (n > 0) { if (this.big.textContent !== String(n)) { this.flash(String(n), "cream"); sfx.count(); } }
      else { this.phase = "playing"; this.flash("Go!", "lime"); sfx.go(); }
    } else if (this.phase === "playing") {
      g.update(dt, this.cpu ? [either(k0, k1), g.cpu!(1, dt)] : this.pads.pads);
    } else if (this.phase === "point") {
      this.phaseT += dt;
      if (this.phaseT > 1.1) { g.resetRound(); this.phase = "playing"; }
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    g.draw(ctx);
    ctx.restore();
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
  }
}
