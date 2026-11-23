// Side-on head football. Run, jump and head the ball, or boot it on the ground, into the low goal cut in
// your rival's wall. Rush defends the left goal, Vex the right. If a round drags on, the crossbars lift.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, label, paperRect, playerToken, speedLines, table, tape, token } from "../draw";
import { board, clock, floor, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

const WL = 140, WR = 1140, TOP = 130, GY = 650, BACK = 64;
const GOAL_H = 165, GOAL_LIFT = 60, LIFT_AT = 12, LIFT_FULL = 18;
const PR = 44, BR = 22, RUN = 430, JUMP = 820, PG = 1900, BG = 1100, BMAX = 1150;
const KICK_R = PR + BR + 24, KICK_VX = 780, KICK_VY = -380, KICK_CD = 0.55, SWING = 0.16;

/** A cream ball with two inked seams. */
function seamBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, spin: number): void {
  token(ctx, x, y, r, "cream", undefined, 9);
  ctx.save(); ctx.translate(x, y); ctx.rotate(spin); ctx.strokeStyle = C.ink; ctx.lineWidth = Math.max(1.5, r * 0.11); ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(-r * 1.35, 0, r, -0.75, 0.75); ctx.stroke();
  ctx.beginPath(); ctx.arc(r * 1.35, 0, r, Math.PI - 0.75, Math.PI + 0.75); ctx.stroke();
  ctx.restore();
}

interface Body { x: number; y: number; vx: number; vy: number; }

export const headBall: DuelDef = {
  id: "head-ball",
  title: "Head Ball",
  genre: "Sport",
  line: "Jump, head it, and bury it in their net.",
  firstTo: 3,
  goal: "Head or kick the ball into your rival's goal.",
  keys: [
    [{ keys: ["A", "D"], does: "run" }, { keys: ["W"], does: "jump" }, { keys: ["Space"], does: "kick" }],
    [{ keys: ["←", "→"], does: "run" }, { keys: ["↑"], does: "jump" }, { keys: ["Enter"], does: "kick" }],
  ],
  create(api) {
    const p: Body[] = [{ x: 0, y: 0, vx: 0, vy: 0 }, { x: 0, y: 0, vx: 0, vy: 0 }];
    const b: Body = { x: 0, y: 0, vx: 0, vy: 0 };
    let over = false, spin = 0, endAt = -9, side = -1, roundT = 0, lifted = false, last = -1, bounceAt = -9, kickFx = -9, kx = 0, ky = 0;
    const landAt = [-9, -9], hitAt = [-9, -9], swing = [0, 0], cd = [0, 0], swingAt = [-9, -9];
    const ground = (o: Body) => o.y >= GY - PR - 0.5;
    const gtop = () => GY - GOAL_H - GOAL_LIFT * clamp((roundT - LIFT_AT) / (LIFT_FULL - LIFT_AT), 0, 1);

    // computer: get on the far side of the ball from the goal it attacks, jump when it drops near, boot it
    // when it rolls in front, hop over it when it has got behind, and hang back while the ball is far upfield
    const cpu = (i: 0 | 1): PadState => {
      const me = p[i], d = i === 0 ? 1 : -1, dx = b.x - me.x;
      const behind = dx * d < -10;
      // while the ball is deep in the rival's half and not close, hold a spot on its own side of halfway
      // (a ball that has come to rest is fair game anywhere: go and get it)
      const resting = Math.abs(b.vx) < 40 && b.y > GY - BR - 30;
      const away = (b.x - 640) * d > 60 && Math.abs(dx) > 200 && !behind && !resting;
      const tx = away ? 640 - d * 170 : b.x - d * (behind ? 80 : 30);
      const near = Math.abs(dx) < 110 && b.y < me.y - 20 && b.y > me.y - 280 && b.vy > -200;
      const hop = behind && Math.abs(dx) < 150 && Math.random() < 0.3;
      const kick = !behind && cd[i] <= 0 && Math.hypot(dx, b.y - me.y) < KICK_R - 6 && b.y > me.y - PR * 0.3 && Math.random() < 0.2;
      return pad({ right: tx - me.x > 12, left: tx - me.x < -12, up: ground(me) && (near && Math.random() < 0.15 || hop), action: kick, actionHit: kick });
    };
    return {
      cpu,
      resetRound() {
        p[0] = { x: 360, y: GY - PR, vx: 0, vy: 0 };
        p[1] = { x: 920, y: GY - PR, vx: 0, vy: 0 };
        // the ball drops a little on the side of whoever conceded last (dead centre on the first kick-off)
        const lean = side < 0 ? 0 : side === 0 ? -50 : 50;
        Object.assign(b, { x: 640 + lean, y: 240, vx: (Math.random() - 0.5) * 200, vy: 0 });
        over = false; endAt = -9; roundT = 0; lifted = false; last = -1;
        swing[0] = swing[1] = cd[0] = cd[1] = 0;
      },
      update(dt, pads) {
        if (over) return;
        roundT += dt;
        if (!lifted && roundT > LIFT_AT) { lifted = true; api.say("The crossbars lift"); }
        const GT = gtop();
        for (const i of [0, 1] as const) {
          const o = p[i], q = pads[i], d = i === 0 ? 1 : -1;
          o.vx = ((q.right ? 1 : 0) - (q.left ? 1 : 0)) * RUN;
          if (q.up && ground(o)) { o.vy = -JUMP; sfx.jump(); }
          o.vy += PG * dt; o.x += o.vx * dt; o.y += o.vy * dt;
          if (o.y > GY - PR) { if (o.vy > 300) landAt[i] = clock(); o.y = GY - PR; o.vy = 0; }
          o.x = clamp(o.x, WL + PR, WR - PR);
          // the kick: a short swing toward the rival's goal; it connects with a ball at foot or body height
          cd[i] = Math.max(0, cd[i] - dt); swing[i] = Math.max(0, swing[i] - dt);
          if (q.actionHit && cd[i] <= 0) { swing[i] = SWING; cd[i] = KICK_CD; swingAt[i] = clock(); sfx.whoosh(); }
          if (swing[i] > 0 && Math.hypot(b.x - o.x, b.y - o.y) < KICK_R && b.y > o.y - PR * 0.3) {
            b.vx = d * KICK_VX + o.vx * 0.25; b.vy = KICK_VY; swing[i] = 0;
            hitAt[i] = kickFx = clock(); kx = b.x; ky = b.y; last = i; sfx.hit(0.9);
          }
        }
        // players shove each other apart sideways
        const sep = p[1].x - p[0].x, dy = p[1].y - p[0].y;
        if (Math.hypot(sep, dy) < PR * 2 && Math.abs(sep) < PR * 2) {
          const push = (PR * 2 - Math.abs(sep)) / 2 * Math.sign(sep || 1);
          p[0].x = clamp(p[0].x - push, WL + PR, WR - PR); p[1].x = clamp(p[1].x + push, WL + PR, WR - PR);
        }
        b.vy += BG * dt; b.x += b.vx * dt; b.y += b.vy * dt;
        let touches = 0;
        for (const i of [0, 1] as const) {
          const o = p[i], dx = b.x - o.x, dy2 = b.y - o.y, dd = Math.hypot(dx, dy2);
          if (dd < PR + BR && dd > 0.01) {
            const nx = dx / dd, ny = dy2 / dd;
            b.x = o.x + nx * (PR + BR); b.y = o.y + ny * (PR + BR);
            const rel = (b.vx - o.vx) * nx + (b.vy - o.vy) * ny;
            if (rel < 0) {
              // a player standing still soaks the ball up; one on the move (or in the air) bounces it
              const e = o.vx === 0 && ground(o) ? 1.25 : 1.7;
              b.vx -= e * rel * nx; b.vy -= e * rel * ny;
              if (rel < -150) { hitAt[i] = clock(); sfx.hit(Math.min(1, -rel / 900)); }
            }
            b.vx += o.vx * 0.45; b.vy += o.vy * 0.3 - 60;
            last = i; touches++;
          }
        }
        // squeezed between both players: it squirts up and out instead of getting wedged
        if (touches === 2 && Math.hypot(b.x - p[0].x, b.y - p[0].y) < PR + BR - 2 || touches === 2 && Math.hypot(b.x - p[1].x, b.y - p[1].y) < PR + BR - 2) {
          b.vy = -820; b.vx = (Math.random() - 0.5) * 300; b.y = Math.min(b.y, Math.min(p[0].y, p[1].y) - PR - BR);
        }
        const v = Math.hypot(b.vx, b.vy);
        if (v > BMAX) { b.vx *= BMAX / v; b.vy *= BMAX / v; }
        let thud = 0;
        if (b.y > GY - BR) { thud = b.vy; b.y = GY - BR; b.vy = -Math.abs(b.vy) * 0.72; b.vx *= Math.pow(0.5, dt); }
        if (b.y < TOP + BR) { thud = b.vy; b.y = TOP + BR; b.vy = Math.abs(b.vy) * 0.8; }
        // walls are open below the crossbar; the goal box has a back and a roof
        const low = b.y > GT + BR * 0.5;
        if (b.x < WL + BR && !low) { thud = b.vx; b.x = WL + BR; b.vx = Math.abs(b.vx) * 0.85; }
        if (b.x > WR - BR && !low) { thud = b.vx; b.x = WR - BR; b.vx = -Math.abs(b.vx) * 0.85; }
        if (b.x < BACK + BR) { b.x = BACK + BR; b.vx = Math.abs(b.vx) * 0.5; }
        if (b.x > 1280 - BACK - BR) { b.x = 1280 - BACK - BR; b.vx = -Math.abs(b.vx) * 0.5; }
        if ((b.x < WL || b.x > WR) && b.y < GT + BR) { b.y = GT + BR; b.vy = Math.abs(b.vy); }
        if (Math.abs(thud) > 260 && clock() - bounceAt > 0.08) { bounceAt = clock(); sfx.bounce(); }
        spin += (b.vx * dt) / BR;
        const goal = b.x < WL - BR ? 1 : b.x > WR + BR ? 0 : -1;
        if (goal >= 0) {
          over = true; endAt = clock(); side = 1 - goal;
          sfx.crash(); // the runner plays the score chime
          const own = last === side;
          api.point(goal as 0 | 1, own ? `${PLAYER[side].name} turns it into their own net` : `${PLAYER[goal].name} scores`);
        }
      },
      draw(ctx) {
        table(ctx, 14);
        const te = clock() - endAt, GT = gtop();
        const [shx, shy] = shake(endAt, 12, 0.35);
        ctx.save(); ctx.translate(shx, shy);
        board(ctx, 110, 118, 1060, 562, 14);
        // night sky: a faint cream moon and a few cut stars
        ctx.save(); boil(ctx, 80, 930, 250, 0.5); ctx.globalAlpha = 0.6;
        ctx.beginPath(); ctx.arc(930, 250, 62, 0.35 * Math.PI, 1.65 * Math.PI); ctx.arc(958, 238, 52, 1.55 * Math.PI, 0.45 * Math.PI, true); ctx.closePath();
        ctx.fillStyle = C.cream; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
        ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = C.cream;
        for (const [x, y, r] of [[300, 210, 9], [520, 170, 6], [760, 290, 7]]) {
          ctx.beginPath(); ctx.moveTo(x, y - r * 1.6); ctx.lineTo(x + r * 0.4, y); ctx.lineTo(x, y + r * 1.6); ctx.lineTo(x - r * 0.4, y); ctx.closePath(); ctx.fill();
          ctx.beginPath(); ctx.moveTo(x - r * 1.6, y); ctx.lineTo(x, y + r * 0.4); ctx.lineTo(x + r * 1.6, y); ctx.lineTo(x, y - r * 0.4); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
        // the ground: a kraft strip with a cream touchline and halfway mark
        floor(ctx, WL - 14, GY, WR - WL + 28, 26, "kraft", 66);
        ctx.save(); boil(ctx, 66, 640, GY + 13, 0.4); ctx.fillStyle = C.cream;
        ctx.fillRect(WL, GY + 3, WR - WL, 4); ctx.fillRect(637, GY + 3, 6, 18); ctx.restore();
        // goals: a cream backing, an ink mesh net, and a frame of the defender's paper; it shakes on a goal
        for (const i of [0, 1] as const) {
          const gx = i === 0 ? BACK : WR, gw = WL - BACK, wob = over && side === i && te < 0.5 ? (0.5 - te) * 10 : 0;
          ctx.save(); boil(ctx, 60 + i, gx + gw / 2, (GT + GY) / 2, 0.6); ctx.translate(Math.sin(te * 70) * wob, 0);
          paperRect(ctx, (i === 0 ? WL : WR) - 7, TOP, 14, GT - TOP, "kraft", 62 + i, true, { rim: 2, ink: 2.5, lift: 4, jag: 1.5 });
          paperRect(ctx, gx, GT, gw, GY - GT, "cream", 64 + i, false, { ink: 2, jag: 2 });
          ctx.save(); ctx.beginPath(); ctx.rect(gx, GT, gw, GY - GT); ctx.clip();
          ctx.strokeStyle = "rgba(22,18,15,0.6)"; ctx.lineWidth = 1.6; ctx.beginPath();
          for (let o = -gw; o < GY - GT + gw; o += 13) { ctx.moveTo(gx, GT + o); ctx.lineTo(gx + gw, GT + o + gw); ctx.moveTo(gx, GT + o + gw); ctx.lineTo(gx + gw, GT + o); }
          ctx.stroke(); ctx.restore();
          paperRect(ctx, (i === 0 ? gx : gx + gw) - 7, GT, 14, GY - GT, PLAYER[i].paper, 66 + i, true, { rim: 3, ink: 3, lift: 5, jag: 1.5 });
          paperRect(ctx, gx - 8, GT - 8, gw + 16, 16, PLAYER[i].paper, 68 + i, true, { rim: 3, ink: 3, lift: 5, jag: 1.5 });
          ctx.restore();
        }
        tape(ctx, WL + 40, GY + 14, 90, -0.3, "orange");
        tape(ctx, WR - 40, GY + 14, 90, 0.3, "lime");
        // the ball's shadow on the ground: smaller and fainter the higher it is, so a jump is easy to judge
        const hgt = clamp((GY - BR - b.y) / 420, 0, 1);
        ctx.fillStyle = `rgba(0,0,0,${0.4 - hgt * 0.25})`;
        ctx.beginPath(); ctx.ellipse(b.x, GY + 4, BR * (1.3 - hgt * 0.6), 6 * (1 - hgt * 0.5), 0, 0, Math.PI * 2); ctx.fill();
        // players: a pop on a header, a short squash on landing (anchored at the feet), a boot on a kick
        for (const i of [0, 1] as const) {
          const o = p[i], d = i === 0 ? 1 : -1, tl = clock() - landAt[i], q = tl >= 0 && tl < 0.15 ? Math.sin((tl / 0.15) * Math.PI) * 0.2 : 0;
          const k = popScale(hitAt[i], 0.14), ts = clock() - swingAt[i];
          if (ts >= 0 && ts < SWING + 0.08) {
            const a = 2.0 - 2.4 * Math.min(1, ts / SWING); // swings from down-and-back to forward-and-up
            ctx.save(); ctx.translate(o.x, o.y + PR * 0.55); ctx.scale(d, 1); ctx.rotate(a);
            paperRect(ctx, 0, -9, PR + 18, 18, PLAYER[i].paper, 90 + i, true, { rim: 3, ink: 2.5, lift: 3, jag: 1.5 });
            ctx.restore();
          }
          ctx.save(); boil(ctx, 70 + i, o.x, o.y);
          ctx.translate(o.x, o.y + PR); ctx.scale(k * (1 + q), k * (1 - q)); playerToken(ctx, i, 0, -PR, PR);
          ctx.restore();
          if (!over && cd[i] <= 0) { ctx.fillStyle = PLAYER[i].color; ctx.fillRect(o.x - 14, o.y + PR + 8, 28, 4); }
        }
        // the ball: no boil (it moves fast); a faint ring in the colour of whoever touched it last
        speedLines(ctx, b.x, b.y, b.vx, b.vy, BR, 420);
        if (last >= 0) { ctx.fillStyle = PLAYER[last].color; ctx.globalAlpha = 0.45; ctx.beginPath(); ctx.arc(b.x, b.y + 2, BR + 6, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
        seamBall(ctx, b.x, b.y, BR, spin);
        shards(ctx, kx, ky, kickFx, 3, 5, 45);
        if (over) {
          const gxm = side === 0 ? (BACK + WL) / 2 : (WR + 1280 - BACK) / 2;
          shards(ctx, gxm, (GT + GY) / 2, endAt, 90 + side, 12, 120);
          const ps = popScale(endAt, 0.3);
          ctx.save(); ctx.translate(side === 0 ? WL + 110 : WR - 110, GT - 50); ctx.scale(ps, ps);
          label(ctx, "Goal", 0, 0, 34, PLAYER[1 - side].paper, C.ink, { rot: side === 0 ? -0.06 : 0.06, seed: 46 });
          ctx.restore();
        }
        ctx.restore();
      },
    };
  },
};
