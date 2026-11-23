// Shared contract for every Duelyard duel. A duel draws into a fixed 1280x720 logical canvas;
// the runner scales it to fit, handles countdowns, scoring to `firstTo`, and the final winner.

export const W = 1280;
export const H = 720;

export interface PadState {
  up: boolean; down: boolean; left: boolean; right: boolean;
  action: boolean;      // held
  actionHit: boolean;   // pressed this frame (edge)
  anyHit: boolean;      // any key pressed this frame (for reaction games)
}

export interface DuelApi {
  /** Award a point to player 0 or 1. The runner pauses, shows it, then calls resetRound(). */
  point(player: 0 | 1, reason?: string): void;
  /** Short line for the event strip (e.g. "Rush dashes!"). */
  say(text: string): void;
  /** Seconds since the duel started. */
  time(): number;
}

export interface DuelInstance {
  /** Called at the start of every round (after each point). */
  resetRound(): void;
  update(dt: number, pads: [PadState, PadState]): void;
  draw(ctx: CanvasRenderingContext2D): void;
  /** Optional computer player: the keys it would press this frame for player p (attract mode). */
  cpu?(p: 0 | 1, dt: number): PadState;
}

/** One row on the how-to-play card: some keys and what they do. */
export interface KeyHint { keys: string[]; does: string; }

/** Shelf in the TV guide. */
export type Genre = "Arena" | "Sport" | "Reflex" | "Brains" | "Mash";

export interface DuelDef {
  id: string;
  title: string;
  /** Which part of the TV guide it is listed under. */
  genre: Genre;
  /** One short line for the guide and the slot machine ticket. */
  line: string;
  firstTo: number;
  /** The goal in one short plain sentence, shown on the how-to-play card. */
  goal: string;
  /** What each player's keys do in this duel: [Rush (W A S D + Space), Vex (arrows + Enter)]. */
  keys: [KeyHint[], KeyHint[]];
  create(api: DuelApi): DuelInstance;
}
