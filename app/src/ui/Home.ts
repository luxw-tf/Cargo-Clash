// Duelyard landing, in the cut-paper house style: charcoal paper ground, kraft card, torn
// orange/lime/cream paper, the cast as stickers. A normal scrolling page.
//  hero    the whole hero is the slot machine: P1 reel, live duel reel, P2 reel (Reels.ts)
//  duels   "What's on": every duel as a TV guide with genre tabs and a live set
//  cup     best of five as a pinned score sheet, then the Belt and the rivalry record
//  close   the line and the main action
// Everything you read is live type; the drawn art is the cast, the cards and the Belt.

import { GAMES } from "../shop/games";
import type { GameBox } from "../shop/games";
import { readRecord } from "../duels/record";
import { PLAYER } from "../duels/draw";
import { ART, torn, tilt } from "./paper";
import { DUELS } from "../duels/registry";
import type { DuelDef } from "../duels/types";
import { Reels } from "./Reels";
import { DuelPreviews } from "./DuelPreview";
import { Montage, CHANNELS } from "./Montage";
import { sfx, setSound, soundOn, onSoundChange } from "./sound";
import { CAST, loadPicks, savePicks } from "../duels/cast";
import { CLUSTER, connect, disconnect, onWallet, restore, short, solanaWallets } from "../chain/wallet";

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

type Paper = "orange" | "lime" | "cream" | "night";
/** A section title built like the logo: a small ink kicker tag, then two torn paper slabs that collide at an
 *  angle, each inside a cream cut edge with a hard ink shadow, tape on the first. All live type. */
function title(o: { id?: string; kick: string; a: string; b: string; pa: Paper; pb: Paper; seed: number; big?: boolean }): string {
  const slab = (txt: string, paper: Paper, k: number, cls: string) =>
    `<span class="ttl-sh ${cls}"><span class="ttl-cut" style="clip-path:${torn(o.seed + k, 7)}"><span class="ttl-slab t-${paper}" style="clip-path:${torn(o.seed + k + 40, 5)}">${txt}</span></span></span>`;
  return `<h2 class="ttl${o.big ? " big" : ""}"${o.id ? ` id="${o.id}"` : ""}>
    <span class="ttl-kick">${o.kick}</span>
    <span class="ttl-row">${o.big ? `<span class="close-burst" aria-hidden="true"></span>` : ""}${slab(o.a, o.pa, 0, "s-a")}<span class="sr-only"> </span>${slab(o.b, o.pb, 9, "s-b")}</span>
  </h2>`;
}

/** The Duelyard logo (Clash: DUEL and YARD slabs colliding). Source: docs/logo/build_kit.py. */
export function logo(cls = ""): string {
  return `<img class="logo ${cls}" src="/brand/duelyard-logo.svg" alt="" width="739" height="330" decoding="async">`;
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

/** The guide's channel order: the five on the hero's TV keep their numbers (CH 1 to 5), the rest follow. */
// listed kind by kind, so the channel numbers run on inside each tab (Sport 01–05, Brawl 06–11, ...)
const ORDER = ["Sport", "Brawl", "Reflex", "Mash", "Brains"] as const;
const GUIDE: DuelDef[] = [...CHANNELS, ...DUELS.filter((d) => !CHANNELS.includes(d))]
  .sort((a, b) => ORDER.indexOf(a.genre as typeof ORDER[number]) - ORDER.indexOf(b.genre as typeof ORDER[number]));
/** The guide's tabs, in this order, leaving out any kind with no duels yet. Channel 1 (Puck Rush) is Sport, the first tab. */
const KINDS = ORDER.filter((g) => GUIDE.some((d) => d.genre === g));
const chNo = (i: number) => String(i + 1).padStart(2, "0");
const hrefFor = (g: GameBox) => (g.id === "cargo-clash" ? "#/cargo-clash" : `#/duel/${g.id}`);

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
    this.setupWallet();
    this.el.querySelector(".chain-wal")?.addEventListener("click", () => { scrollTo({ top: 0, behavior: "smooth" }); this.el.querySelector<HTMLButtonElement>(".wal-btn")?.click(); });
    this.setupQuickDraw();
    this.setupGuide();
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
      slip.classList.remove("jump"); // the slip drops back into the tray, ready to reopen
      setTimeout(() => { payout.hidden = true; }, 260);
      (lastFocus ?? btn).focus({ preventScroll: true });
    };
    slip.addEventListener("click", openPayout);

    // pick your character on the ticket: arrows cycle the cast, the two players never share one
    // the pick is saved and seated when a duel or Cup starts (cast.ts); the landing itself stays Rush vs Vex
    const picks = loadPicks();
    const showPick = (p: 0 | 1) => {
      const box = payout.querySelector<HTMLElement>(`.pt-p[data-p="${p}"]`)!;
      const { id, name } = CAST[picks[p]];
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
        savePicks(picks);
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
      payout.querySelector(".pt-how")!.textContent = g.blurb;
      ptPlay.href = hrefFor(g); ptPlay.textContent = `Play ${g.title}`;
      // the ticket shoots out of the tray, then jumps straight up off the machine into the big invitation:
      // nobody has to notice the slip or click it
      slip.classList.remove("jump");
      setTimeout(() => { slip.hidden = false; void slip.offsetWidth; slip.classList.add("out"); }, 150);
      setTimeout(() => slip.classList.add("jump"), 950);
      setTimeout(openPayout, 1300);
      play.href = hrefFor(g); play.textContent = `Play ${g.title}`; play.hidden = false;
      btn.disabled = false; btn.textContent = "Spin again";
      btn.classList.add("cream"); btn.classList.remove("big");
      cup.hidden = true;
    };
    btn.addEventListener("click", yank);
    sec.querySelector(".slot-window")!.addEventListener("click", yank);
  }

  /** The comic plays panel by panel (once per visit); one scroll tears the page and the machine rises in. */
  /** The hero is a TV cycling through five duels played by the computer, with the score either side of it (by each character on wide screens, under it on narrow ones).
   *  Rush and Vex stand either side of it, and walk to either side of the machine as you scroll down. */
  private setupIntro(): void {
    const intro = this.el.querySelector<HTMLElement>(".intro")!;
    const machine = this.el.querySelector<HTMLElement>(".spin")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const screen = intro.querySelector<HTMLButtonElement>(".tv-screen")!;
    const tabs = [...intro.querySelectorAll<HTMLButtonElement>(".tv-btn")];
    const games = [...intro.querySelectorAll(".tv-game")], chn = intro.querySelector(".tv-chn")!;
    const runs = [...intro.querySelectorAll<HTMLElement>(".tv-run")], tally = intro.querySelector<HTMLElement>(".tally")!;
    const s0 = tally.querySelector(".tally-s0")!, s1 = tally.querySelector(".tally-s1")!;
    const tv = new Montage(intro.querySelector<HTMLCanvasElement>(".tv-canvas")!, reduce);
    tv.onChange = ({ channel, score, scorer, cut }) => {
      const d = CHANNELS[channel], next = CHANNELS[(channel + 1) % CHANNELS.length];
      games.forEach((g) => { g.textContent = d.title; });
      chn.textContent = String(channel + 1);
      // the bottom band: a news crawl made only from what is really on screen
      const star = '<i class="tv-star"></i>';
      const crawl = [`Now playing: ${d.title}`, `Rush ${score[0]}, Vex ${score[1]}`, `First to ${d.firstTo}`, `Up next: ${next.title}`, "Click the screen to play it yourself"]
        .map((t) => `<span>${t}</span>${star}`).join("");
      runs.forEach((r) => { r.innerHTML = crawl; });
      s0.textContent = String(score[0]); s1.textContent = String(score[1]);
      tabs.forEach((t, i) => t.setAttribute("aria-selected", String(i === channel)));
      if (scorer !== undefined) { tally.dataset.scored = String(scorer); tally.classList.remove("pop"); void tally.offsetWidth; tally.classList.add("pop"); }
      if (cut && !reduce) { screen.classList.remove("cut"); void screen.offsetWidth; screen.classList.add("cut"); }
    };
    tv.onChange({ channel: 0, score: [0, 0], cut: false });
    tabs.forEach((t) => t.addEventListener("click", () => tv.tune(+t.dataset.ch!)));
    if (import.meta.env.DEV) Object.assign(window as object, { __tv: tv });
    screen.addEventListener("click", () => { location.hash = `#/duel/${tv.current.id}`; });

    // --p: 0 at the top, 1 at the machine. Rush and Vex stay planted while the machine rises into place between them;
    // past the machine they leave with the page (--lift).
    const cast = this.el.querySelector<HTMLElement>(".cast")!;
    const target = () => machine.offsetTop - 64;
    let raf = 0;
    const sync = () => {
      raf = 0;
      const t = Math.max(1, target());
      this.el.style.setProperty("--p", Math.min(1, Math.max(0, scrollY / t)).toFixed(4));
      cast.style.setProperty("--lift", `${-Math.max(0, scrollY - t)}px`);
    };

    // One wheel flick on the TV brings the machine up (and one flick up from the machine takes you back),
    // instead of scrolling through the gap. Only on wide screens, where Rush and Vex stand either side.
    let busy = false;
    const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
    const glide = (to: number) => {
      if (reduce) { scrollTo({ top: to, behavior: "instant" as ScrollBehavior }); return; }
      busy = true;
      const from = scrollY, t0 = performance.now(), dur = 750;
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / dur);
        scrollTo({ top: from + (to - from) * ease(k), behavior: "instant" as ScrollBehavior });
        if (k < 1) requestAnimationFrame(step); else setTimeout(() => { busy = false; }, 280);
      };
      requestAnimationFrame(step);
    };
    const wide = matchMedia("(min-width: 1181px)");
    addEventListener("wheel", (e) => {
      if (!wide.matches || document.documentElement.classList.contains("payout-open") || !document.body.contains(intro)) return;
      if (busy) { e.preventDefault(); return; }
      const t = target(), y = scrollY;
      if (e.deltaY > 0 && y < t - 2) { e.preventDefault(); glide(t); }
      else if (e.deltaY < 0 && y > 2 && y <= t + 2) { e.preventDefault(); glide(0); }
    }, { passive: false });
    intro.querySelector(".scroll-cue")!.addEventListener("click", () => glide(target()));
    const queue = () => { if (!raf) raf = requestAnimationFrame(sync); };
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    sync();
  }

  /** The TV guide: every duel listed by kind, and a set beside it that plays whichever listing you point at.
   *  Left alone, the set flicks through the channels by itself and the listing on air is marked. */
  private setupGuide(): void {
    const root = this.el.querySelector<HTMLElement>(".guide")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const set = new Montage(root.querySelector<HTMLCanvasElement>(".gd-canvas")!, reduce, GUIDE, 7);
    const items = [...root.querySelectorAll<HTMLAnchorElement>(".gd-item")];
    const no = root.querySelector(".gd-chn")!, now = root.querySelector(".gd-now")!;
    const name = root.querySelector(".gd-info-name")!, line = root.querySelector(".gd-info-line")!, rule = root.querySelector(".gd-info-rule")!;
    const go = root.querySelector<HTMLAnchorElement>(".gd-go")!, screen = root.querySelector<HTMLAnchorElement>(".gd-screen")!;
    const setEl = root.querySelector<HTMLElement>(".gd-set")!;
    set.onChange = ({ channel, cut }) => {
      const d = GUIDE[channel];
      no.textContent = chNo(channel); now.textContent = d.title;
      name.textContent = d.title; line.textContent = d.line; rule.textContent = `First to ${d.firstTo}`;
      go.href = screen.href = `#/duel/${d.id}`; go.textContent = `Play ${d.title}`;
      items.forEach((a) => a.classList.toggle("on", +a.dataset.ch! === channel));
      if (cut && !reduce) { setEl.classList.remove("cut"); void setEl.offsetWidth; setEl.classList.add("cut"); }
    };
    // tabs: one kind of duel at a time; the set only flicks through the open tab's channels
    const tabs = [...root.querySelectorAll<HTMLButtonElement>(".gd-tab")];
    const panels = [...root.querySelectorAll<HTMLElement>(".gd-panel")];
    let kind: string = GUIDE[0].genre;
    const inKind = () => GUIDE.map((d, i) => [d, i] as const).filter(([d]) => d.genre === kind).map(([, i]) => i);
    set.nextOf = (i) => { const ks = inKind(); return ks[(ks.indexOf(i) + 1) % ks.length]; };
    const show = (t: HTMLButtonElement, focus = false) => {
      kind = t.dataset.g!;
      tabs.forEach((x) => { const on = x === t; x.setAttribute("aria-selected", String(on)); x.tabIndex = on ? 0 : -1; });
      panels.forEach((p) => { p.hidden = p.id !== `gd-panel-${kind}`; });
      if (focus) t.focus();
      if (GUIDE[set.channel].genre !== kind) set.tune(inKind()[0]);
    };
    tabs.forEach((t, k) => {
      t.addEventListener("click", () => show(t));
      t.addEventListener("keydown", (e) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (e.key === "Home") { e.preventDefault(); show(tabs[0], true); }
        else if (e.key === "End") { e.preventDefault(); show(tabs[tabs.length - 1], true); }
        else if (step) { e.preventDefault(); show(tabs[(k + step + tabs.length) % tabs.length], true); }
      });
    });
    set.onChange({ channel: 0, score: [0, 0], cut: false });
    items.forEach((a) => {
      const ch = +a.dataset.ch!;
      const on = () => { set.pinned = true; if (set.channel !== ch) set.tune(ch); };
      const off = () => { set.pinned = false; };
      a.addEventListener("pointerenter", on); a.addEventListener("pointerleave", off);
      a.addEventListener("focus", on); a.addEventListener("blur", off);
    });
    setEl.addEventListener("pointerenter", () => { set.pinned = true; });
    setEl.addEventListener("pointerleave", () => { set.pinned = false; });
  }

  /** The nav's wallet button: connect a Solana wallet (devnet). Connected, it shows the short address and
   *  opens a small paper card to copy it or disconnect. Nothing here signs anything yet. */
  private setupWallet(): void {
    const btn = this.el.querySelector<HTMLButtonElement>(".wal-btn")!;
    const card = this.el.querySelector<HTMLElement>(".wal-card")!;
    const lbl = btn.querySelector(".wal-label")!;
    const open = (on: boolean) => { card.hidden = !on; btn.setAttribute("aria-expanded", String(on)); };
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    let current: string | null = null;
    onWallet((a, w) => {
      current = a?.address ?? null;
      btn.classList.toggle("on", !!a);
      lbl.textContent = a ? short(a.address) : "Connect wallet";
      if (a && w) card.innerHTML = `
        <p class="wal-k">Your wallet · ${esc(w.name)}</p>
        <p class="wal-addr">${short(a.address)}</p>
        <p class="wal-note">Connected on Solana ${CLUSTER}.</p>
        <div class="wal-acts"><button class="wal-act" type="button" data-a="copy">Copy address</button><button class="wal-act" type="button" data-a="off">Disconnect</button></div>`;
    });
    const pick = () => {
      const ws = solanaWallets();
      card.innerHTML = ws.length
        ? `<p class="wal-k">Connect a Solana wallet</p><div class="wal-list">${ws.map((w, i) => `<button class="wal-w" type="button" data-i="${i}"><img src="${esc(w.icon)}" alt="">${esc(w.name)}</button>`).join("")}</div><p class="wal-note">Duelyard runs on Solana ${CLUSTER}.</p>`
        : `<p class="wal-k">No Solana wallet in this browser</p><p class="wal-note">Install one such as <a href="https://phantom.com" target="_blank" rel="noopener">Phantom</a> or <a href="https://solflare.com" target="_blank" rel="noopener">Solflare</a>, then come back.</p>`;
      card.querySelectorAll<HTMLButtonElement>(".wal-w").forEach((b) => b.addEventListener("click", () => {
        b.disabled = true;
        connect(ws[+b.dataset.i!]).then(() => open(false)).catch(() => { b.disabled = false; });
      }));
      open(true);
    };
    btn.addEventListener("click", () => {
      if (!card.hidden) { open(false); return; }
      if (current) open(true); else pick();
    });
    card.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-a]")?.dataset.a;
      if (a === "copy" && current) { navigator.clipboard?.writeText(current).catch(() => {}); (e.target as HTMLElement).textContent = "Copied"; }
      if (a === "off") { disconnect(); open(false); }
    });
    document.addEventListener("click", (e) => { if (!card.hidden && !(e.target as Element).closest(".wal")) open(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !card.hidden) { open(false); btn.focus(); } });
    restore();
  }

  /** The nav's sound switch: on by default, and turning it off is remembered on this computer. */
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
    const NAME = ["Rush", "Vex"];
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
        <a class="nav-home" href="#top" aria-label="Duelyard, back to the top">${logo("in-nav")}</a>
        <nav class="nav-links" aria-label="Sections">
          <a href="#duels">The duels</a>
          <a href="#the-cup">The Cup</a>
          <a href="#belt">The Belt</a>
        </nav>
        <button class="snd" type="button" aria-pressed="false">Sound: <b>off</b></button>
        <div class="wal">
          <button class="wal-btn" type="button" aria-expanded="false" aria-controls="wal-card"><span class="wal-net">Devnet</span><span class="wal-label">Connect wallet</span></button>
          <div class="wal-card" id="wal-card" hidden></div>
        </div>
        <a class="pill small nav-cta" href="#/cup">Start a Cup</a>
      </header>

      <main id="main">
        <section class="intro" id="top" aria-labelledby="tv-h">
          <h1 class="sr-only" id="tv-h">Duelyard: a two-player duel arcade</h1>
          <div class="tv-head">
            <p class="tv-tagline">An arcade of quick 1v1 duels. Win three, take the Belt.</p>
            <p class="tv-chain"><span class="tv-chain-tag">Built for Solana</span><a href="#onchain">How the Belt goes onchain with MagicBlock</a></p>
          </div>
          <div class="tv">
            <div class="tv-cab">
              <i class="tv-window" aria-hidden="true"></i>
              <div class="tv-band tv-top" aria-hidden="true"><span class="tv-ch">CH <b class="tv-chn">1</b></span><span class="tv-game">Puck Rush</span><span class="tv-onair">Live</span></div>
              <div class="tv-band tv-bot" aria-hidden="true"><div class="tv-tick"><span class="tv-run"></span><span class="tv-run"></span></div></div>
              <button class="tv-screen" type="button" aria-describedby="tv-now">
                <canvas class="tv-canvas" aria-hidden="true"></canvas>
                <i class="tv-glass" aria-hidden="true"></i>
                <span class="sr-only" id="tv-now">Now on: <span class="tv-game">Puck Rush</span></span>
                <span class="tv-play">Play this duel</span>
              </button>
              <img class="tv-art" src="${ART("comic/tv.webp")}" alt="">
              <div class="tv-buttons" role="tablist" aria-label="Channels">${CHANNELS.map((d, i) => `<button class="tv-btn" type="button" role="tab" data-ch="${i}" aria-selected="${i === 0}" aria-label="Channel ${i + 1}: ${d.title}" style="top:${[14.39, 21.16, 27.94, 35.56, 42.12][i]}%"><span aria-hidden="true">${i + 1}</span><em class="tv-btn-name" aria-hidden="true">${d.title}</em></button>`).join("")}</div>
            </div>
          </div>
          <div class="tally" aria-live="polite" aria-label="Score">
            <span class="tally-p p1"><img class="tally-face" src="${ART("cast/rush.webp")}" alt=""><span class="tally-name">Rush</span><b class="tally-n tally-s0">0</b></span>
            <i class="tally-dash" aria-hidden="true">–</i>
            <span class="tally-p p2"><b class="tally-n tally-s1">0</b><span class="tally-name">Vex</span><img class="tally-face" src="${ART("cast/vex.webp")}" alt=""></span>
          </div>
          <button class="scroll-cue" type="button" aria-label="Scroll down to the machine"><i aria-hidden="true"></i></button>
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
            <div class="bulbs" aria-hidden="true">${([[23.68,24.8,"l"],[27.11,16.59,"c"],[32.28,12.38,"l"],[37.99,9.25,"c"],[43.88,8.12,"l"],[50.03,7.53,"c"],[56.12,8.12,"l"],[62.01,9.34,"c"],[67.72,12.38,"l"],[72.76,16.78,"c"],[75.91,24.8,"l"]] as [number, number, string][]).map(([x, y, c], i) => `<i class="bulb ${c}" style="left:${x}%;top:${y}%;--i:${i}"></i>`).join("")}</div>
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
              <a class="pill big sp-play" href="#" hidden>Play</a>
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
                      <img class="pt-face" src="${ART("cast/vex.webp")}" alt="">
                      <button class="pt-arrow" type="button" data-step="1" aria-label="Next character for player 2">&rsaquo;</button>
                    </span>
                    <b class="who p2">P2</b><span class="pt-name" aria-live="polite">Vex</span><small>Arrows + Enter</small>
                  </span>
                </div>
                <div class="pt-actions">
                  <a class="pill big pt-play" href="#">Play</a>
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
            ${title({ id: "qd-h", kick: "Live on this page · no loading", a: "Settle it", b: "right here", pa: "orange", pb: "cream", seed: 91 })}
            <p class="sec-sub">A round of Quick Draw, no loading. Wait for DRAW, then hit your key first. Fire early and the point goes to your rival. First to three.</p>
            <div class="qd-stage">
              <button class="qd-side qd-p1" type="button" data-p="0" aria-label="Rush: fire (Space)">
                <span class="qd-fig qd-rush"><img class="qd-back" src="${ART("comic/back-rush-draw.webp")}" alt=""><img class="qd-kid" src="${ART("poses/rush-draw.webp")}" alt=""></span>
                <span class="qd-key"><kbd>Space</kbd></span>
              </button>
              <div class="qd-card" style="clip-path:${torn(97, 6)}">
                <p class="qd-score" aria-live="polite"><b class="qd-s0">0</b><i>–</i><b class="qd-s1">0</b></p>
                <p class="qd-call" aria-live="assertive">Both fire to start</p>
                <p class="qd-keys"><span>Rush</span> <kbd>Space</kbd> <span class="qd-or">or tap him</span> &nbsp; <span>Vex</span> <kbd>Enter</kbd> <span class="qd-or">or tap him</span></p>
              </div>
              <button class="qd-side qd-p2" type="button" data-p="1" aria-label="Vex: fire (Enter)">
                <span class="qd-fig qd-vex"><img class="qd-back" src="${ART("comic/back-vex-draw.webp")}" alt=""><img class="qd-kid" src="${ART("poses/vex-draw.webp")}" alt=""></span>
                <span class="qd-key"><kbd>Enter</kbd></span>
              </button>
            </div>
          </div>
        </section>

        <section class="sec guide-sec" id="duels" aria-labelledby="guide-h">
          <div class="wrap">
            ${title({ id: "guide-h", kick: `Tonight · ${GAMES.length} channels`, a: "What's", b: "on", pa: "lime", pb: "orange", seed: 71 })}
            <p class="sec-sub">${GAMES.length} quick duels for two players on one keyboard; every 2D duel can also be practised against the computer. <span class="on-hover">Point at a listing to tune the set, click to play it.</span><span class="on-touch">Tap a listing to play it. Duels need a keyboard, so they play best on a laptop.</span> <span class="key-set"><b class="who p1">P1</b><kbd>W A S D</kbd><kbd>Space</kbd></span> <span class="key-set"><b class="who p2">P2</b><kbd>Arrows</kbd><kbd>Enter</kbd></span></p>
            <div class="guide">
              <div class="gd-paper-w"><div class="gd-paper" style="clip-path:${torn(61, 7, "tb")}">
                <header class="gd-mast">
                  <span class="gd-kick">The Duelyard</span>
                  <b class="gd-title">TV Guide</b>
                  <span class="gd-issue"><span>Every night</span><span>${GAMES.length} channels</span><span>Rush vs Vex</span></span>
                </header>
                <a class="gd-feature" href="#/cargo-clash">
                  <span class="gd-feature-shot"><img data-cover="cargo-clash" alt=""></span>
                  <span class="gd-feature-body">
                    <span class="gd-feature-kick">Feature presentation <i>3D</i></span>
                    <b class="gd-feature-name">Cargo Clash</b>
                    <span class="gd-feature-line">${GAMES[0].blurb}</span>
                    <span class="gd-rule">${GAMES[0].rule}</span>
                  </span>
                </a>
                <div class="gd-tabs" role="tablist" aria-label="Kinds of duel">
                  ${KINDS.map((g, k) => `<button class="gd-tab" type="button" role="tab" id="gd-tab-${g}" aria-controls="gd-panel-${g}" aria-selected="${k === 0}" tabindex="${k === 0 ? 0 : -1}" data-g="${g}">${g}<i>${GUIDE.filter((d) => d.genre === g).length}</i></button>`).join("")}
                </div>
                ${KINDS.map((g, k) => `
                <section class="gd-panel" role="tabpanel" id="gd-panel-${g}" aria-labelledby="gd-tab-${g}"${k === 0 ? "" : " hidden"}>
                  <ol class="gd-list">
                    ${GUIDE.map((d, i) => [d, i] as const).filter(([d]) => d.genre === g).map(([d, i]) => `
                    <li><a class="gd-item" href="#/duel/${d.id}" data-ch="${i}">
                      <span class="gd-no">${chNo(i)}</span><span class="gd-name">${d.title}</span><i class="gd-dots" aria-hidden="true"></i><span class="gd-rule">First to ${d.firstTo}</span>
                      <span class="gd-line">${d.line}</span>
                    </a></li>`).join("")}
                  </ol>
                </section>`).join("")}
                <p class="gd-cup">Can't pick? <a href="#/cup">Start a Cup</a> and the machine deals five duels at random. Win three to take the Belt.</p>
              </div></div>
              <aside class="gd-side" aria-label="Now on the set">
                <div class="gd-set">
                  <span class="gd-tape" aria-hidden="true"></span>
                  <div class="gd-band" aria-hidden="true"><span class="gd-ch">CH <b class="gd-chn">01</b></span><span class="gd-now">Puck Rush</span><span class="gd-live">Live</span></div>
                  <a class="gd-screen" href="#/duel/${GUIDE[0].id}" aria-label="Play the duel on the set"><canvas class="gd-canvas" aria-hidden="true"></canvas><span class="gd-play">Play</span></a>
                </div>
                <div class="gd-info-w"><div class="gd-info" style="clip-path:${torn(73, 4)}">
                  <span class="gd-info-rule">First to 5</span>
                  <b class="gd-info-name">Puck Rush</b>
                  <p class="gd-info-line">${GUIDE[0].line}</p>
                  <a class="pill big gd-go" href="#/duel/${GUIDE[0].id}">Play Puck Rush</a>
                </div></div>
              </aside>
            </div>
          </div>
        </section>

        <section class="sec cup-sec" id="the-cup">
          <div class="wrap">
            ${title({ kick: "The Cup", a: "Best of five", b: "takes the Belt", pa: "orange", pb: "cream", seed: 83 })}
            <p class="sec-sub">A Cup is five pulls of the lever. Win three duels and the Belt is yours. Lose it and the rematch is one click away.</p>
            <div class="lp-stage">
              <div class="cup-sheet" style="clip-path:${torn(97, 5)}">
                <span class="pin" aria-hidden="true"></span>
                <p class="sheet-title">Example: a Friday night Cup</p>
                <table class="score">
                  <thead><tr><th scope="col"><span class="sr-only">Round</span></th><th scope="col"><span class="rec-name p-orange">Rush</span></th><th scope="col"><span class="rec-name p-lime">Vex</span></th></tr></thead>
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
              <div class="podium-scene" id="belt" role="img" aria-label="Vex won the example Cup and holds the Belt">
                <img class="ps-confetti c1" src="${ART("props/confetti.webp")}" alt="">
                
                <img class="ps-loser" src="${ART("poses/rush-lose.webp")}" alt="">
                <img class="ps-podium" src="${ART("props/podium.webp")}" alt="">
                <img class="ps-winner" src="${ART("poses/vex-win.webp")}" alt="">
                <img class="ps-belt" src="${ART("props/belt.webp")}" alt="">
                <span class="ps-label" style="clip-path:${torn(99, 3)}">Vex holds the Belt</span>
              </div>
            </div>
            <div class="belt-row">
              <div class="belt-copy">
                <h3 class="belt-h">Your rivalry, on this computer</h3>
                ${this.recordHtml()}
              </div>
              <div class="chain" id="onchain" style="clip-path:${torn(87, 5)}">
                <h3 class="chain-h">How the Belt goes onchain</h3>
                <ol class="chain-steps">
                  <li><b>MagicBlock VRF</b> picks each duel, so nobody can rig the reels.</li>
                  <li><b>An Ephemeral Rollup</b> runs the match in real time, every move checked by our program.</li>
                  <li><b>Solana</b> keeps the result: the Belt and your record, under your wallet.</li>
                </ol>
                <p class="chain-now"><span><i class="dot live"></i>Wallet connect: live on devnet</span><span><i class="dot"></i>Next: onchain rooms, starting with Cargo Clash</span></p>
                <button class="pill small chain-wal" type="button">Connect wallet</button>
              </div>
            </div>
          </div>
        </section>

        <section class="sec close">
          <span class="close-kid ck-rush" aria-hidden="true"><img class="ck-back" src="${ART("comic/back-rush-call.webp")}" alt=""><img class="ck-body" src="${ART("poses/rush-call.webp")}" alt=""></span>
          <span class="close-kid ck-vex" aria-hidden="true"><img class="ck-back" src="${ART("comic/back-vex-call.webp")}" alt=""><img class="ck-body" src="${ART("poses/vex-call.webp")}" alt=""></span>
          <div class="wrap">
            <div class="close-stage">
              <p class="close-bubble cb-rush" aria-hidden="true"><span style="clip-path:${torn(121, 3)}">Best of five. Right now.</span></p>
              ${title({ kick: "Rush vs Vex · tonight", a: "Settle", b: "it.", pa: "lime", pb: "orange", seed: 113, big: true })}
              <p class="close-bubble cb-vex" aria-hidden="true"><span style="clip-path:${torn(127, 3)}">Your pick. I'll wait.</span></p>
            </div>
            <div class="close-actions">
              <a class="pill big" href="#/cup">Start a Cup</a>
              <a class="pill cream" href="#duels">Pick a duel</a>
            </div>
          </div>
        </section>
      </main>

      <footer class="foot">
        <div class="wrap foot-row">
          ${logo("in-foot")}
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
