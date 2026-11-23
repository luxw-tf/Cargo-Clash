// Arm wrestling. Mash your key to tilt the locked forearm your way and slam it on your pad.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, label, paperRect, rivals, rng, table, tape, tick, token } from "../draw";
import { board, floor, pad } from "./kit";

const PX = 640, PY = 545, L = 250, TILT = 1.36, STEP = 0.035, DRIFT = 0.06;

const now = () => performance.now() / 1000;
/** A few cut-paper shards flung out from (x, y), t seconds after a point. */
function burst(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, seed: number): void {
  if (t < 0 || t > 0.7) return;
  const r = rng(seed), cols = [C.orange, C.lime, C.cream], out = Math.min(1, t * 5);
  ctx.save(); ctx.globalAlpha = Math.min(1, (0.7 - t) * 4); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.lineJoin = "round";
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, dist = (50 + r() * 80) * out, s = 7 + r() * 8;
    ctx.save(); ctx.translate(x + Math.cos(a) * dist, y + Math.sin(a) * dist + t * t * 160); ctx.rotate(a + t * 5);
    ctx.fillStyle = cols[i % 3]; ctx.beginPath(); ctx.moveTo(-s, -s * 0.45); ctx.lineTo(s, 0); ctx.lineTo(-s * 0.4, s * 0.55); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
export const armLock: DuelDef = {
  id: "arm-lock",
  title: "Arm Lock",
  genre: "Mash",
  line: "Mash to slam their arm down.",
  firstTo: 3,
  goal: "Mash your key faster to slam the arm onto your pad.",
  keys: [[{ keys: ["Space"], does: "mash to pull" }], [{ keys: ["Enter"], does: "mash to pull" }]],
  create(api) {
    let m = 0, over = false, said = false, endAt = -9;
    const pulse = [0, 0];
    // computer: mashes at a rate that changes now and then; one side gets the edge each round
    let edge = 0;
    const rate = [8, 8], re = [0, 0], acc = [0, 0];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      re[i] -= dt;
      if (re[i] <= 0) { re[i] = 1.5; rate[i] = i === edge ? 10 + Math.random() * 2 : 5 + Math.random() * 2.5; }
      acc[i] += rate[i] * dt;
      if (acc[i] >= 1) { acc[i] -= 1; return pad({ actionHit: true }); }
      return pad();
    };
    return {
      cpu,
      resetRound() {
        m = 0; over = false; said = false; endAt = -9; pulse[0] = pulse[1] = 0;
        edge = Math.random() < 0.5 ? 0 : 1; re[0] = re[1] = acc[0] = acc[1] = 0;
      },
      update(dt, pads) {
        if (over) return;
        for (const i of [0, 1] as const) {
          pulse[i] = Math.max(0, pulse[i] - dt * 6);
          if (pads[i].actionHit) { m += i === 0 ? -STEP : STEP; pulse[i] = 1; }
        }
        m -= Math.sign(m) * Math.min(Math.abs(m), DRIFT * dt);
        if (!said && Math.abs(m) > 0.8) { said = true; api.say(`${PLAYER[m < 0 ? 0 : 1].name} nearly has it`); }
        if (m <= -1) { over = true; endAt = now(); api.point(0, `${PLAYER[0].name} slams it down`); }
        else if (m >= 1) { over = true; endAt = now(); api.point(1, `${PLAYER[1].name} slams it down`); }
      },
      draw(ctx) {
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
        if (over) burst(ctx, tx, ty, te, 40 + (m < 0 ? 0 : 1));
        label(ctx, "Space", 380, 650, 18, "cream", C.ink, { seed: 36, rot: -0.04 });
        label(ctx, "Enter", 900, 650, 18, "cream", C.ink, { seed: 37, rot: 0.04 });
      },
    };
  },
};
