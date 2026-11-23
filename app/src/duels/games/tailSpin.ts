import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, frameStrips, paint, paperRect, playerToken, speedLines, table, tape } from "../draw";
import { clock, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

// Light-trail duel on a grid. You always move; you leave a trail; touch any trail or wall and you lose.
// A boost doubles your speed for a moment to cut your rival off; if the round drags, the walls close in.
const CELL = 16, COLS = 74, ROWS = 34, OX = 48, OY = 118;
const BOOST_T = 0.6, BOOST_CD = 3, CLOSE_AT = 12, CLOSE_EVERY = 1.1, RINGS = 13;
type Dir = [number, number];

// sounds only in a real duel, never from the landing's live previews
const loud = () => typeof document === "undefined" || !document.documentElement.classList.contains("on-home");

export const tailSpin: DuelDef = {
  id: "tail-spin",
  title: "Tail Spin",
  genre: "Brawl",
  line: "Leave a trail and box them in. First to crash loses.",
  firstTo: 3,
  goal: "Steer your trail so your rival crashes first. Boost to cut them off; the walls close in.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "turn" }, { keys: ["Space"], does: "boost" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "turn" }, { keys: ["Enter"], does: "boost" }],
  ],
  create(api) {
    let grid = new Uint8Array(COLS * ROWS);
    const head: [number, number][] = [[0, 0], [0, 0]];
    const dir: Dir[] = [[1, 0], [-1, 0]];
    const want: Dir[] = [[1, 0], [-1, 0]];
    const boost = [0, 0], bcd = [0, 0];
    let acc = 0, tick = 0.075, n = 0, time = 0, rings = 0, freeze = 0;
    let crashAt: [number, number] = [0, 0], crashT = -9;
    const open = (x: number, y: number) => x >= 0 && y >= 0 && x < COLS && y < ROWS && grid[y * COLS + x] === 0;
    // how many free cells straight ahead, up to `max`
    const run = (x: number, y: number, [dx, dy]: Dir, max: number) => { let k = 0; while (k < max && open(x + dx * (k + 1), y + dy * (k + 1))) k++; return k; };
    const cpu = (i: 0 | 1): PadState => {
      const [x, y] = head[i], d = dir[i];
      const opts: Dir[] = [d, [d[1], -d[0]], [-d[1], d[0]]];
      const free = opts.filter(([dx, dy]) => open(x + dx, y + dy) && open(x + 2 * dx, y + 2 * dy));
      const pick = free.length ? (Math.random() < 0.05 && free.length > 1 ? free[1] : free[0]) : opts.find(([dx, dy]) => open(x + dx, y + dy)) ?? d;
      // boost down a long clear lane when the rival's head is near
      const [ox, oy] = head[1 - i], near = Math.abs(ox - x) + Math.abs(oy - y) < 22;
      const go = bcd[i] === 0 && pick === d && near && run(x, y, d, 14) >= 14 && Math.random() < 0.05;
      return pad({ up: pick[1] < 0, down: pick[1] > 0, left: pick[0] < 0, right: pick[0] > 0, action: go, actionHit: go });
    };
    const crash = (c: [number, number]) => {
      crashAt = c; crashT = clock();
      if (loud()) sfx.crash();
    };
    const inst = {
      cpu,
      resetRound() {
        grid = new Uint8Array(COLS * ROWS);
        head[0] = [10, Math.floor(ROWS / 2)]; head[1] = [COLS - 11, Math.floor(ROWS / 2)];
        dir[0] = [1, 0]; dir[1] = [-1, 0]; want[0] = [1, 0]; want[1] = [-1, 0];
        grid[head[0][1] * COLS + head[0][0]] = 1; grid[head[1][1] * COLS + head[1][0]] = 2;
        acc = 0; tick = 0.075; n = 0; time = 0; rings = 0; freeze = 0;
        boost[0] = boost[1] = bcd[0] = bcd[1] = 0;
      },
      update(dt: number, pads: [PadState, PadState]) {
        // after a head-on, hold the crash on screen a moment before the replay
        if (freeze > 0) { if ((freeze -= dt) <= 0) inst.resetRound(); return; }
        time += dt;
        for (const i of [0, 1] as const) {
          const p = pads[i];
          const cand: Dir | null = p.up ? [0, -1] : p.down ? [0, 1] : p.left ? [-1, 0] : p.right ? [1, 0] : null;
          // no reversing into yourself
          if (cand && !(cand[0] === -dir[i][0] && cand[1] === -dir[i][1])) want[i] = cand;
          boost[i] = Math.max(0, boost[i] - dt); bcd[i] = Math.max(0, bcd[i] - dt);
          if (p.actionHit && bcd[i] === 0) { boost[i] = BOOST_T; bcd[i] = BOOST_CD; if (loud()) sfx.whoosh(); }
        }
        // the walls close in, one ring of cells at a time, once the round drags
        if (time > CLOSE_AT + rings * CLOSE_EVERY && rings < RINGS) {
          const k = rings++;
          for (let x = k; x < COLS - k; x++) for (const y of [k, ROWS - 1 - k]) if (!grid[y * COLS + x]) grid[y * COLS + x] = 3;
          for (let y = k; y < ROWS - k; y++) for (const x of [k, COLS - 1 - k]) if (!grid[y * COLS + x]) grid[y * COLS + x] = 3;
          if (k === 0) api.say("The walls are closing in");
          if (loud()) sfx.tick();
        }
        // half-steps: everyone moves on even half-steps, a boosting player on every one
        acc += dt;
        while (acc >= tick / 2) {
          acc -= tick / 2;
          const even = n++ % 2 === 0;
          if (even) tick = Math.max(0.045, tick * 0.998); // slowly speeds up
          const moves = [even || boost[0] > 0, even || boost[1] > 0];
          if (!moves[0] && !moves[1]) continue;
          const next = [0, 1].map((i) => {
            if (!moves[i]) return head[i];
            dir[i] = want[i];
            return [head[i][0] + dir[i][0], head[i][1] + dir[i][1]] as [number, number];
          });
          const dead = next.map(([x, y], i) => moves[i] && (x < 0 || y < 0 || x >= COLS || y >= ROWS || grid[y * COLS + x] !== 0));
          if (moves[0] && moves[1] && next[0][0] === next[1][0] && next[0][1] === next[1][1]) { dead[0] = dead[1] = true; }
          if (dead[0] && dead[1]) { crash(next[0]); api.say("Head-on! Nobody scores"); freeze = 0.9; return; }
          if (dead[0]) { crash(next[0]); api.point(1, `${PLAYER[0].name} crashed`); return; }
          if (dead[1]) { crash(next[1]); api.point(0, `${PLAYER[1].name} crashed`); return; }
          for (const i of [0, 1] as const) if (moves[i]) { head[i] = next[i]; grid[next[i][1] * COLS + next[i][0]] = i + 1; }
        }
      },
      draw(ctx: CanvasRenderingContext2D) {
        ctx.save();
        const [shx, shy] = shake(crashT, 10, 0.3);
        ctx.translate(shx, shy);
        table(ctx, 6);
        const BW = COLS * CELL, BH = ROWS * CELL;
        ctx.save(); boil(ctx, 7, 640, 390, 0.5);
        paperRect(ctx, OX - 18, OY - 18, BW + 36, BH + 36, "night", 13, true, { rim: 0, ink: 3, lift: 12 });
        frameStrips(ctx, OX - 18, OY - 18, BW + 36, BH + 36, 13);
        // the floor: an asphalt sheet ruled like graph paper, fine cells and a bolder line every four
        paperRect(ctx, OX, OY, BW, BH, "road", 17, false, { ink: 3, jag: 2, grain: 0.2 });
        ctx.strokeStyle = "rgba(243,230,207,0.07)"; ctx.lineWidth = 1; ctx.beginPath();
        for (let x = 1; x < COLS; x++) { ctx.moveTo(OX + x * CELL, OY + 3); ctx.lineTo(OX + x * CELL, OY + BH - 3); }
        for (let y = 1; y < ROWS; y++) { ctx.moveTo(OX + 3, OY + y * CELL); ctx.lineTo(OX + BW - 3, OY + y * CELL); }
        ctx.stroke();
        ctx.strokeStyle = "rgba(243,230,207,0.22)"; ctx.lineWidth = 2; ctx.beginPath();
        for (let x = 4; x < COLS; x += 4) { ctx.moveTo(OX + x * CELL, OY + 3); ctx.lineTo(OX + x * CELL, OY + BH - 3); }
        for (let y = 4; y < ROWS; y += 4) { ctx.moveTo(OX + 3, OY + y * CELL); ctx.lineTo(OX + BW - 3, OY + y * CELL); }
        ctx.stroke();
        // a cream border line inset from the edge, like a painted arena boundary
        ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.strokeRect(OX + 6, OY + 6, BW - 12, BH - 12);
        tape(ctx, OX + 30, OY - 8, 110, -0.35, "a");
        tape(ctx, OX + BW - 30, OY + BH + 8, 110, -0.35, "b");
        ctx.restore();
        // closing walls: corrugated card laid over the outer rings
        if (rings) {
          ctx.fillStyle = C.ink;
          for (let k = 0; k < grid.length; k++) if (grid[k] === 3) ctx.fillRect(OX + (k % COLS) * CELL, OY + Math.floor(k / COLS) * CELL, CELL, CELL);
          paint(ctx, "corrugated", OX, OY);
          for (let k = 0; k < grid.length; k++) if (grid[k] === 3) ctx.fillRect(OX + (k % COLS) * CELL + 1.5, OY + Math.floor(k / COLS) * CELL + 1.5, CELL - 3, CELL - 3);
        }
        // the next ring to close blinks orange for the last half second before it lands
        const due = CLOSE_AT + rings * CLOSE_EVERY - time;
        if (rings < RINGS && due < 0.6 && freeze === 0 && Math.floor(clock() * 8) % 2 === 0) {
          ctx.strokeStyle = C.orange; ctx.lineWidth = 3; ctx.setLineDash([8, 6]);
          ctx.strokeRect(OX + rings * CELL + 2, OY + rings * CELL + 2, BW - rings * CELL * 2 - 4, BH - rings * CELL * 2 - 4);
          ctx.setLineDash([]);
        }
        // trails: paper ribbons, drawn in three passes so neighbouring cells merge into one strip
        const pass = (grow: number, fill: (v: number) => void) => {
          for (let v = 1; v <= 2; v++) {
            fill(v);
            for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++)
              if (grid[y * COLS + x] === v) ctx.fillRect(OX + x * CELL - grow, OY + y * CELL - grow, CELL + grow * 2, CELL + grow * 2);
          }
        };
        ctx.save(); boil(ctx, 8, 640, 390, 0.5);
        pass(5, () => { ctx.fillStyle = C.cream; });
        pass(2.5, () => { ctx.fillStyle = C.ink; });
        pass(0.5, (v) => paint(ctx, PLAYER[v - 1].paper, OX, OY));
        ctx.restore();
        for (const i of [0, 1] as const) {
          const hx = OX + head[i][0] * CELL + CELL / 2, hy = OY + head[i][1] * CELL + CELL / 2;
          ctx.save();
          if (boost[i] > 0) speedLines(ctx, hx, hy, dir[i][0] * 700, dir[i][1] * 700, 26, 100);
          // boost ready: a dashed cream ring round the head
          if (bcd[i] === 0) {
            ctx.strokeStyle = C.cream; ctx.lineWidth = 3; ctx.setLineDash([7, 6]);
            ctx.beginPath(); ctx.arc(hx, hy + 3, 36, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
          }
          playerToken(ctx, i, hx, hy, 26);
          ctx.restore();
        }
        if (clock() - crashT < 1.05) {
          // a torn paper burst where someone hit
          const cx = OX + crashAt[0] * CELL + 8, cy = OY + crashAt[1] * CELL + 8, k = popScale(crashT, 0.5);
          ctx.save(); boil(ctx, 50, cx, cy, 1.5); ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy);
          ctx.beginPath();
          for (let j = 0; j < 16; j++) { const a = (j / 16) * Math.PI * 2, rr = j % 2 ? 16 : 34; ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
          ctx.closePath(); ctx.lineJoin = "round";
          ctx.strokeStyle = C.ink; ctx.lineWidth = 8; ctx.stroke();
          ctx.fillStyle = C.cream; ctx.fill();
          ctx.restore();
          shards(ctx, cx, cy, crashT, 21, 10, 100);
        }
        ctx.restore();
      },
    };
    return inst;
  },
};
