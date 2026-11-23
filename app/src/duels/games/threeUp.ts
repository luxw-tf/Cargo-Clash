import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, label, paint, paperRect, rng, sticker, table, tape, faceOf } from "../draw";
import { sfx } from "../../ui/sound";
import { clock, pad, popScale, shake, shards } from "./kit";

// Noughts and crosses where you only ever hold three pieces: placing a fourth removes your oldest.
const SIZE = 150, GX = 640 - SIZE * 1.5, GY = 400 - SIZE * 1.5;
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
/** Seconds each move may take before the piece goes down on its own. */
const TURN = 6;
const cell = (k: number) => [GX + (k % 3) * SIZE + SIZE / 2, GY + Math.floor(k / 3) * SIZE + SIZE / 2];

type Board = (0 | 1 | -1)[];
/** The board after player p places at k (their oldest piece goes if they already hold three). */
function after(board: Board, placed: number[][], p: 0 | 1, k: number): Board {
  const b = board.slice();
  if (placed[p].length === 3) b[placed[p][0]] = -1;
  b[k] = p;
  return b;
}
const lineFor = (b: Board, p: number) => LINES.find((l) => l.every((k) => b[k] === p)) ?? null;

/** Computer's cell: take a win, usually block one, else favour the centre and corners. */
function choose(board: Board, placed: number[][], p: 0 | 1): number {
  const open = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((k) => board[k] === -1);
  const q = (1 - p) as 0 | 1;
  const win = open.find((k) => lineFor(after(board, placed, p, k), p));
  if (win !== undefined && Math.random() < 0.9) return win;
  const block = open.find((k) => lineFor(after(board, placed, q, k), q));
  if (block !== undefined && Math.random() < 0.7) return block;
  return open.map((k) => ({ k, s: (k === 4 ? 3 : k % 2 === 0 ? 2 : 1) + Math.random() * 2.5 })).sort((a, b) => b.s - a.s)[0].k;
}

/** X: two crossed strips of orange paper. O: a punched ring of lime paper. */
function piece(ctx: CanvasRenderingContext2D, v: 0 | 1, cx: number, cy: number, k: number): void {
  if (v === 0) {
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      paperRect(ctx, -54, -13, 108, 26, PLAYER[0].paper, 90 + k + (a > 0 ? 0 : 50), true, { rim: 4, ink: 3, lift: 6, jag: 3 });
      ctx.restore();
    }
  } else {
    const ring = (dy: number, ro = 50, ri = 24) => { ctx.beginPath(); ctx.arc(cx, cy + dy, ro, 0, Math.PI * 2); ctx.moveTo(cx + ri, cy + dy); ctx.arc(cx, cy + dy, ri, 0, Math.PI * 2, true); };
    ring(6); ctx.fillStyle = C.shadow; ctx.fill();
    ring(0, 55, 19); ctx.fillStyle = C.cream; ctx.fill("evenodd");
    ring(0); paint(ctx, PLAYER[1].paper, cx - 50, cy - 50); ctx.fill("evenodd");
    ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.stroke();
  }
}

/** The move clock: a cream strip taped to the board, the mover's colour burning down; it twitches near the end. */
function timer(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, frac: number, p: 0 | 1): void {
  const f = clamp(frac, 0, 1), late = f < 0.3;
  ctx.save(); boil(ctx, 120 + p, x, y, late ? 2.5 : 0.8);
  paperRect(ctx, x - w / 2, y - 12, w, 24, "cream", 121, true, { rim: 3, ink: 2.5, lift: 5, jag: 2 });
  const iw = (w - 12) * f;
  if (iw > 1) {
    ctx.fillStyle = PLAYER[p].color; ctx.fillRect(x - w / 2 + 6, y - 6, iw, 12);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.strokeRect(x - w / 2 + 6, y - 6, iw, 12);
  }
  ctx.restore();
}

export const threeUp: DuelDef = {
  id: "three-up",
  title: "Three Up",
  genre: "Brains",
  line: "Three in a row, but your oldest piece keeps vanishing.",
  firstTo: 3,
  goal: "Get three in a row; placing a fourth piece removes your oldest. Each move is on a clock: miss it and you lose the turn, twice in a row and you lose the round.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "aim" }, { keys: ["Space"], does: "place a piece" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "aim" }, { keys: ["Enter"], does: "place a piece" }],
  ],
  create(api) {
    let board: Board = [];
    const placed: number[][] = [[], []];
    let turn: 0 | 1 = 0, starter: 0 | 1 = 0, cursor = 4, moveCd = 0, winLine: number[] | null = null;
    let left = TURN, turnId = 0, lastTick = 0, cpuOn = false;
    /** Timeouts in a row per player, and whether each has placed a piece themself this round. */
    let late = [0, 0], moved = [false, false];
    let placeK = -1, placeAt = -9, gone = { k: -1, at: -9, seed: 1 }, winAt = -9;
    // sounds stay off while the computer plays both sides (the landing's live previews)
    const play = (f: () => void) => { if (!cpuOn) f(); };

    const place = (k: number) => {
      if (placed[turn].length === 3) {
        const old = placed[turn].shift()!; board[old] = -1;
        gone = { k: old, at: clock(), seed: old * 7 + turnId };
        play(() => sfx.whoosh());
      }
      board[k] = turn; placed[turn].push(k);
      placeK = k; placeAt = clock();
      play(() => sfx.pickup());
      const line = lineFor(board, turn);
      if (line) { winLine = line; winAt = clock(); play(() => { sfx.hit(1); sfx.score(); }); api.point(turn, `${PLAYER[turn].name} lines up three`); return; }
      turn = (1 - turn) as 0 | 1; turnId++; left = TURN; lastTick = 0;
    };

    // computer player: think, walk the cursor over one cell at a time, then place
    const bot = [{ id: -1, target: 4, wait: 0 }, { id: -1, target: 4, wait: 0 }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      if (i === 0) cpuOn = true; // the computer on both sides = a silent preview; vs a person it keeps its sounds
      const b = bot[i], o = pad();
      if (i !== turn || winLine) return o;
      if (b.id !== turnId) { b.id = turnId; b.target = choose(board, placed, i); b.wait = 0.35 + Math.random() * 0.7; }
      if ((b.wait -= dt) > 0) return o;
      const [c, t] = [cursor, b.target];
      if (c % 3 < t % 3) o.right = true; else if (c % 3 > t % 3) o.left = true;
      else if (c < t) o.down = true; else if (c > t) o.up = true;
      else { o.action = o.actionHit = true; b.wait = 0.3; return o; }
      b.wait = 0.17;
      return o;
    };

    return {
      cpu,
      resetRound() {
        board = Array(9).fill(-1); placed[0] = []; placed[1] = [];
        turn = starter; starter = (1 - starter) as 0 | 1; cursor = 4; winLine = null;
        left = TURN; turnId++; lastTick = 0; placeK = -1; late = [0, 0]; moved = [false, false];
      },
      update(dt, pads) {
        if (winLine) return;
        const p = pads[turn];
        moveCd = Math.max(0, moveCd - dt);
        if (moveCd === 0) {
          let c = cursor;
          if (p.left && c % 3 > 0) c--; else if (p.right && c % 3 < 2) c++;
          else if (p.up && c > 2) c -= 3; else if (p.down && c < 6) c += 3;
          if (c !== cursor) { cursor = c; moveCd = 0.16; play(() => sfx.tick()); }
        }
        if (p.actionHit && board[cursor] === -1) { late[turn] = 0; moved[turn] = true; place(cursor); return; }
        left -= dt;
        // the last two seconds tick down out loud
        const s = Math.ceil(left);
        if (left < 2 && s !== lastTick) { lastTick = s; play(() => sfx.tick()); }
        if (left <= 0) {
          // out of time: no piece (a random one could line up three for a player who isn't playing), the turn
          // passes; twice running gives up the round, or deals a fresh board if neither player is moving
          if (++late[turn] >= 2) {
            if (!moved[1 - turn]) { api.say("Nobody's playing: new board"); board = Array(9).fill(-1); placed[0] = []; placed[1] = []; late = [0, 0]; }
            else {
              winLine = []; winAt = clock(); play(() => sfx.crash());
              api.point((1 - turn) as 0 | 1, `${PLAYER[turn].name} ran out of time twice`);
              return;
            }
          } else api.say(`${PLAYER[turn].name} ran out of time: turn skipped`);
          turn = (1 - turn) as 0 | 1; turnId++; left = TURN; lastTick = 0;
        }
      },
      draw(ctx) {
        table(ctx, 10);
        const [sx, sy] = shake(winAt, 9, 0.3);
        ctx.save(); ctx.translate(sx, sy);
        // the two players stand either side; whoever's turn it is steps up
        const mover = winLine ? -1 : turn;
        for (const i of [0, 1] as const) {
          const x = i === 0 ? 200 : 1090, up = mover === i;
          ctx.save(); boil(ctx, 70 + i, x, 640);
          ctx.globalAlpha = up || mover === -1 ? 1 : 0.55;
          sticker(ctx, faceOf(i).src, x, up ? 650 : 668, up ? 390 : 360, i ? 0.04 : -0.04);
          ctx.restore();
        }
        ctx.save(); boil(ctx, 21, 640, 400, 0.6);
        paperRect(ctx, GX - 40, GY - 40, SIZE * 3 + 80, SIZE * 3 + 80, "cream", 21, true, { rim: 6, ink: 4, lift: 10 });
        tape(ctx, GX - 30, GY - 34, 120, -0.6, "a");
        tape(ctx, GX + SIZE * 3 + 30, GY - 34, 120, 0.6, "b");
        // hand-drawn ink grid
        const r = rng(5);
        ctx.strokeStyle = C.ink; ctx.lineWidth = 8; ctx.lineCap = "round";
        for (let i = 1; i < 3; i++) {
          const w = () => (r() - 0.5) * 8;
          ctx.beginPath(); ctx.moveTo(GX + i * SIZE + w(), GY + 12); ctx.quadraticCurveTo(GX + i * SIZE + w(), GY + SIZE * 1.5, GX + i * SIZE + w(), GY + SIZE * 3 - 12); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(GX + 12, GY + i * SIZE + w()); ctx.quadraticCurveTo(GX + SIZE * 1.5, GY + i * SIZE + w(), GX + SIZE * 3 - 12, GY + i * SIZE + w()); ctx.stroke();
        }
        ctx.restore();
        // ghost of the piece the mover would place here
        if (!winLine && board[cursor] === -1) {
          const [cx, cy] = cell(cursor);
          ctx.save(); ctx.globalAlpha = 0.28; piece(ctx, turn, cx, cy, cursor); ctx.restore();
        }
        for (let k = 0; k < 9; k++) {
          const v = board[k];
          if (v === -1) continue;
          const [cx, cy] = cell(k);
          // the piece each player loses on their next move is faded, so both can plan around it
          const doomed = !winLine && placed[v].length === 3 && placed[v][0] === k;
          const s = k === placeK ? popScale(placeAt, 0.3) : 1;
          ctx.save(); boil(ctx, 80 + k, cx, cy);
          if (s !== 1) { ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy); }
          ctx.globalAlpha = doomed ? (v === turn ? 0.4 : 0.7) : 1;
          piece(ctx, v, cx, cy, k);
          if (doomed && v === turn) { ctx.globalAlpha = 1; label(ctx, "next out", cx, cy + 58, 15, "cream", C.ink, { font: "type", rot: -0.05, seed: k }); }
          ctx.restore();
        }
        if (gone.k >= 0) { const [gx, gy] = cell(gone.k); shards(ctx, gx, gy, gone.at, gone.seed, 7, 70); }
        if (winLine) {
          if (!winLine.length) {} // a forfeit: nothing to strike through
          else {
          // the strike-through draws itself across the three
          const [ax, ay] = cell(winLine[0]), [bx, by] = cell(winLine[2]), f = clamp((clock() - winAt) / 0.22, 0, 1);
          ctx.save(); boil(ctx, 99, 640, 400, 1.5);
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + (bx - ax) * f, ay + (by - ay) * f);
          ctx.strokeStyle = C.cream; ctx.lineWidth = 24; ctx.stroke();
          ctx.strokeStyle = C.ink; ctx.lineWidth = 14; ctx.stroke();
          ctx.restore();
          shards(ctx, bx, by, winAt + 0.2, 31 + winLine[1], 11, 120);
          }
        } else {
          const [cx, cy] = cell(cursor), free = board[cursor] === -1;
          ctx.save(); boil(ctx, 98, cx, cy, 1.2);
          // cursor: four paper corner brackets in the mover's colour (plain ink over a taken cell)
          const h = SIZE / 2 - 12, l = 30;
          ctx.lineCap = "round"; ctx.lineJoin = "round";
          for (const [w, c] of [[16, C.ink], [9, free ? PLAYER[turn].color : C.cream]] as const) {
            ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
            for (const [sx2, sy2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
              ctx.moveTo(cx + sx2 * h, cy + sy2 * (h - l)); ctx.lineTo(cx + sx2 * h, cy + sy2 * h); ctx.lineTo(cx + sx2 * (h - l), cy + sy2 * h);
            }
            ctx.stroke();
          }
          ctx.restore();
          label(ctx, `${PLAYER[turn].name}'s turn`, 640, GY - 82, 34, PLAYER[turn].paper, C.ink, { rot: turn ? 0.025 : -0.025, seed: 7 + turn });
          timer(ctx, 640, GY - 36, 220, left / TURN, turn);
        }
        ctx.restore();
      },
    };
  },
};
