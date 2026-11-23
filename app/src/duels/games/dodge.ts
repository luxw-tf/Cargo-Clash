// Top-down dodgeball. Each player roams their own half and throws across; first clean hit wins.
// Hold the throw key to wind up a faster ball (you move slower while you do), hold up or down as you let go
// to angle it off the side walls. Two balls that meet knock each other out. Long rounds speed the balls up.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, boil, clamp, paperRect, playerToken, speedLines, table, token } from "../draw";
import { board, clock, floor, pad, popScale, shake, shards } from "./kit";
import { sfx } from "../../ui/sound";

const F = { x: 130, y: 130, w: 1020, h: 540 };
const MID = F.x + F.w / 2, GAP = 50, PR = 36, BR = 14, SPEED = 460, CD = 0.7;
const THROW = 860, THROW_MAX = 1400, WIND = 0.6, WIND_SLOW = 0.55, ANGLE = 0.34, RUSH_AT = 8;

/** A cream ball with two inked seams. */
function seamBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, spin: number): void {
  token(ctx, x, y, r, "cream", undefined, 9);
  ctx.save(); ctx.translate(x, y); ctx.rotate(spin); ctx.strokeStyle = C.ink; ctx.lineWidth = Math.max(1.5, r * 0.11); ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(-r * 1.35, 0, r, -0.75, 0.75); ctx.stroke();
  ctx.beginPath(); ctx.arc(r * 1.35, 0, r, Math.PI - 0.75, Math.PI + 0.75); ctx.stroke();
  ctx.restore();
}

interface Ball { x: number; y: number; vx: number; vy: number; live: boolean; power: number; }

export const dodge: DuelDef = {
  id: "dodge",
  title: "Dodge",
  genre: "Sport",
  line: "Throw straight across. Duck what comes back.",
  firstTo: 3,
  goal: "Hit your rival with a ball before they hit you. Hold to throw harder, angle it off the walls.",
  keys: [
    [{ keys: ["W", "A", "S", "D"], does: "move" }, { keys: ["Space"], does: "hold to wind up, let go to throw (hold W or S to angle it)" }],
    [{ keys: ["↑", "←", "↓", "→"], does: "move" }, { keys: ["Enter"], does: "hold to wind up, let go to throw (hold ↑ or ↓ to angle it)" }],
  ],
  create(api) {
    const p = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    const balls: Ball[] = [{ x: 0, y: 0, vx: 0, vy: 0, live: false, power: 0 }, { x: 0, y: 0, vx: 0, vy: 0, live: false, power: 0 }];
    const cd = [0, 0], wind = [-1, -1]; // wind: seconds held (-1 when not winding up)
    let over = false, endAt = -9, hurt = 0, hx = 0, hy = 0, roundT = 0, rushSaid = false;
    let clashAt = -9, cx = 0, cy = 0, wallAt = -9;
    const throwAt = [-9, -9], dodgeAt = [-9, -9], passed = [false, false];
    const minX = (i: number) => (i === 0 ? F.x + PR : MID + GAP + PR);
    const maxX = (i: number) => (i === 0 ? MID - GAP - PR : F.x + F.w - PR);
    const canThrow = (i: number) => !over && !balls[i].live && cd[i] === 0;
    const rush = () => 1 + clamp((roundT - RUSH_AT) * 0.06, 0, 0.5);

    const release = (i: 0 | 1, iy: number) => {
      const k = clamp(wind[i] / WIND, 0, 1), sp = (THROW + (THROW_MAX - THROW) * k) * rush(), d = i === 0 ? 1 : -1;
      const a = iy * ANGLE;
      Object.assign(balls[i], { x: p[i].x + d * (PR + BR), y: p[i].y, vx: d * sp * Math.cos(a), vy: sp * Math.sin(a), live: true, power: k });
      wind[i] = -1; cd[i] = CD; throwAt[i] = clock(); passed[1 - i] = false;
      sfx.whoosh();
    };

    // computer: line up with the rival (or a wall bank) and throw, sometimes wound up; sidestep an incoming
    // ball, but only sometimes in time
    const plan = [{ t: 0, y: 400, x: 300, dodge: false, saw: false, hold: 0, ang: 0 }, { t: 0, y: 400, x: 980, dodge: false, saw: false, hold: 0, ang: 0 }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const me = p[i], them = p[1 - i], inb = balls[1 - i], a = plan[i];
      a.t -= dt;
      if (inb.live && !a.saw) { a.saw = true; a.t = Math.min(a.t, 0.08 + Math.random() * 0.12); }
      if (!inb.live) a.saw = false;
      const incoming = inb.live && Math.abs(inb.y + inb.vy * Math.abs((me.x - inb.x) / (inb.vx || 1)) - me.y) < PR + BR + 10;
      if (a.t <= 0 && !(a.dodge && inb.live)) {
        a.t = 0.14 + Math.random() * 0.16;
        a.dodge = incoming && Math.random() < 0.4;
        a.y = a.dodge ? me.y + (me.y < F.y + F.h / 2 ? 1 : -1) * 120 : them.y + (Math.random() - 0.5) * 60;
        a.x = i === 0 ? MID - GAP - 200 - Math.random() * 220 : MID + GAP + 200 + Math.random() * 220;
      }
      const ey = a.y - me.y, ex = a.x - me.x;
      const mv = { up: ey < -8, down: ey > 8, left: ex < -12, right: ex > 12 };
      if (wind[i] >= 0) {
        // keep winding until the planned hold, then let go with the planned angle
        if (wind[i] < a.hold) return pad({ ...mv, action: true });
        return pad({ left: mv.left, right: mv.right, up: a.ang < 0, down: a.ang > 0 });
      }
      if (canThrow(i)) {
        const dx = Math.abs(them.x - me.x), dy = them.y - me.y;
        const straight = Math.abs(dy) < 40, bank = Math.abs(Math.abs(dy) - dx * Math.tan(ANGLE)) < 40;
        if ((straight || bank) && Math.random() < 0.04) {
          a.ang = straight ? 0 : Math.sign(dy); a.hold = Math.random() < 0.5 ? 0 : Math.random() * WIND;
          return pad({ ...mv, action: true, actionHit: true });
        }
      }
      return pad(mv);
    };
    return {
      cpu,
      resetRound() {
        p[0].x = F.x + 180; p[1].x = F.x + F.w - 180;
        p[0].y = p[1].y = F.y + F.h / 2;
        balls[0].live = balls[1].live = false; cd[0] = cd[1] = 0; wind[0] = wind[1] = -1; over = false; endAt = -9;
        roundT = 0; rushSaid = false;
      },
      update(dt, pads) {
        if (over) return;
        roundT += dt;
        if (!rushSaid && roundT > RUSH_AT) { rushSaid = true; api.say("The balls speed up"); }
        for (const i of [0, 1] as const) {
          const q = pads[i], ix = (q.right ? 1 : 0) - (q.left ? 1 : 0), iy = (q.down ? 1 : 0) - (q.up ? 1 : 0);
          const l = Math.hypot(ix, iy) || 1, sp = SPEED * (wind[i] >= 0 ? WIND_SLOW : 1);
          p[i].x = clamp(p[i].x + (ix / l) * sp * dt, minX(i), maxX(i));
          p[i].y = clamp(p[i].y + (iy / l) * sp * dt, F.y + PR, F.y + F.h - PR);
          cd[i] = Math.max(0, cd[i] - dt);
          if (q.actionHit && canThrow(i) && wind[i] < 0) wind[i] = 0;
          if (wind[i] >= 0) {
            if (q.action) wind[i] = Math.min(WIND, wind[i] + dt);
            else release(i, iy);
          }
        }
        // two balls that meet knock each other out
        const [a, b] = balls;
        if (a.live && b.live && Math.hypot(a.x - b.x, a.y - b.y) < BR * 2 + 4) {
          a.live = b.live = false; clashAt = clock(); cx = (a.x + b.x) / 2; cy = (a.y + b.y) / 2;
          sfx.hit(0.8); api.say("The balls knock each other out");
        }
        for (const i of [0, 1] as const) {
          const b = balls[i], o = (1 - i) as 0 | 1;
          if (!b.live) continue;
          // a few sub-steps, so a wound-up ball can't skip past someone on a slow frame
          const n = Math.ceil((Math.abs(b.vx) * dt) / 24), h = dt / n;
          for (let s = 0; s < n && b.live; s++) {
            b.x += b.vx * h; b.y += b.vy * h;
            if (b.y < F.y + BR || b.y > F.y + F.h - BR) {
              b.y = clamp(b.y, F.y + BR, F.y + F.h - BR); b.vy = -b.vy;
              if (clock() - wallAt > 0.05) { wallAt = clock(); sfx.bounce(); }
            }
            const dd = Math.hypot(b.x - p[o].x, b.y - p[o].y);
            if (dd < PR + BR) {
              over = true; endAt = clock(); hurt = o; hx = b.x; hy = b.y;
              sfx.crash(); sfx.hit(1);
              api.point(i, b.power > 0.7 ? `${PLAYER[i].name} fires one through ${PLAYER[o].name}` : `${PLAYER[i].name} tags ${PLAYER[o].name}`);
              return;
            }
            // a close shave: the dodger gets a little pop when the ball whistles past
            if (!passed[o] && dd < PR + BR + 22 && (b.x - p[o].x) * (i === 0 ? 1 : -1) > 0) { passed[o] = true; dodgeAt[o] = clock(); sfx.tick(); }
            if (b.x < F.x - BR || b.x > F.x + F.w + BR) b.live = false;
          }
        }
      },
      draw(ctx) {
        table(ctx, 16);
        const [sx, sy] = shake(endAt, 10, 0.3);
        ctx.save(); ctx.translate(sx, sy);
        board(ctx, F.x - 20, F.y - 20, F.w + 40, F.h + 40, 16);
        floor(ctx, F.x, F.y, F.w, F.h, "kraft", 17, 14);
        const te = clock() - endAt;
        ctx.save(); boil(ctx, 17, F.x + F.w / 2, F.y + F.h / 2, 0.4);
        // the no-go band: cream hatching between two cream lines
        ctx.save(); ctx.beginPath(); ctx.rect(MID - GAP, F.y + 14, GAP * 2, F.h - 28); ctx.clip();
        ctx.strokeStyle = "rgba(243,230,207,0.5)"; ctx.lineWidth = 5; ctx.beginPath();
        for (let y = F.y - GAP * 2; y < F.y + F.h + GAP * 2; y += 22) { ctx.moveTo(MID - GAP, y); ctx.lineTo(MID + GAP, y + GAP * 2); }
        ctx.stroke(); ctx.restore();
        ctx.strokeStyle = C.cream; ctx.lineWidth = 5;
        for (const x of [MID - GAP, MID + GAP]) { ctx.beginPath(); ctx.moveTo(x, F.y + 14); ctx.lineTo(x, F.y + F.h - 14); ctx.stroke(); }
        ctx.beginPath(); ctx.arc(MID, F.y + F.h / 2, 70, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        // set pieces: the taped centre strip and each player's back line in their paper
        paperRect(ctx, MID - 7, F.y - 12, 14, F.h + 24, "cream", 20, true, { rim: 3, ink: 3, lift: 6, jag: 1.5 });
        paperRect(ctx, F.x + 26, F.y + 30, 12, F.h - 60, PLAYER[0].paper, 19, true, { rim: 3, ink: 2.5, lift: 4, jag: 1.5 });
        paperRect(ctx, F.x + F.w - 38, F.y + 30, 12, F.h - 60, PLAYER[1].paper, 21, true, { rim: 3, ink: 2.5, lift: 4, jag: 1.5 });
        for (const i of [0, 1] as const) {
          const d = i === 0 ? 1 : -1;
          const k = popScale(throwAt[i], 0.14) * popScale(dodgeAt[i], 0.12) * (over && hurt === i ? popScale(endAt, 0.3) : 1);
          ctx.save(); boil(ctx, 22 + i, p[i].x, p[i].y);
          if (wind[i] >= 0) {
            // winding up: a ring fills in the player's colour
            const f = wind[i] / WIND;
            ctx.strokeStyle = "rgba(22,18,15,0.4)"; ctx.lineWidth = 7;
            ctx.beginPath(); ctx.arc(p[i].x, p[i].y + 4, PR + 12, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = f >= 1 ? C.cream : PLAYER[i].color; ctx.lineWidth = 7;
            ctx.beginPath(); ctx.arc(p[i].x, p[i].y + 4, PR + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); ctx.stroke();
          } else if (canThrow(i)) {
            // ready ring when you can throw
            ctx.strokeStyle = C.cream; ctx.lineWidth = 4; ctx.setLineDash([9, 7]);
            ctx.beginPath(); ctx.arc(p[i].x, p[i].y + 4, PR + 12, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
          }
          ctx.translate(p[i].x, p[i].y); ctx.scale(k, k);
          playerToken(ctx, i, 0, 0, PR);
          // the tagged player flashes cream
          if (over && hurt === i && te < 0.6 && Math.floor(te * 14) % 2 === 0) { ctx.globalAlpha = 0.7; token(ctx, 0, 0, PR, "cream", undefined, 24); }
          ctx.restore();
          // the ball in hand, pulled back further the longer it is wound up
          if (wind[i] >= 0) seamBall(ctx, p[i].x + d * (PR + 6 - 14 * (wind[i] / WIND)), p[i].y - PR * 0.6, BR, 0);
        }
        // balls in flight: no boil (they move fast); a wound-up ball carries a ring of the thrower's colour
        for (const i of [0, 1] as const) {
          const b = balls[i];
          if (!b.live) continue;
          speedLines(ctx, b.x, b.y, b.vx, b.vy, BR, 200);
          if (b.power > 0.3) { ctx.fillStyle = PLAYER[i].color; ctx.globalAlpha = 0.4 + b.power * 0.5; ctx.beginPath(); ctx.arc(b.x, b.y + 2, BR + 4 + b.power * 6, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
          seamBall(ctx, b.x, b.y, BR, b.x / BR);
        }
        shards(ctx, cx, cy, clashAt, 7, 7, 60);
        if (over) shards(ctx, hx, hy, endAt, 30 + hurt, 11, 110);
        ctx.restore();
      },
    };
  },
};
