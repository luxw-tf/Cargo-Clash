// Who plays Vex (player 2): a friend on the same keyboard, or the computer.
// Picked on any how-to card, remembered on this computer, used by single duels and the Cup alike.

const KEY = "duelyard.vs";

export type Opponent = "friend" | "cpu";

export function opponent(): Opponent {
  try { return localStorage.getItem(KEY) === "cpu" ? "cpu" : "friend"; } catch { return "friend"; }
}

export function setOpponent(o: Opponent): void {
  try { localStorage.setItem(KEY, o); } catch { /* private mode: the pick lasts this visit */ }
}
