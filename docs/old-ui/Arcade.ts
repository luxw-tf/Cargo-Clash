// The landing IS the claw machine.
// Outside: the illustrated machine under a stage light. The first scroll (or "Step inside") zooms
// through the glass. Inside: the whole screen is the play area. Capsules fall into the pit, and a
// real crane, built from Matter.js bodies, does the picking: aim, drop, the prongs close on
// whatever is under them, lift, carry to the chute and let go. A grip can slip, like the real
// thing. A capsule that lands in the chute opens its duel.
//
// Physics notes (Matter.js has no continuous collision detection): prongs are thick, the claw
// moves slowly, and every frame runs several small engine steps so nothing tunnels through.

import Matter from "matter-js";
import { ART } from "./paper";
import { GAMES } from "../shop/games";

const { Engine, Bodies, Body, Composite } = Matter;
// Matter 0.20 rotates about a point; the bundled types only declare two arguments.
const rotateAbout = Body.rotate as unknown as (b: Matter.Body, a: number, p: Matter.Vector) => void;

const CAPS = [
  { prop: "kart", duel: "cargo-clash" }, { prop: "puck", duel: "puck-rush" }, { prop: "ring", duel: "ring-out" },
  { prop: "bolt", duel: "tail-spin" }, { prop: "paddle", duel: "rally-paddle" }, { prop: "xo", duel: "three-up" },
  { prop: "rope", duel: "tug-line" }, { prop: "stopwatch", duel: "quick-draw" },
];
// glass interior of machine.webp, as fractions of the image
const GLASS = { x: 0.141, y: 0.189, w: 0.711, h: 0.45 };
// claw art (claw-open.webp, 455 x 464, hub pivot at 227, 205): prong shape relative to the pivot
const ELBOW = { x: -215, y: 100 }, TIP = { x: -150, y: 250 };
const CLOSE = 0.42; // radians each prong swings in

const hrefFor = (id: string) => (id === "cargo-clash" ? "#/cargo-clash" : `#/duel/${id}`);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

interface Ball { body: Matter.Body; el: HTMLElement; duel: string; gone: boolean }
type Phase = "aim" | "drop" | "close" | "lift" | "carry" | "release" | "home";

export class Arcade {
  readonly el = document.createElement("section");
  inside = false;
  private q = <T extends HTMLElement>(s: string) => this.el.querySelector<T>(s)!;
  private engine = Engine.create({ gravity: { x: 0, y: 1, scale: 0.0016 } });
  private glass!: HTMLElement;
  private w = 0; private h = 0;
  private D = 70; // ball diameter
  private s = 0.35; // claw art scale
  private chuteW = 0;
  private balls: Ball[] = [];
  private walls: Matter.Body[] = [];
  private bumpers: { body: Matter.Body; el: HTMLElement }[] = [];
  private armL!: Matter.Body; private armR!: Matter.Body; private hub!: Matter.Body;
  private cx = 0; private cy = 0; private targetX = 0; private angle = 0; // claw pivot + prong angle
  private kx = 0; private kv = 0; // carriage on the rail, and its speed
  private sw = 0; private swv = 0; // pendulum swing of the claw on its cable (radians)
  private phase: Phase = "aim";
  private phaseT = 0;
  private dropTo = 0;
  private keys = { l: false, r: false };
  private last = 0;
  private running = false;
  private prizeOpen = false;
  private released = -1e9; // when the claw last let go (only those drops count as prizes)
  private made = 0; // capsules spawned so far, to cycle through all eight kinds

  constructor() {
    this.el.className = "arcade";
    this.el.innerHTML = this.markup();
    this.glass = this.q(".ar-glass");
    this.q("[data-enter]").addEventListener("click", () => this.enter());
    this.q(".ar-machine").addEventListener("click", () => this.enter());
    this.q("[data-drop]").addEventListener("click", (e) => { e.stopPropagation(); this.drop(); });
    this.q("[data-again]").addEventListener("click", () => this.closePrize());
    this.glass.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch" && e.buttons === 0) return;
      const r = this.glass.getBoundingClientRect();
      this.targetX = e.clientX - r.left;
    });
    this.glass.addEventListener("click", (e) => { if ((e as PointerEvent).pointerType !== "touch") this.drop(); });
    addEventListener("keydown", (e) => this.key(e, true));
    addEventListener("keyup", (e) => this.key(e, false));
    new ResizeObserver(() => { if (this.inside) this.build(); }).observe(this.glass);
  }

  private markup(): string {
    return `
      <div class="ar-out">
        <div class="ar-room" aria-hidden="true"></div>
        <div class="ar-spot" aria-hidden="true"><span></span></div>
        <div class="ar-copy">
          <h1 class="ar-h"><span class="sr-only">Duelyard. </span><span class="ar-tag p-orange">Got a rival?</span><span class="ar-big p-lime">Settle it.</span></h1>
          <p class="ar-line">Eight quick two-player duels on one keyboard. Win a best-of-five Cup and take the Belt.</p>
          <div class="ar-ctas"><button class="pill big" type="button" data-enter>Step inside</button><a class="pill cream" href="#/cup">Start a Cup</a></div>
        </div>
        <button class="ar-machine" type="button" aria-label="Step inside the claw machine"><img src="${ART("claw/machine.webp")}" alt="" draggable="false"></button>
        <p class="ar-scroll" aria-hidden="true">Scroll to step inside</p>
      </div>

      <div class="ar-in" aria-hidden="true">
        <div class="ar-glass">
          <div class="ar-back" aria-hidden="true">
            <div class="ar-world"></div>
            <div class="ar-crowd">
              <div class="ar-kid k-rush"><img class="pose stand" src="${ART("cast/rush.webp")}" alt=""><img class="pose win" src="${ART("poses/rush-win.webp")}" alt=""><img class="pose lose" src="${ART("poses/rush-lose.webp")}" alt=""></div>
              <img class="ar-kid k-dot" src="${ART("claw/dot-peek.webp")}" alt="">
              <img class="ar-kid k-vex" src="${ART("claw/vex-peek.webp")}" alt="">
              <div class="ar-kid k-brick"><img class="pose stand" src="${ART("cast/brick.webp")}" alt=""><img class="pose win" src="${ART("poses/brick-win.webp")}" alt=""><img class="pose lose" src="${ART("poses/brick-lose.webp")}" alt=""></div>
            </div>
            <div class="ar-backglass"></div>
          </div>
          <div class="ar-walls" aria-hidden="true"><i class="w-l"></i><i class="w-r"></i><i class="w-top"></i></div>
          <div class="ar-light" aria-hidden="true"></div>
          ${Array.from({ length: 18 }, (_, i) => `<i class="ar-mote" style="--x:${(i * 41) % 100}%;--y:${(i * 29) % 70}%;--d:${7 + (i % 6)}s;--o:${-i * 0.8}s"></i>`).join("")}
          <div class="ar-rail"><span class="ar-rail-back"></span><span class="ar-carriage"><i></i></span></div>
          <span class="ar-shadow"></span>
          <span class="ar-cord"></span>
          <div class="ar-claw">
            <span class="ar-arm l"></span><span class="ar-arm r"></span><span class="ar-hub"></span>
          </div>
          <div class="ar-balls"></div>
          <div class="ar-chute"><span>Prize</span></div>
          <div class="ar-reflect" aria-hidden="true"></div>
        </div>
        <div class="ar-panel">
          <span class="ar-keys"><b>Grab a duel.</b> <span class="ar-how-mouse">Move to aim, click to drop.</span><span class="ar-how-touch">Drag to aim, tap Drop.</span> Get it in the prize chute to play it.</span>
          <button class="ar-drop" type="button" data-drop>Drop</button>
          <a class="pill small" href="#/cup">Start a Cup</a>
          <span class="ar-more">Scroll for more</span>
        </div>
        <div class="ar-prize" role="dialog" aria-label="Your prize">
          <div class="ar-prize-card">
            <img class="ar-prize-art" alt="">
            <b class="ar-prize-title"></b>
            <small class="ar-prize-blurb"></small>
            <div class="ar-prize-ctas"><a class="pill big ar-prize-play" href="#">Play</a><button class="pill cream" type="button" data-again>Grab again</button></div>
          </div>
        </div>
      </div>`;
  }

  // ---------- outside -> inside ----------

  /** Zoom through the glass into the machine. */
  enter(instant = false): void {
    if (this.inside) return;
    this.inside = true;
    try { sessionStorage.setItem("duelyard.inside", "1"); } catch { /* ignore */ }
    const out = this.q(".ar-out"), img = this.q(".ar-machine img");
    if (instant || reduced) { this.el.classList.add("in"); this.start(); return; }
    const r = img.getBoundingClientRect(), st = this.el.getBoundingClientRect();
    const gx = r.left + r.width * (GLASS.x + GLASS.w / 2) - st.left, gy = r.top + r.height * (GLASS.y + GLASS.h / 2) - st.top;
    const scale = Math.max(st.width / (r.width * GLASS.w), st.height / (r.height * GLASS.h)) * 1.05;
    out.style.transformOrigin = `${gx}px ${gy}px`;
    out.style.transform = `translate(${st.width / 2 - gx}px, ${st.height / 2 - gy}px) scale(${scale})`;
    this.el.classList.add("entering");
    setTimeout(() => { this.el.classList.add("in"); this.start(); }, 750);
    setTimeout(() => this.el.classList.remove("entering"), 1300);
  }

  private start(): void {
    this.q(".ar-in").removeAttribute("aria-hidden");
    this.build();
    this.mood("");
    this.spawn(this.count(), true);
    if (!this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame((t) => this.frame(t)); }
  }

  private count(): number { return clamp(Math.round(((this.w - this.chuteW) / this.D) * 1.7), 10, 34); }

  // ---------- world ----------

  /** (Re)build walls and the claw for the current glass size; balls are kept. */
  private build(): void {
    const w = this.glass.clientWidth, h = this.glass.clientHeight;
    if (!w || !h) return;
    const first = !this.w;
    this.w = w; this.h = h;
    this.D = clamp(Math.round(Math.min(w / 15, h / 6.5)), 46, 84);
    this.s = (this.D / 200) * 1.6; // a big claw: open it spans two capsules, shut it holds one
    this.chuteW = Math.round(this.D * 1.9);
    this.glass.style.setProperty("--D", `${this.D}px`);
    this.glass.style.setProperty("--chute", `${this.chuteW}px`);
    this.glass.style.setProperty("--cs", String(this.s));

    for (const b of this.walls) Composite.remove(this.engine.world, b);
    const T = 200, wall = { isStatic: true, friction: 0.3, restitution: 0.2 };
    const chuteWallH = this.D * 2.2;
    this.walls = [
      Bodies.rectangle(this.chuteW + (w - this.chuteW) / 2, h + T / 2, w - this.chuteW, T, wall), // pit floor
      Bodies.rectangle(-T / 2, h / 2, T, h * 3, wall),
      Bodies.rectangle(w + T / 2, h / 2, T, h * 3, wall),
      Bodies.rectangle(this.chuteW, h - chuteWallH / 2, 14, chuteWallH, wall), // chute divider
    ];
    Composite.add(this.engine.world, this.walls);
    for (const b of this.balls) if (b.body.position.x > w - this.D / 2) Body.setPosition(b.body, { x: w - this.D, y: b.body.position.y });

    // the claw: hub + two prongs, all kinematic (moved by hand, they push the capsules)
    if (this.hub) Composite.remove(this.engine.world, [this.hub, this.armL, this.armR]);
    if (first) { this.cx = this.kx = this.targetX = w * 0.55; }
    this.cx = this.kx; this.sw = this.swv = 0;
    this.cy = this.top();
    this.angle = 0; this.phase = "aim";
    const s = this.s, th = 30 * s;
    const prong = (side: 1 | -1) => {
      const seg = (a: { x: number; y: number }, b: { x: number; y: number }) => {
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, len = Math.hypot(b.x - a.x, b.y - a.y);
        return Bodies.rectangle(this.cx + side * mx * s, this.cy + my * s, len * s + th, th,
          { angle: Math.atan2(b.y - a.y, side * (b.x - a.x)), chamfer: { radius: th / 2.2 } });
      };
      const p = Body.create({ parts: [seg({ x: -30, y: 10 }, ELBOW), seg(ELBOW, TIP)], isStatic: true, friction: 0.9 });
      return p;
    };
    this.armL = prong(1); this.armR = prong(-1);
    this.hub = Bodies.circle(this.cx, this.cy + 10 * s, 50 * s, { isStatic: true });
    Composite.add(this.engine.world, [this.hub, this.armL, this.armR]);
    this.render();
  }

  private top(): number { return Math.max(96, this.D * 1.25); }

  /** Drop capsules in from the top; on the first fill two pinball bumpers bounce them about. */
  private spawn(n: number, intro = false): void {
    const box = this.q(".ar-balls");
    if (intro && !reduced) this.addBumpers();
    for (let i = 0; i < n; i++) {
      setTimeout(() => {
        const k = CAPS[this.made++ % CAPS.length];
        const x = this.chuteW + this.D + Math.random() * (this.w - this.chuteW - this.D * 2);
        const body = Bodies.circle(x, -this.D - Math.random() * 120, this.D / 2, { restitution: 0.45, friction: 0.08, frictionAir: 0.004, density: 0.0016 });
        Body.setVelocity(body, { x: (Math.random() - 0.5) * 8, y: 2 + Math.random() * 3 });
        Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.2);
        Composite.add(this.engine.world, body);
        const el = document.createElement("span");
        el.className = "ar-ball";
        el.style.backgroundImage = `url(${ART(`capsules/${k.prop}.webp`)})`;
        box.append(el);
        this.balls.push({ body, el, duel: k.duel, gone: false });
      }, (intro ? 400 : 0) + i * (intro ? 90 : 160));
    }
  }

  private addBumpers(): void {
    const spots = [[0.38, 0.5], [0.72, 0.38], [0.88, 0.6]];
    for (const [fx, fy] of spots) {
      const r = this.D * 0.55;
      const body = Bodies.circle(this.w * fx, this.h * fy, r, { isStatic: true, restitution: 1.3 });
      Composite.add(this.engine.world, body);
      const el = document.createElement("span");
      el.className = "ar-bumper";
      el.style.cssText = `left:${this.w * fx}px;top:${this.h * fy}px;width:${r * 2.3}px;height:${r * 2.3}px;background-image:url(${ART(`capsules/bumper-${fx > 0.5 ? "lime" : "orange"}.webp`)})`;
      this.q(".ar-balls").append(el);
      this.bumpers.push({ body, el });
    }
    // they retract once the capsules have landed, so the crane has a clear run
    setTimeout(() => {
      for (const b of this.bumpers) { Composite.remove(this.engine.world, b.body); b.el.classList.add("out"); setTimeout(() => b.el.remove(), 500); }
      this.bumpers = [];
    }, 4200);
  }

  // ---------- controls ----------

  private key(e: KeyboardEvent, down: boolean): void {
    if (!this.inside || this.el.closest(".home")?.hasAttribute("hidden")) return;
    const r = this.glass.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    if (e.key === "ArrowLeft" || e.key === "a") { this.keys.l = down; e.preventDefault(); }
    if (e.key === "ArrowRight" || e.key === "d") { this.keys.r = down; e.preventDefault(); }
    if (down && (e.key === " " || e.key === "Enter") && !(e.target as HTMLElement).closest("a, button")) { e.preventDefault(); this.drop(); }
  }

  private drop(): void {
    if (this.phase !== "aim" || this.prizeOpen) return;
    // lower until the prongs reach the highest capsule under the claw (or the floor)
    const reach = 215 * this.s;
    let topMost = this.h;
    for (const b of this.balls) {
      if (b.gone || Math.abs(b.body.position.x - this.cx) > reach * 0.8) continue;
      topMost = Math.min(topMost, b.body.position.y - this.D / 2);
    }
    const tipDepth = TIP.y * this.s;
    this.dropTo = clamp(topMost - tipDepth * 0.5, this.top(), this.h - tipDepth - 4);
    this.setPhase("drop");
  }

  private setPhase(p: Phase): void {
    this.phase = p; this.phaseT = 0;
    if (p === "release") this.released = performance.now();
    this.mood(p === "drop" || p === "close" || p === "lift" || p === "carry" ? "watch" : p === "home" && !this.prizeOpen ? "miss" : "");
  }

  /** The cast outside the glass reacts: watch (lean in), win (cheer), miss (groan), or idle. */
  private mood(m: "" | "watch" | "win" | "miss"): void {
    const crowd = this.q(".ar-crowd");
    if (m === "miss" && crowd.dataset.mood === "win") return;
    crowd.dataset.mood = m;
    const pose = m === "win" ? "win" : m === "miss" ? "lose" : "stand";
    crowd.querySelectorAll<HTMLElement>(".pose").forEach((p) => p.classList.toggle("on", p.classList.contains(pose)));
    if (m === "miss") setTimeout(() => { if (crowd.dataset.mood === "miss") this.mood(""); }, 1600);
  }

  // ---------- the loop ----------

  private frame(now: number): void {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.el.closest(".home")?.hasAttribute("hidden")) {
      const steps = 4;
      for (let i = 0; i < steps; i++) { this.clawStep(dt / steps); Engine.update(this.engine, (dt / steps) * 1000); }
      this.checkPrizes();
      this.render();
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  /**
   * The carriage runs along the rail; the claw hangs from it on a cable and swings like a
   * pendulum when the carriage speeds up or stops. All three claw bodies are moved by hand.
   */
  private clawStep(dt: number): void {
    this.phaseT += dt;
    let nk = this.kx, ny = this.cy, na = this.angle;
    const toward = (v: number, t: number, sp: number) => (Math.abs(t - v) <= sp ? t : v + Math.sign(t - v) * sp);
    const chuteX = Math.max(this.chuteW / 2, 60 * this.s);
    switch (this.phase) {
      case "aim": {
        if (this.keys.l) this.targetX -= 420 * dt;
        if (this.keys.r) this.targetX += 420 * dt;
        this.targetX = clamp(this.targetX, chuteX, this.w - 150 * this.s);
        nk = toward(this.kx, this.targetX, 460 * dt);
        break;
      }
      case "drop": ny = toward(this.cy, this.dropTo, 260 * dt); if (ny === this.dropTo) { this.setPhase("close"); this.thud(); } break;
      case "close": na = toward(this.angle, CLOSE, 1.0 * dt); if (this.phaseT > 0.7) this.setPhase("lift"); break;
      case "lift": ny = toward(this.cy, this.top(), 150 * dt); if (ny === this.top() && this.phaseT > 0.3) this.setPhase("carry"); break;
      case "carry": nk = toward(this.kx, chuteX, 220 * dt); if (nk === chuteX && this.phaseT > 0.3 && Math.abs(this.sw) < 0.05) this.setPhase("release"); break;
      case "release": na = toward(this.angle, 0, 2 * dt); if (this.phaseT > 0.8) this.setPhase("home"); break;
      case "home": nk = toward(this.kx, this.targetX, 280 * dt); if (this.phaseT > 0.4) this.setPhase("aim"); break;
    }
    // pendulum: the carriage's acceleration kicks the swing, gravity pulls it back, air damps it
    const v = (nk - this.kx) / Math.max(dt, 1e-4), acc = (v - this.kv) / Math.max(dt, 1e-4);
    this.kv = v;
    const L = Math.max(40, ny - 22);
    this.swv += (-(9.8 * 120 / L) * Math.sin(this.sw) - acc / L * 0.9 - this.swv * 1.6) * dt;
    this.sw = clamp(this.sw + this.swv * dt, -0.32, 0.32);
    this.kx = nk;
    const nx = nk + Math.sin(this.sw) * L * 0.6;

    const dx = nx - this.cx, dy = ny - this.cy, da = na - this.angle;
    for (const b of [this.hub, this.armL, this.armR]) Body.translate(b, { x: dx, y: dy });
    const piv = { x: nx, y: ny };
    if (da) { rotateAbout(this.armL, -da, piv); rotateAbout(this.armR, da, piv); }
    this.cx = nx; this.cy = ny; this.angle = na;
  }

  /** The prongs bite: the machine thuds. */
  private thud(): void {
    if (reduced) return;
    const g = this.glass;
    g.classList.remove("thud"); void g.offsetWidth; g.classList.add("thud");
  }

  private checkPrizes(): void {
    for (const b of this.balls) {
      if (b.gone) continue;
      const p = b.body.position;
      if (p.y > this.h + this.D) {
        if (performance.now() - this.released > 3500) {
          // a stray that bounced in on its own: drop it back in from the top, no prize
          Body.setPosition(b.body, { x: this.chuteW + this.D + Math.random() * (this.w - this.chuteW - this.D * 2), y: -this.D });
          Body.setVelocity(b.body, { x: 0, y: 2 });
          continue;
        }
        b.gone = true;
        Composite.remove(this.engine.world, b.body);
        b.el.remove();
        this.prize(b.duel);
        setTimeout(() => this.spawn(1), 1600);
      }
    }
    this.balls = this.balls.filter((b) => !b.gone);
  }

  private prize(duel: string): void {
    const g = GAMES.find((x) => x.id === duel)!;
    this.q<HTMLImageElement>(".ar-prize-art").src = ART(`cards/${duel}.webp`);
    this.q(".ar-prize-title").textContent = g.title;
    this.q(".ar-prize-blurb").textContent = g.blurb;
    const play = this.q<HTMLAnchorElement>(".ar-prize-play");
    play.href = hrefFor(duel); play.textContent = `Play ${g.title}`;
    this.prizeOpen = true;
    this.mood("win");
    this.el.classList.add("prize");
    setTimeout(() => play.focus(), 300);
  }

  private closePrize(): void { this.prizeOpen = false; this.el.classList.remove("prize"); this.mood(""); }

  private render(): void {
    for (const b of this.balls) {
      const { x, y } = b.body.position;
      b.el.style.transform = `translate3d(${(x - this.D / 2).toFixed(1)}px, ${(y - this.D / 2).toFixed(1)}px, 0) rotate(${b.body.angle.toFixed(3)}rad)`;
    }
    this.q(".ar-carriage").style.transform = `translateX(${this.kx.toFixed(1)}px)`;
    const railY = 30;
    const cord = this.q(".ar-cord");
    const ex = this.cx, ey = this.cy - 44 * this.s;
    const len = Math.max(0, Math.hypot(ex - this.kx, ey - railY)), ang = Math.atan2(this.kx - ex, ey - railY);
    cord.style.transform = `translate(${this.kx.toFixed(1)}px, ${railY}px) rotate(${ang.toFixed(4)}rad)`;
    cord.style.height = `${len.toFixed(1)}px`;
    const claw = this.q(".ar-claw");
    claw.style.transform = `translate(${this.cx.toFixed(1)}px, ${this.cy.toFixed(1)}px) rotate(${(-this.sw * 0.6).toFixed(4)}rad)`;
    claw.style.setProperty("--a", `${this.angle}rad`);
    claw.classList.toggle("busy", this.phase !== "aim");
    this.glass.style.setProperty("--cx", `${this.cx.toFixed(1)}px`);
    this.glass.style.setProperty("--lift", String(clamp(1 - (this.cy - this.top()) / Math.max(1, this.h - this.top()), 0, 1).toFixed(3)));
  }
}
