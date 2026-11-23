import { DuelDef, PadState } from "../types";
import { C, Fill, PLAYER, boil, caps, clamp, label, paperRect, rivals, table, token } from "../draw";
import { sfx } from "../../ui/sound";
import { board, clock, edges, floor, pad, shake, shards } from "./kit";

// Rock, paper, scissors with hidden picks: lock a card face down, then both flip after a 3-2-1 beat.
const NAMES = ["rock", "paper", "scissors"] as const;
const VERB = ["blunts", "covers", "cut"] as const;
const DIRS = ["left", "up", "right"] as const;
const KEYS = ["AWD", "←↑→"] as const;
const CX = [490, 790] as const, CY = 345, CW = 220, CH = 300;
/** Seconds to pick before a player who hasn't loses the point; the length of each 3-2-1 beat before the flip. */
const PICK = 5, BEAT = 0.4;
/** A quick 0.15 s scale pop, u seconds after the moment. */
const pop = (u: number) => (u >= 0 && u < 0.15 ? 1 + 0.14 * Math.sin((u / 0.15) * Math.PI) : 1);

/** Rock: a punched fist blob. Paper: a flat ruled sheet. Scissors: two crossed strips with finger loops. */
function drawPick(ctx: CanvasRenderingContext2D, k: number, x: number, y: number, s: number, paper: Fill, seed: number): void {
  ctx.save();
  ctx.strokeStyle = C.ink; ctx.lineCap = "round"; ctx.lineWidth = Math.max(1.5, 3 * s);
  if (k === 0) {
    token(ctx, x, y, 50 * s, paper, undefined, seed);
    for (const dx of [-18, 0, 18]) { ctx.beginPath(); ctx.moveTo(x + dx * s, y - 44 * s); ctx.lineTo(x + dx * s, y - 16 * s); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(x - 36 * s, y + 2 * s); ctx.quadraticCurveTo(x - 4 * s, y + 22 * s, x + 22 * s, y + 2 * s); ctx.stroke();
  } else if (k === 1) {
    ctx.translate(x, y); ctx.rotate(-0.08);
    paperRect(ctx, -44 * s, -56 * s, 88 * s, 112 * s, paper, seed, true, { rim: 4 * s, ink: 3 * s, lift: 6 * s, jag: 3 * s });
    ctx.globalAlpha = 0.5;
    for (let j = 0; j < 4; j++) { ctx.beginPath(); ctx.moveTo(-30 * s, (-30 + j * 20) * s); ctx.lineTo(30 * s, (-30 + j * 20) * s); ctx.stroke(); }
  } else {
    for (const a of [-0.42, 0.42]) {
      ctx.save(); ctx.translate(x, y + 6 * s); ctx.rotate(a);
      paperRect(ctx, -9 * s, -64 * s, 18 * s, 92 * s, paper, seed + (a > 0 ? 7 : 0), true, { rim: 3 * s, ink: 2.5 * s, lift: 5 * s, jag: 2 * s });
      ctx.restore();
      token(ctx, x - Math.sin(a) * 40 * s, y + 6 * s + Math.cos(a) * 40 * s, 13 * s, paper, undefined, seed + 3);
    }
    token(ctx, x, y + 6 * s, 6 * s, "cream", undefined, seed + 5);
  }
  ctx.restore();
}

/** A printed card back: cream border, the player's paper panel, a lattice of cream diamonds, an ink pip. */
function cardBack(ctx: CanvasRenderingContext2D, p: 0 | 1, seed: number): void {
  paperRect(ctx, -CW / 2, -CH / 2, CW, CH, "cream", seed, true, { rim: 5, ink: 3, lift: 10, grain: 0.3 });
  const ix = -CW / 2 + 16, iy = -CH / 2 + 16, iw = CW - 32, ih = CH - 32;
  paperRect(ctx, ix, iy, iw, ih, PLAYER[p].paper, seed + 1, false, { ink: 2.5, jag: 1.5 });
  ctx.save();
  ctx.beginPath(); ctx.rect(ix + 4, iy + 4, iw - 8, ih - 8); ctx.clip();
  ctx.beginPath();
  for (let y = iy, row = 0; y < iy + ih + 14; y += 18, row++) for (let x = ix + (row % 2) * 13; x < ix + iw + 13; x += 26) {
    ctx.moveTo(x, y - 7); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 6, y); ctx.closePath();
  }
  ctx.fillStyle = C.cream; ctx.globalAlpha = 0.55; ctx.fill();
  ctx.restore();
  ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(26, 0); ctx.lineTo(0, 34); ctx.lineTo(-26, 0); ctx.closePath();
  ctx.lineJoin = "round"; ctx.strokeStyle = C.cream; ctx.lineWidth = 10; ctx.stroke();
  ctx.fillStyle = C.ink; ctx.fill();
}

export const handOff: DuelDef = {
  id: "hand-off",
  title: "Hand Off",
  genre: "Brains",
  line: "Rock, paper, scissors, picked in secret.",
  firstTo: 3,
  goal: "Pick rock, paper or scissors in secret before the clock runs out (no pick loses the point); the cards flip together and the stronger hand scores.",
  keys: [
    [{ keys: ["A"], does: "rock" }, { keys: ["W"], does: "paper" }, { keys: ["D"], does: "scissors" }],
    [{ keys: ["←"], does: "rock" }, { keys: ["↑"], does: "paper" }, { keys: ["→"], does: "scissors" }],
  ],
  create(api) {
    const e = edges();
    let pick = [-1, -1], phase: "pick" | "beat" | "show" | "done" = "pick", t = 0, deal = 0, now = 0, left = PICK, beatN = -1, cpuOn = false;
    let strikeAt = -9, struck = false;
    const lockAt = [-9, -9], late = [false, false];
    /** Each player's last few hands, newest first, so a player can try to read the other. */
    const past: number[][] = [[], []];
    const redeal = () => { pick = [-1, -1]; phase = "pick"; t = 0; deal++; left = PICK; beatN = -1; struck = false; late[0] = late[1] = false; };
    // sounds stay off while the computer plays both sides (the landing's live previews);
    // a lock sounds and looks the same whichever hand it is, so nothing gives a pick away
    const play = (f: () => void) => { if (!cpuOn) f(); };
    const lock = (i: 0 | 1, k: number) => { pick[i] = k; lockAt[i] = now; play(() => sfx.pickup()); };
    // computer player: think for a moment, then pick at random
    const bot = [{ id: -1, wait: 0, k: 0 }, { id: -1, wait: 0, k: 0 }];
    const cpu = (i: 0 | 1, dt: number): PadState => {
      if (i === 0) cpuOn = true; // the computer on both sides = a silent preview; vs a person it keeps its sounds
      const b = bot[i], o = pad();
      if (phase !== "pick" || pick[i] >= 0) return o;
      if (b.id !== deal) { b.id = deal; b.wait = 0.6 + Math.random() * 1.6; b.k = Math.floor(Math.random() * 3); }
      if ((b.wait -= dt) <= 0) o[DIRS[b.k]] = true;
      return o;
    };
    return {
      cpu,
      resetRound: redeal,
      update(dt, pads) {
        e.step(pads);
        now += dt;
        if (phase === "pick") {
          for (const i of [0, 1] as const) DIRS.forEach((d, k) => { if (pick[i] < 0 && e.hit(i, d)) lock(i, k); });
          left -= dt;
          // out of time: a player who never picked gives up the point (a random hand could still win it for them);
          // if neither picked, deal again
          if (left <= 0) {
            const slow = ([0, 1] as const).filter((i) => pick[i] < 0);
            if (slow.length === 2) { api.say("Nobody picked: deal again"); redeal(); return; }
            if (slow.length === 1) {
              const i = slow[0], w = (1 - i) as 0 | 1;
              late[i] = true; phase = "done"; play(() => sfx.crash());
              api.point(w, `${PLAYER[i].name} was too slow to pick`);
              return;
            }
          }
          if (pick[0] >= 0 && pick[1] >= 0) { phase = "beat"; t = 0; }
        } else if (phase === "beat") {
          t += dt;
          const n = Math.floor(t / BEAT);
          if (n !== beatN && n < 3) { beatN = n; play(() => sfx.tick()); }
          if (t >= BEAT * 3) { phase = "show"; t = 0; play(() => sfx.whoosh()); }
        } else if (phase === "show") {
          t += dt;
          const r = (pick[0] - pick[1] + 3) % 3;
          if (t >= 0.32 && !struck) {
            struck = true;
            past.forEach((h, i) => { h.unshift(pick[i]); h.length = Math.min(h.length, 4); });
            if (r) { strikeAt = clock(); play(() => { sfx.hit(1); sfx.score(); }); } else play(() => sfx.bounce());
          }
          if (t < 0.6) return; // let the flip land first
          if (r === 0) { if (t >= 1.6) redeal(); return; }
          const w = (r === 1 ? 0 : 1) as 0 | 1, k = pick[w];
          phase = "done";
          api.point(w, `${PLAYER[w].name}'s ${NAMES[k]} ${VERB[k]} ${NAMES[(k + 2) % 3]}`);
        }
      },
      draw(ctx) {
        table(ctx, 51);
        rivals(ctx);
        const [sx, sy] = shake(strikeAt, 7, 0.25);
        ctx.save(); ctx.translate(sx, sy);
        board(ctx, 330, 128, 620, 532, 52);
        floor(ctx, 348, 146, 584, 496, "corrugated", 53);
        const open = phase === "show" || phase === "done", f = open ? clamp(t / 0.3, 0, 1) : 0;
        const res = f >= 1 ? (pick[0] - pick[1] + 3) % 3 : 0, hitK = clamp((clock() - strikeAt) / 0.18, 0, 1);
        for (const i of [0, 1] as const) {
          const x = CX[i];
          if (pick[i] < 0) {
            ctx.save(); boil(ctx, 55 + i, x, CY);
            ctx.strokeStyle = C.cream; ctx.globalAlpha = 0.7; ctx.lineWidth = 4; ctx.setLineDash([16, 12]); ctx.lineJoin = "round";
            ctx.strokeRect(x - CW / 2 + 6, CY - CH / 2 + 6, CW - 12, CH - 12);
            ctx.restore();
            if (late[i]) label(ctx, "too slow", x, CY, 26, "cream", C.ink, { font: "type", rot: 0.04, seed: 57 + i });
          } else {
            // the card: printed back while hidden, a squeeze-flip to the cream face once both are in
            const s = f > 0.5 ? pop(t - 0.3) : pop(now - lockAt[i]);
            const beaten = res !== 0 && res === 2 - i, won = res !== 0 && res === i + 1, out = i ? 1 : -1;
            ctx.save(); boil(ctx, 60 + i, x, CY);
            // the winning hand lunges in, the beaten one is knocked back and tips over
            ctx.translate(x + (beaten ? out * 26 * hitK : won ? -out * 16 * Math.sin(hitK * Math.PI) : 0), CY);
            if (beaten) { ctx.rotate(out * 0.16 * hitK); ctx.globalAlpha = 1 - 0.45 * hitK; }
            ctx.scale(Math.max(0.03, Math.abs(Math.cos(f * Math.PI))) * s, s);
            if (f > 0.5) {
              paperRect(ctx, -CW / 2, -CH / 2, CW, CH, "cream", 62 + i, true, { rim: 5, ink: 3, lift: 10, grain: 0.3 });
              drawPick(ctx, pick[i], 0, 4, 1.5, PLAYER[i].paper, 64 + i);
            } else cardBack(ctx, i, 62 + i);
            ctx.restore();
            if (late[i] && f < 1) label(ctx, "too slow", x, CY + CH / 2 - 10, 18, "cream", C.ink, { font: "type", rot: 0.04, seed: 57 + i });
            if (beaten) shards(ctx, x, CY, strikeAt, 58 + i + deal, 10, 120);
          }
          // the last few hands this player showed, newest nearest the middle
          past[i].forEach((k, j) => {
            const hx = x + (i ? 1 : -1) * (j * 40 - 60), hy = 521;
            ctx.save(); ctx.globalAlpha = 1 - j * 0.18;
            ctx.fillStyle = C.cream; ctx.fillRect(hx - 16, hy - 16, 32, 32);
            ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.strokeRect(hx - 16, hy - 16, 32, 32);
            drawPick(ctx, k, hx, hy, 0.22, PLAYER[i].paper, 66 + k);
            ctx.restore();
          });
          // key chips: which direction plays which hand
          DIRS.forEach((_, k) => {
            const cx = x + (k - 1) * 74, cy = 588;
            ctx.save(); boil(ctx, 80 + k + i * 3, cx, cy);
            paperRect(ctx, cx - 31, cy - 36, 62, 72, "cream", 82 + k + i * 3, true, { rim: 3, ink: 2.5, lift: 5, jag: 2 });
            drawPick(ctx, k, cx, cy - 10, 0.3, PLAYER[i].paper, 86 + k);
            caps(ctx, KEYS[i][k], cx, cy + 22, 20, C.ink);
            ctx.restore();
          });
        }
        if (phase === "pick") {
          // the pick clock: a cream strip with an ink fuse burning down, twitching orange near the end
          const w = 300, fr = clamp(left / PICK, 0, 1);
          ctx.save(); boil(ctx, 76, 640, 172, fr < 0.3 ? 2.5 : 0.8);
          paperRect(ctx, 640 - w / 2, 160, w, 24, "cream", 77, true, { rim: 3, ink: 2.5, lift: 5, jag: 2 });
          ctx.fillStyle = fr < 0.3 ? C.orange : C.ink; ctx.fillRect(646 - w / 2, 166, (w - 12) * fr, 12);
          ctx.restore();
        }
        if (phase === "beat") {
          const n = Math.min(2, Math.floor(t / BEAT));
          ctx.save(); boil(ctx, 72, 640, CY, 1.5);
          token(ctx, 640, CY, (30 + n * 6) * pop(t - n * BEAT), n === 2 ? "orange" : "cream", String(3 - n), 73);
          ctx.restore();
        } else if (open && f >= 1 && pick[0] === pick[1]) label(ctx, "Again", 640, CY, 40, "cream", C.ink, { rot: -0.05, seed: 74 });
        else if (!open) token(ctx, 640, CY, 26, "kraft", "vs", 75);
        ctx.restore();
      },
    };
  },
};
