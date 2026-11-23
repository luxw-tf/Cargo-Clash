// The rivalry record between the two players on this computer: Cups won and who holds the Belt.
// Kept in localStorage for local play. Online, the same record lives onchain (in progress).

export interface Record {
  cups: [number, number];
  holder: 0 | 1 | null;
  /** Cups in a row won by the holder. */
  streak: number;
  /** Final score of the last Cup, winner first. */
  last: [number, number] | null;
}

const KEY = "duelyard.record.v1";

export function readRecord(): Record {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (r && Array.isArray(r.cups)) {
      const holder = r.holder === 0 || r.holder === 1 ? r.holder : null;
      return {
        cups: [r.cups[0] | 0, r.cups[1] | 0],
        holder,
        streak: holder === null ? 0 : Math.max(1, r.streak | 0),
        last: Array.isArray(r.last) ? [r.last[0] | 0, r.last[1] | 0] : null,
      };
    }
  } catch { /* storage blocked or corrupt: start fresh */ }
  return { cups: [0, 0], holder: null, streak: 0, last: null };
}

/** Saves a finished Cup and returns the record before and after it. */
export function addCup(winner: 0 | 1, score?: [number, number]): Record & { before: Record } {
  const before = readRecord();
  const r: Record = { cups: [...before.cups] as [number, number], holder: winner, streak: 1, last: score ?? null };
  r.cups[winner] += 1;
  r.streak = before.holder === winner ? before.streak + 1 : 1;
  try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* ignore */ }
  return { ...r, before };
}
