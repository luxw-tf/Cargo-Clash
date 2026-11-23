// In-game overlay for Cargo Clash, in the duels' cut-paper style: a score bar with faces and a
// torn tally, the clock as a paper tag, typed event notes, the how-to card and the results card.

import { CARRIER_SPEED_FACTOR, PLAYER_NAMES, RARITIES, ROUND_SECONDS } from "../game/constants";
import type { MatchState } from "../game/rules";
import { ART, torn } from "./paper";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const ICON_BACK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PAPER = ["orange", "lime"] as const;
const KID = ["rush", "vex"] as const;
/** Face crop of each cast sticker (same numbers the duels use): natural width, crop x, y, size. */
const FACE = [{ nw: 374, sx: 96, sy: 14, s: 236 }, { nw: 449, sx: 104, sy: 40, s: 240 }];
const KEYS = [["W", "S", "A", "D"], ["↑", "↓", "←", "→"]];

function face(p: 0 | 1): string {
  const f = FACE[p];
  return `<span class="cc-face ${PAPER[p]}" aria-hidden="true"><i style="background-image:url(${ART(`cast/${KID[p]}.webp`)});background-size:calc(var(--s) * ${(f.nw / f.s * 1.02).toFixed(3)}) auto;background-position:calc(var(--s) * ${(-f.sx / f.s).toFixed(3)}) calc(var(--s) * ${(-f.sy / f.s).toFixed(3)})"></i></span>`;
}
const kbd = (k: string) => `<kbd>${esc(k)}</kbd>`;
const rarityChit = (r: number, label: string) => `<span class="cc-rar" style="--rc:${RARITIES[r].css}">${esc(label)}</span>`;
const fmt = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

export class Hud {
  readonly root = el("div", "hud");
  private bar = el("div", "cc-bar");
  private tally = el("div", "cc-tally caps");
  private nums: HTMLElement[] = [];
  private hauls: HTMLElement[] = [];
  private haulKey = ["", ""];
  private lastScores = [0, 0];
  private timer = el("div", "timer caps", "1:15");
  private lastSecs = -1;
  private feed = el("div", "cc-strip");
  private panel = el("div", "panel");
  private carryTag = el("div", "carry-tag");
  private carryKey = "";
  private bigEl = el("div", "cc-big");
  private back = el("button", "back");

  constructor(parent: HTMLElement, private onBack: () => void) {
    this.tally.style.setProperty("--clip", torn(9, 5));
    this.tally.setAttribute("aria-label", "Score");
    for (let i = 0; i < 2; i++) {
      const b = el("b", "", "0");
      this.nums.push(b);
      if (i === 1) this.tally.append(el("i", "", "–"));
      this.tally.append(b);
    }
    this.timer.style.setProperty("--clip", torn(61, 4));
    this.timer.setAttribute("role", "timer");
    const mid = el("div", "cc-mid");
    mid.append(this.tally, this.timer);
    const plate = (p: 0 | 1) => {
      const d = el("div", `cc-plate p${p + 1}`,
        `${face(p)}<span class="cc-name caps ${PAPER[p]}" style="--clip:${torn(5 + p, 5)}">${PLAYER_NAMES[p]}</span>`);
      const sub = el("div", "cc-sub", `<small class="cc-keys">${KEYS[p].map(kbd).join("")}</small>`);
      const haul = el("span", "cc-haul");
      this.hauls.push(haul);
      sub.append(haul);
      d.append(sub);
      return d;
    };
    this.bar.append(plate(0), mid, plate(1));
    this.back.type = "button";
    this.back.innerHTML = `${ICON_BACK}<span>Arcade</span>`;
    this.back.style.setProperty("--clip", torn(77, 4));
    this.back.addEventListener("click", onBack);
    this.carryTag.style.setProperty("--clip", torn(41, 4));
    this.panel.setAttribute("aria-live", "polite");
    this.root.append(this.bar, this.carryTag, this.feed, this.bigEl, this.panel, this.back);
    parent.append(this.root);
  }

  show(): void { this.root.hidden = false; }
  hide(): void { this.root.hidden = true; }

  update(state: MatchState, now: number, playing: boolean): void {
    for (let i = 0; i < 2; i++) {
      const s = state.seats[i];
      if (s.score !== this.lastScores[i]) {
        this.nums[i].textContent = String(s.score);
        if (s.score > this.lastScores[i]) this.restart(this.nums[i], "pop");
        this.lastScores[i] = s.score;
      }
      const key = s.haul.join(",");
      if (key !== this.haulKey[i]) {
        this.haulKey[i] = key;
        this.hauls[i].innerHTML = s.haul.map((n, r) => (n ? `<i style="--rc:${RARITIES[r].css}" title="${RARITIES[r].name}">${n}</i>` : "")).join("");
      }
    }
    this.tally.setAttribute("aria-label", `Score: ${PLAYER_NAMES[0]} ${state.seats[0].score}, ${PLAYER_NAMES[1]} ${state.seats[1].score}`);

    const left = Math.max(0, state.deadline - now);
    const secs = Math.ceil(left / 1000);
    if (secs !== this.lastSecs) {
      this.lastSecs = secs;
      this.timer.textContent = fmt(secs);
      const urgent = playing && secs <= 10;
      this.timer.classList.toggle("urgent", urgent);
      if (urgent && secs > 0) this.restart(this.timer, "tick");
    }

    const c = state.crate;
    let key = "";
    if (playing && c.kind === "carried") key = `c${c.by}${c.rarity}`;
    else if (playing && c.kind === "rolling") key = "r";
    if (key !== this.carryKey) {
      this.carryKey = key;
      if (c.kind === "carried" && key) {
        const p = c.by as 0 | 1;
        this.carryTag.innerHTML = `<span class="cc-who caps ${PAPER[p]}">${PLAYER_NAMES[p]}</span> has a ${rarityChit(c.rarity, `${RARITIES[c.rarity].name} +${RARITIES[c.rarity].points}`)} <span class="cc-hint">ram them</span>`;
      } else if (key === "r") {
        this.carryTag.innerHTML = `<span class="cc-hint">rolling the next crate…</span>`;
      }
      this.carryTag.classList.toggle("on", !!key);
    }
  }

  private restart(e: HTMLElement, cls: string): void {
    e.classList.remove(cls);
    void e.offsetWidth;
    e.classList.add(cls);
  }

  /** A short typed note in the event strip. `tone` colours its little tab. */
  pushFeed(text: string, tone: string): void {
    const line = el("div", "cc-say");
    const span = el("span");
    span.textContent = text;
    span.style.setProperty("--n", String(Math.min(48, text.length)));
    line.append(span);
    line.style.setProperty("--fc", tone);
    line.style.setProperty("--clip", torn(text.length * 3 + this.feed.children.length, 4));
    this.feed.prepend(line);
    while (this.feed.children.length > 3) this.feed.lastElementChild!.remove();
    setTimeout(() => line.classList.add("old"), 3000);
  }

  clearFeed(): void {
    this.feed.replaceChildren();
    this.lastScores = [0, 0];
    this.nums.forEach((s) => (s.textContent = "0"));
    this.haulKey = ["", ""];
    this.hauls.forEach((h) => h.replaceChildren());
    this.lastSecs = -1;
    this.bigEl.className = "cc-big";
  }

  /** The big stop-motion banner: 3 2 1 GO, banks. */
  big(text: string, paper: "cream" | "orange" | "lime", sub = ""): void {
    this.bigEl.innerHTML = `<span class="cc-big-paper caps ${paper}" style="--clip:${torn(text.length * 7 + 3, 8)}">${esc(text)}</span>${sub ? `<small class="cc-big-sub" style="--clip:${torn(text.length + 5, 4)}">${esc(sub)}</small>` : ""}`;
    this.restart(this.bigEl, "show");
  }

  /** The how-to card: the goal, each player's keys, what each crate is worth. */
  showHowTo(onStart: () => void): void {
    const side = (p: 0 | 1) => `
      <section class="how-side ${PAPER[p]}" style="--clip:${torn(31 + p * 17, 6)}">
        <img class="how-cast flip" src="${ART(`cast/${KID[p]}.webp`)}" alt="">
        <div class="how-side-body">
          <p class="how-who"><span class="caps">${PLAYER_NAMES[p]}</span><small>Player ${p + 1}</small></p>
          <ul class="how-list">
            <li><span class="how-keys">${kbd(KEYS[p][0])}${kbd(KEYS[p][1])}</span><span class="how-does">Drive / reverse</span></li>
            <li><span class="how-keys">${kbd(KEYS[p][2])}${kbd(KEYS[p][3])}</span><span class="how-does">Steer</span></li>
          </ul>
        </div>
      </section>`;
    const slow = Math.round((1 - CARRIER_SPEED_FACTOR) * 100);
    this.panel.className = "panel is-how";
    this.panel.innerHTML = `
      <div class="how-sheet" role="dialog" aria-labelledby="cc-how-title" style="--clip:${torn(7, 7)}">
        <span class="how-tape" aria-hidden="true"></span>
        <p class="how-kicker">How to play · ${ROUND_SECONDS}-second round</p>
        <h1 class="how-title caps" id="cc-how-title"><span style="--clip:${torn(3, 6)}">Cargo Clash</span></h1>
        <p class="how-goal">Grab the crate, ram whoever is carrying it to knock it loose, and bank it at the dock.</p>
        <div class="how-sides">${side(0)}<span class="how-vs caps" aria-hidden="true">vs</span>${side(1)}</div>
        <div class="how-crates">
          <span class="how-crates-l">Crates</span>
          ${RARITIES.map((r, i) => rarityChit(i, `${r.name} +${r.points}`)).join("")}
          <span class="how-crates-n">carrying slows you ${slow}%</span>
        </div>
        <div class="how-foot">
          <p class="how-note">Press <kbd>Space</kbd> to start</p>
          <button type="button" class="pill" data-a="start">Start round</button>
        </div>
      </div>`;
    const btn = this.panel.querySelector<HTMLButtonElement>("[data-a=start]")!;
    btn.addEventListener("click", onStart);
    this.panel.style.display = "grid";
    this.root.classList.add("is-panel");
    setTimeout(() => btn.focus({ preventScroll: true }), 30);
  }

  /** The results card: winner pose, the score, both hauls, rematch. */
  showResults(winner: number | null, state: MatchState, onRematch: () => void): void {
    const onBack = this.onBack;
    const [a, b] = state.seats;
    const w = winner as 0 | 1 | null;
    const poses = w === null
      ? `<img class="cc-pose lose" src="${ART("poses/rush-lose.webp")}" alt=""><img class="cc-pose lose" src="${ART("poses/vex-lose.webp")}" alt="">`
      : `<img class="cc-pose win" src="${ART(`poses/${KID[w]}-win.webp`)}" alt=""><img class="cc-pose lose" src="${ART(`poses/${KID[1 - w]}-lose.webp`)}" alt="">`;
    const title = w === null ? "Draw" : `${PLAYER_NAMES[w]} wins`;
    const haulRow = (p: 0 | 1) => {
      const s = state.seats[p];
      const chits = s.haul.map((n, r) => (n ? rarityChit(r, `${n} × ${RARITIES[r].name}`) : "")).join("");
      return `<li class="cc-haul-row">${face(p)}<span class="cc-haul-name caps">${PLAYER_NAMES[p]}</span>
        <span class="cc-haul-chits">${chits || `<span class="cc-haul-none">no crates banked</span>`}</span>
        <b class="cc-haul-pts">${s.score}<small> pts</small></b></li>`;
    };
    this.panel.className = "panel is-card";
    this.panel.innerHTML = `
      <div class="cc-sheet" role="dialog" aria-labelledby="cc-win-title" style="--clip:${torn(13, 7)}">
        <span class="how-tape" aria-hidden="true"></span>
        <div class="cc-poses" aria-hidden="true">${poses}</div>
        <h1 class="cc-win-title caps" id="cc-win-title"><span class="${w === null ? "cream" : PAPER[w]}" style="--clip:${torn(17, 6)}">${title}</span></h1>
        <p class="cc-win-line">Cargo Clash · <b>${a.score} – ${b.score}</b></p>
        <ul class="cc-hauls">${haulRow(0)}${haulRow(1)}</ul>
        <div class="cc-actions">
          <button type="button" class="pill" data-a="again">Rematch <kbd>R</kbd></button>
          <button type="button" class="pill ghost" data-a="back">Arcade</button>
        </div>
      </div>`;
    this.panel.querySelector<HTMLButtonElement>("[data-a=again]")!.addEventListener("click", onRematch);
    this.panel.querySelector<HTMLButtonElement>("[data-a=back]")!.addEventListener("click", onBack);
    this.panel.style.display = "grid";
    this.root.classList.add("is-panel");
    setTimeout(() => this.panel.querySelector<HTMLButtonElement>(".pill")?.focus({ preventScroll: true }), 30);
  }

  hidePanel(): void {
    this.panel.style.display = "none";
    this.root.classList.remove("is-panel");
  }
}
