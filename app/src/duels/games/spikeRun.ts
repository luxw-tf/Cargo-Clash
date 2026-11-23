// Spike Run: each player races their own randomly built course in their own lane, jumping paper spikes and
// landing on crates. Both courses are drawn from the same mix, so neither is harder on average. It speeds
// up as it goes; the first to crash gives the point away.
// Smoothness: the still parts (table, board, lanes) are painted once into a cached picture, and nothing that
// scrolls gets the 8 fps stop-motion wobble, so the run reads as one smooth motion.
import { DuelDef, PadState } from "../types";
import { C, PLAYER, label, onArtReady, paperRect, playerToken, rng, speedLines, table, tape, typeFont } from "../draw";
import { board, pad, shake } from "./kit";
import { sfx } from "../../ui/sound";

const PX = 300, R = 24, GRAV = 2700, JUMP = 930;
/** Let go while rising and the jump is cut to this speed: a tap is a short hop, a hold a full jump. */
const HOP = JUMP * 0.5;
/** Sound only from the duel being played, not from the landing's live previews. */
const live = () => typeof document !== "undefined" && !!document.querySelector?.(".duel:not([hidden])");
const LANES = [380, 650]; // ground line (top of the kraft strip) for Rush, then Vex
const LANE_H = 220;
const BX = 110, BW = 1060;

type Kind = "spike" | "spike2" | "crate" | "tall";
interface Ob { x: number; kind: Kind }
const SIZE: Record<Kind, { w: number; h: number }> = {
  spike: { w: 44, h: 46 }, spike2: { w: 88, h: 46 }, crate: { w: 60, h: 58 }, tall: { w: 60, h: 100 },
};
interface Runner { y: number; vy: number; ground: boolean; rot: number; dead: boolean; landAt: number }
interface Track { obs: Ob[]; next: number; gen: () => number }

const now = () => performance.now() / 1000;
const isSpike = (k: Kind) => k === "spike" || k === "spike2";

/** The parts of the scene that never move: table, framed board, both lanes and their ground strips. */
function paintStill(ctx: CanvasRenderingContext2D): void {
  table(ctx, 70);
  board(ctx, BX, 120, BW, 580, 71);
  for (const i of [0, 1] as const) {
    const G = LANES[i], top = G - LANE_H + 40;
    paperRect(ctx, BX + 20, top, BW - 40, G - top, "road", 73 + i, false, { ink: 3, jag: 2, grain: 0.2 });
    paperRect(ctx, BX + 20, top, 10, G - top, PLAYER[i].paper, 75 + i, false, { ink: 2, jag: 1 });
    paperRect(ctx, BX + 20, G, BW - 40, 34, "kraft", 77 + i, false, { ink: 3, jag: 2, grain: 0.25 });
  }
}

export const spikeRun: DuelDef = {
  id: "spike-run",
  title: "Spike Run",
  genre: "Reflex",
  line: "Jump the spikes. First to crash loses.",
  firstTo: 3,
  goal: "Jump the spikes and land on the crates; tap for a short hop, hold for a high jump. First to crash loses the point.",
  keys: [[{ keys: ["Space"], does: "jump: tap to hop, hold to go high" }], [{ keys: ["Enter"], does: "jump: tap to hop, hold to go high" }]],
  create(api) {
    let s = 0, t = 0, over = false, crashAt = -9, gear = 0;
    const run: Runner[] = [];
    const tracks: Track[] = [];
    const speed = () => Math.min(780, 440 + t * 22);
    const build = (tr: Track) => {
      while (tr.next < s + 1800) {
        const late = t > 6, r = tr.gen();
        const kind: Kind = r < 0.42 ? "spike" : r < 0.62 ? "spike2" : r < 0.86 || !late ? "crate" : "tall";
        tr.obs.push({ x: tr.next, kind });
        tr.next += SIZE[kind].w + 290 + tr.gen() * 330 + speed() * 0.12;
      }
      while (tr.obs.length && tr.obs[0].x + SIZE[tr.obs[0].kind].w < s - PX - 80) tr.obs.shift();
    };
    // the obstacle under or just ahead of runner i
    const ahead = (i: 0 | 1) => tracks[i]?.obs.find((o) => o.x + SIZE[o.kind].w > s - R);

    // computer: jumps when the next obstacle is a stride away, with a human-sized error, and holds the key
    // for a full jump (short hops over single spikes now and then)
    const err = [0, 0], seen: (Ob | undefined)[] = [undefined, undefined], hold = [0, 0];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      const o = ahead(i), me = run[i];
      if (!o || !me || over) return pad();
      if (hold[i] > 0) { hold[i] -= dt; return pad({ action: true }); }
      if (seen[i] !== o) { seen[i] = o; err[i] = (Math.random() - 0.5) * 80 + (Math.random() < 0.14 ? (Math.random() < 0.5 ? 95 : -75) : 0); }
      const lead = speed() * (o.kind === "tall" ? 0.26 : 0.2) + err[i];
      const d = o.x - s;
      if (me.ground && d > 0 && d < lead + 10 && d > lead - 40) {
        hold[i] = o.kind === "spike" && Math.random() < 0.3 ? 0.12 : 0.34;
        return pad({ action: true, actionHit: true });
      }
      return pad();
    };

    // the cached still picture, rebuilt when the canvas size changes or the paper art finishes loading
    let still: HTMLCanvasElement | null = null, stillKey = "", artReady = false;
    onArtReady(() => { artReady = true; stillKey = ""; });

    const inst = {
      cpu,
      resetRound() {
        s = 0; t = 0; over = false; crashAt = -9; gear = 0;
        for (const i of [0, 1] as const) {
          run[i] = { y: LANES[i] - R, vy: 0, ground: true, rot: 0, dead: false, landAt: -9 };
          tracks[i] = { obs: [], next: 700, gen: rng((Math.random() * 1e9) >>> 0) };
          build(tracks[i]);
        }
      },
      update(dt: number, pads: [PadState, PadState]) {
        if (over) return;
        t += dt;
        s += speed() * dt;
        // call out each step up in pace, so a rising difficulty reads as such
        const g = Math.floor((speed() - 440) / 85);
        if (g > gear) { gear = g; api.say(speed() >= 780 ? "Top speed" : "Faster!"); }
        for (const i of [0, 1] as const) {
          build(tracks[i]);
          const me = run[i], G = LANES[i];
          const held = pads[i].action || pads[i].actionHit || pads[i].up;
          if (me.ground && held) { me.vy = -JUMP; me.ground = false; if (live()) sfx.jump(); }
          else if (!held && me.vy < -HOP) me.vy = -HOP; // let go early: a short hop
          const prevBottom = me.y + R;
          me.vy += GRAV * dt; me.y += me.vy * dt;
          me.rot = me.ground ? Math.round(me.rot / (Math.PI / 2)) * (Math.PI / 2) : me.rot + dt * 7.5;
          let floor = G;
          for (const o of tracks[i].obs) {
            const z = SIZE[o.kind], left = o.x - s + PX, right = left + z.w;
            if (right < PX - R || left > PX + R) continue;
            if (isSpike(o.kind)) {
              // the deadly part is the middle of each point, not its sloping edges
              const inner = PX + R * 0.6 > left + z.w * 0.2 && PX - R * 0.6 < right - z.w * 0.2;
              if (inner && me.y + R > G - z.h * 0.62) me.dead = true;
            } else {
              const top = G - z.h;
              if (prevBottom <= top + 6 && me.vy >= 0) floor = Math.min(floor, top);
              else if (me.y + R > top + 8 && PX + R * 0.7 > left && PX - R * 0.7 < right) me.dead = true;
            }
          }
          if (me.y + R >= floor) { if (!me.ground && me.vy > 300) me.landAt = now(); me.y = floor - R; me.vy = 0; me.ground = true; }
          else if (me.ground && me.y + R < floor - 1) me.ground = false;
        }
        if (run[0].dead || run[1].dead) {
          over = true; crashAt = now();
          if (live()) sfx.crash();
          if (run[0].dead && run[1].dead) { api.say("Both down. Again"); setTimeout(() => inst.resetRound(), 900); return; }
          const loser = run[0].dead ? 0 : 1, w = (1 - loser) as 0 | 1;
          api.point(w, `${PLAYER[loser].name} crashed`);
        }
      },
      draw(ctx: CanvasRenderingContext2D) {
        // still parts: one cached picture at the canvas's own pixel size
        const m = ctx.getTransform(), cw = ctx.canvas.width, ch = ctx.canvas.height;
        const key = `${cw}x${ch}:${m.a.toFixed(4)}:${m.e.toFixed(1)}:${m.f.toFixed(1)}`;
        const [sx, sy] = shake(crashAt, 9, 0.3);
        if (!artReady) paintStill(ctx);
        else {
          if (key !== stillKey || !still) {
            still = still ?? document.createElement("canvas");
            still.width = cw; still.height = ch;
            const sc = still.getContext("2d")!;
            sc.setTransform(m); paintStill(sc);
            stillKey = key;
          }
          ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(still, sx * m.a, sy * m.d); ctx.restore();
        }
        ctx.save(); ctx.translate(sx, sy);

        ctx.save(); ctx.beginPath(); ctx.rect(BX + 30, 120, BW - 50, 580); ctx.clip();
        for (const i of [0, 1] as const) {
          const G = LANES[i], top = G - LANE_H + 40;
          // far hills: torn cream paper drifting at a fraction of the speed, so the lane has depth
          ctx.save(); ctx.beginPath(); ctx.rect(BX + 30, top, BW - 50, G - top); ctx.clip();
          for (const [k, a, hgt] of [[0.18, 0.07, 70], [0.36, 0.11, 44]] as const) {
            const off = (s * k) % 60;
            ctx.beginPath(); ctx.moveTo(BX, G);
            for (let x = BX - off; x < BX + BW + 60; x += 60) {
              const n = Math.round((x + s * k - BX) / 60); // the hill's place in the world, so it scrolls with it
              ctx.lineTo(x, G - hgt * (0.45 + 0.55 * Math.abs(Math.sin(n * 1.7 + i))));
            }
            ctx.lineTo(BX + BW, G); ctx.closePath();
            ctx.fillStyle = `rgba(243,230,207,${a})`; ctx.fill();
          }
          ctx.restore();
          // ground ticks scroll past so the speed reads
          ctx.fillStyle = "rgba(22,18,15,0.55)";
          for (let x = BX + 40 - (s % 80); x < BX + BW - 30; x += 80) ctx.fillRect(x, G + 14, 26, 4);

          for (const o of tracks[i]?.obs ?? []) {
            const z = SIZE[o.kind], x = o.x - s + PX;
            if (x > BX + BW || x + z.w < BX) continue;
            if (isSpike(o.kind)) {
              const n = o.kind === "spike2" ? 2 : 1, w = z.w / n;
              for (let k = 0; k < n; k++) {
                const x0 = x + k * w;
                ctx.beginPath(); ctx.moveTo(x0 + 4, G + 6); ctx.lineTo(x0 + w / 2 + 4, G - z.h + 6); ctx.lineTo(x0 + w + 4, G + 6); ctx.closePath();
                ctx.fillStyle = C.shadow; ctx.fill();
                ctx.beginPath(); ctx.moveTo(x0, G); ctx.lineTo(x0 + w / 2, G - z.h); ctx.lineTo(x0 + w, G); ctx.closePath();
                ctx.lineJoin = "round"; ctx.strokeStyle = C.cream; ctx.lineWidth = 7; ctx.stroke();
                ctx.fillStyle = C.ink; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.stroke();
                ctx.fillStyle = PLAYER[i].color; ctx.beginPath(); ctx.moveTo(x0 + w / 2, G - z.h + 8); ctx.lineTo(x0 + w / 2 + 6, G - z.h + 20); ctx.lineTo(x0 + w / 2 - 6, G - z.h + 20); ctx.closePath(); ctx.fill();
              }
            } else {
              paperRect(ctx, x, G - z.h, z.w, z.h, o.kind === "tall" ? "corrugated" : "kraft", 80 + (Math.round(o.x) % 50), true, { rim: 3, ink: 3, lift: 6, jag: 1.5 });
              tape(ctx, x + z.w / 2, G - z.h / 2, z.w * 1.1, 0.5, "a");
            }
          }
          const me = run[i];
          if (!me) continue;
          ctx.save();
          if (!me.ground && !me.dead) speedLines(ctx, PX, me.y, speed(), 0, R, 300);
          // a quick squash on landing, so every touchdown has weight
          const la = now() - me.landAt, sq = la < 0.14 ? 1 - 0.22 * Math.sin((la / 0.14) * Math.PI) : 1;
          ctx.translate(PX, me.y + R); ctx.scale(2 - sq, sq); ctx.translate(0, -R); ctx.rotate(me.rot); ctx.translate(-PX, -me.y);
          playerToken(ctx, i, PX, me.y, R);
          ctx.restore();
          if (me.dead) {
            const k = Math.min(1, (now() - crashAt) * 4), r = rng(40 + i);
            ctx.save(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2;
            for (let j = 0; j < 9; j++) {
              const a = r() * Math.PI * 2, d = (30 + r() * 70) * k;
              ctx.fillStyle = [C.orange, C.lime, C.cream][j % 3];
              ctx.save(); ctx.translate(PX + Math.cos(a) * d, me.y + Math.sin(a) * d); ctx.rotate(a);
              ctx.beginPath(); ctx.moveTo(-9, -4); ctx.lineTo(9, 0); ctx.lineTo(-4, 6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
            }
            ctx.restore();
            label(ctx, "Crash", PX + 70, me.y - 40, 26, "cream", C.ink, { rot: -0.08, seed: 95 + i });
          }
          // distance run, top right of the lane
          ctx.font = typeFont(24); ctx.fillStyle = "rgba(243,230,207,0.75)"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
          ctx.fillText(`${Math.floor(s / 40)} m`, BX + BW - 40, G - LANE_H + 66);
        }
        ctx.restore();
        ctx.restore();
      },
    };
    return inst;
  },
};
