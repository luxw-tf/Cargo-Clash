// The ball pit: capsule balls thrown into the hero, ricocheting off pinball bumpers and settling
// along the floor. The pointer shoves them; clicking one opens that duel.
// A small circle physics step: gravity, wall and floor bounce, ball-ball and ball-bumper impulses.

import { ART } from "./paper";

export interface BallKind { prop: string; paper: string; duel: string }

interface Ball { x: number; y: number; vx: number; vy: number; a: number; r: number; el: HTMLElement; kind: BallKind; live: boolean; sleep: number }
interface Bumper { x: number; y: number; r: number; el: HTMLElement; fx: number; fy: number }

const G = 2200;

export class BallPit {
  readonly el = document.createElement("div");
  private balls: Ball[] = [];
  private bumpers: Bumper[] = [];
  private w = 0;
  private h = 0;
  private last = 0;
  private px = -999; private py = -999; private pvx = 0; private pvy = 0; private pt = 0;
  private running = false;

  constructor(private host: HTMLElement, private kinds: BallKind[], private onPick: (k: BallKind) => void,
    bumpers: [number, number][]) {
    this.el.className = "pit";
    host.append(this.el);
    for (const [fx, fy] of bumpers) {
      const b = document.createElement("span");
      b.className = "bumper";
      this.el.append(b);
      this.bumpers.push({ x: 0, y: 0, r: 0, el: b, fx, fy });
    }
    host.addEventListener("pointermove", (e) => this.pointer(e));
    host.addEventListener("pointerleave", () => { this.px = this.py = -999; });
    new ResizeObserver(() => this.measure()).observe(host);
    this.measure();
  }

  private measure(): void {
    this.w = this.host.clientWidth;
    this.h = this.host.clientHeight;
    const s = Math.min(1, this.w / 1200);
    for (const b of this.bumpers) {
      b.r = Math.max(18, 30 * s);
      b.x = b.fx * this.w; b.y = b.fy * this.h;
      b.el.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.r * 2}px;height:${b.r * 2}px`;
    }
    for (const b of this.balls) { b.x = Math.min(b.x, this.w - b.r); b.sleep = 0; }
    this.wake();
  }

  /** Throw `n` balls in from above, staggered. */
  throwIn(n: number): void {
    const r = this.w < 700 ? 22 : 30;
    const papers = ["orange", "lime"];
    for (let i = 0; i < n; i++) {
      setTimeout(() => {
        const kind = this.kinds[i % this.kinds.length];
        const el = document.createElement("button");
        el.type = "button";
        el.className = "ball";
        el.setAttribute("aria-label", `Play ${kind.duel.replace("-", " ")}`);
        el.style.setProperty("--top", `url(${ART(`tex/${papers[i % 2]}.jpg`)})`);
        el.style.width = el.style.height = `${r * 2}px`;
        el.innerHTML = `<span class="cap-top"></span><span class="cap-bot"></span><img src="${ART(`props/${kind.prop}.webp`)}" alt="" draggable="false">`;
        el.addEventListener("click", () => {
          el.classList.add("picked");
          setTimeout(() => this.onPick(kind), 260);
        });
        this.el.append(el);
        const fromLeft = i % 2 === 0;
        this.balls.push({
          x: fromLeft ? r + Math.random() * this.w * 0.25 : this.w - r - Math.random() * this.w * 0.25,
          y: -r - Math.random() * 60,
          vx: (fromLeft ? 1 : -1) * (250 + Math.random() * 500),
          vy: 100 + Math.random() * 300,
          a: Math.random() * 360, r, el, kind, live: true, sleep: 0,
        });
        this.wake();
      }, i * 70);
    }
  }

  private pointer(e: PointerEvent): void {
    const rect = this.host.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top, now = performance.now();
    const dt = Math.max(8, now - this.pt) / 1000;
    if (this.px > -900) { this.pvx = (x - this.px) / dt; this.pvy = (y - this.py) / dt; }
    this.px = x; this.py = y; this.pt = now;
    // wake balls near the pointer
    for (const b of this.balls) if (Math.hypot(b.x - x, b.y - y) < b.r + 70) { b.sleep = 0; this.wake(); }
  }

  private wake(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  private frame(now: number): void {
    const dt = Math.min(0.033, (now - this.last) / 1000);
    this.last = now;
    const steps = 3, h = dt / steps;
    for (let s = 0; s < steps; s++) this.step(h);
    let awake = false;
    for (const b of this.balls) {
      b.el.style.transform = `translate3d(${(b.x - b.r).toFixed(1)}px, ${(b.y - b.r).toFixed(1)}px, 0) rotate(${b.a.toFixed(1)}deg)`;
      if (b.sleep < 40) awake = true;
    }
    if (awake) requestAnimationFrame((t) => this.frame(t));
    else this.running = false;
  }

  private step(dt: number): void {
    const floor = this.h - 6;
    for (const b of this.balls) {
      if (b.sleep >= 40) continue;
      b.vy += G * dt;
      b.vx *= 0.999;
      b.x += b.vx * dt; b.y += b.vy * dt;
      // walls and floor
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.6; }
      if (b.x > this.w - b.r) { b.x = this.w - b.r; b.vx = -Math.abs(b.vx) * 0.6; }
      if (b.y > floor - b.r) {
        b.y = floor - b.r;
        b.vy = -Math.abs(b.vy) * 0.42;
        if (Math.abs(b.vy) < 40) b.vy = 0;
        b.vx *= 0.94; // floor friction
      }
      b.a += (b.vx * dt * 180) / (Math.PI * b.r); // roll
      // bumpers: bouncy, and they flash
      for (const p of this.bumpers) {
        const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy), min = b.r + p.r;
        if (d < min && d > 0) {
          const nx = dx / d, ny = dy / d;
          b.x = p.x + nx * min; b.y = p.y + ny * min;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) { b.vx -= 2.1 * vn * nx; b.vy -= 2.1 * vn * ny; b.vx += nx * 160; b.vy += ny * 160; }
          p.el.classList.remove("hit"); void p.el.offsetWidth; p.el.classList.add("hit");
        }
      }
      // pointer shove
      if (this.px > -900) {
        const dx = b.x - this.px, dy = b.y - this.py, d = Math.hypot(dx, dy), min = b.r + 34;
        if (d < min && d > 0) {
          const nx = dx / d, ny = dy / d;
          b.x = this.px + nx * min; b.y = this.py + ny * min;
          b.vx += nx * 260 + this.pvx * 0.35; b.vy += ny * 260 + this.pvy * 0.35 - 120;
        }
      }
    }
    // ball-ball
    const n = this.balls.length;
    for (let i = 0; i < n; i++) {
      const a = this.balls[i];
      for (let j = i + 1; j < n; j++) {
        const c = this.balls[j];
        const dx = c.x - a.x, dy = c.y - a.y, min = a.r + c.r;
        if (Math.abs(dx) > min || Math.abs(dy) > min) continue;
        const d = Math.hypot(dx, dy);
        if (d >= min || d === 0) continue;
        const nx = dx / d, ny = dy / d, push = (min - d) / 2;
        a.x -= nx * push; a.y -= ny * push; c.x += nx * push; c.y += ny * push;
        const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (rv < 0) {
          const imp = -1.5 * rv / 2;
          a.vx -= imp * nx; a.vy -= imp * ny; c.vx += imp * nx; c.vy += imp * ny;
        }
        if (a.sleep >= 40 && Math.abs(rv) > 30) a.sleep = 0;
        if (c.sleep >= 40 && Math.abs(rv) > 30) c.sleep = 0;
      }
    }
    for (const b of this.balls) {
      const still = Math.abs(b.vx) < 12 && Math.abs(b.vy) < 12 && b.y > floor - b.r * 7;
      b.sleep = still ? b.sleep + 1 : 0;
      if (b.sleep >= 40) { b.vx = 0; b.vy = 0; }
    }
  }
}
