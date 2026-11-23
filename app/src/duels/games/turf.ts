import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, caps, clamp, paint, paperRect, playerToken, speedLines, table, token } from "../draw";
import { board, clock, floor, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

// Paint the floor. Every cell you roll over turns your colour; most cells after 15 seconds takes the round,
// or lead by a quarter of the floor to win it early. Dash into your rival to knock them back and stun them.
const COLS = 32, ROWS = 16, CELL = 33, OX = 112, OY = 160, BW = COLS * CELL, BH = ROWS * CELL;
const R = 26, SPEED = 330, DASH = 800, DASH_T = 0.16, DASH_CD = 1, ROUND = 15, STUN = 0.7, KO = Math.round((COLS * ROWS) / 4);
interface Body { x: number; y: number; vx: number; vy: number; fx: number; fy: number; cd: number; dash: number; stun: number; pop: number; }

// sounds only in a real duel, never from the landing's live previews
const loud = () => typeof document === "undefined" || !document.documentElement.classList.contains("on-home");

export const turf: DuelDef = {
  id: "turf",
  title: "Turf",
  genre: "Brawl",
  line: "Paint more of the floor than your rival.",
  firstTo: 3,
  goal: "Roll over the floor to paint it; most cells after 15 seconds wins. Dash into your rival to stun them.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move and paint" }, { keys: ["Space"], does: "dash, stuns on a hit" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move and paint" }, { keys: ["Enter"], does: "dash, stuns on a hit" }],
  ],
  create(api) {
    const grid = new Uint8Array(COLS * ROWS);
    const b: Body[] = [];
    const count = [0, 0];
    let time = 0, bumpAt = -9, bumpX = 0, bumpY = 0;
    // rival cells just painted over flash cream for a moment
    let flips: { k: number; t: number }[] = [];
    // computer player: head for the nearest cell that isn't yours (rival cells count as closer), re-aimed a few times a second
    const aim = [0, 1].map(() => ({ x: 0, y: 0, t: 0 }));
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const me = b[i], them = b[1 - i], a = aim[i];
      if (!me || !them) return pad();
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
      // dash at a close rival who is roughly ahead, otherwise now and then to paint faster
      const dx = them.x - me.x, dy = them.y - me.y, d = Math.hypot(dx, dy) || 1;
      const bump = d < 150 && (dx * me.fx + dy * me.fy) / d > 0.85 && them.stun === 0;
      const ex = a.x - me.x, ey = a.y - me.y, hit = me.cd === 0 && Math.random() < (bump ? 0.12 : 0.02);
      return pad({ right: ex > 8, left: ex < -8, down: ey > 8, up: ey < -8, action: hit, actionHit: hit });
    };
    const inst = {
      cpu,
      resetRound() {
        grid.fill(0); count[0] = count[1] = 0; time = 0; flips = [];
        b[0] = { x: OX + 120, y: OY + BH / 2, vx: 0, vy: 0, fx: 1, fy: 0, cd: 0, dash: 0, stun: 0, pop: -9 };
        b[1] = { x: OX + BW - 120, y: OY + BH / 2, vx: 0, vy: 0, fx: -1, fy: 0, cd: 0, dash: 0, stun: 0, pop: -9 };
      },
      update(dt: number, pads: [PadState, PadState]) {
        for (const i of [0, 1] as const) {
          const o = b[i], p = pads[i];
          o.stun = Math.max(0, o.stun - dt);
          // stunned: no steering, the knock just slides you
          const ix = o.stun ? 0 : (p.right ? 1 : 0) - (p.left ? 1 : 0), iy = o.stun ? 0 : (p.down ? 1 : 0) - (p.up ? 1 : 0), l = Math.hypot(ix, iy);
          if (l) { o.fx = ix / l; o.fy = iy / l; }
          o.cd = Math.max(0, o.cd - dt); o.dash = Math.max(0, o.dash - dt);
          if (p.actionHit && o.cd === 0 && !o.stun) { o.cd = DASH_CD; o.dash = DASH_T; if (loud()) sfx.whoosh(); }
          const s = o.dash > 0 ? DASH : l ? SPEED : 0, ux = o.dash > 0 || !l ? o.fx : ix / l, uy = o.dash > 0 || !l ? o.fy : iy / l;
          const k = Math.min(1, dt * (o.stun ? 2 : o.dash > 0 ? 30 : 10));
          o.vx += (ux * s - o.vx) * k; o.vy += (uy * s - o.vy) * k;
          o.x = clamp(o.x + o.vx * dt, OX + R, OX + BW - R); o.y = clamp(o.y + o.vy * dt, OY + R, OY + BH - R);
          // a brush about half a cell wide either side of the token's centre
          for (const [sx, sy] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) {
            const cx = Math.floor((o.x + sx - OX) / CELL), cy = Math.floor((o.y + sy - OY) / CELL);
            if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) continue;
            const c = cy * COLS + cx;
            if (grid[c] && grid[c] !== i + 1 && flips.length < 80) flips.push({ k: c, t: clock() });
            grid[c] = i + 1;
          }
        }
        const dx = b[1].x - b[0].x, dy = b[1].y - b[0].y, d = Math.hypot(dx, dy);
        if (d < R * 2 && d > 0.01) {
          const nx = dx / d, ny = dy / d, m = (R * 2 - d) / 2;
          b[0].x -= nx * m; b[0].y -= ny * m; b[1].x += nx * m; b[1].y += ny * m;
          // a dash into the rival knocks them back and stuns them; two dashes meeting bounce both, no stun
          const hit0 = b[0].dash > 0, hit1 = b[1].dash > 0;
          if (hit0 !== hit1) {
            const them = b[hit0 ? 1 : 0], sg = hit0 ? 1 : -1;
            them.vx = nx * sg * 640; them.vy = ny * sg * 640; them.stun = STUN; them.pop = clock();
            b[hit0 ? 0 : 1].dash = 0;
            bumpAt = clock(); bumpX = (b[0].x + b[1].x) / 2; bumpY = (b[0].y + b[1].y) / 2;
            if (loud()) sfx.hit(1);
          } else if (hit0 && hit1) {
            b[0].vx = -nx * 500; b[0].vy = -ny * 500; b[1].vx = nx * 500; b[1].vy = ny * 500; b[0].dash = b[1].dash = 0;
            if (loud()) sfx.hit(0.6);
          }
        }
        count[0] = count[1] = 0;
        for (let k = 0; k < grid.length; k++) if (grid[k]) count[grid[k] - 1]++;
        const was = time;
        time += dt;
        if (ROUND - time < 3 && Math.ceil(ROUND - time) !== Math.ceil(ROUND - was) && loud()) sfx.tick();
        // a big enough lead wins the round early
        if (Math.abs(count[0] - count[1]) >= KO) {
          const w = count[0] > count[1] ? 0 : 1;
          if (loud()) sfx.score();
          api.point(w, `${PLAYER[w].name} paints them out`);
          return;
        }
        if (time >= ROUND) {
          if (count[0] === count[1]) { api.say("Dead even. Paint it again!"); inst.resetRound(); return; }
          const w = count[0] > count[1] ? 0 : 1;
          if (loud()) sfx.score();
          api.point(w, `${PLAYER[w].name} holds more turf`);
          return;
        }
      },
      draw(ctx: CanvasRenderingContext2D) {
        ctx.save();
        const [shx, shy] = shake(bumpAt, 7, 0.22);
        ctx.translate(shx, shy);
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
        // stolen cells flash cream for a quarter second
        const t = clock();
        flips = flips.filter((f) => t - f.t < 0.25);
        ctx.fillStyle = C.cream;
        for (const f of flips) {
          ctx.globalAlpha = 0.8 * (1 - (t - f.t) / 0.25);
          ctx.fillRect(OX + (f.k % COLS) * CELL + 4, OY + Math.floor(f.k / COLS) * CELL + 4, CELL - 8, CELL - 8);
        }
        ctx.globalAlpha = 1;
        // the last three seconds count down large and faint over the floor, each number landing with a pop
        const left = ROUND - time, n = Math.ceil(left);
        if (n <= 3 && n > 0) {
          const k = 1 + 0.35 * Math.max(0, (left - (n - 1)) - 0.75) / 0.25;
          ctx.save(); ctx.globalAlpha = 0.4; ctx.translate(640, OY + BH / 2); ctx.scale(k, k);
          caps(ctx, String(n), 0, 0, 260, C.cream);
          ctx.restore();
        }
        for (const i of [0, 1] as const) {
          const o = b[i];
          // no boil on the rolling tokens, so they glide smoothly
          ctx.save();
          speedLines(ctx, o.x, o.y, o.vx, o.vy, R, 500);
          const k = popScale(o.pop, 0.25);
          ctx.translate(o.x, o.y); ctx.scale(k, k);
          if (o.stun) ctx.rotate(Math.sin(t * 34) * 0.25);
          ctx.translate(-o.x, -o.y);
          playerToken(ctx, i, o.x, o.y, R);
          if (o.stun) {
            // three little cream daze marks over the head
            ctx.strokeStyle = C.cream; ctx.lineWidth = 3.5; ctx.lineCap = "round"; ctx.beginPath();
            for (const m of [-1, 0, 1]) { ctx.moveTo(o.x + m * 11, o.y - R - 8 - (m ? 0 : 3)); ctx.lineTo(o.x + m * 14, o.y - R - 18 - (m ? 0 : 3)); }
            ctx.stroke();
          }
          ctx.restore();
        }
        shards(ctx, bumpX, bumpY, bumpAt, 75, 8, 80);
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
        ctx.restore();
      },
    };
    return inst;
  },
};
