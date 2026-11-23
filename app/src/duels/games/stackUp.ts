import { DuelDef, PadState } from "../types";
import { PLAYER, boil, paperRect, rivals, speedLines, table } from "../draw";
import { board, floor, pad } from "./kit";

// Twin towers, played at once: drop the sliding block, the overhang is cut off. First to ten blocks scores.
const BH = 44, BASE_Y = 600, RANGE = 85, W0 = 150, GOAL = 10, CXS = [470, 810] as const, TICK_X = [287, 993] as const;
const speed = (n: number) => 170 + 26 * n;
/** A quick 0.15 s scale pop, u seconds after the moment. */
const pop = (u: number) => (u >= 0 && u < 0.15 ? 1 + 0.12 * Math.sin((u / 0.15) * Math.PI) : 1);
/** Each block sits a hair off square, fixed per level so it doesn't jitter. */
const tilt = (k: number, p: number) => (((k * 37 + p * 11) % 7) - 3) * 0.006;

interface Tower { blocks: { l: number; r: number }[]; pos: number; dir: number; w: number; cam: number; dropAt: number }
interface Chip { p: 0 | 1; l: number; r: number; y: number; vy: number; rot: number; vr: number; age: number }

export const stackUp: DuelDef = {
  id: "stack-up",
  title: "Stack Up",
  genre: "Reflex",
  line: "Drop the sliding block. Overhangs get cut off.",
  firstTo: 3,
  goal: "Drop each sliding block on your tower and be first to stack ten; miss completely and you lose.",
  keys: [[{ keys: ["Space"], does: "drop the block" }], [{ keys: ["Enter"], does: "drop the block" }]],
  create(api) {
    let towers: Tower[] = [], chips: Chip[] = [], done = false, clock = 0;
    const fresh = (): Tower => ({ blocks: [{ l: -W0 / 2, r: W0 / 2 }], pos: -RANGE, dir: 1, w: W0, cam: 0, dropAt: -9 });
    // y of the sliding block's top, before scrolling
    const slideY = (T: Tower) => BASE_Y - T.blocks.length * BH - 12;
    const chip = (p: 0 | 1, l: number, r: number, y: number, dir: number) => chips.push({ p, l, r, y, vy: -120, rot: 0, vr: dir * (2 + Math.random() * 2), age: 0 });
    // computer player: aim for the middle of the top block, a little off, more so as it speeds up
    const bot = [{ n: -1, err: 0, wait: 0 }, { n: -1, err: 0, wait: 0 }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const T = towers[i], b = bot[i], n = T.blocks.length;
      if (done) return pad();
      if (b.n !== n) {
        b.n = n; b.wait = 0.35;
        b.err = (Math.random() * 2 - 1) * (3 + 1.8 * n) + (Math.random() < 0.05 ? (Math.random() < 0.5 ? -0.7 : 0.7) * T.w : 0);
      }
      if ((b.wait -= dt) > 0) return pad();
      const top = T.blocks[n - 1], target = Math.max(-RANGE, Math.min(RANGE, (top.l + top.r) / 2 + b.err));
      return pad({ actionHit: Math.abs(target - T.pos) <= speed(n) * dt * 0.6 });
    };
    return {
      cpu,
      resetRound() { towers = [fresh(), fresh()]; towers[1].pos = RANGE; towers[1].dir = -1; chips = []; done = false; },
      update(dt, pads) {
        clock += dt;
        for (const c of chips) { c.vy += 1800 * dt; c.y += c.vy * dt; c.rot += c.vr * dt; c.age += dt; }
        chips = chips.filter((c) => c.age < 0.7);
        if (done) return;
        for (const i of [0, 1] as const) {
          const T = towers[i], n = T.blocks.length, top = T.blocks[n - 1];
          T.cam += (Math.max(0, 130 - slideY(T)) - T.cam) * Math.min(1, dt * 6);
          if (pads[i].actionHit) {
            const y = slideY(T) + 12;
            let l = T.pos - T.w / 2, r = T.pos + T.w / 2;
            if (Math.abs(l - top.l) < 4) { l = top.l; r = top.r; } // near enough snaps clean
            const ol = Math.max(l, top.l), or = Math.min(r, top.r);
            if (or - ol <= 2) {
              chip(i, l, r, y, T.dir); done = true;
              api.point((1 - i) as 0 | 1, `${PLAYER[i].name} missed the stack`);
              return;
            }
            if (l < ol) chip(i, l, ol, y, -1);
            if (r > or) chip(i, or, r, y, 1);
            T.blocks.push({ l: ol, r: or }); T.dropAt = clock;
            if (T.blocks.length - 1 >= GOAL) { done = true; api.point(i, `${PLAYER[i].name} stacks ${GOAL} first`); return; }
            T.w = or - ol; T.dir = -T.dir; T.pos = T.dir > 0 ? -RANGE : RANGE;
            continue;
          }
          T.pos += T.dir * speed(n) * dt;
          if (T.pos > RANGE) { T.pos = RANGE; T.dir = -1; } else if (T.pos < -RANGE) { T.pos = -RANGE; T.dir = 1; }
        }
      },
      draw(ctx) {
        table(ctx, 41);
        rivals(ctx, 400, 140);
        board(ctx, 250, 118, 780, 588, 42);
        floor(ctx, 268, 136, 744, 504, "corrugated", 43);
        floor(ctx, 268, 632, 744, 56, "kraft", 44);
        ctx.save(); boil(ctx, 45, 640, 390);
        paperRect(ctx, 635, 150, 10, 482, "kraft", 45, true, { rim: 2, ink: 2, lift: 3, jag: 2 });
        ctx.restore();
        towers.forEach((T, i) => {
          const p = i as 0 | 1, cx = CXS[p], n = T.blocks.length, o = { rim: 3, ink: 2.5, lift: 5, jag: 2 };
          ctx.save();
          ctx.beginPath(); ctx.rect(p ? 645 : 268, 136, 367, 552); ctx.clip();
          // height marker: ten small ticks up the outer edge, filled as the tower climbs
          for (let k = 1; k <= GOAL; k++) paperRect(ctx, TICK_X[p] - 6, BASE_Y - k * BH + 8 + T.cam, 12, BH - 16, k < n ? PLAYER[p].paper : "night", 60 + k, false, { ink: 2, jag: 1 });
          T.blocks.forEach((b, k) => {
            const y = BASE_Y - k * BH + T.cam, w = b.r - b.l, s = k === n - 1 ? pop(clock - T.dropAt) : 1;
            ctx.save(); boil(ctx, 50 + k + p * 20, cx, y);
            ctx.translate(cx + (b.l + b.r) / 2, y + BH / 2); ctx.rotate(tilt(k, p)); ctx.scale(s, s);
            paperRect(ctx, -w / 2, -BH / 2 + 2, w, BH - 4, k ? PLAYER[p].paper : "cream", 50 + k + p * 20, true, o);
            ctx.restore();
          });
          if (!done) {
            const x = cx + T.pos, y = slideY(T) + T.cam, v = speed(n);
            speedLines(ctx, x - T.dir * (T.w / 2 - 25), y + BH / 2, T.dir * v, 0, 18, 300);
            ctx.save(); boil(ctx, 80 + p, x, y, 0.8);
            paperRect(ctx, x - T.w / 2, y, T.w, BH - 4, PLAYER[p].paper, 82 + n, true, { ...o, lift: 8 });
            ctx.restore();
          }
          // cut-off pieces tumble away and fade
          for (const c of chips) if (c.p === p) {
            ctx.save(); ctx.globalAlpha = Math.max(0, 1 - c.age / 0.7);
            ctx.translate(cx + (c.l + c.r) / 2, c.y + T.cam + BH / 2); ctx.rotate(c.rot);
            paperRect(ctx, -(c.r - c.l) / 2, -BH / 2 + 2, c.r - c.l, BH - 4, PLAYER[p].paper, 90, true, o);
            ctx.restore();
          }
          ctx.restore();
        });
      },
    };
  },
};
