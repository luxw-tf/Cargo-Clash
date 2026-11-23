// Match rules as pure functions. In local practice this file is the authority.
// Online, the onchain program is the authority and runs the same checks; the client
// only predicts with this code and then shows what the rollup accepted.

import {
  BANK, CARRIER_SPEED_FACTOR, CRATE_SPAWN, MAX_SPEED, PICKUP_COOLDOWN_MS, PICKUP_RADIUS,
  RAM_MIN_STEP, RAM_RADIUS, RARITIES, RESPAWN_DELAY_MS, ROUND_SECONDS, SPAWNS, Rarity,
} from "./constants";

export type CrateState =
  | { kind: "rolling"; readyAt: number } // waiting for the (VRF) roll
  | { kind: "loose"; x: number; y: number; rarity: Rarity }
  | { kind: "carried"; by: number; rarity: Rarity };

export interface Seat {
  x: number;
  y: number;
  score: number;
  haul: [number, number, number, number]; // count per rarity
  cooldownUntil: number; // ms timestamp; cannot pick up before this
}

export interface MatchState {
  seats: [Seat, Seat];
  crate: CrateState;
  startedAt: number;
  deadline: number;
  ended: boolean;
}

export type MatchEvent =
  | { type: "pickup"; seat: number; rarity: Rarity }
  | { type: "steal"; by: number; from: number; rarity: Rarity }
  | { type: "bank"; seat: number; rarity: Rarity; points: number }
  | { type: "spawn"; rarity: Rarity }
  | { type: "end"; winner: number | null };

export function newMatch(now: number): MatchState {
  const seat = (i: number): Seat => ({
    x: SPAWNS[i].x, y: SPAWNS[i].y, score: 0, haul: [0, 0, 0, 0], cooldownUntil: 0,
  });
  return {
    seats: [seat(0), seat(1)],
    crate: { kind: "rolling", readyAt: now + 600 },
    startedAt: now,
    deadline: now + ROUND_SECONDS * 1000,
    ended: false,
  };
}

export function topSpeed(state: MatchState, seat: number): number {
  const carrying = state.crate.kind === "carried" && state.crate.by === seat;
  return carrying ? MAX_SPEED * CARRIER_SPEED_FACTOR : MAX_SPEED;
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

export function inBank(x: number, y: number): boolean {
  return x >= BANK.x && x <= BANK.x + BANK.w && y >= BANK.y && y <= BANK.y + BANK.h;
}

/**
 * Apply one accepted move for `seat` and resolve pickup / ram / bank, in that order.
 * Mirrors the program's `step` instruction. Returns the events it caused.
 */
export function applyStep(state: MatchState, seat: number, nx: number, ny: number, now: number): MatchEvent[] {
  const events: MatchEvent[] = [];
  if (state.ended) return events;
  const me = state.seats[seat];
  const other = 1 - seat;
  const px = me.x, py = me.y;
  me.x = nx; me.y = ny;
  if (now >= state.deadline) return events; // nothing scores at or after the deadline

  const crate = state.crate;

  // Pickup
  if (crate.kind === "loose" && now >= me.cooldownUntil && dist(nx, ny, crate.x, crate.y) <= PICKUP_RADIUS) {
    state.crate = { kind: "carried", by: seat, rarity: crate.rarity };
    events.push({ type: "pickup", seat, rarity: crate.rarity });
  }
  // Ram: the other seat carries, we are close, and we moved toward them
  else if (crate.kind === "carried" && crate.by === other) {
    const o = state.seats[other];
    const d = dist(nx, ny, o.x, o.y);
    const towardX = o.x - px, towardY = o.y - py;
    const moveX = nx - px, moveY = ny - py;
    const moved = Math.hypot(moveX, moveY);
    const toward = moveX * towardX + moveY * towardY > 0;
    if (d <= RAM_RADIUS && moved >= RAM_MIN_STEP && toward) {
      state.crate = { kind: "loose", x: (nx + o.x) / 2, y: (ny + o.y) / 2, rarity: crate.rarity };
      o.cooldownUntil = now + PICKUP_COOLDOWN_MS;
      events.push({ type: "steal", by: seat, from: other, rarity: crate.rarity });
    }
  }

  // Bank (re-read: a pickup this step can bank immediately if already in the gate)
  const c2 = state.crate;
  if (c2.kind === "carried" && c2.by === seat && inBank(nx, ny)) {
    const pts = RARITIES[c2.rarity].points;
    me.score += pts;
    me.haul[c2.rarity] += 1;
    state.crate = { kind: "rolling", readyAt: now + RESPAWN_DELAY_MS };
    events.push({ type: "bank", seat, rarity: c2.rarity, points: pts });
  }
  return events;
}

/** Local stand-in for the VRF callback: spawns the crate with a rolled rarity. */
export function fulfilCrate(state: MatchState, rarity: Rarity): MatchEvent[] {
  if (state.ended || state.crate.kind !== "rolling") return [];
  state.crate = { kind: "loose", x: CRATE_SPAWN.x, y: CRATE_SPAWN.y, rarity };
  return [{ type: "spawn", rarity }];
}

export function finish(state: MatchState, now: number): MatchEvent[] {
  if (state.ended || now < state.deadline) return [];
  state.ended = true;
  const [a, b] = state.seats;
  const winner = a.score === b.score ? null : a.score > b.score ? 0 : 1;
  return [{ type: "end", winner }];
}
