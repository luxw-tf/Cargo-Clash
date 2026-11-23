// The Cup: best of five duels, first to three takes the Belt.
//  intro   the rivalry: Rush and Vex face off, who holds the Belt, one Start button
//  pick    the landing's slot machine picks the duel (no repeats), then a "Round N" banner, then the duel
//  sheet   between rounds: the pinned score sheet, tallies, the score, who pulls the lever next
//  belt    the ceremony: winner on the podium holding the Belt up, confetti, the updated rivalry record
// Locally the pick is Math.random; online it will come from MagicBlock VRF.

import { opponent, setOpponent } from "./opponent";
import "./cup.css";
import { DUELS } from "./registry";
import { DuelRunner } from "./DuelRunner";
import { PLAYER, looksAway } from "./draw";
import { fighter } from "./cast";
import type { DuelDef } from "./types";
import { addCup, readRecord } from "./record";
import { slotHtml, spinTo, settle } from "../ui/wheel";
import { ART, torn, tilt, seeded } from "../ui/paper";

const WIN = 3;
const ROUNDS = 5;
type P = 0 | 1;
interface Round { id: string; w: P }

/** The fighter in seat p (the ticket pick; Rush and Vex by default). */
const KID = (p: number) => fighter(p as P).id;
const PAPER = ["orange", "lime"] as const;
const name = (p: P) => PLAYER[p].name;
const duel = (id: string) => DUELS.find((d) => d.id === id);
const title = (id: string) => duel(id)?.title ?? id;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

const BACK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`;

/** Hand-drawn tally strokes: `n` inked out of `of`, the newest one draws itself in. */
function tally(n: number, of: number, fresh = false): string {
  let lines = "";
  for (let i = 0; i < of; i++) {
    const x = 8 + i * 14, r = seeded(i * 7 + n)();
    const cls = i < n ? (fresh && i === n - 1 ? "ink fresh" : "ink") : "ghost";
    lines += `<path class="${cls}" pathLength="1" d="M${x + 2 + r * 2} 5 Q${x - 1} 24 ${x + r * 3} 43"/>`;
  }
  return `<svg class="cx-tally" viewBox="0 0 ${of * 14 + 6} 48" aria-hidden="true">${lines}</svg>`;
}

export class Cup {
  readonly root = document.createElement("div");
  private wins: [number, number] = [0, 0];
  private rounds: Round[] = [];
  private busy = false;
  /** Bumped on start/stop so timers from an abandoned Cup do nothing. */
  private gen = 0;
  /** A round against the computer makes this a practice Cup: the Belt and the record are left alone. */
  private practice = false;

  constructor(parent: HTMLElement, private runner: DuelRunner, private onExit: () => void) {
    this.root.className = "cup cx";
    this.root.hidden = true;
    parent.append(this.root);
  }

  start(): void {
    this.gen++;
    this.wins = [0, 0];
    this.rounds = [];
    this.practice = false;
    this.busy = false;
    this.root.hidden = false;
    this.intro();
  }

  stop(): void { this.gen++; this.busy = false; this.root.hidden = true; this.runner.stop(); }

  // ---------- shared pieces ----------

  private frame(screen: string, body: string, opts: { score?: boolean } = {}): void {
    const scraps = [
      `<i class="cx-scrap s1 p-orange" style="clip-path:${torn(3, 9)}"></i>`,
      `<i class="cx-scrap s2 p-lime" style="clip-path:${torn(8, 9)}"></i>`,
      `<i class="cx-scrap s3 p-cream" style="clip-path:${torn(13, 7)}"></i>`,
    ].join("");
    this.root.innerHTML = `
      <div class="cx-ground" aria-hidden="true">${scraps}</div>
      <header class="cx-top">
        <button class="pill small cream cx-back" data-a="exit">${BACK}<span>Arcade</span></button>
        ${opts.score ? this.scoreChip() : ""}
      </header>
      <main class="cx-screen cx-${screen}">${body}</main>`;
    this.bind();
  }

  private scoreChip(): string {
    return `<div class="cx-chip" aria-label="Score: ${name(0)} ${this.wins[0]}, ${name(1)} ${this.wins[1]}">
      <span class="cx-chip-n p-orange" style="clip-path:${torn(31, 2)}">${name(0)}</span>
      <b class="cx-chip-s" style="clip-path:${torn(33, 2)}">${this.wins[0]}<i>–</i>${this.wins[1]}</b>
      <span class="cx-chip-n p-lime" style="clip-path:${torn(35, 2)}">${name(1)}</span></div>`;
  }

  private lbl(text: string, paper: string, seed: number, cls = ""): string {
    return `<span class="cx-lbl-w ${cls}" style="--r:${tilt(seed, 2.2)}deg"><span class="cx-lbl p-${paper}" style="clip-path:${torn(seed, 4)}">${text}</span></span>`;
  }

  private bind(): void {
    this.root.querySelectorAll<HTMLElement>("[data-a]").forEach((b) => b.addEventListener("click", () => {
      const a = b.dataset.a;
      if (a === "exit") { this.stop(); this.onExit(); }
      else if (a === "start" || a === "again") { this.start(); this.pick(); }
      else if (a === "next") this.pick();
      else if (a === "pull") this.pull();
    }));
    this.root.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => b.addEventListener("click", () => {
      const o = b.dataset.o as "friend" | "cpu";
      if (o === opponent()) return;
      setOpponent(o); this.intro();
      this.root.querySelector<HTMLButtonElement>(`[data-o="${o}"]`)?.focus({ preventScroll: true });
    }));
    this.root.querySelector<HTMLElement>("[data-focus]")?.focus({ preventScroll: true });
  }

  /** "Match point" or "Decider" when the next duel can end the Cup. */
  private stakes(): string {
    if (!this.wins.some((w) => w === WIN - 1)) return "";
    return this.wins[0] === this.wins[1] ? "Decider" : "Match point";
  }

  /** Five round chips: played ones in the winner's paper, this one marked, the rest still blank. */
  private steps(): string {
    const now = this.rounds.length;
    const chips = Array.from({ length: ROUNDS }, (_, i) => {
      const r = this.rounds[i];
      const cut = `clip-path:${torn(200 + i * 3, 2)};--r:${tilt(200 + i, 2.5)}deg`;
      if (r) return `<li class="cx-step done p-${PAPER[r.w]}" style="${cut}" title="${title(r.id)}"><b>${i + 1}</b><span>${name(r.w)}</span></li>`;
      if (i === now) return `<li class="cx-step now p-cream" style="${cut}" aria-current="step"><b>${i + 1}</b><span>Now</span></li>`;
      return `<li class="cx-step later"><b>${i + 1}</b></li>`;
    }).join("");
    const done = this.rounds.map((r, i) => `round ${i + 1} to ${name(r.w)}`).join(", ");
    return `<ol class="cx-steps" aria-label="Round ${now + 1} of ${ROUNDS}${done ? `. So far: ${done}` : ""}">${chips}</ol>`;
  }

  /** Who pulls the lever: the loser of the last round, or the challenger to the Belt in round 1. */
  private puller(): P {
    const last = this.rounds[this.rounds.length - 1];
    if (last) return (1 - last.w) as P;
    const h = readRecord().holder;
    return h === null ? 0 : ((1 - h) as P);
  }

  private pullReason(): string {
    const p = this.puller(), last = this.rounds[this.rounds.length - 1];
    if (last) return `${name(p)} lost round ${this.rounds.length}, so ${name(p)} pulls the lever.`;
    const h = readRecord().holder;
    return h === null ? `${name(p)} pulls first. Duels already played are skipped.` : `${name(p)} is the challenger, so ${name(p)} pulls first.`;
  }

  // ---------- 1. intro: the rivalry ----------

  private intro(): void {
    const rec = readRecord();
    const fighter = (p: P) => {
      const holds = rec.holder === p;
      return `<figure class="cx-fighter f${p}${holds ? " holds" : ""}" style="--d:${p * 0.18}s">
        ${holds ? `<img class="cx-crown" src="${ART("props/crown.webp")}" alt="">` : ""}
        <img class="cx-kid" src="${ART(`cast/${KID(p)}.webp`)}" alt="${name(p)}"${looksAway(`cast/${KID(p)}.webp`, p ? 1280 : 0) ? ' style="scale:-1 1"' : ""}>
        <figcaption>
          ${this.lbl(name(p), PAPER[p], 40 + p * 3, "cx-name")}
          <span class="cx-typed-s">${p === 0 ? "P1 · W A S D + Space" : opponent() === "cpu" ? "P2 · the computer · practice" : "P2 · Arrows + Enter"}</span>
          ${p === 1 ? `<span class="how-vs-pick cx-vs-pick" role="radiogroup" aria-label="Who plays ${name(1)}">${(["friend", "cpu"] as const).map((o) => `<button type="button" role="radio" aria-checked="${(o === "cpu") === (opponent() === "cpu")}" data-o="${o}">${o === "cpu" ? "Computer" : "Friend"}</button>`).join("")}</span>` : ""}
          <span class="cx-cups">${tally(Math.min(rec.cups[p], 9), Math.max(3, Math.min(rec.cups[p], 9)))}<b>${rec.cups[p]} ${rec.cups[p] === 1 ? "Cup" : "Cups"}</b></span>
        </figcaption>
      </figure>`;
    };
    const held = rec.holder === null
      ? "Up for grabs"
      : `Held by ${name(rec.holder)}${rec.streak > 1 ? ` · ${rec.streak} in a row` : ""}${rec.last ? ` · won ${rec.last[0]}–${rec.last[1]}` : ""}`;
    this.frame("intro", `
      ${fighter(0)}
      <div class="cx-intro-mid">
        <h1 class="cx-h">${this.lbl("The Cup", "orange", 51, "cx-huge")}</h1>
        <p class="cx-typed" style="clip-path:${torn(55, 3)}">Best of five. First to three takes the Belt.</p>
        <div class="cx-belt-hold">
          <span class="cx-vs" style="clip-path:${torn(57, 4)}">VS</span>
          <img class="cx-belt-img" src="${ART("props/belt.webp")}" alt="The Belt">
          <span class="cx-tag" style="clip-path:${torn(59, 3)}">${held}</span>
        </div>
        <button class="pill big orange cx-go" data-a="start" data-focus>Start the Cup</button>
        <p class="cx-fine">Each round the reels pick a duel at random. No duel comes up twice.${opponent() === "cpu" ? " Against the computer it's practice: the Belt and your record don't change." : ""}</p>
      </div>
      ${fighter(1)}`);
  }

  // ---------- 2. pick: the slot machine ----------

  private pick(): void {
    const n = this.rounds.length + 1;
    const played = this.rounds.map((r) => r.id);
    const left = DUELS.filter((d) => !played.includes(d.id));
    const start = left[Math.floor(Math.random() * left.length)].id;
    const side = (p: P) => ({
      who: KID(p), name: name(p), line: `${this.wins[p]} ${this.wins[p] === 1 ? "win" : "wins"}`,
      flip: looksAway(`cast/${KID(p)}.webp`, p ? 1280 : 0),
    });
    const stakes = this.stakes();
    this.frame("pick", `
      <div class="cx-pick-head">
        ${this.steps()}
        ${stakes ? this.lbl(stakes, "orange", 66 + n, "cx-point") : ""}
      </div>
      <div class="cx-machine">
        ${slotHtml({ plaque: `Round ${n}`, left: side(0), right: side(1), played, start })}
      </div>
      <div class="cx-under">
        <p class="cx-typed" style="clip-path:${torn(70 + n, 3)}">${this.pullReason()}</p>
        <button class="pill big cx-pull" data-a="pull" data-focus>Pull the lever</button>
      </div>`, { score: true });
    const slot = this.root.querySelector<HTMLElement>(".cx-slot")!;
    requestAnimationFrame(() => settle(slot));
  }

  private pull(): void {
    if (this.busy) return;
    const slot = this.root.querySelector<HTMLElement>(".cx-slot");
    if (!slot) return;
    this.busy = true;
    const g = this.gen;
    this.root.querySelectorAll<HTMLButtonElement>(".cx-pull, .cx-lever").forEach((b) => (b.disabled = true));
    const played = this.rounds.map((r) => r.id);
    const left = DUELS.filter((d) => !played.includes(d.id));
    const pick = left[Math.floor(Math.random() * left.length)];
    spinTo(slot, pick.id).then(() => { if (g === this.gen) this.banner(pick); });
  }

  /** "Round N: <duel>" slams down on a strip of paper, then the duel starts. */
  private banner(d: DuelDef): void {
    const g = this.gen, n = this.rounds.length + 1;
    const b = document.createElement("button");
    b.className = "cx-banner";
    const stakes = this.stakes();
    b.setAttribute("aria-label", `Round ${n}: ${d.title}, ${d.genre}. ${d.line} Start now`);
    b.innerHTML = `<span class="cx-banner-in">
      <span class="cx-banner-paper" style="clip-path:${torn(80 + n, 7)}">
        <span class="cx-banner-kick">
          <b class="cx-banner-k" style="clip-path:${torn(84 + n, 2)}">Round ${n}</b>
          <span class="cx-banner-g">${d.genre}</span>
          ${stakes ? `<b class="cx-banner-stakes p-orange" style="clip-path:${torn(86 + n, 2)}">${stakes}</b>` : ""}
        </span>
        <b class="cx-banner-t">${d.title}</b>
        <span class="cx-banner-line">${d.line}</span>
        <span class="cx-banner-foot">
          <span class="cx-banner-vs"><i class="p-orange">${name(0)}</i> vs <i class="p-lime">${name(1)}</i> · first to ${d.firstTo}</span>
          <span class="cx-fuse" aria-hidden="true"><i></i></span>
          <span class="cx-banner-go">Click to start now</span>
        </span>
      </span>
      <i class="cx-tape t1"></i><i class="cx-tape t2"></i></span>`;
    this.root.querySelector(".cx-pick")!.append(b);
    const go = () => { if (g === this.gen && b.isConnected) this.play(d); };
    b.addEventListener("click", go);
    b.focus({ preventScroll: true });
    setTimeout(go, 2300);
  }

  private play(d: DuelDef): void {
    const g = this.gen;
    this.busy = false;
    this.root.hidden = true;
    this.runner.start(d, {
      managed: true,
      onFinish: (w) => {
        if (g !== this.gen) return;
        this.runner.stop();
        this.roundDone(d.id, w);
      },
    });
  }

  private roundDone(id: string, w: P): void {
    if (opponent() === "cpu") this.practice = true;
    this.rounds.push({ id, w });
    this.wins[w] += 1;
    this.root.hidden = false;
    if (this.wins[w] >= WIN) this.belt(w); else this.sheet();
  }

  // ---------- 3. sheet: between rounds ----------

  private sheet(): void {
    const last = this.rounds[this.rounds.length - 1];
    const n = this.rounds.length + 1;
    const rows = Array.from({ length: ROUNDS }, (_, i) => {
      const r = this.rounds[i];
      const no = `<span class="cx-row-n">${i + 1}</span>`;
      if (r) {
        const d = duel(r.id);
        return `<li class="cx-row done${i === this.rounds.length - 1 ? ` fresh w${r.w}` : ""}">${no}
          <span class="cx-row-body"><b class="cx-row-game">${title(r.id)}</b>${d ? `<span class="cx-row-g">${d.genre}</span>` : ""}</span>
          <i class="cx-row-dots" aria-hidden="true"></i>
          <span class="cx-stamp p-${PAPER[r.w]}" style="clip-path:${torn(i * 9 + 90, 2)};--r:${tilt(i * 9, 4)}deg">${name(r.w)}</span></li>`;
      }
      const next = i === this.rounds.length;
      return `<li class="cx-row${next ? " next" : " later"}">${no}
        <span class="cx-row-body"><b class="cx-row-game">${next ? "Spin next" : "Not played"}</b></span>
        ${next ? `<i class="cx-row-dots" aria-hidden="true"></i><span class="cx-row-arrow" aria-hidden="true"></span>` : ""}</li>`;
    }).join("");
    const tallyRow = (p: P) => `<div class="cx-trow">
      ${this.lbl(name(p), PAPER[p], 100 + p, "cx-tname")}
      ${tally(this.wins[p], WIN, last.w === p)}</div>`;
    const lead = this.wins[0] === this.wins[1] ? null : this.wins[0] > this.wins[1] ? 0 : 1;
    const point = this.wins.some((x) => x === WIN - 1);
    const status = lead === null
      ? point ? "Two all. The next duel takes the Belt." : "All square."
      : point ? `${name(lead as P)} is one duel from the Belt.` : `${name(lead as P)} leads.`;
    this.frame("sheet", `
      <img class="cx-peek win" src="${ART(`poses/${KID(last.w)}-win.webp`)}" alt="">
      <img class="cx-peek lose" src="${ART(`poses/${KID(1 - last.w)}-lose.webp`)}" alt="">
      <div class="cx-sheetbox">
        <div class="cx-paper" style="clip-path:${torn(97, 6)}">
          <header class="cx-mast">
            <span class="cx-kick">The Cup · score sheet</span>
            <b class="cx-mast-t">After round ${this.rounds.length}</b>
            <span class="cx-issue"><span>${name(0)} vs ${name(1)}</span><span>Best of five</span><span>First to three</span></span>
          </header>
          <div class="cx-paper-grid">
            <ol class="cx-rows" aria-label="Rounds">${rows}</ol>
            <div class="cx-scorebox">
              <div class="cx-big" aria-label="${name(0)} ${this.wins[0]}, ${name(1)} ${this.wins[1]}">
                <b class="c0">${this.wins[0]}</b><i>–</i><b class="c1">${this.wins[1]}</b>
              </div>
              <div class="cx-tallies">${tallyRow(0)}${tallyRow(1)}</div>
              <p class="cx-status"><span>${title(last.id)} went to ${name(last.w)}.</span> <b>${status}</b></p>
            </div>
          </div>
        </div>
        <i class="cx-pin" aria-hidden="true"></i>
        <i class="cx-tape t3" aria-hidden="true"></i>
      </div>
      <div class="cx-under">
        <p class="cx-typed" style="clip-path:${torn(120 + n, 3)}">${this.pullReason()}</p>
        <button class="pill big cx-next" data-a="next" data-focus>Spin for round ${n}</button>
      </div>`, { score: true });
  }

  // ---------- 4. belt: the ceremony ----------

  private belt(w: P): void {
    const l = (1 - w) as P;
    const score: [number, number] = [this.wins[w], this.wins[l]];
    // practice against the computer: nothing at stake, so the Belt and the record stay as they were
    const practice = this.practice;
    const rec = practice ? { ...readRecord(), before: readRecord() } : addCup(w, score);
    const before = rec.before;
    const kept = before.holder === w;
    const headline = practice ? "wins the practice Cup" : kept ? "keeps the Belt" : "takes the Belt";
    const line = practice ? "Practice against the computer: nothing at stake, so the Belt and your record stay as they were."
      : before.holder === null ? "The first Belt won on this computer."
      : kept ? `${ordinal(rec.streak)} Cup in a row. ${name(l)} is still the challenger.`
        : `Won back from ${name(l)}. Now ${name(l)} is the challenger.`;
    const rng = seeded(this.rounds.length * 13 + w);
    const bits = Array.from({ length: 34 }, (_, i) => {
      const x = (rng() * 100).toFixed(1), del = (-rng() * 4).toFixed(2), dur = (2.6 + rng() * 2.2).toFixed(2);
      const r = Math.round(rng() * 360), s = (0.6 + rng() * 0.9).toFixed(2);
      if (i % 6 === 0) return `<img class="cx-bit img" src="${ART("props/confetti.webp")}" alt="" style="--x:${x}%;--d:${del}s;--t:${dur}s;--r:${r}deg;--s:${s}">`;
      const c = ["orange", "lime", "cream"][i % 3];
      return `<i class="cx-bit p-${c}" style="--x:${x}%;--d:${del}s;--t:${dur}s;--r:${r}deg;--s:${s};clip-path:${torn(i + 7, 2)}"></i>`;
    }).join("");
    const recRow = (p: P) => `<div class="cx-rec-row">
      ${this.lbl(name(p), PAPER[p], 140 + p, "cx-tname")}
      ${tally(Math.min(rec.cups[p], 12), Math.max(1, Math.min(rec.cups[p], 12)), p === w)}
      <b class="cx-rec-n">${rec.cups[p]} ${rec.cups[p] === 1 ? "Cup" : "Cups"}</b></div>`;
    const rounds = this.rounds.map((r, i) => `<li><span class="cx-mini-n">${i + 1}</span><b>${title(r.id)}</b><i class="cx-mini-w p-${PAPER[r.w]}">${name(r.w)}</i></li>`).join("");
    this.frame("belt", `
      <div class="cx-rays" aria-hidden="true"><i></i></div>
      <div class="cx-confetti" aria-hidden="true">${bits}</div>
      <div class="cx-belt-copy">
        <h1 class="cx-belt-h">
          ${this.lbl(name(w), PAPER[w], 150, "cx-huge cx-who")}
          ${this.lbl(headline, "cream", 152, "cx-huge cx-what")}
        </h1>
        <p class="cx-typed cx-line" style="clip-path:${torn(154, 3)}">${line}</p>
        <div class="cx-card cx-result" style="clip-path:${torn(156, 4)}">
          <span class="cx-typed-k">${practice ? "Practice Cup · result" : `Cup No. ${rec.cups[0] + rec.cups[1]} · result`}</span>
          <div class="cx-final">
            <span class="cx-final-n p-${PAPER[w]}">${name(w)}</span><b>${score[0]}</b><i>–</i><b>${score[1]}</b><span class="cx-final-n p-${PAPER[l]}">${name(l)}</span>
          </div>
          <ol class="cx-mini">${rounds}</ol>
        </div>
      </div>
      <div class="cx-stage">
        <div class="cx-champ-w">
          <img class="cx-champ" src="${ART(`poses/${KID(w)}-win.webp`)}" alt="${name(w)} holds up the Belt">
          <img class="cx-held" src="${ART("props/belt.webp")}" alt="">
        </div>
        <img class="cx-podium" src="${ART("props/podium.webp")}" alt="">
      </div>
      <div class="cx-belt-side">
        <img class="cx-loser" src="${ART(`poses/${KID(l)}-lose.webp`)}" alt="${name(l)}, beaten this time">
        <div class="cx-card cx-record" style="clip-path:${torn(158, 4)}">
          <span class="cx-typed-k">Rivalry record</span>
          ${recRow(0)}${recRow(1)}
        </div>
      </div>
      <div class="cx-actions">
        <button class="pill big" data-a="again" data-focus>Rematch</button>
        <button class="pill cream big" data-a="exit">Back to the arcade</button>
      </div>`);
    const stage = this.root.querySelector<HTMLElement>(".cx-belt")!;
    stage.classList.add(`w${w}`);
    stage.style.setProperty("--pc", PLAYER[w].color);
  }
}
