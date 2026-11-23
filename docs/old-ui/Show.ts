// The hero: a claw machine under a spotlight in a cut-paper arcade.
// Idle: capsule balls get thrown into the room, ricochet off bumpers and pile on the floor (shove
// them, click one to play it); the claw follows the mouse, click the machine to grab a capsule.
// The first scroll plays a cutscene (time-based, skippable, once per visit) telling the Cup:
// the claw picks the duel -> it pops open -> best of five -> the Belt -> lose it, win it back.
// The machine is built in code from paper textures; claw, cast and props are cut-out art.

import { ART, torn } from "./paper";
import { wordmark } from "./Home";
import { GAMES } from "../shop/games";
import { BallPit } from "./BallPit";
import { DUEL_PROP } from "./wheel";

// Cutscene captions; caption i shows while t is in [i, i+1).
const BEATS: { h: string; b: string; note?: string }[] = [
  { h: "", b: "" },
  { h: "The claw picks the duel.", b: "No picking your best game.", note: "Online, the pick is MagicBlock VRF on Solana, so anyone can check it was fair." },
  { h: "Quick Draw it is.", b: "It could have been any of the eight." },
  { h: "First to three.", b: "Best of five takes the Cup." },
  { h: "Winner wears the Belt.", b: "Brick takes it. For now." },
  { h: "Next Cup, it's on the line.", b: "Lose it? Win it back." },
];
// Cutscene timeline: [t to reach, seconds]. Equal t twice in a row = a hold.
const TIMELINE: [number, number][] = [
  [1.0, 0.7], [2.3, 1.9], [2.3, 0.3], [2.95, 0.8], [2.95, 0.9], [4.0, 1.7], [4.95, 1.4], [4.95, 0.7], [6.0, 1.7], [6.0, 1.6],
];

// Capsules in the machine pile: [x, y, prop, top paper], in px inside the pile area (488 x 388).
const PILE: [number, number, string, string][] = [
  [24, 328, "puck", "orange"], [92, 336, "rope", "lime"], [160, 330, "paddle", "orange"], [230, 338, "kart", "lime"],
  [299, 330, "x", "orange"], [367, 336, "bolt", "lime"], [415, 312, "ring", "orange"],
  [56, 270, "crate", "lime"], [127, 264, "o", "orange"], [199, 272, "stopwatch", "lime"], [269, 264, "star", "orange"],
  [340, 272, "puck", "lime"], [92, 212, "rope", "orange"], [307, 212, "crown", "lime"],
];
const TARGET = 9; // the stopwatch capsule the cutscene picks (Quick Draw)
const FLASH = ["puck", "rope", "kart", "paddle", "bolt", "x"];
const PROP_DUEL: Record<string, string> = {
  kart: "cargo-clash", crate: "cargo-clash", crown: "cargo-clash", puck: "puck-rush", ring: "ring-out", star: "ring-out",
  bolt: "tail-spin", paddle: "rally-paddle", x: "three-up", o: "three-up", rope: "tug-line", stopwatch: "quick-draw",
};
// Camera keys over the story: [t, zoom, focus x, focus y] in machine units (560 x 740).
const CAM: [number, number, number, number][] = [
  [0, 1, 280, 370], [0.95, 1, 280, 370], [1.4, 1.6, 272, 430], [1.65, 1.6, 272, 430], [2.0, 1.35, 280, 300],
  [2.3, 1.2, 280, 330], [2.9, 1.2, 280, 330], [3.2, 1, 280, 370], [4.05, 1, 280, 370], [4.5, 1.25, 440, 470],
  [4.95, 1.25, 440, 470], [5.45, 1.18, 160, 460], [6, 1.18, 140, 460],
];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const seg = (t: number, a: number, b: number, f = inOut) => f(clamp((t - a) / (b - a)));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

const capsule = (prop: string, paper: string, cls = "") =>
  `<span class="cap ${cls}" style="--top:url(${ART(`tex/${paper}.jpg`)})"><span class="cap-top"></span><span class="cap-bot"></span><img src="${ART(`props/${prop}.webp`)}" alt="" draggable="false"></span>`;

const capX = (i: number) => 16 + PILE[i][0] + 37;
const dropFor = (i: number) => PILE[i][1] - 60;
const hrefFor = (id: string) => (id === "cargo-clash" ? "#/cargo-clash" : `#/duel/${id}`);

interface Toy { idx: number; start: number; fromX: number }

export class Show {
  readonly el = document.createElement("section");
  /** true while the cutscene runs (Home blocks scrolling meanwhile) */
  cutting = false;
  onCutEnd: () => void = () => {};
  private q = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!;
  private raf = 0;
  private tNow = 0;
  private prevT = 0;
  private aimX = 260;
  private clawX = 260;
  private toy: Toy | null = null;
  private popDuel = "";
  private cutRaf = 0;
  private pit!: BallPit;

  constructor() {
    this.el.className = "show";
    this.el.innerHTML = this.markup();
    addEventListener("resize", () => { this.fit(); this.queue(); });
    new ResizeObserver(() => this.fit()).observe(this.q(".machine-wrap"));
    this.setupToy();
    this.q(".cut-skip").addEventListener("click", () => this.skip());
    this.q("[data-watch]").addEventListener("click", () => this.play());
    addEventListener("keydown", (e) => { if (e.key === "Escape" && this.cutting) this.skip(); });

    const kinds = GAMES.map((g, i) => ({ prop: DUEL_PROP[g.id], paper: i % 2 ? "lime" : "orange", duel: g.id }));
    this.pit = new BallPit(this.q(".show-stage"), kinds, (k) => { location.hash = hrefFor(k.duel); },
      innerWidth < 760 ? [[0.06, 0.62], [0.94, 0.7]] : [[0.025, 0.42], [0.03, 0.72], [0.975, 0.3], [0.975, 0.62]]);
    requestAnimationFrame(() => { this.fit(); this.render(); });
    setTimeout(() => this.pit.throwIn(innerWidth < 700 ? 12 : 22), reduced ? 0 : 500);
  }

  private markup(): string {
    return `
      <div class="show-stage">
        <div class="show-room" aria-hidden="true"></div>
        <div class="spot" aria-hidden="true"><span class="beam"></span><span class="pool"></span>
          ${Array.from({ length: 22 }, (_, i) => `<i class="mote" style="--x:${(i * 37) % 100}%;--y:${(i * 53) % 100}%;--d:${6 + (i % 7)}s;--o:${-i * 0.7}s"></i>`).join("")}
        </div>
        <div class="walkers" aria-hidden="true">
          <img class="walker w-dot" src="${ART("cast/dot.webp")}" alt="" draggable="false">
          <img class="walker w-vex" src="${ART("cast/vex.webp")}" alt="" draggable="false">
        </div>

        <div class="show-copy">
          <div class="hero-copy">
            <h1 class="beat-h p-orange" style="clip-path:${torn(420, 6)}"><span class="sr-only">Duelyard. </span>Got a rival?</h1>
            <p class="beat-b big">Settle it.</p>
            <p class="hero-line">Eight quick duels for two players on one keyboard. Best of five wins the Belt.</p>
            <div class="beat-ctas"><a class="pill big" href="#/cup">Start a Cup</a><button class="pill cream" type="button" data-watch>Watch how it works</button></div>
            <p class="beat-note toy-hint">Shove the capsules around. Click one to play it.</p>
          </div>
          ${BEATS.map((b, i) => i === 0 ? "" : `
            <div class="beat" data-b="${i}">
              <h2 class="beat-h p-orange" style="clip-path:${torn(420 + i, 6)}">${b.h}</h2>
              <span class="bursts">${[1, 2, 3].map((k) => `<img src="${ART(`ui/tick-${k}.webp`)}" alt="" style="--k:${k}">`).join("")}</span>
              <p class="beat-b">${b.b}</p>
              ${b.note ? `<p class="beat-note">${b.note}</p>` : ""}
              ${i === 3 ? `<div class="beat-score"><span class="sc-name p-orange">Rush</span><span class="pips">${Array.from({ length: 5 }, (_, k) => `<i data-p="${k}"></i>`).join("")}</span><span class="sc-name p-lime">Brick</span></div>` : ""}
              ${i === 5 ? `<div class="beat-ctas"><a class="pill big" href="#/cup">Start a Cup</a><a class="pill cream" href="#duels" data-jump="#duels">Pick a duel</a></div>` : ""}
            </div>`).join("")}
        </div>

        <div class="machine-wrap">
          <div class="camera"><div class="shake">
          <div class="machine" aria-hidden="true">
            <div class="m-marquee p-orange" style="clip-path:${torn(400, 4)}">
              <div class="m-lights top">${Array.from({ length: 18 }, (_, i) => `<i style="--i:${i}"></i>`).join("")}</div>
              ${wordmark(13, "m-mark")}
              <div class="m-lights bot">${Array.from({ length: 18 }, (_, i) => `<i style="--i:${17 - i}"></i>`).join("")}</div>
            </div>
            <div class="m-bunting">${Array.from({ length: 9 }, (_, i) => `<i class="${i % 2 ? "p-lime" : "p-orange"}" style="--i:${i}"></i>`).join("")}</div>
            <div class="m-box">
              <div class="m-back"></div>
              <div class="m-rail"></div>
              <div class="m-pile">${PILE.map(([x, y, prop, paper], i) =>
                `<div class="pile-cap" data-i="${i}" style="left:${x}px;top:${y}px;--r:${(i * 37) % 50 - 25}deg;--d:${(i * 0.13) % 0.5}s">${capsule(prop, paper)}</div>`).join("")}</div>
              <div class="claw">
                <span class="cord"></span>
                <img class="claw-open" src="${ART("claw/claw-open.webp")}" alt="" draggable="false">
                <img class="claw-shut" src="${ART("claw/claw-closed.webp")}" alt="" draggable="false">
                <img class="claw-belt" src="${ART("props/belt.webp")}" alt="" draggable="false">
              </div>
              <img class="rush-hang" src="${ART("claw/rush-hang.webp")}" alt="" draggable="false">
              <div class="m-glass"></div>
              <img class="peek peek-dot" src="${ART("claw/dot-peek.webp")}" alt="" draggable="false">
              <img class="peek peek-vex" src="${ART("claw/vex-peek.webp")}" alt="" draggable="false">
            </div>
            <div class="m-deck p-night">
              <span class="m-chute"></span>
              <span class="m-stick"><i></i></span>
              <span class="m-btn p-orange"></span><span class="m-btn p-lime"></span>
            </div>
            <div class="m-base"></div>

            <div class="pop">
              <div class="pop-cap">${capsule("stopwatch", "lime", "pop-capsule")}</div>
              <div class="pop-card">
                <img class="pop-art" src="${ART("cards/quick-draw.webp")}" alt="" draggable="false">
                <span class="pop-tag p-cream" style="clip-path:${torn(410, 3)}"><b class="pop-title">Quick Draw</b><small class="pop-sub">Rush vs Brick</small></span>
                <span class="pop-actions"><a class="pill small pop-play" href="#/duel/quick-draw">Play it</a><button class="pop-again" type="button">Grab another</button></span>
              </div>
            </div>
            <div class="duelists">
              <div class="duelist d-rush">
                <img class="pose stand" src="${ART("cast/rush.webp")}" alt="" draggable="false">
                <img class="pose lose" src="${ART("poses/rush-lose.webp")}" alt="" draggable="false">
                <img class="pose reach" src="${ART("claw/rush-reach.webp")}" alt="" draggable="false">
              </div>
              <div class="duelist d-brick">
                <img class="pose stand" src="${ART("cast/brick.webp")}" alt="" draggable="false">
                <img class="pose win" src="${ART("poses/brick-win.webp")}" alt="" draggable="false">
              </div>
            </div>
            <div class="flash">${FLASH.map((p, i) => `<img src="${ART(`props/${p}.webp`)}" data-f="${i}" alt="" draggable="false">`).join("")}</div>
            <div class="bits"></div>
          </div>
          </div></div>
        </div>

        <div class="fore" aria-hidden="true">
          <img class="fore-brick" src="${ART("cast/brick.webp")}" alt="" draggable="false">
        </div>

        <div class="cut-bar">
          <div class="show-pips">${BEATS.slice(1).map((_, i) => `<i data-s="${i}"></i>`).join("")}</div>
          <button class="cut-skip" type="button">Skip <kbd>Esc</kbd></button>
        </div>
        <p class="show-hint">Scroll</p>
      </div>`;
  }

  /** Scale the 560 x 740 machine to whatever room the stage gives it. */
  private fit(): void {
    const w = this.q(".machine-wrap");
    const s = Math.min(w.clientWidth / 560, w.clientHeight / 650);
    w.style.setProperty("--s", Math.max(0.3, s).toFixed(3));
  }

  private queue(): void {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
  }

  // ---------- the cutscene ----------

  play(): void {
    if (this.cutting) return;
    this.resetToy();
    this.cutting = true;
    this.el.classList.add("cutting");
    this.el.closest(".home")?.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    const start = performance.now();
    const total = TIMELINE.reduce((a, [, d]) => a + d, 0);
    const tick = (now: number) => {
      let e = (now - start) / 1000;
      if (e >= total) { this.endCut(); return; }
      let from = 0;
      for (const [to, d] of TIMELINE) {
        if (e <= d) { this.tNow = lerp(from, to, e / d); break; }
        e -= d; from = to;
      }
      this.render();
      this.cutRaf = requestAnimationFrame(tick);
    };
    this.cutRaf = requestAnimationFrame(tick);
  }

  skip(): void { if (this.cutting) this.endCut(); }

  private endCut(): void {
    cancelAnimationFrame(this.cutRaf);
    this.cutting = false;
    this.tNow = 0; this.prevT = 0;
    this.el.classList.remove("cutting");
    this.render();
    this.onCutEnd();
  }

  // ---------- the toy claw (idle) ----------

  private setupToy(): void {
    const wrap = this.q(".machine-wrap");
    wrap.addEventListener("pointermove", (e) => {
      const r = this.q(".machine").getBoundingClientRect();
      this.aimX = clamp(((e.clientX - r.left) / r.width) * 560 - 20, 60, 460);
      if (!this.cutting) this.queue();
    });
    wrap.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest(".pop-actions")) return;
      if (this.cutting || this.toy) return;
      let best = 0, bd = Infinity;
      PILE.forEach((p, i) => { const d = Math.abs(capX(i) - this.aimX) + p[1] * 0.25; if (d < bd) { bd = d; best = i; } });
      this.toy = { idx: best, start: performance.now(), fromX: this.clawX };
      this.queue();
    });
    this.q(".pop-again").addEventListener("click", () => this.resetToy());
  }

  private resetToy(): void {
    if (this.toy) this.clawX = 260;
    this.toy = null;
    delete this.el.dataset.hit;
    this.el.querySelectorAll<HTMLElement>(".pile-cap").forEach((c) => { c.style.transform = ""; c.style.opacity = ""; c.classList.remove("carry"); });
    this.q(".pop").classList.remove("prize");
    this.queue();
  }

  // ---------- effects ----------

  private shake(): void {
    if (reduced) return;
    const s = this.q(".shake");
    s.classList.remove("hit"); void s.offsetWidth; s.classList.add("hit");
  }

  private bump(x: number): void {
    if (reduced) return;
    this.el.querySelectorAll<HTMLElement>(".pile-cap").forEach((c) => {
      const d = Math.abs(capX(+c.dataset.i!) - x);
      if (d > 170) return;
      c.style.setProperty("--h", `${Math.round(26 - d / 8)}px`);
      c.classList.remove("bump"); void c.offsetWidth; c.classList.add("bump");
    });
  }

  private burst(x: number, y: number, n = 22): void {
    if (reduced) return;
    const box = this.q(".bits");
    const papers = ["p-orange", "p-lime", "p-cream", "p-night"];
    for (let i = 0; i < n; i++) {
      const b = document.createElement("i");
      const a = Math.random() * Math.PI * 2, v = 90 + Math.random() * 170;
      b.className = papers[i % 4];
      b.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.cos(a) * v}px;--dy:${Math.sin(a) * v - 60}px;--r:${Math.random() * 720 - 360}deg;--w:${8 + Math.random() * 12}px`;
      box.append(b);
      setTimeout(() => b.remove(), 1100);
    }
  }

  private cross(prev: number, t: number, at: number): boolean { return prev < at && t >= at; }

  // ---------- the frame ----------

  private render(): void {
    const t = this.tNow;
    const prev = this.prevT;
    this.prevT = t;

    const cur = this.cutting ? Math.min(5, Math.max(1, Math.floor(t + 0.04))) : 0;
    this.el.querySelectorAll<HTMLElement>(".beat").forEach((b) => b.classList.toggle("on", +b.dataset.b! === cur));
    this.el.querySelectorAll<HTMLElement>(".show-pips i").forEach((d, i) => d.classList.toggle("on", i + 1 <= cur));
    this.el.classList.toggle("idle", !this.cutting);

    // camera
    let k = 0;
    while (k < CAM.length - 2 && t > CAM[k + 1][0]) k++;
    const [t0, z0, x0, y0] = CAM[k], [t1, z1, x1, y1] = CAM[k + 1];
    const f = seg(t, t0, t1);
    const zk = innerWidth < 760 ? 0.4 : 1;
    const z = reduced ? 1 : 1 + (lerp(z0, z1, f) - 1) * zk, fx = lerp(280, lerp(x0, x1, f), zk), fy = lerp(370, lerp(y0, y1, f), zk);
    this.q(".machine").style.transform = `scale(${z.toFixed(3)}) translate(${(280 - fx).toFixed(1)}px, ${(370 - fy).toFixed(1)}px)`;

    // foreground Brick steps out once the cutscene gets going
    const out = seg(t, 1.2, 1.6);
    this.q(".fore-brick").style.transform = `translate(${out * 120}%, ${out * 40}%) rotate(-3deg)`;

    // beat 1: Rush lets go of the crane, the crowd ducks away
    const leave = seg(t, 0.2, 0.9);
    const rush = this.q(".rush-hang");
    rush.style.transform = `translate(${lerp(0, 240, leave)}px, ${lerp(0, -40, leave)}px) rotate(${lerp(0, 30, leave).toFixed(2)}deg)`;
    rush.style.opacity = String(1 - seg(t, 0.5, 0.9));
    const peek = seg(t, 0.2, 0.7);
    this.q(".peek-dot").style.transform = `translateY(${lerp(0, 160, peek)}px)`;
    this.q(".peek-vex").style.transform = `translateY(${lerp(0, 160, peek)}px)`;

    // the claw, story version
    const homeX = 260;
    const tg = TARGET, dropY = dropFor(tg);
    let cx = homeX, cy = 0, shut = false, carry = -1, belt = false;
    const over = seg(t, 1.0, 1.3), drop = seg(t, 1.3, 1.6), lift = seg(t, 1.72, 2.0);
    cx = lerp(homeX, capX(tg), over);
    cy = lerp(0, dropY, drop) - lerp(0, dropY, lift);
    if (t >= 1.62 && t < 2.3) { shut = true; carry = tg; }
    if (t >= 2.0) cx = lerp(capX(tg), homeX, seg(t, 2.0, 2.3));
    const beltIn = seg(t, 4.0, 4.5), beltDown = seg(t, 4.5, 4.85);
    const beltUp = seg(t, 5.0, 5.3), swing = seg(t, 5.3, 5.75), giveDown = seg(t, 5.75, 5.95);
    if (t >= 4.0) {
      belt = true; shut = true;
      cx = lerp(lerp(homeX, 450, beltIn), 92, swing);
      cy = lerp(-60, 70, beltDown) - lerp(0, 150, beltUp) + lerp(0, 150, giveDown);
    }
    let sway = (swing > 0 && swing < 1 ? Math.sin(swing * Math.PI) * -14 : 0);

    if (this.cross(prev, t, 1.6)) { this.shake(); this.bump(capX(tg)); }
    if (this.cross(prev, t, 2.32)) this.burst(280, 330, 26);
    if (this.cross(prev, t, 4.84)) { this.shake(); this.burst(470, 420, 34); this.kick(".d-brick"); }
    if (this.cross(prev, t, 5.94)) { this.burst(130, 420, 24); this.kick(".d-rush"); }

    let popIn = seg(t, 2.3, 2.55, ease), open = seg(t, 2.55, 2.85);
    const cardOut = seg(t, 3.0, 3.25);
    let popShown = t >= 2.3 && cardOut < 1;
    let popOut = cardOut;
    let popProp = "stopwatch", popDuel = "quick-draw", prize = false;

    // idle: the claw is a toy
    if (!this.cutting) {
      if (!this.toy) {
        this.clawX += (this.aimX - this.clawX) * 0.14;
        cx = this.clawX; sway = clamp((this.aimX - this.clawX) * 0.12, -14, 14);
        if (Math.abs(this.aimX - this.clawX) > 0.5) this.queue();
      } else {
        const e = (performance.now() - this.toy.start) / 1000, i = this.toy.idx, dy = dropFor(i);
        const mv = seg(e, 0, 0.3), dn = seg(e, 0.3, 0.8), up = seg(e, 1.0, 1.6), back = seg(e, 1.6, 1.9);
        cx = lerp(lerp(this.toy.fromX, capX(i), mv), homeX, back);
        cy = lerp(0, dy, dn) - lerp(0, dy, up);
        if (e >= 0.85) { shut = true; carry = i; }
        if (e >= 0.8 && !this.el.dataset.hit) { this.el.dataset.hit = "1"; this.shake(); this.bump(capX(i)); }
        if (e >= 1.9) {
          carry = -1; shut = false;
          popShown = true; popOut = 0;
          popIn = seg(e, 1.9, 2.15, ease); open = seg(e, 2.15, 2.6);
          popProp = PILE[i][2]; popDuel = PROP_DUEL[popProp];
          if (e >= 1.92 && this.el.dataset.hit !== "2") { this.el.dataset.hit = "2"; this.burst(280, 330, 26); }
          prize = e >= 2.6;
        }
        if (e < 2.8) this.queue();
      }
    }

    const claw = this.q(".claw");
    claw.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px) rotate(${sway.toFixed(2)}deg)`;
    claw.style.setProperty("--cord", `${Math.max(8, cy + 16)}px`);
    claw.classList.toggle("shut", shut);
    claw.classList.toggle("belt", belt);

    const taken = this.toy ? this.toy.idx : this.cutting && t >= 1.62 ? tg : -1;
    this.el.querySelectorAll<HTMLElement>(".pile-cap").forEach((c) => {
      const i = +c.dataset.i!;
      if (i === carry) c.style.transform = `translate(${cx - capX(i)}px, ${cy - dropFor(i)}px)`;
      else c.style.transform = "";
      c.classList.toggle("carry", i === carry);
      c.style.opacity = i === taken && carry !== i ? "0" : "";
    });

    if (popDuel !== this.popDuel) this.setPop(popProp, popDuel);
    const pop = this.q(".pop");
    pop.style.opacity = String(popShown ? 1 - popOut : 0);
    pop.style.transform = `translate(-50%, -50%) scale(${(lerp(0.4, 1, popIn) * lerp(1, 0.6, popOut)).toFixed(3)}) translateY(${lerp(0, -60, popOut)}px)`;
    pop.classList.toggle("prize", prize);
    this.q(".pop-capsule").style.setProperty("--open", open.toFixed(3));
    const card = this.q(".pop-card");
    card.style.opacity = String(open);
    card.style.transform = `scale(${lerp(0.3, 1, open)}) rotate(${lerp(-12, -2, open)}deg)`;

    const duelIn = seg(t, 3.05, 3.4, ease);
    this.q(".duelists").style.opacity = String(duelIn);
    this.q(".d-rush").style.transform = `translateX(${lerp(-220, 0, duelIn)}px)`;
    this.q(".d-brick").style.transform = `translateX(${lerp(220, 0, duelIn)}px)`;
    const order = [0, 1, 0, 1, 1];
    this.el.querySelectorAll<HTMLElement>(".pips i").forEach((pip, i) => { pip.className = t >= 3.35 + i * 0.12 ? (order[i] ? "b" : "r") : ""; });
    this.el.querySelectorAll<HTMLElement>(".flash img").forEach((im, i) => {
      const kk = clamp((t - 3.3 - i * 0.09) / 0.45), dir = i % 2 ? -1 : 1;
      im.style.opacity = kk > 0 && kk < 1 ? "1" : "0";
      im.style.transform = `translate(${lerp(-dir * 700, dir * 700, kk)}px, ${(i % 3) * 70 - 70}px) rotate(${kk * 540 * dir}deg)`;
    });
    this.setPose(".d-brick", t >= 4.8 && t < 5.3 ? "win" : "stand");
    this.setPose(".d-rush", t >= 5.25 ? "reach" : t >= 4.8 ? "lose" : "stand");
    this.q(".d-brick").classList.toggle("cheer", t >= 4.8 && t < 5.3);
  }

  private setPop(prop: string, duel: string): void {
    this.popDuel = duel;
    const g = GAMES.find((x) => x.id === duel)!;
    this.q(".pop-capsule img").setAttribute("src", ART(`props/${prop}.webp`));
    this.q(".pop-art").setAttribute("src", ART(`cards/${duel}.webp`));
    this.q(".pop-title").textContent = g.title;
    this.q(".pop-sub").textContent = this.toy ? g.blurb : "Rush vs Brick";
    this.q<HTMLAnchorElement>(".pop-play").href = hrefFor(duel);
  }

  private kick(sel: string): void {
    if (reduced) return;
    const d = this.q(sel);
    d.classList.remove("squash"); void d.offsetWidth; d.classList.add("squash");
  }

  private setPose(sel: string, pose: string): void {
    this.q(sel).querySelectorAll<HTMLElement>(".pose").forEach((p) => p.classList.toggle("on", p.classList.contains(pose)));
  }
}
