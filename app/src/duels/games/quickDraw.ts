import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, caps, faceOf, label as tag, paperRect, sticker, table, tape } from "../draw";
import { clock, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

/** Sound only from the duel being played, not from the landing's live previews. */
const live = () => typeof document !== "undefined" && !!document.querySelector?.(".duel:not([hidden])");
// Look-alike words the card flashes to bait a twitchy draw. Only DRAW! on an orange board counts.
const FAKES = ["Drop!", "Draft!", "Dry…", "Drum!", "Drawl"];

// Reaction duel. Wait for DRAW, then hit your key first. Jump early and you lose the round.
export const quickDraw: DuelDef = {
  id: "quick-draw",
  title: "Quick Draw",
  genre: "Reflex",
  line: "Wait for the signal. Too early and you lose the point.",
  firstTo: 5,
  goal: "Wait for DRAW! on the orange board, then hit your key first; fakes don't count, and too early loses the point.",
  keys: [[{ keys: ["Space"], does: "draw (only after DRAW!)" }], [{ keys: ["Enter"], does: "draw (only after DRAW!)" }]],
  create(api) {
    // wait -> fire (DRAW!) -> settle (someone drew; the other gets a moment so both times can be shown) -> done
    let t = 0, fireAt = 0, state: "wait" | "fire" | "settle" | "done" = "wait", who: 0 | 1 | -1 = -1, foul: 0 | 1 | -1 = -1;
    let fakes: { at: number; word: string }[] = [], settleAt = 0, endAt = -9, bangAt = -9, wonAt = -9, rounds = 0;
    const ms: (number | null)[] = [null, null];
    const best: (number | null)[] = [null, null];
    // computer player: draw after a human reaction time; now and then jump the gun, more often on a fake
    const react = [0, 0], fired = [false, false];
    let seenRound = -1;
    const baitSeen = [-1, -1];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      if (seenRound !== fireAt) { seenRound = fireAt; baitSeen[0] = baitSeen[1] = -1; for (const k of [0, 1]) react[k] = 0.17 + Math.random() * 0.25; fired[0] = fired[1] = false; }
      if (fired[i] || state === "done") return pad();
      if ((state === "fire" || state === "settle") && t - fireAt >= react[i]) { fired[i] = true; return pad({ actionHit: true }); }
      if (state === "wait") {
        const f = fakes.findIndex((b) => t > b.at + 0.12 && t < b.at + 0.14 + dt);
        if (f >= 0 && baitSeen[i] !== f) { baitSeen[i] = f; if (Math.random() < 0.08) { fired[i] = true; return pad({ actionHit: true }); } }
        if (Math.random() < 0.012 * dt) { fired[i] = true; return pad({ actionHit: true }); }
      }
      return pad();
    };
    const finish = () => {
      state = "done"; endAt = clock(); rounds++;
      const w = who as 0 | 1, o = (1 - w) as 0 | 1, mine = ms[w]!, theirs = ms[o];
      if (best[w] === null || mine < best[w]!) best[w] = mine;
      if (theirs !== null && (best[o] === null || theirs < best[o]!)) best[o] = theirs;
      api.point(w, theirs !== null ? `${PLAYER[w].name} drew in ${mine} ms, ${theirs - mine} ms faster` : `${PLAYER[w].name} drew in ${mine} ms`);
    };
    return {
      cpu,
      resetRound() {
        t = 0; state = "wait"; who = -1; foul = -1; ms[0] = ms[1] = null; endAt = bangAt = wonAt = -9;
        fireAt = 1.4 + Math.random() * 3.2;
        // zero to two bait flashes, never in the last 0.4 s before the real signal
        fakes = [];
        const n = Math.random() < 0.5 ? 0 : Math.random() < 0.7 ? 1 : 2;
        for (let k = 0; k < n && fireAt > 1.6; k++) fakes.push({ at: 0.7 + Math.random() * (fireAt - 1.2), word: FAKES[(Math.random() * FAKES.length) | 0] });
        fakes.sort((a, b) => a.at - b.at);
      },
      update(dt, pads) {
        if (state === "done") return;
        t += dt;
        if (state === "wait" && t >= fireAt) { state = "fire"; bangAt = clock(); if (live()) sfx.bang(); }
        for (const i of [0, 1] as const) {
          if (!pads[i].actionHit || ms[i] !== null) continue;
          const other = (1 - i) as 0 | 1;
          if (state === "wait") {
            state = "done"; who = other; foul = i; endAt = wonAt = clock();
            if (live()) sfx.crash();
            api.point(other, `${PLAYER[i].name} jumped early`);
            return;
          }
          ms[i] = Math.round((t - fireAt) * 1000);
          if (state === "fire") { state = "settle"; who = i; settleAt = t; wonAt = clock(); if (live()) sfx.hit(1); }
        }
        // both have drawn, or the slower one had their 0.3 s: call it
        if (state === "settle" && (ms[0] !== null && ms[1] !== null || t - settleAt > 0.3)) finish();
      },
      draw(ctx) {
        const firing = state !== "wait" && foul === -1;
        const [sx, sy] = shake(foul !== -1 ? endAt : bangAt, foul !== -1 ? 7 : 9, 0.25);
        ctx.save(); ctx.translate(sx, sy);
        table(ctx, 14);
        if (firing) {
          ctx.save(); boil(ctx, 2, 640, 360, 0.5);
          paperRect(ctx, 36, 40, 1208, 640, "orange", 43, true, { rim: 6, ink: 4, lift: 10, jag: 7 });
          ctx.restore();
        }
        // the gunslingers: full cast stickers, swapping to win / lose poses once someone has drawn
        const decided = who !== -1;
        for (const i of [0, 1] as const) {
          const face = faceOf(i), name = face.src.slice(5, -5); // "cast/vex.webp" -> "vex"
          const src = decided ? `poses/${name}-${who === i ? "win" : "lose"}.webp` : face.src;
          const x = i === 0 ? 220 : 1060;
          ctx.save(); boil(ctx, 60 + i, x, 600);
          sticker(ctx, src, x, 690, 410, i ? 0.03 : -0.03);
          ctx.restore();
        }
        const bait = state === "wait" ? fakes.find((b) => t > b.at && t < b.at + 0.3) : undefined;
        // blank until the round starts (the runner's countdown shows on top); the winner by the face on screen
        const winner = decided ? faceOf(who as 0 | 1).src.slice(5, -5) : "";
        const text = state === "wait" ? (t === 0 ? "" : bait ? bait.word : "Steady") : state === "fire" ? "Draw!" : winner ? winner[0].toUpperCase() + winner.slice(1) : "";
        const k = decided ? popScale(wonAt, 0.18) : state === "fire" ? popScale(bangAt, 0.3) : 1;
        ctx.save(); boil(ctx, 41, 640, 320, firing ? 2 : bait ? 3 : 0.8);
        ctx.translate(640, 310); ctx.scale(k, k); ctx.translate(-640, -310);
        paperRect(ctx, 400, 200, 480, 220, decided ? PLAYER[who as 0 | 1].paper : "cream", 41, true, { rim: 7, ink: 4, lift: 12, jag: 6 });
        tape(ctx, 430, 210, 120, -0.55, "a");
        tape(ctx, 850, 210, 120, 0.55, "b");
        caps(ctx, text, 640, 314, text.length > 6 ? 104 : 124, C.ink);
        ctx.restore();
        // result: both reaction times side by side, or who jumped the gun
        if (foul !== -1) {
          tag(ctx, "Too early!", foul === 0 ? 300 : 980, 170, 34, "cream", C.ink, { rot: foul ? 0.05 : -0.05, seed: 7 });
        } else if (decided && ms[who as 0 | 1] !== null) {
          const w = who as 0 | 1, o = (1 - w) as 0 | 1;
          tag(ctx, `${ms[w]} ms`, 640, 486, 40, "cream", C.ink, { rot: -0.03, seed: 4 });
          if (state === "done") {
            const slow = ms[o] !== null ? `${PLAYER[o].name} ${ms[o]} ms` : `${PLAYER[o].name}: no shot`;
            tag(ctx, slow, 640, 548, 22, "night", C.dim, { rot: 0.02, seed: 5, font: "type" });
            const b = best[w];
            if (rounds > 1 && b !== null && b === ms[w] && (best[o] === null || b <= best[o]!)) tag(ctx, "Fastest yet", 812, 470, 20, PLAYER[w].paper, C.ink, { rot: 0.12, seed: 6 });
          }
        }
        if (decided && foul === -1) shards(ctx, who === 0 ? 320 : 960, 430, wonAt, 30 + who, 10, 110);
        ctx.restore();
      },
    };
  },
};
