// Local practice: two players on one keyboard. The rules file is the authority here;
// online, the rollup is, and this loop only predicts.

import { LAYOUTS, MAX_SPEED, PLAYER_CSS, PLAYER_NAMES, RARITIES, SPAWNS, nextLayout, rarityFromRoll, setLayout } from "./constants";
import { DriveInput, KartBody, driveKart, knockKart, newKart, separateKarts } from "./kart";
import { MatchEvent, MatchState, applyStep, finish, fulfilCrate, newMatch, topSpeed } from "./rules";
import { World3D } from "../render/World3D";
import { Hud } from "../ui/hud";

type Phase = "title" | "countdown" | "playing" | "results";

const COUNTDOWN_S = 1.8; // 3 2 1 before the round; the round clock only starts at Go

const KEYMAP: Record<string, [number, keyof DriveKeys]> = {
  KeyW: [0, "up"], KeyS: [0, "down"], KeyA: [0, "left"], KeyD: [0, "right"],
  ArrowUp: [1, "up"], ArrowDown: [1, "down"], ArrowLeft: [1, "left"], ArrowRight: [1, "right"],
};
interface DriveKeys { up: boolean; down: boolean; left: boolean; right: boolean; }

export class LocalGame {
  phase: Phase = "title";
  state: MatchState;
  karts: KartBody[];
  private keys: DriveKeys[] = [
    { up: false, down: false, left: false, right: false },
    { up: false, down: false, left: false, right: false },
  ];
  private last = performance.now();
  active = false;
  /** True while another screen covers the arena: skip attract-mode rendering. */
  paused = false;

  constructor(private world: World3D, private hud: Hud) {
    this.state = newMatch(performance.now());
    this.state.crate = { kind: "loose", x: 640, y: 360, rarity: 3 }; // cover shot shows a Legendary crate
    this.karts = SPAWNS.map((s) => newKart(s.x, s.y, s.angle));
    this.karts[0].x = 470; this.karts[0].y = 300; this.karts[0].angle = 0.35;
    this.karts[1].x = 860; this.karts[1].y = 420; this.karts[1].angle = Math.PI + 0.5;
    window.addEventListener("keydown", (e) => this.onKey(e, true));
    window.addEventListener("keyup", (e) => this.onKey(e, false));
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Cover image for the shop box, rendered from the real arena. */
  cover(): string { return this.world.snapshot(this.state, this.karts); }

  enter(): void {
    this.active = true;
    this.attractSeeded = false;
    this.hud.show();
    this.hud.clearFeed();
    this.shiftYard(0);
    this.state = newMatch(performance.now());
    this.karts = SPAWNS.map((s) => newKart(s.x, s.y, s.angle));
    this.phase = "title";
    this.showTitle();
  }

  exit(): void {
    this.active = false;
    this.attractSeeded = false;
    this.phase = "title";
    this.keys.forEach((k) => { k.up = k.down = k.left = k.right = false; });
    this.hud.hidePanel();
    this.hud.hide();
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (!this.active) return;
    const m = KEYMAP[e.code];
    if (m) { this.keys[m[0]][m[1]] = down; e.preventDefault(); }
    if (!down) return;
    if (e.code === "Space" && this.phase === "title") { e.preventDefault(); this.start(); }
    if (e.code === "KeyR" && this.phase === "results") { e.preventDefault(); this.start(); }
  }

  private input(i: number): DriveInput {
    const k = this.keys[i];
    return { throttle: (k.up ? 1 : 0) - (k.down ? 1 : 0), steer: (k.right ? 1 : 0) - (k.left ? 1 : 0) };
  }

  private showTitle(): void {
    this.hud.showHowTo(() => this.start());
  }

  /** Rearrange the yard: the old stacks sink, a new layout drops in. Returns its name. */
  private shiftYard(to = nextLayout()): string {
    setLayout(to);
    this.world.setYard(to);
    return LAYOUTS[to].name;
  }

  /** Rematch / start: reset the yard and karts, count 3 2 1, then the round (and its clock) begins. */
  start(): void {
    this.shiftYard(0);
    this.state = newMatch(performance.now());
    this.karts = SPAWNS.map((s) => newKart(s.x, s.y, s.angle));
    this.keys.forEach((k) => { k.up = k.down = k.left = k.right = false; });
    this.phase = "countdown";
    this.countT = 0;
    this.countShown = 0;
    this.hud.hidePanel();
    this.hud.clearFeed();
  }

  private countT = 0;
  private countShown = 0;

  private go(): void {
    this.state = newMatch(performance.now());
    this.phase = "playing";
    this.hud.big("Go!", "lime");
    this.hud.pushFeed("Round on. Rolling the first crate…", "#c6ff2e");
  }

  /** Home-page attract mode: two simple bots play a real round under the same rules. */
  attract = true;
  private attractSeeded = false;

  private botInput(i: number): DriveInput {
    const me = this.karts[i], c = this.state.crate;
    let tx: number, ty: number;
    if (c.kind === "loose") { tx = c.x; ty = c.y; }
    else if (c.kind === "carried" && c.by === i) { tx = 640; ty = 690; } // head for the dock
    else if (c.kind === "carried") { tx = this.karts[c.by].x; ty = this.karts[c.by].y; } // chase the carrier
    else { tx = 640 + (i ? 120 : -120); ty = 360; }
    // A little wobble so the two bots never drive identical lines
    const wob = Math.sin(performance.now() / 700 + i * 2) * 0.35;
    const want = Math.atan2(ty - me.y, tx - me.x) + wob * 0.4;
    let diff = want - me.angle;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    return { throttle: Math.abs(diff) > 2.2 ? -0.4 : 1, steer: Math.max(-1, Math.min(1, diff * 2.2)) };
  }

  private frame(t: number): void {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    const now = performance.now();
    if (!this.active) {
      if (this.attract && !this.paused) this.attractStep(now, dt);
      requestAnimationFrame((tt) => this.frame(tt));
      return;
    }

    if (this.phase === "countdown") {
      this.countT += dt;
      const n = 3 - Math.floor(this.countT / (COUNTDOWN_S / 3));
      if (n <= 0) this.go();
      else if (n !== this.countShown) { this.countShown = n; this.hud.big(String(n), "cream"); }
    } else if (this.phase === "playing") {
      for (let i = 0; i < 2; i++) driveKart(this.karts[i], this.input(i), topSpeed(this.state, i), dt);
      separateKarts(this.karts[0], this.karts[1]);
      const events: MatchEvent[] = [];
      for (let i = 0; i < 2; i++) events.push(...applyStep(this.state, i, this.karts[i].x, this.karts[i].y, now));
      if (this.state.crate.kind === "rolling" && now >= this.state.crate.readyAt) {
        // Local stand-in for the VRF callback. Online, the rarity comes from MagicBlock VRF.
        events.push(...fulfilCrate(this.state, rarityFromRoll(Math.floor(Math.random() * 100))));
      }
      events.push(...finish(this.state, now));
      for (const e of events) this.onEvent(e);
    }

    const speeds = [topSpeed(this.state, 0), topSpeed(this.state, 1)];
    this.world.render(this.state, this.karts, speeds, now, dt, null);
    const clock = this.phase === "playing" ? now : this.phase === "results" ? this.state.deadline : this.state.startedAt;
    this.hud.update(this.state, clock, this.phase === "playing");
    requestAnimationFrame((tt) => this.frame(tt));
  }

  private attractStep(now: number, dt: number): void {
    if (!this.attractSeeded || this.state.ended) {
      this.state = newMatch(now);
      this.karts = SPAWNS.map((s) => newKart(s.x, s.y, s.angle));
      this.attractSeeded = true;
    }
    for (let i = 0; i < 2; i++) driveKart(this.karts[i], this.botInput(i), topSpeed(this.state, i), dt);
    separateKarts(this.karts[0], this.karts[1]);
    const events: MatchEvent[] = [];
    for (let i = 0; i < 2; i++) events.push(...applyStep(this.state, i, this.karts[i].x, this.karts[i].y, now));
    if (this.state.crate.kind === "rolling" && now >= this.state.crate.readyAt) {
      events.push(...fulfilCrate(this.state, rarityFromRoll(Math.floor(Math.random() * 100))));
    }
    events.push(...finish(this.state, now));
    for (const e of events) {
      if (e.type === "steal") {
        const a = this.karts[e.by], v = this.karts[e.from];
        const d = Math.hypot(v.x - a.x, v.y - a.y) || 1;
        knockKart(v, (v.x - a.x) / d, (v.y - a.y) / d, 260, MAX_SPEED);
        this.world.onRam(e.from, e.by);
      } else if (e.type === "bank") { this.world.onBank(e.rarity, e.seat); this.shiftYard(); }
      else if (e.type === "spawn") this.world.onSpawn();
    }
    const speeds = [topSpeed(this.state, 0), topSpeed(this.state, 1)];
    this.world.render(this.state, this.karts, speeds, now, dt, null);
  }

  private onEvent(e: MatchEvent): void {
    const rn = (r: number) => RARITIES[r].name;
    switch (e.type) {
      case "spawn":
        this.world.onSpawn();
        this.hud.pushFeed(`${rn(e.rarity)} crate dropped in the middle.`, RARITIES[e.rarity].css);
        break;
      case "pickup":
        this.world.onPickup(e.seat, e.rarity);
        this.hud.pushFeed(`${PLAYER_NAMES[e.seat]} grabbed the ${rn(e.rarity)} crate.`, PLAYER_CSS[e.seat]);
        break;
      case "steal": {
        const a = this.karts[e.by], v = this.karts[e.from];
        const d = Math.hypot(v.x - a.x, v.y - a.y) || 1;
        knockKart(v, (v.x - a.x) / d, (v.y - a.y) / d, 260, MAX_SPEED);
        this.world.onRam(e.from, e.by);
        this.hud.pushFeed(`${PLAYER_NAMES[e.by]} rammed ${PLAYER_NAMES[e.from]}. Crate loose!`, PLAYER_CSS[e.by]);
        break;
      }
      case "bank":
        this.world.onBank(e.rarity, e.seat);
        this.hud.big(`${PLAYER_NAMES[e.seat]} +${e.points}`, e.seat ? "lime" : "orange", `${rn(e.rarity)} banked`);
        this.hud.pushFeed(`${PLAYER_NAMES[e.seat]} banked a ${rn(e.rarity)} crate, +${e.points}.`, PLAYER_CSS[e.seat]);
        this.hud.pushFeed(`The yard shifts: ${this.shiftYard()}.`, "#f3e6cf");
        break;
      case "end":
        this.showResults(e.winner);
        break;
    }
  }

  private showResults(winner: number | null): void {
    this.phase = "results";
    this.keys.forEach((k) => { k.up = k.down = k.left = k.right = false; });
    this.hud.big("Time!", "cream");
    const state = this.state;
    window.setTimeout(() => {
      if (this.phase !== "results" || this.state !== state || !this.active) return;
      this.hud.showResults(winner, state, () => this.start());
    }, 1100);
  }
}
