import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, paint, paperRect, playerToken, speedLines, table, token } from "../draw";
import { board, floor, pad } from "./kit";

// Paint the floor. Every cell you roll over turns your colour; most cells after 20 seconds takes the round.
const COLS = 32, ROWS = 16, CELL = 33, OX = 112, OY = 160, BW = COLS * CELL, BH = ROWS * CELL;
const R = 26, SPEED = 330, DASH = 800, DASH_T = 0.16, DASH_CD = 1, ROUND = 20;
interface Body { x: number; y: number; vx: number; vy: number; fx: number; fy: number; cd: number; dash: number; }

export const turf: DuelDef = {
  id: "turf",
  title: "Turf",
  genre: "Brawl",
  line: "Paint more of the floor than your rival.",
  firstTo: 3,
  goal: "Roll over the floor to paint it; most cells after 20 seconds wins.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move and paint" }, { keys: ["Space"], does: "dash" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move and paint" }, { keys: ["Enter"], does: "dash" }],
  ],
  create(api) {
    const grid = new Uint8Array(COLS * ROWS);
    const b: Body[] = [];
    const count = [0, 0];
    let time = 0;
    // computer player: head for the nearest cell that isn't yours (rival cells count as closer), re-aimed a few times a second
    const aim = [0, 1].map(() => ({ x: 0, y: 0, t: 0 }));
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const me = b[i], a = aim[i];
      if (!me) return pad();
      if ((a.t -= dt) <= 0) {
        a.t = 0.2 + Math.random() * 0.2;
        let best = Infinity;
        for (let k = 0; k < grid.length; k++) {
          if (grid[k] === i + 1) continue;
          const cx = OX + (k % COLS) * CELL + CELL / 2, cy = OY + Math.floor(k / COLS) * CELL + CELL / 2;
          const s = Math.hypot(cx - me.x, cy - me.y) - (grid[k] ? 30 : 0) - ((cx - me.x) * me.fx + (cy - me.y) * me.fy) * 0.3 + Math.random() * 40;
          if (s < best) { best = s; a.x = cx; a.y = cy; }
        }
      }
      const ex = a.x - me.x, ey = a.y - me.y, hit = me.cd === 0 && Math.random() < 0.02;
      return pad({ right: ex > 8, left: ex < -8, down: ey > 8, up: ey < -8, action: hit, actionHit: hit });
    };
    const inst = {
      cpu,
      resetRound() {
        grid.fill(0); count[0] = count[1] = 0; time = 0;
        b[0] = { x: OX + 120, y: OY + BH / 2, vx: 0, vy: 0, fx: 1, fy: 0, cd: 0, dash: 0 };
        b[1] = { x: OX + BW - 120, y: OY + BH / 2, vx: 0, vy: 0, fx: -1, fy: 0, cd: 0, dash: 0 };
      },
      update(dt: number, pads: [PadState, PadState]) {
        for (const i of [0, 1] as const) {
          const o = b[i], p = pads[i];
          const ix = (p.right ? 1 : 0) - (p.left ? 1 : 0), iy = (p.down ? 1 : 0) - (p.up ? 1 : 0), l = Math.hypot(ix, iy);
          if (l) { o.fx = ix / l; o.fy = iy / l; }
          o.cd = Math.max(0, o.cd - dt); o.dash = Math.max(0, o.dash - dt);
          if (p.actionHit && o.cd === 0) { o.cd = DASH_CD; o.dash = DASH_T; }
          const s = o.dash > 0 ? DASH : l ? SPEED : 0, ux = o.dash > 0 || !l ? o.fx : ix / l, uy = o.dash > 0 || !l ? o.fy : iy / l;
          const k = Math.min(1, dt * (o.dash > 0 ? 30 : 10));
          o.vx += (ux * s - o.vx) * k; o.vy += (uy * s - o.vy) * k;
          o.x = clamp(o.x + o.vx * dt, OX + R, OX + BW - R); o.y = clamp(o.y + o.vy * dt, OY + R, OY + BH - R);
          // a brush about half a cell wide either side of the token's centre
          for (const [sx, sy] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) {
            const cx = Math.floor((o.x + sx - OX) / CELL), cy = Math.floor((o.y + sy - OY) / CELL);
            if (cx >= 0 && cy >= 0 && cx < COLS && cy < ROWS) grid[cy * COLS + cx] = i + 1;
          }
        }
        const dx = b[1].x - b[0].x, dy = b[1].y - b[0].y, d = Math.hypot(dx, dy);
        if (d < R * 2 && d > 0.01) { const m = (R * 2 - d) / 2; b[0].x -= (dx / d) * m; b[0].y -= (dy / d) * m; b[1].x += (dx / d) * m; b[1].y += (dy / d) * m; }
        count[0] = count[1] = 0;
        for (let k = 0; k < grid.length; k++) if (grid[k]) count[grid[k] - 1]++;
        time += dt;
        if (time >= ROUND) {
          if (count[0] === count[1]) { api.say("Dead even. Paint it again!"); inst.resetRound(); return; }
          const w = count[0] > count[1] ? 0 : 1;
          api.point(w, `${PLAYER[w].name} holds more turf`);
          return;
        }
      },
      draw(ctx: CanvasRenderingContext2D) {
        table(ctx, 71);
        board(ctx, OX - 12, OY - 12, BW + 24, BH + 24, 72);
        floor(ctx, OX, OY, BW, BH, "road", 72);
        // painted cells: an ink square with a paper tile inset, two passes so it stays cheap
        ctx.save(); boil(ctx, 73, 640, OY + BH / 2, 0.5);
        ctx.fillStyle = C.ink;
        for (let k = 0; k < grid.length; k++) if (grid[k]) ctx.fillRect(OX + (k % COLS) * CELL, OY + Math.floor(k / COLS) * CELL, CELL, CELL);
        for (const v of [1, 2]) {
          paint(ctx, PLAYER[v - 1].paper, OX, OY);
          for (let k = 0; k < grid.length; k++) if (grid[k] === v) ctx.fillRect(OX + (k % COLS) * CELL + 2, OY + Math.floor(k / COLS) * CELL + 2, CELL - 4, CELL - 4);
        }
        // thin cream grout so every cell reads as a tile
        ctx.strokeStyle = "rgba(243,230,207,0.16)"; ctx.lineWidth = 1.5; ctx.beginPath();
        for (let x = 1; x < COLS; x++) { ctx.moveTo(OX + x * CELL, OY + 2); ctx.lineTo(OX + x * CELL, OY + BH - 2); }
        for (let y = 1; y < ROWS; y++) { ctx.moveTo(OX + 2, OY + y * CELL); ctx.lineTo(OX + BW - 2, OY + y * CELL); }
        ctx.stroke();
        ctx.restore();
        for (const i of [0, 1] as const) {
          const o = b[i];
          ctx.save(); boil(ctx, 80 + i, o.x, o.y);
          speedLines(ctx, o.x, o.y, o.vx, o.vy, R, 500);
          playerToken(ctx, i, o.x, o.y, R);
          ctx.restore();
        }
        // tally bar: one paper strip, orange share from the left, lime share from the right, bare cream in between
        const sw = 560, x0 = 640 - sw / 2, inner = sw - 8, f = clamp(1 - time / ROUND, 0, 1);
        paperRect(ctx, x0, 114, sw, 24, "cream", 74, true, { rim: 3, ink: 2.5, lift: 4, jag: 2 });
        paint(ctx, PLAYER[0].paper, x0, 114); ctx.fillRect(x0 + 4, 118, (inner * count[0]) / grid.length, 16);
        paint(ctx, PLAYER[1].paper, x0, 114); ctx.fillRect(x0 + 4 + inner - (inner * count[1]) / grid.length, 118, (inner * count[1]) / grid.length, 16);
        ctx.fillStyle = C.ink; ctx.fillRect(639, 110, 3, 32);
        // round clock: a punched disc whose ink wedge shrinks as time runs out
        const cx = x0 + sw + 36;
        token(ctx, cx, 126, 15, "cream", undefined, 78);
        if (f > 0) {
          ctx.fillStyle = f < 0.25 ? C.orange : C.ink;
          ctx.beginPath(); ctx.moveTo(cx, 126); ctx.arc(cx, 126, 11, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.closePath(); ctx.fill();
        }
      },
    };
    return inst;
  },
};
