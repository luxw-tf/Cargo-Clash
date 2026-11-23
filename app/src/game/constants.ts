// Shared game numbers. The onchain program (programs/cargo_clash/src/constants.rs)
// must use the same values. Change both together.

export const ARENA_W = 1280;
export const ARENA_H = 720;

export const KART_RADIUS = 18;
export const MAX_SPEED = 300; // world units per second
export const CARRIER_SPEED_FACTOR = 0.75; // carrier top speed is 25% lower

export const PICKUP_RADIUS = 34; // kart centre to crate centre
export const RAM_RADIUS = 40; // kart centre to kart centre
export const RAM_MIN_STEP = 2; // mover must actually move toward the carrier

export const PICKUP_COOLDOWN_MS = 1000; // former carrier cannot re-pick for this long
export const RESPAWN_DELAY_MS = 1200; // after a bank, before the next crate roll
export const ROUND_SECONDS = 75;

export const CRATE_SPAWN = { x: ARENA_W / 2, y: ARENA_H / 2 };
export const SPAWNS = [
  { x: 140, y: ARENA_H / 2, angle: 0 },
  { x: ARENA_W - 140, y: ARENA_H / 2, angle: Math.PI },
];

// Bank gate: a rectangle at the bottom centre of the arena.
export const BANK = { x: ARENA_W / 2 - 90, y: ARENA_H - 70, w: 180, h: 70 };

// Container stacks give cover for steals. Client-side collision only (the program clamps to the arena),
// so the yard can be rearranged without touching the onchain rules. After every bank the yard shifts
// to another layout. Every layout keeps the centre drop, both spawns and the dock lane clear.
export interface Rect { x: number; y: number; w: number; h: number }
export const LAYOUTS: { name: string; stacks: Rect[] }[] = [
  { name: "Four Stacks", stacks: [
    { x: 360, y: 180, w: 70, h: 70 }, { x: ARENA_W - 430, y: 180, w: 70, h: 70 },
    { x: 360, y: ARENA_H - 250, w: 70, h: 70 }, { x: ARENA_W - 430, y: ARENA_H - 250, w: 70, h: 70 },
  ] },
  { name: "The Corridor", stacks: [
    { x: 290, y: 200, w: 240, h: 60 }, { x: 750, y: 200, w: 240, h: 60 },
    { x: 290, y: 460, w: 240, h: 60 }, { x: 750, y: 460, w: 240, h: 60 },
  ] },
  { name: "The Chicane", stacks: [
    { x: 430, y: 70, w: 60, h: 230 }, { x: 790, y: 70, w: 60, h: 170 },
    { x: 430, y: 480, w: 60, h: 150 }, { x: 790, y: 420, w: 60, h: 210 },
  ] },
  { name: "The Diamond", stacks: [
    { x: 610, y: 160, w: 60, h: 60 }, { x: 400, y: 325, w: 70, h: 70 }, { x: 810, y: 325, w: 70, h: 70 },
    { x: 460, y: 530, w: 60, h: 60 }, { x: 760, y: 530, w: 60, h: 60 },
  ] },
  { name: "Scatter", stacks: [
    { x: 250, y: 110, w: 60, h: 60 }, { x: 970, y: 110, w: 60, h: 60 }, { x: 560, y: 190, w: 60, h: 60 },
    { x: 660, y: 470, w: 60, h: 60 }, { x: 250, y: 550, w: 60, h: 60 }, { x: 970, y: 550, w: 60, h: 60 },
  ] },
];
/** The stacks standing right now. Mutated in place by setLayout. */
export const PILLARS: Rect[] = LAYOUTS[0].stacks.map((r) => ({ ...r }));
export let layoutIndex = 0;
export function setLayout(i: number): void {
  layoutIndex = (i + LAYOUTS.length) % LAYOUTS.length;
  PILLARS.length = 0;
  for (const r of LAYOUTS[layoutIndex].stacks) PILLARS.push({ ...r });
}
/** A different layout from the current one, picked at random. */
export function nextLayout(): number {
  const n = 1 + Math.floor(Math.random() * (LAYOUTS.length - 1));
  return (layoutIndex + n) % LAYOUTS.length;
}

export type Rarity = 0 | 1 | 2 | 3;
export const RARITIES: { name: string; points: number; color: number; css: string; weight: number }[] = [
  { name: "Common", points: 1, color: 0xb8c0cc, css: "#b8c0cc", weight: 60 },
  { name: "Rare", points: 2, color: 0x4da3ff, css: "#4da3ff", weight: 25 },
  { name: "Epic", points: 3, color: 0xb36bff, css: "#b36bff", weight: 12 },
  { name: "Legendary", points: 5, color: 0xffb020, css: "#ffb020", weight: 3 },
];

/** Map a 0..99 roll to a rarity. Same table as the program's VRF callback. */
export function rarityFromRoll(roll: number): Rarity {
  let acc = 0;
  for (let i = 0; i < RARITIES.length; i++) {
    acc += RARITIES[i].weight;
    if (roll < acc) return i as Rarity;
  }
  return 0;
}

export const PLAYER_COLORS = [0xff5a1f, 0xc6ff2e];
export const PLAYER_CSS = ["#ff5a1f", "#c6ff2e"];
export const PLAYER_NAMES = ["Rush", "Brick"];
