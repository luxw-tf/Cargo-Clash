// The Cup's pick: the landing's cut-paper slot machine, sized for one round.
//  left reel   Rush, with his wins so far
//  middle reel the duel: a paper face per duel; played duels are stamped and never land
//  right reel  Vex, with his wins so far
// The machine art has punched-out windows; the reels sit behind it, every word is live type.
// (wheelSvg, the old paper wheel, is kept for anything that still wants a decorative wheel.)

import { DUELS } from "../duels/registry";
import { ART, torn } from "./paper";

export const DUEL_PROP: Record<string, string> = {
  "cargo-clash": "kart", "puck-rush": "puck", "ring-out": "ring", "tail-spin": "bolt",
  "rally-paddle": "paddle", "three-up": "x", "tug-line": "rope", "quick-draw": "stopwatch",
};

/** About how many faces fly past on a pull, whatever the number of duels. */
const SPIN_FACES = 34;
/** Copies of the duel list on the strip: enough for one spin plus the copy it lands in. */
const copies = (n: number) => Math.max(2, Math.ceil(SPIN_FACES / n) + 1);

export interface SlotSide { who: string; name: string; line: string; /** mirror the sticker so it faces the middle */ flip?: boolean }

/** The machine markup. Reels and lever positions match the landing's art (slot/machine.webp). */
export function slotHtml(o: { plaque: string; left: SlotSide; right: SlotSide; played: string[]; start: string }): string {
  const side = (s: SlotSide, cls: string, pos: string) => `
    <div class="cx-reel ${cls}" style="${pos}"><div class="cx-strip"><div class="cx-rf">
      <img class="cx-rf-kid" src="${ART(`cast/${s.who}.webp`)}" alt="" draggable="false"${s.flip ? ' style="scale:-1 1"' : ""}>
      <b class="cx-rf-name">${s.name}</b><small>${s.line}</small></div></div></div>`;
  // Every face is a little listing card, like the TV guide: genre kicker, the prop (or the duel's line
  // in type when it has no prop picture), and the title.
  const face = (id: string, k: number) => {
    const d = DUELS.find((x) => x.id === id)!;
    const used = o.played.includes(id);
    const prop = DUEL_PROP[id];
    return `<div class="cx-rf cx-rf-duel${prop ? "" : " bare"}${used ? " used" : ""}">
      <span class="cx-rf-genre">${d.genre}</span>
      ${prop
        ? `<img class="cx-rf-prop" src="${ART(`props/${prop}.webp`)}" alt="" draggable="false">`
        : ""}
      <b class="cx-rf-title">${d.title}</b>
      ${prop ? "" : `<span class="cx-rf-line">${d.line}</span>`}
      ${used ? `<i class="cx-rf-stamp" style="clip-path:${torn(k + 40, 2)}">played</i>` : ""}</div>`;
  };
  const ids = DUELS.map((d) => d.id);
  // the strip starts on `start` so the first frame shows a real face
  const order = [...ids.slice(ids.indexOf(o.start)), ...ids.slice(0, ids.indexOf(o.start))];
  const strip = Array.from({ length: copies(order.length) }, (_, c) => order.map((id, i) => face(id, c * 31 + i)).join("")).join("");
  return `
    <div class="cx-slot">
      ${side(o.left, "cx-reel-p1", "left:25.5%;top:38.94%;width:12.8%;height:29.02%")}
      <div class="cx-reel cx-reel-duel" style="left:39.35%;top:38.85%;width:21.2%;height:29.12%"><div class="cx-strip" data-order="${order.join(",")}">${strip}</div></div>
      ${side(o.right, "cx-reel-p2", "left:61.55%;top:38.85%;width:13%;height:29.12%")}
      <img class="cx-slot-body" src="${ART("slot/machine.webp")}" alt="" draggable="false">
      <p class="cx-plaque">${o.plaque}</p>
      <button class="cx-lever" type="button" data-a="pull" aria-label="Pull the lever to pick the duel"><img src="${ART("slot/lever.webp")}" alt="" draggable="false"></button>
    </div>`;
}

/** Spins the middle reel of a rendered machine and lands it on `id`. Resolves when it has landed. */
export function spinTo(slot: HTMLElement, id: string): Promise<void> {
  const reel = slot.querySelector<HTMLElement>(".cx-reel-duel")!;
  const strip = reel.querySelector<HTMLElement>(".cx-strip")!;
  const order = strip.dataset.order!.split(",");
  // Real box heights, borders included and unrounded: faces are 15cqw tall with a 3px rule, and any
  // rounding here adds up face after face down a long strip.
  const n = order.length, h = reel.getBoundingClientRect().height, fh = strip.firstElementChild!.getBoundingClientRect().height;
  const y = (k: number) => h / 2 - fh / 2 - k * fh;
  const target = order.indexOf(id);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lever = slot.querySelector<HTMLElement>(".cx-lever")!;
  lever.classList.remove("yank"); void lever.offsetWidth; lever.classList.add("yank");
  slot.classList.add("spinning");
  strip.classList.add("moving");
  // Start on the last copy of the face that is showing (the same face as index 0, so there is no jump),
  // and run down the strip to the target in the first copy: the same number of faces for 8 duels or 22.
  const last = (copies(n) - 1) * n;
  const from = y(last), to = y(target);
  const anim = strip.animate(
    [{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }],
    { duration: reduce ? 300 : 2300, easing: "cubic-bezier(.18,.72,.26,1.06)", fill: "forwards" },
  );
  setTimeout(() => strip.classList.remove("moving"), reduce ? 0 : 1600);
  return anim.finished.then(() => {
    strip.style.transform = `translateY(${to}px)`;
    anim.cancel();
    slot.classList.remove("spinning");
    slot.querySelectorAll(".cx-reel").forEach((r) => { r.classList.remove("landed"); void (r as HTMLElement).offsetWidth; r.classList.add("landed"); });
    strip.children[target]?.classList.add("hit");
  });
}

/** Puts the middle reel on its first face (call after the machine is in the document and sized). */
export function settle(slot: HTMLElement): void {
  const reel = slot.querySelector<HTMLElement>(".cx-reel-duel");
  const strip = reel?.querySelector<HTMLElement>(".cx-strip");
  const face = strip?.firstElementChild as HTMLElement | null;
  if (!reel || !strip || !face) return;
  strip.style.transform = `translateY(${reel.getBoundingClientRect().height / 2 - face.getBoundingClientRect().height / 2}px)`;
}

const FILLS = ["orange", "cream", "lime", "kraft"];
let wheelCount = 0;

export function wheelSvg(opts: { labels?: boolean; played?: string[]; cls?: string } = {}): string {
  const n = DUELS.length, r = 200;
  const played = opts.played ?? [];
  const uid = `w${++wheelCount}`; // pattern ids must be unique per wheel in the document
  const defs = FILLS.map((f) =>
    `<pattern id="${uid}-${f}" patternUnits="userSpaceOnUse" width="400" height="400" x="-200" y="-200"><image href="${ART(`tex/${f}.jpg`)}" width="400" height="400" preserveAspectRatio="xMidYMid slice"/></pattern>`).join("");
  const slices = DUELS.map((d, i) => {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2;
    const mid = (a0 + a1) / 2, deg = (mid * 180) / Math.PI + 90;
    const used = played.includes(d.id);
    const fill = FILLS[i % FILLS.length];
    const ix = Math.cos(mid) * r * 0.6, iy = Math.sin(mid) * r * 0.6;
    const lx = Math.cos(mid) * r * 0.86, ly = Math.sin(mid) * r * 0.86;
    const label = opts.labels
      ? `<text x="${lx}" y="${ly}" class="wheel-label" text-anchor="middle" dominant-baseline="middle" transform="rotate(${deg} ${lx} ${ly})">${d.title.toUpperCase()}</text>`
      : "";
    return `<g class="wheel-slice${used ? " used" : ""}">
      <path d="M0 0 L${Math.cos(a0) * r} ${Math.sin(a0) * r} A${r} ${r} 0 0 1 ${Math.cos(a1) * r} ${Math.sin(a1) * r} Z" fill="url(#${uid}-${fill})" stroke="#08091a" stroke-width="3"/>
      ${DUEL_PROP[d.id] ? `<image href="${ART(`props/${DUEL_PROP[d.id]}.webp`)}" x="${ix - 30}" y="${iy - 30}" width="60" height="60" transform="rotate(${deg} ${ix} ${iy})"/>` : ""}
      ${label}</g>`;
  }).join("");
  return `<svg viewBox="-222 -232 444 454" class="wheel ${opts.cls ?? ""}" aria-hidden="true">
    <defs>${defs}</defs>
    <circle r="212" fill="#08091a"/><circle r="207" fill="none" stroke="#fff6ea" stroke-width="4" stroke-dasharray="2 9"/>
    <g class="wheel-spin">${slices}<circle r="30" fill="url(#${uid}-kraft)" stroke="#08091a" stroke-width="4"/><circle r="9" fill="#08091a"/></g>
    <path d="M0 -196 L-17 -228 L17 -228 Z" fill="#ff5a1f" stroke="#08091a" stroke-width="4" stroke-linejoin="round"/></svg>`;
}
