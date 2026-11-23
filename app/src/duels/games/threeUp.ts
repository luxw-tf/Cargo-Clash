import { DuelDef } from "../types";
import { C, PLAYER, boil, label, paint, paperRect, rng, sticker, table, tape, faceOf } from "../draw";

// Noughts and crosses where you only ever hold three pieces: placing a fourth removes your oldest.
const SIZE = 150, GX = 640 - SIZE * 1.5, GY = 400 - SIZE * 1.5;
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

export const threeUp: DuelDef = {
  id: "three-up",
  title: "Three Up",
  genre: "Brains",
  line: "Three in a row, but your oldest piece keeps vanishing.",
  firstTo: 3,
  goal: "Get three in a row; placing a fourth piece removes your oldest.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "aim" }, { keys: ["Space"], does: "place a piece" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "aim" }, { keys: ["Enter"], does: "place a piece" }],
  ],
  create(api) {
    let board: (0 | 1 | -1)[] = [];
    const placed: number[][] = [[], []];
    let turn: 0 | 1 = 0, starter: 0 | 1 = 0, cursor = 4, moveCd = 0, winLine: number[] | null = null;

    return {
      resetRound() {
        board = Array(9).fill(-1); placed[0] = []; placed[1] = [];
        turn = starter; starter = (1 - starter) as 0 | 1; cursor = 4; winLine = null;
      },
      update(dt, pads) {
        if (winLine) return;
        const p = pads[turn];
        moveCd = Math.max(0, moveCd - dt);
        if (moveCd === 0) {
          let c = cursor;
          if (p.left && c % 3 > 0) c--; else if (p.right && c % 3 < 2) c++;
          else if (p.up && c > 2) c -= 3; else if (p.down && c < 6) c += 3;
          if (c !== cursor) { cursor = c; moveCd = 0.16; }
        }
        if (p.actionHit && board[cursor] === -1) {
          if (placed[turn].length === 3) { const old = placed[turn].shift()!; board[old] = -1; }
          board[cursor] = turn; placed[turn].push(cursor);
          const line = LINES.find((l) => l.every((k) => board[k] === turn));
          if (line) { winLine = line; api.point(turn, `${PLAYER[turn].name} lines up three`); return; }
          turn = (1 - turn) as 0 | 1;
        }
      },
      draw(ctx) {
        table(ctx, 10);
        const cell = (k: number) => [GX + (k % 3) * SIZE + SIZE / 2, GY + Math.floor(k / 3) * SIZE + SIZE / 2];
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
        for (let k = 0; k < 9; k++) {
          const v = board[k];
          if (v === -1) continue;
          const [cx, cy] = cell(k);
          // the piece that will vanish next is faded, so both players can plan around it
          const doomed = placed[v].length === 3 && placed[v][0] === k && v === turn;
          ctx.save(); boil(ctx, 80 + k, cx, cy);
          ctx.globalAlpha = doomed ? 0.4 : 1;
          if (v === 0) {
            // X: two crossed strips of orange paper
            for (const a of [Math.PI / 4, -Math.PI / 4]) {
              ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
              paperRect(ctx, -54, -13, 108, 26, PLAYER[0].paper, 90 + k + (a > 0 ? 0 : 50), true, { rim: 4, ink: 3, lift: 6, jag: 3 });
              ctx.restore();
            }
          } else {
            // O: a punched ring of lime paper
            const ring = (dy: number, ro = 50, ri = 24) => { ctx.beginPath(); ctx.arc(cx, cy + dy, ro, 0, Math.PI * 2); ctx.moveTo(cx + ri, cy + dy); ctx.arc(cx, cy + dy, ri, 0, Math.PI * 2, true); };
            ring(6); ctx.fillStyle = C.shadow; ctx.fill();
            ring(0, 55, 19); ctx.fillStyle = C.cream; ctx.fill("evenodd");
            ring(0); paint(ctx, PLAYER[1].paper, cx - 50, cy - 50); ctx.fill("evenodd");
            ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.stroke();
          }
          if (doomed) { ctx.globalAlpha = 1; label(ctx, "next out", cx, cy + 58, 15, "cream", C.ink, { font: "type", rot: -0.05, seed: k }); }
          ctx.restore();
        }
        if (winLine) {
          const [ax, ay] = cell(winLine[0]), [bx, by] = cell(winLine[2]);
          ctx.save(); boil(ctx, 99, 640, 400, 1.5);
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
          ctx.strokeStyle = C.cream; ctx.lineWidth = 24; ctx.stroke();
          ctx.strokeStyle = C.ink; ctx.lineWidth = 14; ctx.stroke();
          ctx.restore();
        } else {
          const [cx, cy] = cell(cursor);
          ctx.save(); boil(ctx, 98, cx, cy, 1.2);
          // cursor: four paper corner brackets in the mover's colour
          const h = SIZE / 2 - 12, l = 30;
          ctx.lineCap = "round"; ctx.lineJoin = "round";
          for (const [w, c] of [[16, C.ink], [9, PLAYER[turn].color]] as const) {
            ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
            for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
              ctx.moveTo(cx + sx * h, cy + sy * (h - l)); ctx.lineTo(cx + sx * h, cy + sy * h); ctx.lineTo(cx + sx * (h - l), cy + sy * h);
            }
            ctx.stroke();
          }
          ctx.restore();
          label(ctx, `${PLAYER[turn].name}'s turn`, 640, GY - 76, 34, PLAYER[turn].paper, C.ink, { rot: turn ? 0.025 : -0.025, seed: 7 + turn });
        }
      },
    };
  },
};
