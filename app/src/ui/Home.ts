// Duelyard landing, in the cut-paper house style: charcoal paper ground, kraft card, torn
// orange/lime/cream paper, the cast as stickers. A normal scrolling page.
//  hero    the whole hero is the slot machine: P1 reel, live duel reel, P2 reel (Reels.ts)
//  duels   all eight duels as cut-paper cards
//  cup     best of five as a pinned score sheet, then the Belt and the rivalry record
//  close   the line and the main action
// Everything you read is live type; the drawn art is the cast, the cards and the Belt.

import { GAMES } from "../shop/games";
import type { GameBox } from "../shop/games";
import { readRecord } from "../duels/record";
import { PLAYER } from "../duels/draw";
import { ART, torn, tilt } from "./paper";
import { duelById } from "../duels/registry";
import { Reels } from "./Reels";
import { DuelPreviews } from "./DuelPreview";
import { sfx, setSound, soundOn, onSoundChange } from "./sound";

const REPO = "https://github.com/luxw-tf/Cargo-Clash";
const ARROW = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;

/** Wordmark: the name cut out as paper letter tiles, each on its own scrap. */
export function wordmark(cls = ""): string {
  // the big banner is orange paper and the nav is charcoal, so each gets tiles that stand out on it
  const papers = cls === "big"
    ? ["cream", "night", "lime", "cream", "night", "cream", "lime", "night"]
    : ["cream", "orange", "lime", "cream", "orange", "cream", "lime", "orange"];
  const tiles = "DUELYARD".split("").map((ch, i) =>
    `<span class="tile t-${papers[i]}" style="--r:${tilt(i * 7 + 3, 6)}deg;clip-path:${torn(i * 13 + 5, 2.5)}">${ch}</span>`).join("");
  return `<span class="mark ${cls}" aria-hidden="true">${tiles}</span>`;
}

/** The intro is two comic frames, one per rival, split by a diagonal band (points in % of the intro). */
const FRAMES: [string, number[][]][] = [
  // Rush: the top-right triangle; Vex: the bottom-left one; the diagonal band between them carries the name
  ["f-rush", [[1.5, 4], [98.5, 2.5], [98.5, 61]]],
  ["f-vex", [[1.5, 20], [98.5, 97.5], [1.5, 97.5]]],
];
function frame(id: string, strip: string, shot: string): string {
  const pts = FRAMES.find(([k]) => k === id)![1];
  const clip = `polygon(${pts.map(([x, y]) => `${x}% ${y}%`).join(",")})`;
  // each edge is a torn strip laid from one corner to the next; length and angle come from the intro's size (cqw/cqh)
  const edges = pts.map(([x1, y1], k) => {
    const [x2, y2] = pts[(k + 1) % pts.length];
    return `<i class="edge" style="left:${x1}%;top:${y1}%;--dx:${x2 - x1};--dy:${y2 - y1};--k:${k};background-image:url(${ART(`comic/${strip}-${(k % 2) + 1}.webp`)})"></i>`;
  }).join("");
  return `<div class="frame ${id}" aria-hidden="true"><div class="frame-in" style="clip-path:${clip};--shot:url(${ART(`comic/${shot}.webp`)})"></div>${edges}</div>`;
}

/** A line of dialogue as separate words, each landing on its own beat (start t0, then every step seconds). */
function say(text: string, t0: number, step: number): string {
  let n = 0;
  return text.split("|").map((row) => row.trim().split(" ").map((w) =>
    `<span class="w" style="--d:${(t0 + step * n++).toFixed(2)}s">${w}</span>`).join(" ")).join("<br>");
}

function tally(n: number): string {
  const groups: string[] = [];
  for (let g = 0; g < Math.ceil(n / 5); g++) {
    const k = Math.min(5, n - g * 5);
    let lines = "";
    for (let i = 0; i < Math.min(4, k); i++) lines += `<line x1="${6 + i * 10}" y1="4" x2="${4 + i * 10}" y2="40"/>`;
    if (k === 5) lines += `<line x1="0" y1="34" x2="42" y2="10"/>`;
    groups.push(`<svg viewBox="-2 0 48 44" class="tally-g" aria-hidden="true">${lines}</svg>`);
  }
  return groups.join("");
}

const hrefFor = (g: GameBox) => (g.id === "cargo-clash" ? "#/cargo-clash" : `#/duel/${g.id}`);
// one line each, for the duel cards
const VERB: Record<string, string> = {
  "cargo-clash": "Steal the crate, ram the carrier, bank it before the clock runs out.",
  "puck-rush": "Smack the puck into their goal. First to five.",
  "ring-out": "Shove your rival off the mat. Dash to hit harder.",
  "tail-spin": "Leave a trail and box them in. First to crash loses.",
  "rally-paddle": "Keep the rally alive while it speeds up every hit.",
  "three-up": "Three in a row, but your oldest piece keeps vanishing.",
  "tug-line": "Pull on the beat. Off-beat pulls slip.",
  "quick-draw": "Wait for the signal. Too early and you lose the point.",
};

export class Home {
  readonly el = document.createElement("div");
  private previews = new DuelPreviews();

  constructor(parent: HTMLElement) {
    this.el.className = "home";
    this.el.innerHTML = this.markup();
    parent.append(this.el);
    this.setupSpinner();
    this.setupIntro();
    this.setupSound();
    this.setupQuickDraw();
    this.el.querySelectorAll<HTMLAnchorElement>(".scrap").forEach((a) => {
      const c = a.querySelector<HTMLCanvasElement>("canvas[data-duel]");
      if (!c) return;
      const d = duelById(c.dataset.duel!);
      if (!d) return;
      this.previews.add(c, d, true);
      const on = () => this.previews.wake(c, true), off = () => this.previews.wake(c, false);
      a.addEventListener("pointerenter", on); a.addEventListener("pointerleave", off);
      a.addEventListener("focus", on); a.addEventListener("blur", off);
    });
    this.previews.start();
  }

  /** Cargo Clash is 3D: its reel face shows a render of the real arena. */
  setCover(id: string, src: string): void {
    this.el.querySelectorAll<HTMLImageElement>(`img[data-cover="${id}"]`).forEach((img) => { img.src = src; });
  }

  private setupSpinner(): void {
    const sec = this.el.querySelector<HTMLElement>(".spin")!;
    const slot = sec.querySelector<HTMLElement>(".slot")!;
    const reels = new Reels(slot, this.previews);
    if (import.meta.env.DEV) Object.assign(window as object, { __reels: reels });
    const btn = sec.querySelector<HTMLButtonElement>(".sp-spin")!;
    const play = sec.querySelector<HTMLAnchorElement>(".sp-play")!;
    const cup = sec.querySelector<HTMLAnchorElement>(".sp-cup")!;
    const lever = sec.querySelector<HTMLButtonElement>(".lever")!;

    // the lever: drag it down (or click it) and it swings down from its hub, then springs back
    const setPull = (p: number) => lever.style.setProperty("--pull", p.toFixed(3));
    const yank = () => {
      if (reels.spinning) return;
      lever.classList.add("yank"); sfx.lever();
      setTimeout(() => lever.classList.remove("yank"), 700);
      reels.spin();
    };
    let dragY: number | null = null, pulled = 0, moved = false;
    lever.addEventListener("pointerdown", (e) => {
      if (reels.spinning) return;
      dragY = e.clientY; pulled = 0; moved = false;
      lever.setPointerCapture(e.pointerId); lever.classList.add("held");
    });
    lever.addEventListener("pointermove", (e) => {
      if (dragY === null) return;
      const d = e.clientY - dragY;
      if (Math.abs(d) > 4) moved = true;
      pulled = Math.max(0, Math.min(1, d / (slot.clientHeight * 0.32)));
      setPull(pulled);
    });
    const release = () => {
      if (dragY === null) return;
      dragY = null; lever.classList.remove("held"); setPull(0);
      if (!moved || pulled > 0.45) yank();
    };
    lever.addEventListener("pointerup", release);
    lever.addEventListener("pointercancel", () => { dragY = null; lever.classList.remove("held"); setPull(0); });
    lever.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); yank(); } });
    lever.addEventListener("click", (e) => e.preventDefault());

    // the payout: a ticket slips out of the tray, then lifts into a big invitation while the page dims
    const slip = sec.querySelector<HTMLButtonElement>(".ticket")!;
    const payout = sec.querySelector<HTMLElement>(".payout")!;
    const ptPlay = payout.querySelector<HTMLAnchorElement>(".pt-play")!;
    let lastFocus: HTMLElement | null = null;
    const openPayout = () => {
      lastFocus = document.activeElement as HTMLElement | null;
      payout.hidden = false; void payout.offsetWidth; payout.classList.add("open");
      document.documentElement.classList.add("payout-open");
      setTimeout(() => ptPlay.focus({ preventScroll: true }), 450);
    };
    const closePayout = () => {
      if (payout.hidden) return;
      payout.classList.remove("open"); document.documentElement.classList.remove("payout-open");
      setTimeout(() => { payout.hidden = true; }, 260);
      (lastFocus ?? btn).focus({ preventScroll: true });
    };
    slip.addEventListener("click", openPayout);

    // pick your character on the ticket: arrows cycle the cast, the two players never share one
    const CAST = [["rush", "Rush"], ["dot", "Dot"], ["brick", "Brick"], ["vex", "Vex"]] as const;
    let picks: [number, number] = [0, 2];
    try { const saved = JSON.parse(localStorage.getItem("duelyard.cast.v1") ?? "null"); if (Array.isArray(saved) && saved.length === 2) picks = saved as [number, number]; } catch { /* first visit */ }
    const showPick = (p: 0 | 1) => {
      const box = payout.querySelector<HTMLElement>(`.pt-p[data-p="${p}"]`)!;
      const [id, name] = CAST[picks[p]];
      box.querySelector<HTMLImageElement>(".pt-face")!.src = ART(`cast/${id}.webp`);
      box.querySelector(".pt-name")!.textContent = name;
      box.classList.remove("swap"); void box.offsetWidth; box.classList.add("swap");
    };
    payout.querySelectorAll<HTMLElement>(".pt-p").forEach((box) => {
      const p = Number(box.dataset.p) as 0 | 1;
      box.querySelectorAll<HTMLButtonElement>(".pt-arrow").forEach((b) => b.addEventListener("click", () => {
        const step = Number(b.dataset.step);
        let n = picks[p];
        do { n = (n + step + CAST.length) % CAST.length; } while (n === picks[1 - p]);
        picks[p] = n;
        try { localStorage.setItem("duelyard.cast.v1", JSON.stringify(picks)); } catch { /* private mode */ }
        showPick(p);
      }));
    });
    showPick(0); showPick(1);
    payout.querySelector(".pt-dim")!.addEventListener("click", closePayout);
    payout.querySelector(".pt-close")!.addEventListener("click", closePayout);
    payout.querySelector(".pt-again")!.addEventListener("click", () => { closePayout(); setTimeout(yank, 280); });
    ptPlay.addEventListener("click", (e) => {
      // go straight to the duel (hash route), and leave the landing as it was
      e.preventDefault();
      const to = ptPlay.getAttribute("href")!;
      payout.classList.remove("open"); payout.hidden = true; document.documentElement.classList.remove("payout-open");
      location.hash = to.slice(1);
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePayout(); });

    // the cast around the machine: they lean in while it spins and cheer when it lands (no mouse parallax)
    const cast = this.el.querySelector<HTMLElement>(".cast")!;
    const kids = [...cast.querySelectorAll<HTMLElement>(".kid")];
    let cheerT = 0;
    const cheer = () => {
      clearTimeout(cheerT);
      kids.forEach((k) => { k.querySelector<HTMLImageElement>("img.body")!.src = ART(`poses/${k.dataset.id}-win.webp`); k.classList.add("cheer"); });
      cheerT = window.setTimeout(() => kids.forEach((k) => { k.querySelector<HTMLImageElement>("img.body")!.src = ART(`rig/${k.dataset.id}-body.webp`); k.classList.remove("cheer"); }), 2600);
    };

    reels.onStart = () => { btn.disabled = true; play.hidden = true; slip.classList.remove("out"); slip.hidden = true; sec.classList.add("is-spinning"); cast.classList.add("lean"); sfx.spin(1.8); };
    reels.onLanded = (duel) => {
      const g = GAMES.find((x) => x.id === duel)!;
      sec.classList.remove("is-spinning"); cast.classList.remove("lean"); cheer(); sfx.land();
      slip.querySelector(".tk-game")!.textContent = g.title;
      payout.querySelector(".pt-game")!.textContent = g.title;
      payout.querySelector(".pt-how")!.textContent = VERB[g.id] ?? g.blurb;
      ptPlay.href = hrefFor(g); ptPlay.textContent = `Play ${g.title}`;
      setTimeout(() => { slip.hidden = false; void slip.offsetWidth; slip.classList.add("out"); }, 150);
      setTimeout(openPayout, 2100);
      play.href = hrefFor(g); play.textContent = `Play ${g.title}`; play.hidden = false;
      btn.disabled = false; btn.textContent = "Spin again";
      btn.classList.add("cream"); btn.classList.remove("big");
      cup.hidden = true;
    };
    btn.addEventListener("click", yank);
    sec.querySelector(".slot-window")!.addEventListener("click", yank);
  }

  /** The comic plays panel by panel (once per visit); one scroll tears the page and the machine rises in. */
  private setupIntro(): void {
    const intro = this.el.querySelector<HTMLElement>(".intro")!;
    const machine = this.el.querySelector<HTMLElement>(".spin")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let timer = 0;
    // after the reveal the two keep trading lines, and every few lines they clash
    const BANTER: [string, string][] = [
      ["Rematch. | Right now.", "You said that | twice."],
      ["I was | warming up.", "For a | whole year?"],
      ["Pick any | game you want.", "The machine | picks, genius."],
      ["Belt's basically | mine.", "Basically."],
      ["One more | Cup.", "Bring | tissues."],
    ];
    const rushLine = intro.querySelector<HTMLElement>(".line-rush")!, vexLine = intro.querySelector<HTMLElement>(".line-vex")!;
    let live = 0, beat = 0;
    const speak = (el: HTMLElement, who: string, text: string) => {
      el.innerHTML = `<span class="sr-only">${who}: </span>${say(text, 0, .16)}`;
      el.classList.remove("fresh"); void el.offsetWidth; el.classList.add("fresh");
      intro.dataset.talk = who.toLowerCase();
    };
    const tick = () => {
      const near = scrollY < intro.offsetHeight * .3 && !this.el.hidden && !intro.classList.contains("playing");
      if (near) {
        const [r, v] = BANTER[Math.floor(beat / 2) % BANTER.length];
        if (beat % 2 === 0) speak(rushLine, "Rush", r); else speak(vexLine, "Vex", v);
        if (beat % 4 === 3) window.setTimeout(() => { intro.classList.remove("clash"); void intro.offsetWidth; intro.classList.add("clash"); }, 900);
        beat++;
      }
      live = window.setTimeout(tick, 3200);
    };
    const finish = () => {
      clearTimeout(timer); intro.classList.remove("playing"); intro.classList.add("done");
      clearTimeout(live); if (!reduce) live = window.setTimeout(tick, 2600);
    };
    const play = () => {
      if (reduce) return finish();
      intro.classList.remove("done", "playing"); void intro.offsetWidth;
      intro.classList.add("playing"); clearTimeout(timer); timer = window.setTimeout(finish, 5900);
    };
    if (scrollY > 100) finish(); else play();
    intro.querySelector(".intro-skip")!.addEventListener("click", finish);

    // --p is how far we are from the intro (0) to the machine (1). The rivals walk from their frames to either
    // side of the machine, the frames drift apart and fade, the name shrinks away and the machine grows in.
    const cast = this.el.querySelector<HTMLElement>(".cast")!;
    const target = () => machine.offsetTop - 64;
    let raf = 0;
    const sync = () => {
      raf = 0;
      const t = Math.max(1, target());
      this.el.style.setProperty("--p", Math.min(1, Math.max(0, scrollY / t)).toFixed(4));
      cast.style.setProperty("--lift", `${-Math.max(0, scrollY - t)}px`);
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(sync); };
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    sync();

    let busy = false;
    const ease = (x: number) => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    const glide = (to: number) => {
      busy = true;
      const from = scrollY, t0 = performance.now(), dur = reduce ? 0 : 1000;
      const step = (now: number) => {
        const k = dur ? Math.min(1, (now - t0) / dur) : 1;
        scrollTo({ top: from + (to - from) * ease(k), behavior: "instant" as ScrollBehavior });
        sync();
        if (k < 1) requestAnimationFrame(step); else busy = false;
      };
      requestAnimationFrame(step);
    };
    const go = () => { if (busy) return; finish(); glide(target()); };
    const onIntro = () => !document.documentElement.classList.contains("payout-open") && scrollY < machine.offsetTop - 64 - 40;
    addEventListener("wheel", (e) => {
      if (this.el.hidden || !onIntro() || e.deltaY <= 0) return;
      e.preventDefault(); go();
    }, { passive: false });
    addEventListener("keydown", (e) => {
      if (this.el.hidden || !onIntro()) return;
      const t = e.target as HTMLElement;
      if (["ArrowDown", "PageDown"].includes(e.key) || (e.key === " " && !t.closest("button, a, input"))) { e.preventDefault(); go(); }
    });
    let ty = 0;
    addEventListener("touchstart", (e) => { ty = e.touches[0].clientY; }, { passive: true });
    addEventListener("touchmove", (e) => {
      if (this.el.hidden || !onIntro()) return;
      if (ty - e.touches[0].clientY > 30) { e.preventDefault(); go(); }
    }, { passive: false });
    intro.querySelector(".intro-cue")!.addEventListener("click", (e) => { e.preventDefault(); go(); });
    // scrolling back up puts the page back together
    let away = scrollY > 100;
    addEventListener("scroll", () => {
      if (this.el.hidden) return;
      if (scrollY > intro.offsetHeight * .6) away = true;
      else if (scrollY < 40 && away && !busy) { away = false; play(); }
    }, { passive: true });
  }

  /** The nav's sound switch: off until the player turns it on, remembered on this computer. */
  private setupSound(): void {
    const b = this.el.querySelector<HTMLButtonElement>(".snd")!;
    const show = (v: boolean) => { b.setAttribute("aria-pressed", String(v)); b.querySelector("b")!.textContent = v ? "on" : "off"; };
    show(soundOn());
    onSoundChange(show);
    b.addEventListener("click", () => { setSound(!soundOn()); if (soundOn()) sfx.tick(); });
  }

  /** Quick Draw on the landing: arm, a random wait, DRAW, first key wins; firing early gives the point away. */
  private setupQuickDraw(): void {
    const root = this.el.querySelector<HTMLElement>(".qd")!;
    const call = root.querySelector<HTMLElement>(".qd-call")!;
    const sc = [root.querySelector<HTMLElement>(".qd-s0")!, root.querySelector<HTMLElement>(".qd-s1")!];
    const NAME = ["Dot", "Brick"];
    let state: "idle" | "armed" | "steady" | "draw" | "point" = "idle";
    let armed = [false, false], score = [0, 0], timer = 0, inView = false;
    const say = (t: string, cls = "") => { call.textContent = t; root.dataset.state = cls; };
    const reset = (full: boolean) => {
      clearTimeout(timer); armed = [false, false]; state = "idle";
      if (full) { score = [0, 0]; sc.forEach((e) => (e.textContent = "0")); }
      root.querySelectorAll(".qd-side").forEach((s) => s.classList.remove("armed", "won", "lost"));
      say(full ? "Both fire to start" : "Both fire for the next round");
    };
    const point = (w: number, why: string) => {
      clearTimeout(timer); state = "point";
      score[w] += 1; sc[w].textContent = String(score[w]);
      root.querySelector(`.qd-side[data-p="${w}"]`)!.classList.add("won");
      root.querySelector(`.qd-side[data-p="${1 - w}"]`)!.classList.add("lost");
      if (score[w] >= 3) { say(`${NAME[w]} takes it`, "done"); sfx.win(); timer = window.setTimeout(() => reset(true), 2600); }
      else { say(why, "point"); timer = window.setTimeout(() => reset(false), 1500); }
    };
    const fire = (p: 0 | 1) => {
      if (state === "point") return;
      if (state === "idle" || state === "armed") {
        armed[p] = true; sfx.tick();
        root.querySelector(`.qd-side[data-p="${p}"]`)!.classList.add("armed");
        state = "armed";
        if (armed[0] && armed[1]) {
          state = "steady"; say("Steady…", "steady");
          timer = window.setTimeout(() => { state = "draw"; say("Draw!", "draw"); sfx.bang(); }, 1200 + Math.random() * 2400);
        } else say(`${NAME[p]} is ready`);
        return;
      }
      if (state === "steady") { point((1 - p) as 0 | 1, `${NAME[p]} jumped the gun`); return; }
      if (state === "draw") point(p, `${NAME[p]} was quicker`);
    };
    root.querySelectorAll<HTMLButtonElement>(".qd-side").forEach((b) => b.addEventListener("click", () => fire(+b.dataset.p! as 0 | 1)));
    new IntersectionObserver(([e]) => { inView = e.intersectionRatio > 0.45; if (!inView && state !== "idle") reset(true); }, { threshold: [0, 0.45, 1] }).observe(root);
    addEventListener("keydown", (e) => {
      if (this.el.hidden || !inView || e.repeat) return;
      const onControl = e.target instanceof Element && !!e.target.closest("button, a, input");
      if (onControl) return;
      if (e.code === "Space") { e.preventDefault(); fire(0); }
      else if (e.code === "Enter") { e.preventDefault(); fire(1); }
    });
  }

  private markup(): string {
    // an example Cup, to show how best of five plays out
    const cup: [string, 0 | 1][] = [["quick-draw", 0], ["ring-out", 1], ["puck-rush", 1], ["tug-line", 0], ["tail-spin", 1]];
    return `
      <a class="skip" href="#main">Skip to content</a>
      <header class="topnav">
        <a class="nav-home" href="#top" aria-label="Duelyard, back to the top">${wordmark()}</a>
        <nav class="nav-links" aria-label="Sections">
          <a href="#duels">The duels</a>
          <a href="#the-cup">The Cup</a>
          <a href="#belt">The Belt</a>
        </nav>
        <button class="snd" type="button" aria-pressed="false">Sound <b>off</b></button>
        <a class="pill small nav-cta" href="#/cup">Start a Cup</a>
      </header>

      <main id="main">
        <section class="intro" id="top" aria-label="Introduction">
          ${frame("f-rush", "strip-orange", "shot-vex-eye")}${frame("f-vex", "strip-lime", "shot-rush-eyes")}
          <img class="bit bit-1" src="${ART("comic/scrap-check.webp")}" alt="" aria-hidden="true">
          <img class="bit bit-3" src="${ART("comic/scrap-orange-2.webp")}" alt="" aria-hidden="true">
          <p class="line line-rush"><span class="sr-only">Rush: </span>${say("This time | the Belt's mine.", 1.05, .2)}</p>
          <p class="line line-vex"><span class="sr-only">Vex: </span>${say("You said that | last Cup.", 2.7, .22)}</p>
          <i class="dust" aria-hidden="true"></i>
          <div class="vs-title">
            <h1 class="intro-title"><span class="sr-only">Duelyard: a two-player duel arcade</span><span class="title-sheet" aria-hidden="true"><img class="ts-paper" src="${ART("comic/scrap-kraft.webp")}" alt=""></span>${wordmark("hero")}</h1>
            <a class="intro-cue" href="#machine">Scroll to pull the lever <span aria-hidden="true">&darr;</span></a>
          </div>
          <button class="intro-skip" type="button">Skip</button>
        </section>

        <div class="cast" aria-hidden="true">
          <span class="kid k-vex" data-id="vex"><img class="backing" src="${ART("comic/back-vex.webp")}" alt=""><img class="body" src="${ART("rig/vex-body.webp")}" alt=""><img class="part scarf" src="${ART("rig/vex-scarf.webp")}" alt=""></span>
          <span class="kid k-rush" data-id="rush"><img class="backing" src="${ART("comic/back-rush.webp")}" alt=""><img class="body" src="${ART("rig/rush-body.webp")}" alt=""><img class="part arm" src="${ART("rig/rush-arm.webp")}" alt=""></span>
        </div>

        <section class="spin" id="machine">
          <div class="slot">
            <div class="slot-window" aria-label="The reels: you, the duel, your rival">
              <div class="reel reel-p1" style="left:25.5%;top:38.94%;width:12.8%;height:29.02%"><div class="strip" aria-hidden="true"></div></div>
              <div class="reel reel-duel" style="left:39.35%;top:38.85%;width:21.2%;height:29.12%"><div class="strip" aria-hidden="true"></div></div>
              <div class="reel reel-p2" style="left:61.55%;top:38.85%;width:13%;height:29.12%"><div class="strip" aria-hidden="true"></div></div>
            </div>
            <img class="slot-body" src="${ART("slot/machine.webp")}" alt="" draggable="false">
            <p class="slot-name" aria-hidden="true">${wordmark("big")}</p>
            <button class="ticket" type="button" hidden aria-label="Open your ticket">
              <span class="tk-paper" style="clip-path:${torn(77, 3, "tb")}">
                <span class="tk-top">Admit two</span>
                <b class="tk-game"></b>
              </span>
            </button>
            <button class="lever" type="button" aria-label="Pull the lever to spin the reels"><img src="${ART("slot/lever.webp")}" alt="" draggable="false"></button>
          </div>
          <div class="slot-under">
            <p class="spin-lede">A two-player duel arcade. Best of five takes the Belt.</p>
            <ol class="steps" aria-label="How it works">
              <li style="clip-path:${torn(57, 3)}"><b>1</b> Pull the lever</li>
              <li style="clip-path:${torn(58, 3)}"><b>2</b> Duel for a minute</li>
              <li style="clip-path:${torn(59, 3)}"><b>3</b> First to three takes the Belt</li>
            </ol>
            <div class="sp-actions" aria-live="polite">
              <a class="pill orange big sp-play" href="#" hidden>Play</a>
              <button class="pill big sp-spin" type="button">Spin the reels</button>
              <a class="pill cream sp-cup" href="#/cup">Start a Cup</a>
            </div>
          </div>
          <div class="payout" hidden>
            <div class="pt-dim"></div>
            <div class="pt-ticket" role="dialog" aria-modal="true" aria-labelledby="pt-game">
              <div class="pt-paper" style="clip-path:${torn(91, 5, "tb")}">
                <span class="pt-top">Admit two</span>
                <b class="pt-game" id="pt-game"></b>
                <p class="pt-how"></p>
                <div class="pt-vs">
                  <span class="pt-p p1" data-p="0">
                    <span class="pt-pick">
                      <button class="pt-arrow" type="button" data-step="-1" aria-label="Previous character for player 1">&lsaquo;</button>
                      <img class="pt-face" src="${ART("cast/rush.webp")}" alt="">
                      <button class="pt-arrow" type="button" data-step="1" aria-label="Next character for player 1">&rsaquo;</button>
                    </span>
                    <b class="who p1">P1</b><span class="pt-name" aria-live="polite">Rush</span><small>W A S D + Space</small>
                  </span>
                  <span class="pt-x">vs</span>
                  <span class="pt-p p2" data-p="1">
                    <span class="pt-pick">
                      <button class="pt-arrow" type="button" data-step="-1" aria-label="Previous character for player 2">&lsaquo;</button>
                      <img class="pt-face" src="${ART("cast/brick.webp")}" alt="">
                      <button class="pt-arrow" type="button" data-step="1" aria-label="Next character for player 2">&rsaquo;</button>
                    </span>
                    <b class="who p2">P2</b><span class="pt-name" aria-live="polite">Brick</span><small>Arrows + Enter</small>
                  </span>
                </div>
                <div class="pt-actions">
                  <a class="pill orange big pt-play" href="#">Play</a>
                  <button class="pill cream pt-again" type="button">Spin again</button>
                </div>
              </div>
              <span class="pt-stub" style="clip-path:${torn(92, 4, "tb")}">Admit two</span>
              <button class="pt-close" type="button" aria-label="Close the ticket">&times;</button>
            </div>
          </div>
        </section>

        <section class="sec qd" id="quick-draw" aria-labelledby="qd-h">
          <div class="wrap">
            <h2 class="sec-h" id="qd-h"><span class="h-label orange" style="clip-path:${torn(91, 4)}">Settle it right here</span></h2>
            <p class="sec-sub">A round of Quick Draw, no loading. Wait for DRAW, then hit your key first. Fire early and the point goes to your rival. First to three.</p>
            <div class="qd-stage">
              <button class="qd-side qd-p1" type="button" data-p="0" aria-label="Dot: fire (Space)">
                <span class="qd-fig qd-dot"><img class="qd-back" src="${ART("comic/back-dot.webp")}" alt=""><img class="qd-kid" src="${ART("cast/dot.webp")}" alt=""></span>
                <span class="qd-key"><kbd>Space</kbd></span>
              </button>
              <div class="qd-card" style="clip-path:${torn(97, 6)}">
                <p class="qd-score" aria-live="polite"><b class="qd-s0">0</b><i>–</i><b class="qd-s1">0</b></p>
                <p class="qd-call" aria-live="assertive">Both fire to start</p>
              </div>
              <button class="qd-side qd-p2" type="button" data-p="1" aria-label="Brick: fire (Enter)">
                <span class="qd-fig qd-brick"><img class="qd-back" src="${ART("comic/back-brick.webp")}" alt=""><img class="qd-kid" src="${ART("cast/brick.webp")}" alt=""></span>
                <span class="qd-key"><kbd>Enter</kbd></span>
              </button>
            </div>
          </div>
        </section>

        <section class="sec duels" id="duels">
          <div class="wrap">
            <h2 class="sec-h"><span class="h-label" style="clip-path:${torn(71, 4)}">All eight duels</span></h2>
            <div class="beat beat-vex" aria-hidden="true">
              <img class="beat-back" src="${ART("comic/back-vex.webp")}" alt="">
              <img class="beat-kid" src="${ART("cast/vex.webp")}" alt="">
              <p class="beat-line">Pick your <span class="hl">poison.</span></p>
            </div>
            <p class="sec-sub">Hover a duel to watch it play. Click to play it yourself: <span class="key-set"><b class="who p1">P1</b><kbd>W A S D</kbd><kbd>Space</kbd></span> <span class="key-set"><b class="who p2">P2</b><kbd>Arrows</kbd><kbd>Enter</kbd></span></p>
            <div class="duel-grid">
              ${GAMES.map((g, i) => `
                <a class="scrap" href="${hrefFor(g)}" style="--r:${tilt(i * 11 + 2, 2.2)}deg">
                  <span class="scrap-shot"><span class="scrap-cut" style="clip-path:${torn(i * 17 + 9, 6)}">${g.id === "cargo-clash"
                    ? `<img data-cover="cargo-clash" alt="">`
                    : `<canvas data-duel="${g.id}"></canvas>`}</span></span>
                  <span class="scrap-tape" aria-hidden="true"></span>
                  <b class="scrap-name ${i % 2 ? "orange" : ""}" style="clip-path:${torn(i * 5 + 31, 3)}">${g.title}</b>
                  <small>${VERB[g.id] ?? g.blurb}</small>
                </a>`).join("")}
            </div>
          </div>
        </section>

        <section class="sec cup-sec" id="the-cup">
          <div class="wrap">
            <h2 class="sec-h"><span class="h-label orange" style="clip-path:${torn(83, 4)}">Best of five takes the Belt</span></h2>
            <div class="beat beat-rush" aria-hidden="true">
              <img class="beat-back" src="${ART("comic/back-rush.webp")}" alt="">
              <img class="beat-kid" src="${ART("cast/rush.webp")}" alt="">
              <p class="beat-line">Best of five. No <span class="hl">take&#8209;backs.</span></p>
            </div>
            <p class="sec-sub">A Cup is five pulls of the lever. Win three duels and the Belt is yours. Lose it and the rematch is one click away.</p>
            <div class="lp-stage">
              <div class="cup-sheet" style="clip-path:${torn(97, 5)}">
                <span class="pin" aria-hidden="true"></span>
                <p class="sheet-title">Friday night Cup</p>
                <table class="score">
                  <thead><tr><th scope="col"><span class="sr-only">Round</span></th><th scope="col"><span class="rec-name p-orange">Rush</span></th><th scope="col"><span class="rec-name p-lime">Brick</span></th></tr></thead>
                  <tbody>
                    ${cup.map(([id, w], i) => {
                      const g = GAMES.find((x) => x.id === id)!;
                      const mark = (p: 0 | 1) => w === p ? `<span class="won">&#10003;<span class="sr-only"> won</span></span>` : `<span class="lost">&ndash;<span class="sr-only"> lost</span></span>`;
                      return `<tr><th scope="row"><span class="cup-n">${i + 1}</span> ${g.title}</th><td>${mark(0)}</td><td>${mark(1)}</td></tr>`;
                    }).join("")}
                  </tbody>
                  <tfoot><tr><th scope="row">Cup</th><td><b>2</b></td><td><b class="ring">3</b></td></tr></tfoot>
                </table>
              </div>
              <div class="podium-scene" id="belt" role="img" aria-label="Brick won the example Cup and holds the Belt">
                <img class="ps-confetti c1" src="${ART("props/confetti.webp")}" alt="">
                <img class="ps-confetti c2" src="${ART("props/confetti.webp")}" alt="">
                <img class="ps-loser" src="${ART("poses/rush-lose.webp")}" alt="">
                <img class="ps-podium" src="${ART("props/podium.webp")}" alt="">
                <img class="ps-winner" src="${ART("poses/brick-win.webp")}" alt="">
                <img class="ps-belt" src="${ART("props/belt.webp")}" alt="">
                <span class="ps-label" style="clip-path:${torn(99, 3)}">Brick holds the Belt</span>
              </div>
            </div>
            <div class="belt-copy">
              <h3 class="belt-h">Your rivalry, on this computer</h3>
              ${this.recordHtml()}
              <p class="belt-note">Next: the Belt and this record kept onchain on Solana, and every pick drawn with MagicBlock VRF so nobody can rig the reels.</p>
            </div>
          </div>
        </section>

        <section class="sec close">
          <img class="close-kid ck-dot" src="${ART("cast/dot.webp")}" alt="">
          <img class="close-kid ck-brick" src="${ART("cast/brick.webp")}" alt="">
          <div class="wrap">
            <p class="close-line"><span style="clip-path:${torn(113, 6)}">Settle it.</span></p>
            <div class="close-actions">
              <a class="pill big" href="#/cup">Start a Cup</a>
              <a class="pill cream" href="#duels">Pick a duel</a>
            </div>
          </div>
        </section>
      </main>

      <footer class="foot">
        <div class="wrap foot-row">
          ${wordmark("small")}
          <div class="foot-links">
            <a href="${REPO}" target="_blank" rel="noopener">Source on GitHub ${ARROW}</a>
            <span>Built for Solana Blitz v10</span>
          </div>
        </div>
      </footer>`;
  }

  private recordHtml(): string {
    const rec = readRecord();
    const holder = rec.holder === null ? null : PLAYER[rec.holder].name;
    return `
      <div class="record">
        ${[0, 1].map((p) => `
          <div class="rec-row">
            <span class="rec-name p-${p ? "lime" : "orange"}">${PLAYER[p].name}</span>
            <span class="rec-tally">${rec.cups[p] ? tally(rec.cups[p]) : ""}</span>
            <b class="rec-n">${rec.cups[p]} ${rec.cups[p] === 1 ? "Cup" : "Cups"}</b>
          </div>`).join("")}
        <p class="rec-foot">${holder ? `${holder} holds the Belt.` : "No Cups played on this computer yet. The Belt is up for grabs."}</p>
      </div>`;
  }

  show(): void {
    this.el.hidden = false;
    const box = document.createElement("div");
    box.innerHTML = this.recordHtml();
    this.el.querySelector(".record")?.replaceWith(box.firstElementChild!);
  }
  hide(): void { this.el.hidden = true; }
}
