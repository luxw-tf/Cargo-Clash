// The four fighters and who is playing whom. The landing always shows Rush vs Vex (the brand pair); the pick
// on the slot machine's ticket is applied when a duel or a Cup starts, and cleared again back on the landing.
// Seat colours never change: player 1 is orange, player 2 is lime, whoever they picked.

import { PLAYER, setFace } from "./draw";

export interface Fighter {
  id: "rush" | "dot" | "brick" | "vex";
  name: string;
  /** Head crop of cast/<id>.webp in source pixels, for tokens and faces. */
  face: { sx: number; sy: number; s: number };
}

/** Ticket order. */
export const CAST: Fighter[] = [
  { id: "rush", name: "Rush", face: { sx: 96, sy: 14, s: 236 } },
  { id: "dot", name: "Dot", face: { sx: 122, sy: 36, s: 228 } },
  { id: "brick", name: "Brick", face: { sx: 88, sy: 34, s: 236 } },
  { id: "vex", name: "Vex", face: { sx: 104, sy: 40, s: 240 } },
];

export const DEFAULT_PICKS: [number, number] = [0, 3];
const KEY = "duelyard.cast.v2";

export function loadPicks(): [number, number] {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (Array.isArray(p) && p.length === 2 && p.every((n) => Number.isInteger(n) && n >= 0 && n < CAST.length) && p[0] !== p[1]) return p as [number, number];
  } catch { /* first visit or private mode */ }
  return [...DEFAULT_PICKS];
}

export function savePicks(p: [number, number]): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

let current: [number, number] = [...DEFAULT_PICKS];

/** Puts these two fighters in the seats: names, faces, stickers and poses follow. */
export function applyCast(p: [number, number]): void {
  current = [...p];
  for (const i of [0, 1] as const) {
    const f = CAST[p[i]];
    (PLAYER[i] as { name: string }).name = f.name;
    setFace(i, { src: `cast/${f.id}.webp`, ...f.face });
  }
}

/** The fighter in seat i right now. */
export const fighter = (i: 0 | 1): Fighter => CAST[current[i]];

applyCast(DEFAULT_PICKS);
