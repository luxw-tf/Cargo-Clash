import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, caps, label, paperRect, rivals, speedLines, table } from "../draw";
import { board, clock as wall, floor, pad, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

// Twin towers, played at once: drop the sliding block, the overhang is cut off. First to ten blocks scores.
const BH = 44, BASE_Y = 600, RANGE = 85, W0 = 150, GOAL = 10, CXS = [470, 810] as const, TICK_X = [287, 993] as const;
/** A drop within SNAP px of the block below lands clean ("Perfect") and grows the block back by GROW px a side. */
const SNAP = 4, GROW = 6;
/** A block that slides past this many times without a drop falls on its own, so standing still can't win. */
const SWEEPS = 4;
/** Sound only from the duel being played, not from the landing's live previews. */
const live = () => typeof document !== "undefined" && !!document.querySelector?.(".duel:not([hidden])");
const speed = (n: number) => 170 + 26 * n;
/** A quick 0.15 s scale pop, u seconds after the moment. */
const pop = (u: number) => (u >= 0 && u < 0.15 ? 1 + 0.12 * Math.sin((u / 0.15) * Math.PI) : 1);
/** Each block sits a hair off square, fixed per level so it doesn't jitter. */
const tilt = (k: number, p: number) => (((k * 37 + p * 11) % 7) - 3) * 0.006;

interface Tower { blocks: { l: number; r: number }[]; pos: number; dir: number; w: number; cam: number; dropAt: number; streak: number; perfectAt: number; sweeps: number }
interface Chip { p: 0 | 1; l: number; r: number; y: number; vy: number; rot: number; vr: number; age: number }

export const stackUp: DuelDef = {
  id: "stack-up",
  title: "Stack Up",
  genre: "Reflex",
  line: "Drop the sliding block. Overhangs get cut off.",
  firstTo: 3,
  goal: "Drop each sliding block on your tower and be first to stack ten; a perfect drop grows your block back. A total miss loses, and so does letting a block slide past four times.",
  keys: [[{ keys: ["Space"], does: "drop the block" }], [{ keys: ["Enter"], does: "drop the block" }]],
  create(api) {
    let towers: Tower[] = [], chips: Chip[] = [], done = false, clock = 0, endAt = -9, endP: 0 | 1 = 0, missed = false;
    const fresh = (): Tower => ({ blocks: [{ l: -W0 / 2, r: W0 / 2 }], pos: -RANGE, dir: 1, w: W0, cam: 0, dropAt: -9, streak: 0, perfectAt: -9, sweeps: 0 });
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
    // the sliding block tumbles off: a total miss, or held too long. The other player takes the round.
    const fall = (i: 0 | 1, why: string) => {
      const T = towers[i];
      chip(i, T.pos - T.w / 2, T.pos + T.w / 2, slideY(T) + 12, T.dir); done = true; endAt = wall(); endP = i; missed = true;
      if (live()) sfx.crash();
      api.point((1 - i) as 0 | 1, why);
    };
    return {
      cpu,
      resetRound() { towers = [fresh(), fresh()]; towers[1].pos = RANGE; towers[1].dir = -1; chips = []; done = false; endAt = -9; missed = false; },
      update(dt, pads) {
        clock += dt;
        for (const c of chips) { c.vy += 1800 * dt; c.y += c.vy * dt; c.rot += c.vr * dt; c.age += dt; }
        chips = chips.filter((c) => c.age < 0.7);
        if (done) return;
        const slow: (0 | 1)[] = [];
        for (const i of [0, 1] as const) {
          const T = towers[i], n = T.blocks.length, top = T.blocks[n - 1];
          T.cam += (Math.max(0, 130 - slideY(T)) - T.cam) * Math.min(1, dt * 6);
          if (pads[i].actionHit) {
            const y = slideY(T) + 12;
            let l = T.pos - T.w / 2, r = T.pos + T.w / 2;
            const perfect = Math.abs(l - top.l) < SNAP;
            if (perfect) { l = top.l; r = top.r; } // near enough snaps clean
            let ol = Math.max(l, top.l), or = Math.min(r, top.r);
            if (or - ol <= 2) return fall(i, `${PLAYER[i].name} missed the stack`);
            if (l < ol) chip(i, l, ol, y, -1);
            if (r > or) chip(i, or, r, y, 1);
            if (perfect) {
              // a run of perfect drops grows the block back out, up to the starting width
              T.streak++; T.perfectAt = wall();
              const g = Math.min(GROW * Math.min(T.streak, 3), (W0 - (or - ol)) / 2);
              ol -= g; or += g;
              if (live()) sfx.pickup();
            } else { T.streak = 0; if (live()) sfx.hit(0.35); }
            T.blocks.push({ l: ol, r: or }); T.dropAt = clock;
            if (T.blocks.length - 1 >= GOAL) {
              done = true; endAt = wall(); endP = i;
              if (live()) sfx.hit(1);
              api.point(i, `${PLAYER[i].name} stacks ${GOAL} first`);
              return;
            }
            T.w = or - ol; T.dir = -T.dir; T.pos = T.dir > 0 ? -RANGE : RANGE; T.sweeps = 0;
            continue;
          }
          T.pos += T.dir * speed(n) * dt;
          if (Math.abs(T.pos) > RANGE) {
            T.pos = Math.sign(T.pos) * RANGE; T.dir = -T.dir;
            if (++T.sweeps >= SWEEPS) slow.push(i);
          }
        }
        // both ran out on the same frame (nobody has dropped yet): no one gets the point, start again
        if (slow.length === 2) { api.say("Nobody dropped: again"); towers = [fresh(), fresh()]; towers[1].pos = RANGE; towers[1].dir = -1; }
        else if (slow.length === 1) fall(slow[0], `${PLAYER[slow[0]].name} never dropped`);
      },
      draw(ctx) {
        const [sx, sy] = missed ? shake(endAt, 8, 0.3) : [0, 0];
        ctx.save(); ctx.translate(sx, sy);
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
          // the finish line: a dashed cream rule at the top of block ten, scrolling into view as the tower climbs
          const gy = BASE_Y - GOAL * BH + T.cam;
          ctx.save(); ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.setLineDash([14, 10]); ctx.globalAlpha = 0.85;
          ctx.beginPath(); ctx.moveTo(p ? 655 : 300, gy); ctx.lineTo(p ? 980 : 625, gy); ctx.stroke(); ctx.restore();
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
            // the sliding block moves fast, so it skips the 8 fps wobble and glides
            paperRect(ctx, x - T.w / 2, y, T.w, BH - 4, PLAYER[p].paper, 82 + n, true, { ...o, lift: 8 });
            // which block this is, so both players can see how close the other is (the last one says so)
            // on its last pass the number turns into a warning: drop now or it falls
            const last = T.sweeps >= SWEEPS - 1;
            caps(ctx, last ? "Drop!" : n === GOAL ? "Last" : `${n}`, x, y + BH / 2 - 2, last || n === GOAL ? 24 : 28, C.ink);
          }
          // cut-off pieces tumble away and fade
          for (const c of chips) if (c.p === p) {
            ctx.save(); ctx.globalAlpha = Math.max(0, 1 - c.age / 0.7);
            ctx.translate(cx + (c.l + c.r) / 2, c.y + T.cam + BH / 2); ctx.rotate(c.rot);
            paperRect(ctx, -(c.r - c.l) / 2, -BH / 2 + 2, c.r - c.l, BH - 4, PLAYER[p].paper, 90, true, o);
            ctx.restore();
          }
          ctx.restore();
          // perfect drop: a little label pops over the tower, counting the run
          const pa = wall() - T.perfectAt;
          if (pa < 0.7) {
            const ty = BASE_Y - (n - 1) * BH + T.cam - 30, k = pa < 0.12 ? 0.6 + pa * 4 : 1;
            ctx.save(); ctx.globalAlpha = Math.min(1, (0.7 - pa) * 4); ctx.translate(cx, ty - pa * 30); ctx.scale(k, k);
            label(ctx, T.streak > 1 ? `Perfect ×${T.streak}` : "Perfect", 0, 0, 22, "cream", C.ink, { seed: 70 + p, rot: p ? 0.05 : -0.05 });
            ctx.restore();
          }
        });
        // the end of the round: shards off the top of the winning tower, or where the missed block fell
        if (done && endAt > 0) {
          const T = towers[endP], ty = BASE_Y - (T.blocks.length - 1) * BH + T.cam + (missed ? -BH : 0);
          shards(ctx, CXS[endP] + (missed ? T.pos : 0), ty, endAt, 20 + endP, 10, 100);
        }
        ctx.restore();
      },
    };
  },
};
