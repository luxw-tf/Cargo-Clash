import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, frameStrips, paint, paperRect, playerToken, table, tape } from "../draw";

// Light-trail duel on a grid. You always move; you leave a trail; touch any trail or wall and you lose.
const CELL = 16, COLS = 74, ROWS = 34, OX = 48, OY = 118;
type Dir = [number, number];

export const tailSpin: DuelDef = {
  id: "tail-spin",
  title: "Tail Spin",
  genre: "Brawl",
  line: "Leave a trail and box them in. First to crash loses.",
  firstTo: 3,
  goal: "Steer your trail so your rival crashes first.",
  keys: [[{ keys: ["W", "A", "S", "D"], does: "turn" }], [{ keys: ["↑", "←", "↓", "→"], does: "turn" }]],
  create(api) {
    let grid = new Uint8Array(COLS * ROWS);
    const head: [number, number][] = [[0, 0], [0, 0]];
    const dir: Dir[] = [[1, 0], [-1, 0]];
    const want: Dir[] = [[1, 0], [-1, 0]];
    let acc = 0, tick = 0.075, crashAt: [number, number] | null = null;
    const open = (x: number, y: number) => x >= 0 && y >= 0 && x < COLS && y < ROWS && grid[y * COLS + x] === 0;
    const cpu = (i: 0 | 1): PadState => {
      const [x, y] = head[i], d = dir[i];
      const opts: Dir[] = [d, [d[1], -d[0]], [-d[1], d[0]]];
      const free = opts.filter(([dx, dy]) => open(x + dx, y + dy) && open(x + 2 * dx, y + 2 * dy));
      const pick = free.length ? (Math.random() < 0.05 && free.length > 1 ? free[1] : free[0]) : opts.find(([dx, dy]) => open(x + dx, y + dy)) ?? d;
      return { up: pick[1] < 0, down: pick[1] > 0, left: pick[0] < 0, right: pick[0] > 0, action: false, actionHit: false, anyHit: false };
    };

    return {
      cpu,
      resetRound() {
        grid = new Uint8Array(COLS * ROWS);
        head[0] = [10, Math.floor(ROWS / 2)]; head[1] = [COLS - 11, Math.floor(ROWS / 2)];
        dir[0] = [1, 0]; dir[1] = [-1, 0]; want[0] = [1, 0]; want[1] = [-1, 0];
        grid[head[0][1] * COLS + head[0][0]] = 1; grid[head[1][1] * COLS + head[1][0]] = 2;
        acc = 0; tick = 0.075; crashAt = null;
      },
      update(dt, pads) {
        for (const i of [0, 1] as const) {
          const p = pads[i];
          const cand: Dir | null = p.up ? [0, -1] : p.down ? [0, 1] : p.left ? [-1, 0] : p.right ? [1, 0] : null;
          // no reversing into yourself
          if (cand && !(cand[0] === -dir[i][0] && cand[1] === -dir[i][1])) want[i] = cand;
        }
        acc += dt;
        while (acc >= tick) {
          acc -= tick;
          tick = Math.max(0.045, tick * 0.998); // slowly speeds up
          const next = [0, 1].map((i) => {
            dir[i] = want[i];
            return [head[i][0] + dir[i][0], head[i][1] + dir[i][1]] as [number, number];
          });
          const dead = next.map(([x, y]) => x < 0 || y < 0 || x >= COLS || y >= ROWS || grid[y * COLS + x] !== 0);
          if (next[0][0] === next[1][0] && next[0][1] === next[1][1]) { dead[0] = dead[1] = true; }
          if (dead[0] && dead[1]) { crashAt = next[0]; api.say("Head-on! Nobody scores"); this.resetRound(); return; }
          if (dead[0]) { crashAt = next[0]; api.point(1, `${PLAYER[0].name} crashed`); return; }
          if (dead[1]) { crashAt = next[1]; api.point(0, `${PLAYER[1].name} crashed`); return; }
          for (const i of [0, 1] as const) { head[i] = next[i]; grid[next[i][1] * COLS + next[i][0]] = i + 1; }
        }
      },
      draw(ctx) {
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
          ctx.save(); boil(ctx, 40 + i, hx, hy);
          playerToken(ctx, i, hx, hy, 26);
          ctx.restore();
        }
        if (crashAt) {
          // a torn paper burst where someone hit
          const cx = OX + crashAt[0] * CELL + 8, cy = OY + crashAt[1] * CELL + 8;
          ctx.save(); boil(ctx, 50, cx, cy, 1.5);
          ctx.beginPath();
          for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, rr = k % 2 ? 16 : 34; ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
          ctx.closePath(); ctx.lineJoin = "round";
          ctx.strokeStyle = C.ink; ctx.lineWidth = 8; ctx.stroke();
          ctx.fillStyle = C.cream; ctx.fill();
          ctx.restore();
        }
      },
    };
  },
};
