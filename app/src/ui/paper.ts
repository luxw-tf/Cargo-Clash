// Cut-paper helpers: torn edges as clip-paths, seeded so every piece keeps its own shape.

/** Small deterministic random so a torn edge looks the same on every load. */
export function seeded(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/**
 * clip-path polygon for a torn-paper rectangle. Edge wobble is in px, so a big sheet and a
 * small note tear the same way. `sides` picks which edges are torn (t r b l); others stay cut.
 */
export function torn(seed: number, jag = 5, sides = "trbl"): string {
  const r = seeded(seed);
  const pts: string[] = [];
  const j = (on: boolean) => (on ? (r() * jag).toFixed(1) : "0");
  const nx = 28, ny = 10;
  for (let i = 0; i <= nx; i++) pts.push(`${((i / nx) * 100).toFixed(2)}% ${j(sides.includes("t"))}px`);
  for (let i = 1; i <= ny; i++) pts.push(`calc(100% - ${j(sides.includes("r"))}px) ${((i / ny) * 100).toFixed(2)}%`);
  for (let i = nx - 1; i >= 0; i--) pts.push(`${((i / nx) * 100).toFixed(2)}% calc(100% - ${j(sides.includes("b"))}px)`);
  for (let i = ny - 1; i >= 1; i--) pts.push(`${j(sides.includes("l"))}px ${((i / ny) * 100).toFixed(2)}%`);
  return `polygon(${pts.join(",")})`;
}

/** A tilt in degrees between -max and max, seeded. */
export function tilt(seed: number, max = 3): number {
  return +((seeded(seed + 101)() * 2 - 1) * max).toFixed(2);
}

export const ART = (p: string) => `${import.meta.env.BASE_URL}art/${p}`;
