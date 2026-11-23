import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, faceOf, label, paperRect, speedLines, sticker, table, tape, token } from "../draw";
import { edges, pad } from "./kit";

// Connect four on a 7 x 6 board: steer your disc over a column and drop it; four in a row takes the round.
const COLS = 7, ROWS = 6, S = 74, BX = 640 - (COLS * S) / 2, BY = 230, SEL_Y = BY - 72;
const colX = (c: number) => BX + c * S + S / 2;
const rowY = (r: number) => BY + r * S + S / 2;
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
/** A quick 0.15 s scale pop, u seconds after the moment. */
const pop = (u: number) => (u >= 0 && u < 0.15 ? 1 + 0.15 * Math.sin((u / 0.15) * Math.PI) : 1);

/** The four cells of a line for player p, or null. */
function four(g: number[], p: number): number[] | null {
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) for (const [dr, dc] of DIRS) {
    const cells = [0, 1, 2, 3].map((k) => [r + dr * k, c + dc * k]);
    if (cells.every(([rr, cc]) => rr < ROWS && cc >= 0 && cc < COLS && g[rr * COLS + cc] === p)) return cells.map(([rr, cc]) => rr * COLS + cc);
  }
  return null;
}
/** Row a disc dropped in column c would land on, or -1 if the column is full. */
function landing(g: number[], c: number): number {
  for (let r = ROWS - 1; r >= 0; r--) if (g[r * COLS + c] < 0) return r;
  return -1;
}
/** Computer's column: win if it can, else block, else lean to the centre (and now and then just guess). */
function choose(g: number[], p: number): number {
  const open = [0, 1, 2, 3, 4, 5, 6].filter((c) => landing(g, c) >= 0);
  if (Math.random() < 0.15) return open[Math.floor(Math.random() * open.length)];
  const winFor = (q: number) => open.find((c) => { const h = g.slice(); h[landing(g, c) * COLS + c] = q; return four(h, q) !== null; });
  const w = winFor(p) ?? (Math.random() < 0.75 ? winFor(1 - p) : undefined);
  if (w !== undefined) return w;
  return open.map((c) => ({ c, s: 4 - Math.abs(c - 3) + Math.random() * 2.5 })).sort((a, b) => b.s - a.s)[0].c;
}

export const dropFour: DuelDef = {
  id: "drop-four",
  title: "Drop Four",
  genre: "Brains",
  line: "Take turns dropping discs. Four in a row wins.",
  firstTo: 2,
  goal: "Drop discs in turn and line up four of yours in a row, column or diagonal.",
  keys: [
    [{ keys: ["A", "D"], does: "steer your disc" }, { keys: ["Space", "S"], does: "drop it" }],
    [{ keys: ["←", "→"], does: "steer your disc" }, { keys: ["Enter", "↓"], does: "drop it" }],
  ],
  create(api) {
    const e = edges();
    let grid: number[] = [], round = 0, starter: 0 | 1 = 0, turn: 0 | 1 = 0, turnId = 0, sel = 3;
    let fall: { c: number; r: number; y: number; v: number } | null = null;
    let winLine: number[] | null = null, full = false, hold = 0, done = false, clock = 0, landK = -1, landAt = -9;
    const deal = () => { grid = Array(COLS * ROWS).fill(-1); turn = starter; sel = 3; fall = null; winLine = null; full = false; hold = 0; done = false; turnId++; };
    // computer player: plan a column, slide over one step at a time, then drop
    const bot = [{ id: -1, target: 3, wait: 0 }, { id: -1, target: 3, wait: 0 }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const b = bot[i], o = pad();
      if (i !== turn || fall || winLine || full || done) return o;
      if (b.id !== turnId) { b.id = turnId; b.target = choose(grid, i); b.wait = 0.15 + Math.random() * 0.25; }
      if ((b.wait -= dt) > 0) return o;
      b.wait = 0.08;
      if (sel < b.target) o.right = true; else if (sel > b.target) o.left = true; else o.actionHit = true;
      return o;
    };
    return {
      cpu,
      resetRound() { round++; starter = round % 2 === 1 ? 0 : 1; deal(); },
      update(dt, pads) {
        e.step(pads);
        clock += dt;
        if (done) return;
        if (winLine || full) {
          hold += dt;
          if (winLine && hold >= 0.8) { done = true; api.point(turn, `${PLAYER[turn].name} lines up four`); }
          else if (full && hold >= 1.3) deal();
          return;
        }
        if (fall) {
          fall.v += 5200 * dt; fall.y += fall.v * dt;
          if (fall.y < rowY(fall.r)) return;
          fall.y = rowY(fall.r);
          if (fall.v > 600) { fall.v *= -0.28; return; } // a little bounce before it settles
          landK = fall.r * COLS + fall.c; landAt = clock;
          grid[landK] = turn; fall = null;
          winLine = four(grid, turn);
          if (!winLine && grid.every((v) => v >= 0)) { full = true; api.say("Board full, again"); }
          if (!winLine && !full) { turn = (1 - turn) as 0 | 1; turnId++; }
          return;
        }
        if (e.hit(turn, "left")) sel = Math.max(0, sel - 1);
        if (e.hit(turn, "right")) sel = Math.min(COLS - 1, sel + 1);
        const r = landing(grid, sel);
        if ((pads[turn].actionHit || e.hit(turn, "down")) && r >= 0) fall = { c: sel, r, y: SEL_Y, v: 0 };
      },
      draw(ctx) {
        table(ctx, 21);
        const moving = !winLine && !full, RW = COLS * S + 48, RH = ROWS * S + 48;
        // the rivals: whoever's turn it is steps up, with a taped tag over their head
        for (const i of [0, 1] as const) {
          const x = i ? 1110 : 170, up = moving && turn === i;
          ctx.save(); boil(ctx, 22 + i, x, 600);
          sticker(ctx, faceOf(i).src, x, up ? 696 : 712, up ? 440 : 420, i ? 0.03 : -0.03);
          ctx.restore();
          if (up) { label(ctx, "your move", x, 238, 26, PLAYER[i].paper, C.ink, { rot: i ? 0.05 : -0.05, seed: 24 + i }); tape(ctx, x + (i ? -60 : 60), 222, 64, i ? -0.5 : 0.5, "a"); }
        }
        // the rack: a corrugated board with punched holes showing the dark behind
        ctx.save(); boil(ctx, 26, 640, BY + RH / 2, 0.6);
        paperRect(ctx, BX - 24, BY - 24, RW, RH, "corrugated", 26, true, { rim: 6, ink: 4, lift: 14, grain: 0.2 });
        for (let k = 0; k < COLS * ROWS; k++) {
          ctx.beginPath(); ctx.arc(colX(k % COLS), rowY(Math.floor(k / COLS)), S * 0.36, 0, Math.PI * 2);
          ctx.strokeStyle = C.cream; ctx.lineWidth = 6; ctx.stroke();
          ctx.fillStyle = C.night; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2.5; ctx.stroke();
        }
        tape(ctx, BX - 10, BY - 26, 110, -0.5, "a");
        tape(ctx, BX + RW - 38, BY - 26, 110, 0.5, "b");
        ctx.restore();
        for (let k = 0; k < COLS * ROWS; k++) {
          if (grid[k] < 0) continue;
          const x = colX(k % COLS), y = rowY(Math.floor(k / COLS));
          ctx.save(); boil(ctx, 30 + k, x, y);
          token(ctx, x, y, S * 0.37 * (k === landK ? pop(clock - landAt) : 1), PLAYER[grid[k]].paper, undefined, 30 + k);
          ctx.restore();
        }
        if (winLine && Math.floor(hold * 6) % 2 === 0) {
          // circle the winning four in ink, on a cream cut line
          const a = winLine[0], b = winLine[3], ax = colX(a % COLS), ay = rowY(Math.floor(a / COLS));
          const len = Math.hypot(colX(b % COLS) - ax, rowY(Math.floor(b / COLS)) - ay), R = S * 0.48;
          ctx.save(); boil(ctx, 77, ax, ay, 1.4);
          ctx.translate(ax, ay); ctx.rotate(Math.atan2(rowY(Math.floor(b / COLS)) - ay, colX(b % COLS) - ax));
          ctx.beginPath(); ctx.arc(0, 0, R, Math.PI / 2, Math.PI * 1.5); ctx.arc(len, 0, R, -Math.PI / 2, Math.PI / 2); ctx.closePath();
          ctx.strokeStyle = C.cream; ctx.lineWidth = 14; ctx.stroke();
          ctx.strokeStyle = C.ink; ctx.lineWidth = 7; ctx.stroke();
          ctx.restore();
        }
        if (fall) {
          const x = colX(fall.c);
          speedLines(ctx, x, fall.y, 0, fall.v, S * 0.37, 700);
          token(ctx, x, fall.y, S * 0.37, PLAYER[turn].paper, undefined, 80);
        } else if (moving) {
          const x = colX(sel);
          ctx.save(); boil(ctx, 81, x, SEL_Y, 1.2);
          token(ctx, x, SEL_Y, S * 0.37, PLAYER[turn].paper, undefined, 82);
          ctx.beginPath(); ctx.moveTo(x - 11, SEL_Y + 38); ctx.lineTo(x + 11, SEL_Y + 38); ctx.lineTo(x, SEL_Y + 50); ctx.closePath();
          ctx.lineJoin = "round"; ctx.strokeStyle = C.ink; ctx.lineWidth = 5; ctx.stroke(); ctx.fillStyle = C.cream; ctx.fill();
          ctx.restore();
        }
        if (full) label(ctx, "Full board", 640, BY + (ROWS * S) / 2, 48, "cream", C.ink, { rot: -0.04, seed: 83 });
      },
    };
  },
};
