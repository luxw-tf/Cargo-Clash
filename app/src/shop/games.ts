// Everything on the Duelyard bill: Cargo Clash (3D, its own screen) and every 2D duel in the registry.
// Adding a duel to the registry puts it in the TV guide, on the slot machine's reel and in the Cup.

import { DUELS } from "../duels/registry";
import type { Genre } from "../duels/types";

export interface GameBox {
  id: string;
  title: string;
  genre: Genre | "Feature";
  /** One short line for the guide and the ticket. */
  blurb: string;
  /** "First to 5", or how a round is won. */
  rule: string;
}

export const GAMES: GameBox[] = [
  {
    id: "cargo-clash",
    title: "Cargo Clash",
    genre: "Feature",
    blurb: "Steal the crate, ram the carrier, bank it before the clock runs out.",
    rule: "75 seconds",
  },
  ...DUELS.map((d) => ({ id: d.id, title: d.title, genre: d.genre, blurb: d.line, rule: `First to ${d.firstTo}` })),
];
