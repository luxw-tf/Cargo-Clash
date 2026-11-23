import { DuelDef, PadState } from "../types";
import { C, Fill, PLAYER, boil, caps, clamp, paint, paperRect, rivals, table, tape, token, typeFont } from "../draw";
import { sfx } from "../../ui/sound";
import { board, clock, edges, floor, pad, shake, shards } from "./kit";

// Memory race: watch a run of arrows, then both type it back at once. One wrong key and you're out.
type Dir = "up" | "down" | "left" | "right";
const DIRS: Dir[] = ["up", "right", "down", "left"];
const ANG: Record<Dir, number> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
const STEP = 0.45, LIT = 0.36, TICK = 26, SIDE = [190, 1090] as const;
/** A quick 0.15 s scale pop, u seconds after the moment. */
const pop = (u: number) => (u >= 0 && u < 0.15 ? 1 + 0.15 * Math.sin((u / 0.15) * Math.PI) : 1);
const ARROW = [[-50, -16], [8, -16], [8, -42], [54, 0], [8, 42], [8, 16], [-50, 16]];

/** A cut-paper arrow: hard shadow, cream rim, paper fill, ink edge. */
function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, d: Dir, fill: Fill): void {
  const path = (dy: number) => {
    ctx.save(); ctx.translate(x, y + dy); ctx.rotate(ANG[d]); ctx.scale(s, s);
    ctx.beginPath(); ARROW.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath();
    ctx.restore();
  };
  ctx.save(); ctx.lineJoin = "round";
  path(7 * s); ctx.fillStyle = C.shadow; ctx.fill();
  path(0); ctx.strokeStyle = C.cream; ctx.lineWidth = 9 * s; ctx.stroke();
  paint(ctx, fill, x - 50 * s, y - 50 * s); ctx.fill();
  ctx.strokeStyle = C.ink; ctx.lineWidth = 3 * s; ctx.stroke();
  ctx.restore();
}

export const copycat: DuelDef = {
  id: "copycat",
  title: "Copycat",
  genre: "Brains",
  line: "Watch the arrows, then type them back first.",
  firstTo: 3,
  goal: "Memorise the arrows, then be first to type them all back without a slip. A slip freezes you where you are; at time, whoever got further scores.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "copy the arrows" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "copy the arrows" }],
  ],
  create(api) {
    const e = edges();
    let round = 0, seq: Dir[] = [], phase: "show" | "input" | "out" | "done" = "show", t = 0, deal = 0, limit = 4, shown = -1, cpuOn = false;
    const prog = [0, 0], out = [false, false], hitAt = [-9, -9], slipAt = [-9, -9];
    let now = 0, winner = -1, winAt = -9;
    // sounds stay off while the computer plays both sides (the landing's live previews)
    const play = (f: () => void) => { if (!cpuOn) f(); };
    const redeal = () => {
      const n = Math.min(3 + round, 9);
      seq = Array.from({ length: n }, () => DIRS[Math.floor(Math.random() * 4)]);
      phase = "show"; t = -0.5; prog[0] = prog[1] = 0; out[0] = out[1] = false; deal++;
      limit = 2 + n * 0.7; shown = -1; winner = -1;
    };
    const win = (i: 0 | 1, why: string) => { phase = "done"; winner = i; winAt = clock(); play(() => sfx.score()); api.point(i, why); };
    // computer player: a beat to recall, then keys at a human pace, with the odd slip
    const bot = [{ id: -1, wait: 0 }, { id: -1, wait: 0 }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      if (i === 0) cpuOn = true; // the computer on both sides = a silent preview; vs a person it keeps its sounds
      const b = bot[i], o = pad();
      if (phase !== "input" || out[i]) return o;
      if (b.id !== deal) { b.id = deal; b.wait = 0.45 + Math.random() * 0.6; }
      if ((b.wait -= dt) > 0) return o;
      b.wait = 0.2 + Math.random() * 0.3;
      const want = seq[prog[i]], wrong = DIRS.filter((d) => d !== want);
      o[Math.random() < 0.07 ? wrong[Math.floor(Math.random() * 3)] : want] = true;
      return o;
    };
    return {
      cpu,
      resetRound() { round++; redeal(); },
      update(dt, pads) {
        e.step(pads);
        t += dt; now += dt;
        if (phase === "show") {
          const k = Math.floor(t / STEP);
          if (t >= 0 && k < seq.length && k !== shown) { shown = k; play(() => sfx.bounce()); }
          if (t >= seq.length * STEP + 0.15) { phase = "input"; t = 0; play(() => sfx.whoosh()); }
        } else if (phase === "out" && t >= 1.3) redeal();
        if (phase !== "input") return;
        for (const i of [0, 1] as const) {
          if (out[i]) continue;
          const d = DIRS.find((k) => e.hit(i, k));
          if (!d) continue;
          if (d !== seq[prog[i]]) { out[i] = true; slipAt[i] = clock(); play(() => sfx.crash()); continue; }
          hitAt[i] = now; play(() => sfx.tick());
          if (++prog[i] === seq.length) { win(i, `${PLAYER[i].name} copied all ${seq.length}`); return; }
        }
        if ((out[0] && out[1]) || t >= limit) {
          // time, or both slipped: whoever got further takes it (keys typed before a slip still count,
          // so a player who never pressed anything can't win); level means a new run
          const [a, b] = prog, why = out[0] && out[1] ? "Both slipped" : "Time!";
          if (a !== b) { const i = (a > b ? 0 : 1) as 0 | 1; win(i, `${why} ${PLAYER[i].name} got further`); }
          else { phase = "out"; t = 0; api.say(`${why} Level, new run`); }
        }
      },
      draw(ctx) {
        table(ctx, 31);
        rivals(ctx);
        board(ctx, 330, 128, 620, 492, 32);
        floor(ctx, 348, 146, 584, 456, "kraft", 33);
        // the set piece: one big cream card the arrows are shown on
        ctx.save(); boil(ctx, 34, 640, 350, 0.7);
        paperRect(ctx, 460, 205, 360, 290, "cream", 34, true, { rim: 6, ink: 4, lift: 12, grain: 0.3 });
        tape(ctx, 480, 212, 110, -0.5, "a"); tape(ctx, 800, 212, 110, 0.5, "b");
        ctx.restore();
        const k = Math.floor(t / STEP);
        if (phase === "show") {
          if (t >= 0 && k < seq.length && t % STEP < LIT) {
            ctx.save(); boil(ctx, 35 + k, 640, 350, 1.4); arrow(ctx, 640, 350, 1.8 * pop(t % STEP), seq[k], k % 2 ? "night" : "kraft"); ctx.restore();
          }
          // pips under the card: how far through the run we are
          seq.forEach((_, j) => token(ctx, 640 + (j - (seq.length - 1) / 2) * 30, 556, 9, j <= k && t >= 0 ? "cream" : C.night3, undefined, 36 + j));
        } else if (phase === "input") {
          caps(ctx, "Go", 640, 336, 130, C.ink);
          ctx.save(); ctx.font = typeFont(22); ctx.fillStyle = C.ink; ctx.textAlign = "center";
          ctx.fillText(`${seq.length} arrows`, 640, 440); ctx.restore();
          // the clock: a cream strip under the card with an ink fuse burning down, orange near the end
          const w = 300, fr = clamp(1 - t / limit, 0, 1);
          ctx.save(); boil(ctx, 37, 640, 556, fr < 0.3 ? 2.5 : 0.8);
          paperRect(ctx, 640 - w / 2, 544, w, 24, "cream", 38, true, { rim: 3, ink: 2.5, lift: 5, jag: 2 });
          ctx.fillStyle = fr < 0.3 ? C.orange : C.ink; ctx.fillRect(646 - w / 2, 550, (w - 12) * fr, 12);
          ctx.restore();
        } else {
          // round over: the run that was asked for, laid out on the card
          const w = Math.min(64, 320 / seq.length);
          seq.forEach((d, j) => arrow(ctx, 640 + (j - (seq.length - 1) / 2) * w, 350, w / 120, d, "kraft"));
        }
        // each player's progress: a strip of paper ticks at their sticker's feet, inked out on a slip
        for (const i of [0, 1] as const) {
          const cx = SIDE[i], w = seq.length * TICK + 18, x0 = cx - w / 2;
          const [sx, sy] = shake(slipAt[i], 7, 0.3);
          ctx.save(); ctx.translate(sx, sy); boil(ctx, 40 + i, cx, 672);
          paperRect(ctx, x0, 650, w, 46, "cream", 41 + i, true, { rim: 4, ink: 3, lift: 6, jag: 2 });
          seq.forEach((_, j) => {
            const x = x0 + 9 + j * TICK + TICK / 2, s = j === prog[i] - 1 ? pop(now - hitAt[i]) : 1;
            paperRect(ctx, x - 9 * s, 673 - 14 * s, 18 * s, 28 * s, j < prog[i] ? PLAYER[i].paper : C.night3, 42 + j + i * 10, false, { ink: 2, jag: 1.5 });
          });
          if (out[i]) {
            ctx.lineCap = "round";
            for (const [w2, c] of [[16, C.cream], [8, C.ink]] as const) {
              ctx.strokeStyle = c; ctx.lineWidth = w2; ctx.beginPath();
              ctx.moveTo(x0 - 4, 640); ctx.lineTo(x0 + w + 4, 706); ctx.moveTo(x0 - 4, 706); ctx.lineTo(x0 + w + 4, 640); ctx.stroke();
            }
          }
          ctx.restore();
          if (out[i]) shards(ctx, x0 + 9 + prog[i] * TICK + TICK / 2, 673, slipAt[i], 44 + i + deal, 7, 70);
          if (winner === i) shards(ctx, cx, 640, winAt, 46 + deal, 12, 130);
        }
      },
    };
  },
};
