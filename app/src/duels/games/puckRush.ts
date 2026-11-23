import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, frameStrips, label, paperRect, playerToken, speedLines, table, tape, token } from "../draw";
import { clock, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

// Air-table puck duel. Each striker stays in its own half; score in the other goal.
// Space / Enter is a short smash dash: hit the puck mid-dash for a power shot, then wait for it to recharge.
const T = { x: 120, y: 110, w: 1040, h: 570 };
const GOAL = 100, GOAL_WIDE = 135; // half-height of the goal mouth; it widens if a round drags on
const WIDEN_AT = 12, WIDEN_FULL = 18;
const SR = 36, PR = 20;
/** Seconds the puck may sit in one half before it goes to the other player (strikers can't cross the line). */
const CAMP = 5;
const ACCEL = 2600, MAXS = 620, FRICTION = 0.4, PUCK_MAX = 1150, POWER = 1450;
const DASH = 0.15, DASH_SPEED = 1250, DASH_CD = 1.1;

interface Body { x: number; y: number; vx: number; vy: number; }
interface Striker extends Body { dash: number; cd: number; dx: number; dy: number; hitAt: number; }

export const puckRush: DuelDef = {
  id: "puck-rush",
  title: "Puck Rush",
  genre: "Sport",
  line: "Smack the puck into their goal.",
  firstTo: 5,
  goal: "Knock the puck into your rival's goal. Dash into it for a power shot. Leave it in your half for five seconds and it goes to your rival.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move your striker" }, { keys: ["Space"], does: "smash dash" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move your striker" }, { keys: ["Enter"], does: "smash dash" }],
  ],
  create(api) {
    const mk = (x: number): Striker => ({ x, y: 0, vx: 0, vy: 0, dash: 0, cd: 0, dx: 0, dy: 0, hitAt: -9 });
    const s: Striker[] = [mk(0), mk(0)];
    const puck = { x: 0, y: 0, vx: 0, vy: 0, hot: 0, last: -1 as -1 | 0 | 1 };
    let serveTo: 0 | 1 = Math.random() < 0.5 ? 0 : 1;
    let roundT = 0, camp = 0, campSide = -1, wideSaid = false, bounceAt = -9, goalAt = -9, goalSide: 0 | 1 = 0, powerAt = -9, px0 = 0, py0 = 0;
    const cy = T.y + T.h / 2, mx = T.x + T.w / 2;
    const mouth = () => GOAL + (GOAL_WIDE - GOAL) * clamp((roundT - WIDEN_AT) / (WIDEN_FULL - WIDEN_AT), 0, 1);

    const steer = (b: Striker, p: PadState, dt: number) => {
      const ix = (p.right ? 1 : 0) - (p.left ? 1 : 0), iy = (p.down ? 1 : 0) - (p.up ? 1 : 0);
      if (b.dash > 0) return;
      b.vx += ix * ACCEL * dt; b.vy += iy * ACCEL * dt;
      const f = Math.pow(FRICTION, dt * 6);
      if (!ix) b.vx *= f; if (!iy) b.vy *= f;
      const v = Math.hypot(b.vx, b.vy);
      if (v > MAXS) { b.vx *= MAXS / v; b.vy *= MAXS / v; }
    };
    const startDash = (i: 0 | 1, p: PadState) => {
      const b = s[i];
      if (b.cd > 0 || b.dash > 0) return;
      let dx = (p.right ? 1 : 0) - (p.left ? 1 : 0), dy = (p.down ? 1 : 0) - (p.up ? 1 : 0);
      if (!dx && !dy) { dx = puck.x - b.x; dy = puck.y - b.y; } // no direction held: dash at the puck
      const l = Math.hypot(dx, dy) || 1;
      b.dx = dx / l; b.dy = dy / l; b.dash = DASH; b.cd = DASH_CD;
      b.vx = b.dx * DASH_SPEED; b.vy = b.dy * DASH_SPEED;
      sfx.whoosh();
    };

    // computer player: attack the puck from behind toward a corner of the goal mouth when it is on its side,
    // otherwise guard between the puck and its goal. It re-aims a few times a second, not every frame, and
    // smashes when it is lined up.
    const aim = [{ x: 0, y: 0, t: 0, ty: 0, smash: false }, { x: 0, y: 0, t: 0, ty: 0, smash: false }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const me = s[i], a = aim[i], d = i === 0 ? 1 : -1;
      a.t -= dt;
      let fire = false;
      if (a.t <= 0) {
        a.t = 0.12 + Math.random() * 0.14;
        const mine = i === 0 ? puck.x < mx + 10 : puck.x > mx - 10;
        const goalX = i === 0 ? T.x + T.w + 40 : T.x - 40;          // the goal it attacks
        if (mine) {
          // aim for the side of the goal the other striker isn't covering (now and then, the other side)
          const open = s[1 - i].y < cy ? 1 : -1;
          if (Math.random() < 0.25) a.ty = cy + (Math.random() < 0.8 ? open : -open) * (mouth() - 30) * (0.4 + 0.6 * Math.random());
          const behind = (puck.x - me.x) * d < -4;                     // the puck has slipped past it
          if (behind) {
            // get round it without shoving it at its own goal: sidestep first, then drop back behind it
            const side = me.y < puck.y ? -1 : 1, clear = Math.abs(me.y - puck.y) > SR + PR + 8;
            a.x = clear ? puck.x - d * (SR + PR + 30) : me.x + d * 6;
            a.y = puck.y + side * (SR + PR + 30);
            a.smash = false;
          } else {
            const dx = goalX - puck.x, dy = a.ty - puck.y, dd = Math.hypot(dx, dy) || 1;
            a.x = puck.x - (dx / dd) * (SR + PR - 6) + (Math.random() - 0.5) * 18;
            a.y = puck.y - (dy / dd) * (SR + PR - 6) + (Math.random() - 0.5) * 18;
            const close = Math.hypot(puck.x - me.x, puck.y - me.y) < 150;
            fire = close && me.cd <= 0 && Math.random() < 0.35;
          }
        } else {
          a.x = i === 0 ? T.x + 110 : T.x + T.w - 110;
          a.y = cy + clamp(puck.y - cy, -mouth(), mouth()) * 0.8;
        }
      }
      const ex = a.x - me.x, ey = a.y - me.y, dz = 10;
      const p = pad({ up: ey < -dz, down: ey > dz, left: ex < -dz, right: ex > dz });
      if (fire) { p.action = p.actionHit = true; p.up = p.down = p.left = p.right = false; }
      return p;
    };

    const step = (dt: number): boolean => {
      for (const i of [0, 1] as const) {
        const b = s[i];
        if (b.dash > 0) { b.dash -= dt; if (b.dash <= 0) { b.vx *= 0.35; b.vy *= 0.35; } }
        b.x += b.vx * dt; b.y += b.vy * dt;
        const minX = i === 0 ? T.x + SR : mx + SR;
        const maxX = i === 0 ? mx - SR : T.x + T.w - SR;
        if (b.x < minX) { b.x = minX; b.vx = 0; }
        if (b.x > maxX) { b.x = maxX; b.vx = 0; }
        if (b.y < T.y + SR) { b.y = T.y + SR; b.vy = 0; }
        if (b.y > T.y + T.h - SR) { b.y = T.y + T.h - SR; b.vy = 0; }
      }

      puck.x += puck.vx * dt; puck.y += puck.vy * dt;
      const fr = Math.pow(0.82, dt); puck.vx *= fr; puck.vy *= fr;
      puck.hot = Math.max(0, puck.hot - dt);

      // striker hits
      for (const i of [0, 1] as const) {
        const b = s[i];
        const dx = puck.x - b.x, dy = puck.y - b.y, d = Math.hypot(dx, dy);
        if (d < SR + PR && d > 0.01) {
          const nx = dx / d, ny = dy / d;
          puck.x = b.x + nx * (SR + PR); puck.y = b.y + ny * (SR + PR);
          const rel = (puck.vx - b.vx) * nx + (puck.vy - b.vy) * ny;
          // a striker held still soaks up the hit (a planted wall shouldn't fire shots back on its own); a moving one bounces it
          const e = Math.hypot(b.vx, b.vy) < 80 && b.dash <= 0 ? 1.35 : 1.9;
          if (rel < 0) { puck.vx -= e * rel * nx; puck.vy -= e * rel * ny; }
          puck.vx += b.vx * 0.35; puck.vy += b.vy * 0.35;
          if (b.dash > 0 && rel < -100) {
            // a smash: the puck leaves at full power along the hit line, the dash ends
            const v = Math.hypot(puck.vx, puck.vy) || 1;
            puck.vx = (puck.vx / v) * POWER; puck.vy = (puck.vy / v) * POWER;
            puck.hot = 0.6; b.dash = 0; b.vx *= 0.2; b.vy *= 0.2;
            powerAt = clock(); px0 = puck.x; py0 = puck.y;
            sfx.hit(1.2);
            api.say(`${PLAYER[i].name} smashes it`);
          } else if (rel < -260) sfx.hit(Math.min(1, -rel / 900));
          if (rel < -160) b.hitAt = clock();
          puck.last = i;
        }
      }
      const pv = Math.hypot(puck.vx, puck.vy), cap = puck.hot > 0 ? POWER : PUCK_MAX;
      if (pv > cap) { puck.vx *= cap / pv; puck.vy *= cap / pv; }

      // walls and goals
      let wall = false;
      if (puck.y < T.y + PR) { puck.y = T.y + PR; puck.vy = Math.abs(puck.vy); wall = true; }
      if (puck.y > T.y + T.h - PR) { puck.y = T.y + T.h - PR; puck.vy = -Math.abs(puck.vy); wall = true; }
      const gm = mouth(), inMouth = Math.abs(puck.y - cy) < gm;
      if (puck.x < T.x + PR) {
        if (inMouth && puck.x < T.x - PR) { scored(1); return true; }
        if (!inMouth) { puck.x = T.x + PR; puck.vx = Math.abs(puck.vx); wall = true; }
      }
      if (puck.x > T.x + T.w - PR) {
        if (inMouth && puck.x > T.x + T.w + PR) { scored(0); return true; }
        if (!inMouth) { puck.x = T.x + T.w - PR; puck.vx = -Math.abs(puck.vx); wall = true; }
      }
      if (wall && pv > 140 && clock() - bounceAt > 0.06) { bounceAt = clock(); sfx.bounce(); }
      puck.y = clamp(puck.y, T.y - 40, T.y + T.h + 40);
      return false;
    };
    const scored = (p: 0 | 1) => {
      goalAt = clock(); goalSide = (1 - p) as 0 | 1; serveTo = goalSide;
      sfx.crash(); // the runner plays the score chime
      api.point(p, puck.hot > 0 ? `${PLAYER[p].name} smashes it in!` : `${PLAYER[p].name} scores!`);
    };

    return {
      cpu,
      resetRound() {
        Object.assign(s[0], mk(T.x + 140), { y: cy });
        Object.assign(s[1], mk(T.x + T.w - 140), { y: cy });
        // the puck starts on the side of whoever conceded, a little off the centre line so play opens up
        const off = (Math.random() < 0.5 ? -1 : 1) * (40 + Math.random() * 90);
        Object.assign(puck, { x: mx + (serveTo === 0 ? -130 : 130), y: cy + off, vx: 0, vy: 0, hot: 0, last: -1 });
        roundT = 0; camp = 0; campSide = -1; wideSaid = false;
      },
      update(dt, pads) {
        roundT += dt;
        if (!wideSaid && roundT > WIDEN_AT) { wideSaid = true; api.say("The goals open up"); }
        for (const i of [0, 1] as const) {
          const b = s[i];
          b.cd = Math.max(0, b.cd - dt);
          if (pads[i].actionHit) startDash(i, pads[i]);
          steer(b, pads[i], dt);
        }
        // small sub-steps so a fast puck can't skip through a striker on a slow frame
        const n = Math.ceil(dt / (1 / 120));
        for (let k = 0; k < n; k++) if (step(dt / n)) return;
        // no camping: a puck left in one half too long is served to the other player, so idling can't stall a round
        const side = puck.x < mx ? 0 : 1;
        if (side !== campSide) { campSide = side; camp = 0; }
        if ((camp += dt) >= CAMP) {
          const to = (1 - side) as 0 | 1;
          Object.assign(puck, { x: mx + (to === 0 ? -130 : 130), y: cy + (Math.random() - 0.5) * 160, vx: 0, vy: 0, hot: 0, last: -1 });
          campSide = to; camp = 0; sfx.whoosh();
          api.say(`Too slow: ${PLAYER[to].name}'s puck`);
        }
      },
      draw(ctx) {
        table(ctx, 2);
        const [shx, shy] = shake(goalAt, 12, 0.35), [phx, phy] = shake(powerAt, 5, 0.15);
        ctx.save(); ctx.translate(shx + phx, shy + phy);
        const gm = mouth();
        ctx.save(); boil(ctx, 3, 640, 400, 0.6);
        // cardboard rink, cream ice
        paperRect(ctx, T.x - 34, T.y - 30, T.w + 68, T.h + 60, "night", 3, true, { rim: 0, ink: 3, lift: 12 });
        frameStrips(ctx, T.x - 34, T.y - 30, T.w + 68, T.h + 60, 3);
        const tg = clock() - goalAt;
        for (const i of [0, 1] as const) {
          // goal pockets: dark paper boxes with a cream string net; the beaten goal flashes the scorer's colour
          const gx = i === 0 ? T.x - 40 : T.x + T.w - 2;
          paperRect(ctx, gx, cy - gm - 8, 42, gm * 2 + 16, PLAYER[i].paper, 40 + i, true, { rim: 3, ink: 3, lift: 4 });
          ctx.fillStyle = goalSide === i && tg < 0.9 && Math.floor(tg * 10) % 2 === 0 ? PLAYER[1 - i].color : C.night;
          ctx.fillRect(gx + (i ? 2 : 10), cy - gm, 30, gm * 2);
          ctx.strokeStyle = "rgba(243,230,207,0.45)"; ctx.lineWidth = 2; ctx.beginPath();
          for (let k = 0; k <= 6; k++) { const yy = cy - gm + (k * gm * 2) / 6; ctx.moveTo(gx + (i ? 2 : 10), yy); ctx.lineTo(gx + (i ? 32 : 40), yy); }
          for (let k = 0; k <= 3; k++) { const xx = gx + (i ? 2 : 10) + k * 10; ctx.moveTo(xx, cy - gm); ctx.lineTo(xx, cy + gm); }
          ctx.stroke();
        }
        paperRect(ctx, T.x, T.y, T.w, T.h, "cream", 7, false, { ink: 3, jag: 3 });
        // markings in ink-pen orange
        ctx.strokeStyle = "rgba(255,90,31,0.75)"; ctx.lineWidth = 5; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(mx, T.y + 6); ctx.lineTo(mx, T.y + T.h - 6); ctx.stroke();
        ctx.beginPath(); ctx.arc(mx, cy, 84, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "rgba(255,90,31,0.75)"; ctx.beginPath(); ctx.arc(mx, cy, 9, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(T.x, cy, GOAL + 26, -Math.PI / 2, Math.PI / 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(T.x + T.w, cy, GOAL + 26, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
        // goal mouths cut through the board
        for (const i of [0, 1] as const) {
          const gx = i === 0 ? T.x - 4 : T.x + T.w - 4;
          ctx.fillStyle = C.night; ctx.fillRect(gx, cy - gm, 8, gm * 2);
          ctx.fillStyle = PLAYER[i].color; ctx.fillRect(gx + (i ? -4 : 8), cy - gm, 4, gm * 2);
        }
        tape(ctx, T.x - 10, T.y - 14, 120, -0.5, "a");
        tape(ctx, T.x + T.w + 10, T.y + T.h + 12, 120, -0.4, "b");
        tape(ctx, T.x + T.w + 6, T.y - 10, 100, 0.6, "lime");
        tape(ctx, T.x - 6, T.y + T.h + 10, 100, 0.5, "orange");
        ctx.restore();
        // strikers: a dashed ring while the smash is charged, speed lines while dashing, a pop on a hard hit
        for (const i of [0, 1] as const) {
          const b = s[i];
          if (b.cd <= 0) {
            ctx.strokeStyle = PLAYER[i].color; ctx.lineWidth = 4; ctx.setLineDash([9, 7]);
            ctx.beginPath(); ctx.arc(b.x, b.y + 3, SR + 11, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
          } else {
            ctx.strokeStyle = "rgba(22,18,15,0.35)"; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(b.x, b.y + 3, SR + 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - b.cd / DASH_CD)); ctx.stroke();
          }
          if (b.dash > 0) speedLines(ctx, b.x, b.y, b.vx, b.vy, SR, 300);
          const k = popScale(b.hitAt, 0.14);
          ctx.save(); ctx.translate(b.x, b.y); ctx.scale(k, k);
          playerToken(ctx, i, 0, 0, SR);
          ctx.restore();
        }
        // the puck: no boil (it moves fast); a ring in the colour of whoever touched it last, hot after a smash
        speedLines(ctx, puck.x, puck.y, puck.vx, puck.vy, PR, 320);
        if (puck.last >= 0) {
          ctx.fillStyle = PLAYER[puck.last].color; ctx.globalAlpha = puck.hot > 0 ? 0.9 : 0.45;
          ctx.beginPath(); ctx.arc(puck.x, puck.y + 2, PR + (puck.hot > 0 ? 10 : 6), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
        }
        token(ctx, puck.x, puck.y, PR, "night", undefined, 17);
        // the camping clock: a cream ring that runs down around the puck in its last two seconds
        if (camp > CAMP - 2) {
          ctx.save(); ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.lineCap = "round";
          ctx.beginPath(); ctx.arc(puck.x, puck.y, PR + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp((CAMP - camp) / 2, 0, 1)); ctx.stroke(); ctx.restore();
        }
        shards(ctx, px0, py0, powerAt, 5, 6, 60);
        if (goalAt > 0) {
          const gx = goalSide === 0 ? T.x - 10 : T.x + T.w + 10;
          shards(ctx, gx, cy, goalAt, 31 + goalSide, 12, 120);
          if (tg < 1.2) {
            const ps = popScale(goalAt, 0.35);
            ctx.save(); ctx.translate(gx + (goalSide === 0 ? 120 : -120), cy - gm - 40); ctx.scale(ps, ps);
            label(ctx, "Goal", 0, 0, 34, PLAYER[1 - goalSide].paper, C.ink, { rot: goalSide === 0 ? -0.06 : 0.06, seed: 44 });
            ctx.restore();
          }
        }
        ctx.restore();
      },
    };
  },
};
