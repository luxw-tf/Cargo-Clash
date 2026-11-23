// Arm wrestling. Mash your key to tilt the locked forearm your way and slam it on your pad. A steady rhythm
// builds grip (each pull counts more), and the player about to be slammed braces, so near-wins can turn around.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, label, paperRect, rivals, table, tape, tick, token } from "../draw";
import { board, clock as now, floor, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

const PX = 640, PY = 545, L = 250, TILT = 1.36, STEP = 0.035, DRIFT = 0.06;
/** Grip: presses evenly spaced (within STEADY of the last gap) fill GRIP_N pips; full grip pulls up to GRIP_MAX times harder. */
const STEADY = 0.22, GRIP_N = 8, GRIP_MAX = 0.45;
/** Brace: past halfway to their pad, the player about to lose pulls up to BRACE times harder. */
const BRACE = 0.3;
/** Sound only from the duel being played, not from the landing's live previews. */
const live = () => typeof document !== "undefined" && !!document.querySelector?.(".duel:not([hidden])");
export const armLock: DuelDef = {
  id: "arm-lock",
  title: "Arm Lock",
  genre: "Mash",
  line: "Mash to slam their arm down.",
  firstTo: 3,
  goal: "Mash your key to slam the arm onto your pad; a steady rhythm builds grip and pulls harder.",
  keys: [[{ keys: ["Space"], does: "mash to pull, steady builds grip" }], [{ keys: ["Enter"], does: "mash to pull, steady builds grip" }]],
  create(api) {
    let m = 0, over = false, said = false, endAt = -9, t = 0;
    const pulse = [0, 0], lastAt = [-9, -9], gap = [0, 0], grip = [0, 0], pressAt = [-9, -9], fullAt = [-9, -9];
    // computer: mashes at a rate that changes now and then, a little unevenly; one side gets the edge each round
    let edge = 0;
    const rate = [8, 8], re = [0, 0], wait = [0, 0], wobble = [0.3, 0.3];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      re[i] -= dt;
      if (re[i] <= 0) { re[i] = 1.5; rate[i] = i === edge ? 10 + Math.random() * 2 : 5.5 + Math.random() * 2.5; }
      if ((wait[i] -= dt) <= 0) { wait[i] += (1 + (Math.random() - 0.5) * wobble[i]) / rate[i]; return pad({ actionHit: true }); }
      return pad();
    };
    return {
      cpu,
      resetRound() {
        m = 0; over = false; said = false; endAt = -9; t = 0;
        for (const i of [0, 1]) { pulse[i] = gap[i] = grip[i] = re[i] = wait[i] = 0; lastAt[i] = pressAt[i] = fullAt[i] = -9; wobble[i] = 0.15 + Math.random() * 0.5; }
        edge = Math.random() < 0.5 ? 0 : 1;
      },
      update(dt, pads) {
        if (over) return;
        t += dt;
        for (const i of [0, 1] as const) {
          pulse[i] = Math.max(0, pulse[i] - dt * 6);
          if (t - lastAt[i] > 0.4) grip[i] = Math.max(0, grip[i] - dt * 12); // stop pulling and the grip slackens
          if (!pads[i].actionHit) continue;
          // grip: this gap between presses close to the last one = steady rhythm
          const g = t - lastAt[i];
          if (gap[i] > 0 && g < 0.4 && Math.abs(g - gap[i]) <= gap[i] * STEADY) {
            grip[i] = Math.min(GRIP_N, grip[i] + 1);
            if (grip[i] === GRIP_N && now() - fullAt[i] > 1.5) { fullAt[i] = now(); if (live()) sfx.pickup(); }
          } else grip[i] = Math.max(0, grip[i] - 3);
          gap[i] = g; lastAt[i] = t; pressAt[i] = now();
          const dirn = i === 0 ? -1 : 1, losing = Math.max(0, -dirn * m - 0.5) / 0.5; // 0..1 as the arm nears my rival's pad
          // a long stalemate wears the brace off and makes every pull count more, so the round always ends
          const late = Math.max(0, t - 10), brace = BRACE * Math.max(0, 1 - late / 4);
          m += dirn * STEP * (1 + GRIP_MAX * grip[i] / GRIP_N) * (1 + brace * losing) * (1 + late * 0.12);
          pulse[i] = 1;
        }
        m -= Math.sign(m) * Math.min(Math.abs(m), DRIFT * dt);
        if (!said && Math.abs(m) > 0.8) { said = true; api.say(`${PLAYER[m < 0 ? 0 : 1].name} nearly has it`); }
        if (Math.abs(m) >= 1) {
          const w = (m < 0 ? 0 : 1) as 0 | 1;
          over = true; endAt = now(); m = w ? 1 : -1;
          if (live()) { sfx.hit(1); sfx.crash(); }
          api.point(w, `${PLAYER[w].name} slams it down`);
        }
      },
      draw(ctx) {
        const [sx, sy] = shake(endAt, 11, 0.3);
        ctx.save(); ctx.translate(sx, sy);
        table(ctx, 24);
        rivals(ctx);
        board(ctx, 290, 170, 700, 510, 24);
        floor(ctx, 306, 186, 668, 478, "road", 25);
        const a = Math.max(-1, Math.min(1, m)) * TILT, te = now() - endAt;
        const tx = PX + Math.sin(a) * L, ty = PY - Math.cos(a) * L;
        // the kraft plank with ink grain, and a cream cushion on each side where the fist slams down
        ctx.save(); boil(ctx, 25, PX, PY + 40, 0.5);
        paperRect(ctx, 330, PY + 16, 620, 56, "kraft", 26, true, { rim: 4, ink: 3, lift: 9 });
        ctx.strokeStyle = "rgba(22,18,15,0.3)"; ctx.lineWidth = 2; ctx.beginPath();
        for (const [y, x0, x1] of [[PY + 30, 350, 610], [PY + 44, 520, 930], [PY + 58, 360, 760]]) { ctx.moveTo(x0, y); ctx.bezierCurveTo(x0 + 80, y - 4, x1 - 80, y + 4, x1, y); }
        ctx.stroke();
        for (const i of [0, 1] as const) {
          const px = PX + (i === 0 ? -1 : 1) * Math.sin(TILT) * L;
          paperRect(ctx, px - 60, PY - 14, 120, 32, "cream", 27 + i, true, { rim: 4, ink: 3, lift: 6 });
          ctx.strokeStyle = "rgba(22,18,15,0.45)"; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
          ctx.strokeRect(px - 50, PY - 6, 100, 16); ctx.setLineDash([]);
          tape(ctx, px + (i === 0 ? -48 : 48), PY - 10, 46, i === 0 ? -0.5 : 0.5, i === 0 ? "orange" : "lime");
        }
        ctx.restore();
        // two forearms in the players' paper, elbows on the plank, meeting at the clasped fist
        const k = 1 + 0.1 * Math.max(pulse[0], pulse[1]);
        ctx.save(); boil(ctx, 29, tx, ty);
        for (const i of [0, 1] as const) {
          const ex = PX + (i === 0 ? -58 : 58), ang = Math.atan2(tx - ex, PY - ty), len = Math.hypot(tx - ex, ty - PY);
          ctx.save(); ctx.translate(ex, PY); ctx.rotate(ang);
          paperRect(ctx, -21, -len, 42, len, PLAYER[i].paper, 30 + i, true, { rim: 4, ink: 3, lift: 6, jag: 2 });
          ctx.restore();
          token(ctx, ex, PY + 4, 17, "cream", undefined, 34 + i);
        }
        ctx.translate(tx, ty); ctx.rotate(a); ctx.scale(k, k);
        // the clasped fist: one punched disc, Rush's hand on the left half, Vex's on the right
        token(ctx, 0, 0, 34, "cream", undefined, 32);
        ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 29, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = PLAYER[0].color; ctx.fillRect(-30, -30, 30, 60);
        ctx.fillStyle = PLAYER[1].color; ctx.fillRect(0, -30, 30, 60);
        ctx.restore();
        ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.beginPath();
        ctx.arc(0, 0, 29, 0, Math.PI * 2); ctx.moveTo(0, -29); ctx.lineTo(0, 29);
        for (const x of [-17, -8, 8, 17]) { ctx.moveTo(x, -22); ctx.lineTo(x, -10); }
        ctx.stroke();
        ctx.restore();
        // strain: little ink sweat flicks round the fist when the arm is close to a pad
        if (Math.abs(m) > 0.55 && !over) {
          const w = tick() % 2 ? 3 : 0;
          ctx.save(); ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.beginPath();
          for (const q of [-0.9, 0, 0.9]) {
            const dx = Math.sin(a + q), dy = -Math.cos(a + q), r0 = 46 + w;
            ctx.moveTo(tx + dx * r0, ty + dy * r0); ctx.lineTo(tx + dx * (r0 + 14), ty + dy * (r0 + 14));
          }
          ctx.stroke(); ctx.restore();
        }
        if (over && te < 0.8) shards(ctx, tx, ty, endAt, 40 + (m < 0 ? 0 : 1), 10, 120);
        // each player's key chip pops on every press, with their grip pips beside it (full grip glows in their paper)
        for (const i of [0, 1] as const) {
          const kx = i ? 900 : 380, k = popScale(pressAt[i], 0.18), full = grip[i] >= GRIP_N;
          ctx.save(); ctx.translate(kx, 650); ctx.scale(k, k);
          label(ctx, i ? "Enter" : "Space", 0, 0, 18, full ? PLAYER[i].paper : "cream", C.ink, { seed: 36 + i, rot: i ? 0.04 : -0.04 });
          ctx.restore();
          ctx.save(); ctx.lineWidth = 2; ctx.strokeStyle = C.ink;
          for (let q = 0; q < GRIP_N; q++) {
            const px = kx + (i ? -1 : 1) * (52 + q * 13);
            ctx.beginPath(); ctx.arc(px, 650, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = q < Math.floor(grip[i]) ? PLAYER[i].color : "rgba(243,230,207,0.18)"; ctx.fill(); ctx.stroke();
          }
          ctx.restore();
          if (now() - fullAt[i] < 0.6) label(ctx, "Grip!", kx, 612, 20, PLAYER[i].paper, C.ink, { seed: 38 + i, rot: i ? 0.08 : -0.08 });
        }
        ctx.restore();
      },
    };
  },
};
