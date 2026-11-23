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

// Pillars give cover for steals. Client-side collision only (the program clamps to the arena).
export const PILLARS = [
  { x: 360, y: 180, w: 70, h: 70 },
  { x: ARENA_W - 430, y: 180, w: 70, h: 70 },
  { x: 360, y: ARENA_H - 250, w: 70, h: 70 },
  { x: ARENA_W - 430, y: ARENA_H - 250, w: 70, h: 70 },
];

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
