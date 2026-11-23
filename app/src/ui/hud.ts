// In-game overlay for Cargo Clash: score chips, timer, event feed, title and results panels.

import { PLAYER_CSS, PLAYER_NAMES, RARITIES } from "../game/constants";
import type { MatchState } from "../game/rules";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const ICON_BACK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>`;
const ICON_PLAY = `<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>`;

export interface PanelAction { label: string; onClick: () => void; }

export class Hud {
  readonly root = el("div", "hud");
  private scores: HTMLElement[] = [];
  private hauls: HTMLElement[] = [];
  private lastScores = [0, 0];
  private timer = el("div", "timer", "1:15");
  private feed = el("div", "feed");
  private panel = el("div", "panel");
  private carryTag = el("div", "carry-tag");
  private back = el("button", "back");

  constructor(parent: HTMLElement, onBack: () => void) {
    const top = el("div", "topbar");
    for (let i = 0; i < 2; i++) {
      const chip = el("div", `chip chip-${i}`);
      chip.style.setProperty("--pc", PLAYER_CSS[i]);
      const score = el("span", "chip-score", "0");
      const haul = el("span", "chip-haul");
      chip.append(el("span", "chip-dot"), el("span", "chip-name", PLAYER_NAMES[i]), haul, score);
      this.scores.push(score);
      this.hauls.push(haul);
      top.append(chip);
      if (i === 0) top.append(this.timer);
    }
    this.back.innerHTML = `${ICON_BACK}<span>Arcade</span>`;
    this.back.addEventListener("click", onBack);
    this.root.append(top, this.feed, this.carryTag, this.panel, this.back);
    parent.append(this.root);
  }

  show(): void { this.root.hidden = false; }
  hide(): void { this.root.hidden = true; }

  update(state: MatchState, now: number, playing: boolean): void {
    for (let i = 0; i < 2; i++) {
      const s = state.seats[i];
      if (s.score !== this.lastScores[i]) {
        this.scores[i].textContent = String(s.score);
        if (s.score > this.lastScores[i]) {
          this.scores[i].classList.remove("score-pop");
          void this.scores[i].offsetWidth;
          this.scores[i].classList.add("score-pop");
        }
        this.lastScores[i] = s.score;
      }
      this.hauls[i].innerHTML = s.haul
        .map((n, r) => (n ? `<i style="--rc:${RARITIES[r].css}" title="${RARITIES[r].name}">${n}</i>` : ""))
        .join("");
    }
    const left = Math.max(0, state.deadline - now);
    const secs = Math.ceil(left / 1000);
    this.timer.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
    this.timer.classList.toggle("urgent", playing && secs <= 10);

    const c = state.crate;
    if (playing && c.kind === "carried") {
      this.carryTag.style.display = "block";
      this.carryTag.innerHTML = `<b style="color:${PLAYER_CSS[c.by]}">${PLAYER_NAMES[c.by]}</b> has a <b>${RARITIES[c.rarity].name}</b> crate. Ram them!`;
    } else if (playing && c.kind === "rolling") {
      this.carryTag.style.display = "block";
      this.carryTag.textContent = "Rolling the next crate…";
    } else {
      this.carryTag.style.display = "none";
    }
  }

  pushFeed(text: string, color: string): void {
    const line = el("div", "feed-line", text);
    line.style.setProperty("--fc", color);
    this.feed.prepend(line);
    while (this.feed.children.length > 4) this.feed.lastElementChild!.remove();
    setTimeout(() => line.classList.add("old"), 3500);
  }

  clearFeed(): void { this.feed.replaceChildren(); this.lastScores = [0, 0]; this.scores.forEach((s) => (s.textContent = "0")); }

  showPanel(title: string, lines: string[], action: PanelAction, keysRow = false): void {
    const h = el("h1", "caps", title);
    const body = lines.map((l, i) => el("p", i === 0 ? "big" : "", l));
    const btn = el("button", "pill");
    btn.innerHTML = `${ICON_PLAY}<span>${action.label}</span>`;
    btn.addEventListener("click", action.onClick);
    const parts: HTMLElement[] = [h, ...body];
    if (keysRow) {
      const keys = el("div", "keys");
      keys.innerHTML = `
        <span style="color:${PLAYER_CSS[0]}">${PLAYER_NAMES[0]} <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span>
        <span style="color:${PLAYER_CSS[1]}">${PLAYER_NAMES[1]} <kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd></span>`;
      parts.push(keys);
    }
    parts.push(btn);
    this.panel.replaceChildren(...parts);
    this.panel.style.display = "flex";
    setTimeout(() => btn.focus(), 30);
  }

  hidePanel(): void { this.panel.style.display = "none"; }
}
