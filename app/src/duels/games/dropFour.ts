import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, faceOf, label, paperRect, speedLines, sticker, table, tape, token } from "../draw";
import { sfx } from "../../ui/sound";
import { clock, edges, pad, shake, shards } from "./kit";

// Connect four on a 7 x 6 board: steer your disc over a column and drop it; four in a row takes the round.
const COLS = 7, ROWS = 6, S = 74, BX = 640 - (COLS * S) / 2, BY = 230, SEL_Y = BY - 72;
const colX = (c: number) => BX + c * S + S / 2;
const rowY = (r: number) => BY + r * S + S / 2;
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
/** Seconds each move may take before the disc drops where it hangs. */
const TURN = 7;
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

/** The move clock: a cream strip, the mover's colour burning down; it twitches near the end. */
function timer(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, frac: number, p: 0 | 1): void {
  const f = clamp(frac, 0, 1);
  ctx.save(); boil(ctx, 120 + p, x, y, f < 0.3 ? 2.5 : 0.8);
  paperRect(ctx, x - w / 2, y - 12, w, 24, "cream", 121 + p, true, { rim: 3, ink: 2.5, lift: 5, jag: 2 });
  const iw = (w - 12) * f;
  if (iw > 1) {
    ctx.fillStyle = PLAYER[p].color; ctx.fillRect(x - w / 2 + 6, y - 6, iw, 12);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.strokeRect(x - w / 2 + 6, y - 6, iw, 12);
  }
  ctx.restore();
}

export const dropFour: DuelDef = {
  id: "drop-four",
  title: "Drop Four",
  genre: "Brains",
  line: "Take turns dropping discs. Four in a row wins.",
  firstTo: 2,
  goal: "Drop discs in turn and line up four in a row, column or diagonal. Each move is on a clock; run out twice in a row and you lose the round.",
  keys: [
    [{ keys: ["A", "D"], does: "steer your disc" }, { keys: ["Space", "S"], does: "drop it" }],
    [{ keys: ["←", "→"], does: "steer your disc" }, { keys: ["Enter", "↓"], does: "drop it" }],
  ],
  create(api) {
    const e = edges();
    let grid: number[] = [], round = 0, starter: 0 | 1 = 0, turn: 0 | 1 = 0, turnId = 0, sel = 3;
    let fall: { c: number; r: number; y: number; v: number; bounced: boolean } | null = null;
    let winLine: number[] | null = null, full = false, hold = 0, done = false, now = 0, landK = -1, landAt = -9;
    let left = TURN, lastTick = 0, cpuOn = false, late = [0, 0], moved = [false, false], thudAt = -9, thud = 0, winAt = -9;
    // sounds stay off while the computer plays both sides (the landing's live previews)
    const play = (f: () => void) => { if (!cpuOn) f(); };
    const deal = () => { grid = Array(COLS * ROWS).fill(-1); turn = starter; sel = 3; fall = null; winLine = null; full = false; hold = 0; done = false; turnId++; left = TURN; lastTick = 0; landK = -1; late = [0, 0]; moved = [false, false]; };
    const drop = (c: number) => { fall = { c, r: landing(grid, c), y: SEL_Y, v: 0, bounced: false }; play(() => sfx.whoosh()); };
    // computer player: plan a column, slide over one step at a time, then drop
    const bot = [{ id: -1, target: 3, wait: 0 }, { id: -1, target: 3, wait: 0 }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      if (i === 0) cpuOn = true; // the computer on both sides = a silent preview; vs a person it keeps its sounds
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
        now += dt;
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
          if (fall.v > 600) {
            // a little bounce before it settles; the first knock is the loud one
            if (!fall.bounced) { thud = Math.min(1, fall.v / 2400); thudAt = clock(); play(() => sfx.hit(0.4 + thud * 0.6)); } else play(() => sfx.bounce());
            fall.bounced = true; fall.v *= -0.28; return;
          }
          landK = fall.r * COLS + fall.c; landAt = now;
          grid[landK] = turn; fall = null;
          winLine = four(grid, turn);
          if (winLine) { winAt = clock(); play(() => sfx.score()); }
          if (!winLine && grid.every((v) => v >= 0)) { full = true; api.say("Board full, again"); play(() => sfx.crash()); }
          if (!winLine && !full) { turn = (1 - turn) as 0 | 1; turnId++; left = TURN; lastTick = 0; }
          return;
        }
        const was = sel;
        if (e.hit(turn, "left")) sel = Math.max(0, sel - 1);
        if (e.hit(turn, "right")) sel = Math.min(COLS - 1, sel + 1);
        if (sel !== was) play(() => sfx.tick());
        if ((pads[turn].actionHit || e.hit(turn, "down")) && landing(grid, sel) >= 0) { late[turn] = 0; moved[turn] = true; drop(sel); return; }
        left -= dt;
        const s = Math.ceil(left);
        if (left < 3 && s !== lastTick) { lastTick = s; play(() => sfx.tick()); }
        if (left <= 0) {
          // out of time twice running: that player gives up the round, so standing still can't run it out
          if (++late[turn] >= 2) {
            if (!moved[1 - turn]) { api.say("Nobody's playing: new board"); deal(); return; }
            done = true; play(() => sfx.crash());
            api.point((1 - turn) as 0 | 1, `${PLAYER[turn].name} ran out of time twice`);
            return;
          }
          // out of time once: the disc drops where it hangs (or in the nearest column with room)
          const open = [0, 1, 2, 3, 4, 5, 6].filter((c) => landing(grid, c) >= 0).sort((a, b) => Math.abs(a - sel) - Math.abs(b - sel));
          api.say(`${PLAYER[turn].name} ran out of time`);
          sel = open[0]; drop(sel);
        }
      },
      draw(ctx) {
        table(ctx, 21);
        const moving = !winLine && !full, RW = COLS * S + 48, RH = ROWS * S + 48;
        const [sx, sy] = shake(thudAt, 2 + thud * 3, 0.15), [wx, wy] = shake(winAt, 8, 0.3);
        ctx.save(); ctx.translate(sx + wx, sy + wy);
        // the rivals: whoever's turn it is steps up, with a taped tag and their move clock over their head
        for (const i of [0, 1] as const) {
          const x = i ? 1110 : 170, up = moving && turn === i;
          ctx.save(); boil(ctx, 22 + i, x, 600);
          sticker(ctx, faceOf(i).src, x, up ? 696 : 712, up ? 440 : 420, i ? 0.03 : -0.03);
          ctx.restore();
          if (up) {
            label(ctx, "your move", x, 238, 26, PLAYER[i].paper, C.ink, { rot: i ? 0.05 : -0.05, seed: 24 + i }); tape(ctx, x + (i ? -60 : 60), 222, 64, i ? -0.5 : 0.5, "a");
            if (!fall) timer(ctx, x, 280, 170, left / TURN, i);
          }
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
          token(ctx, x, y, S * 0.37 * (k === landK ? pop(now - landAt) : 1), PLAYER[grid[k]].paper, undefined, 30 + k);
          ctx.restore();
        }
        if (moving && !fall) {
          // where the disc would land: a ghost of it in the open hole, ringed in the mover's colour
          const r = landing(grid, sel);
          if (r >= 0) {
            const x = colX(sel), y = rowY(r);
            ctx.save(); ctx.globalAlpha = 0.35; token(ctx, x, y, S * 0.37, PLAYER[turn].paper, undefined, 84); ctx.restore();
            ctx.save(); ctx.setLineDash([8, 7]); ctx.lineWidth = 4; ctx.strokeStyle = PLAYER[turn].color;
            ctx.beginPath(); ctx.arc(x, y, S * 0.43, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
          }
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
        // the four burst one after another
        if (winLine) winLine.forEach((k, j) => shards(ctx, colX(k % COLS), rowY(Math.floor(k / COLS)), winAt + j * 0.07, 90 + k, 6, 70));
        if (fall) {
          const x = colX(fall.c);
          speedLines(ctx, x, fall.y, 0, fall.v, S * 0.37, 700);
          token(ctx, x, fall.y, S * 0.37, PLAYER[turn].paper, undefined, 80);
        } else if (moving) {
          const x = colX(sel), open = landing(grid, sel) >= 0;
          ctx.save(); boil(ctx, 81, x, SEL_Y, 1.2);
          token(ctx, x, SEL_Y, S * 0.37, PLAYER[turn].paper, undefined, 82);
          ctx.beginPath(); ctx.moveTo(x - 11, SEL_Y + 38); ctx.lineTo(x + 11, SEL_Y + 38); ctx.lineTo(x, SEL_Y + 50); ctx.closePath();
          ctx.lineJoin = "round"; ctx.strokeStyle = C.ink; ctx.lineWidth = 5; ctx.stroke(); ctx.fillStyle = open ? C.cream : C.night3; ctx.fill();
          ctx.restore();
        }
        if (full) label(ctx, "Full board", 640, BY + (ROWS * S) / 2, 48, "cream", C.ink, { rot: -0.04, seed: 83 });
        ctx.restore();
      },
    };
  },
};
