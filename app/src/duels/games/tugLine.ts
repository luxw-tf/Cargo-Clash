import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, caps, faceOf, frameStrips, label, paperRect, playerToken, ropeStroke, sticker, table, tape, token } from "../draw";
import { clock, pad, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

// Rhythm tug of war. Pull on the beat to gain ground; a dead-on pull gains more; off-beat pulls slip, and so does a
// second pull on the same beat, so mashing loses. The longer the round runs, the harder every pull heaves.
const BEAT = 0.5, WINDOW = 0.13, PERFECT = 0.05, GAIN = 0.075, SLIP = 0.04;
/** Pull strength grows after HEAVE_AT seconds so a round between two steady players still ends. */
const HEAVE_AT = 4, HEAVE = 0.2;
/** Sound only from the duel being played, not from the landing's live previews. */
const live = () => typeof document !== "undefined" && !!document.querySelector?.(".duel:not([hidden])");
type Grade = "Perfect" | "Good" | "Slip";

export const tugLine: DuelDef = {
  id: "tug-line",
  title: "Tug Line",
  genre: "Mash",
  line: "Pull on the beat. Off-beat pulls slip.",
  firstTo: 3,
  goal: "Pull once per beat, as the ring closes, to drag the flag over your line; dead-on pulls count extra, mashing slips.",
  keys: [[{ keys: ["Space"], does: "pull, on the beat" }], [{ keys: ["Enter"], does: "pull, on the beat" }]],
  create(api) {
    let m = 0, t = 0, shown = 0, vel = 0, over = false, endAt = -9, heaveSaid = false, lastTick = 0;
    const flash = [0, 0], used = [0, 0], grade: Grade[] = ["Good", "Good"], gradeAt = [-9, -9];
    const heave = () => 1 + Math.max(0, t - HEAVE_AT) * HEAVE;
    // computer player: one pull per beat at its own accuracy (set per round), skipping the odd beat
    const plan = [{ beat: 1, at: 0 }, { beat: 1, at: 0 }], aim = [0.06, 0.06];
    const schedule = (i: 0 | 1, beat: number) => {
      const g = (Math.random() + Math.random() + Math.random() - 1.5) * 1.4; // roughly a bell curve, about ±1
      plan[i] = { beat, at: beat * BEAT + g * aim[i] + (Math.random() < 0.12 ? 9 : 0) }; // +9 s = skip this beat
    };
    const cpu = (i: 0 | 1): PadState => {
      if (over) return pad();
      const p = plan[i];
      if (t > (p.beat + 0.5) * BEAT) schedule(i, Math.round(t / BEAT) + 1); // skipped or missed: next beat
      if (t >= plan[i].at) { schedule(i, plan[i].beat + 1); return pad({ actionHit: true }); }
      return pad({ actionHit: Math.random() < 0.003 });
    };
    return {
      cpu,
      resetRound() {
        m = 0; t = 0; shown = 0; vel = 0; over = false; endAt = -9; heaveSaid = false; lastTick = 0;
        flash[0] = flash[1] = 0; used[0] = used[1] = 0; gradeAt[0] = gradeAt[1] = -9;
        for (const i of [0, 1] as const) { aim[i] = 0.03 + Math.random() * 0.06; schedule(i, 1); }
      },
      update(dt, pads) {
        // the rope springs after the true position, so every pull lands as a jerk
        vel += ((m - shown) * 260 - vel * 18) * dt; shown += vel * dt;
        if (over) return;
        t += dt;
        const beat = Math.round(t / BEAT), off = Math.abs(t - beat * BEAT); // nearest beat and how far from it
        if (Math.floor(t / BEAT) > lastTick) { lastTick = Math.floor(t / BEAT); if (live()) sfx.tick(); }
        if (!heaveSaid && t > HEAVE_AT) { heaveSaid = true; api.say("Heave! Every pull counts more"); }
        for (const i of [0, 1] as const) {
          flash[i] = Math.max(0, flash[i] - dt * 3);
          if (!pads[i].actionHit) continue;
          const dirn = i === 0 ? -1 : 1;
          let g: Grade;
          if (off <= WINDOW && used[i] !== beat) { used[i] = beat; g = off <= PERFECT ? "Perfect" : "Good"; }
          else g = "Slip"; // off the beat, or a second pull on the same beat
          if (g === "Slip") m -= dirn * SLIP;
          else { m += dirn * GAIN * heave() * (g === "Perfect" ? 1.6 : 1); flash[i] = 1; }
          grade[i] = g; gradeAt[i] = clock();
          if (live()) { if (g === "Perfect") sfx.pickup(); else if (g === "Good") sfx.hit(0.4); }
        }
        if (Math.abs(m) >= 1) {
          const w = (m < 0 ? 0 : 1) as 0 | 1;
          over = true; endAt = clock();
          if (live()) sfx.hit(1);
          api.point(w, `${PLAYER[w].name} drags it over`);
        }
      },
      draw(ctx) {
        const [sx, sy] = shake(endAt, 8, 0.3);
        ctx.save(); ctx.translate(sx, sy);
        table(ctx, 12);
        const u = (t % BEAT) / BEAT, beatK = 1 - u;
        // beat lamp: a paper sun that pops on every beat, with a ring closing on it as the next beat comes
        ctx.save(); boil(ctx, 3, 640, 200);
        ctx.globalAlpha = 0.35 + beatK * 0.65;
        token(ctx, 640, 200, 30 + beatK * 18, beatK > 0.7 ? "#fff6ea" : "kraft", undefined, 4); // neutral: the beat belongs to both
        ctx.restore();
        if (!over) {
          ctx.save(); ctx.lineWidth = 4;
          ctx.strokeStyle = "rgba(243,230,207,0.3)"; ctx.setLineDash([6, 8]);
          ctx.beginPath(); ctx.arc(640, 200, 52, 0, Math.PI * 2); ctx.stroke(); // the target: pull as the ring reaches it
          ctx.setLineDash([]); ctx.strokeStyle = C.cream; ctx.globalAlpha = Math.min(1, u * 1.4);
          ctx.beginPath(); ctx.arc(640, 200, 52 + (1 - u) * 76, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
          const hv = heave();
          if (hv > 1.05) caps(ctx, `Heave ×${hv.toFixed(1)}`, 640, 286, 24, C.cream);
        }
        // the rivals dig in either side, behind the strip
        sticker(ctx, faceOf(0).src, 300, 352, 250, -0.06);
        sticker(ctx, faceOf(1).src, 980, 352, 250, 0.06);
        ctx.save(); boil(ctx, 31, 640, 430, 0.6);
        paperRect(ctx, 120, 330, 1040, 200, "night", 31, true, { rim: 0, ink: 3, lift: 12 });
        paperRect(ctx, 140, 348, 1000, 164, "kraft", 35, false, { ink: 3, jag: 2, grain: 0.25 });
        frameStrips(ctx, 120, 330, 1040, 200, 31);
        // win lines: strips of each player's paper
        paperRect(ctx, 326, 338, 14, 184, PLAYER[0].paper, 32, true, { rim: 3, ink: 2.5, lift: 4, jag: 2 });
        paperRect(ctx, 940, 338, 14, 184, PLAYER[1].paper, 33, true, { rim: 3, ink: 2.5, lift: 4, jag: 2 });
        tape(ctx, 150, 336, 100, -0.4, "a");
        tape(ctx, 1130, 524, 100, -0.4, "b");
        ctx.restore();
        const shift = Math.max(-1.08, Math.min(1.08, shown)) * 306;
        ctx.beginPath(); ctx.moveTo(170 + shift, 430); ctx.lineTo(1110 + shift, 430); ropeStroke(ctx, 14);
        // flag tied to the middle of the rope (it moves with every pull, so no stop-motion wobble on it)
        ctx.save();
        ctx.fillStyle = C.ink; ctx.fillRect(636 + shift, 352, 8, 84);
        ctx.beginPath(); ctx.moveTo(644 + shift, 354); ctx.lineTo(700 + shift, 372); ctx.lineTo(644 + shift, 392); ctx.closePath();
        ctx.lineJoin = "round"; ctx.strokeStyle = C.cream; ctx.lineWidth = 6; ctx.stroke();
        ctx.fillStyle = m < 0 ? C.orange : m > 0 ? C.lime : C.cream; ctx.fill();
        ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.restore();
        const now = clock();
        for (const i of [0, 1] as const) {
          const x = (i === 0 ? 170 : 1110) + shift;
          playerToken(ctx, i, x, 430, 44 + flash[i] * 8);
          // how the last pull landed: Perfect / Good / Slip
          const a = now - gradeAt[i];
          if (a < 0.45) {
            const g = grade[i], k = a < 0.1 ? 0.7 + a * 3 : 1;
            ctx.save(); ctx.globalAlpha = Math.min(1, (0.45 - a) * 5); ctx.translate(x, 352 - a * 40); ctx.scale(k, k);
            label(ctx, g, 0, 0, g === "Perfect" ? 28 : 24, g === "Perfect" ? PLAYER[i].paper : g === "Good" ? "cream" : "night", g === "Slip" ? C.dim : C.ink, { rot: i ? 0.08 : -0.08, seed: 50 + i });
            ctx.restore();
          }
        }
        if (over) shards(ctx, 640 + shift, 390, endAt, 12, 10, 110);
        ctx.restore();
      },
    };
  },
};
