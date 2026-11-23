// Client-side kart physics: arcade top-down handling with a little drift.
// Only the client simulates this; the program checks the resulting positions
// (distance per slot), so this file can be tuned freely for feel.

import { ARENA_H, ARENA_W, KART_RADIUS, PILLARS } from "./constants";

export interface KartBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number; // radians, 0 = facing right
  speed: number; // signed speed along the heading
  slip: number; // sideways speed, for drift smoke and body roll
  steer: number; // last steer input, smoothed, for front-wheel angle
}

export interface DriveInput {
  throttle: number; // -1 (reverse/brake) .. 1
  steer: number; // -1 (left) .. 1 (right)
}

const ACCEL = 760;
const BRAKE = 1100;
const DRAG = 2.2; // per second, when coasting
const TURN_RATE = 3.6; // rad/s at speed
const GRIP = 10; // how fast velocity follows the heading (lower = more drift)
const DRIFT_GRIP = 3.2; // grip while turning hard at speed: the arcade slide

export function newKart(x: number, y: number, angle: number): KartBody {
  return { x, y, vx: 0, vy: 0, angle, speed: 0, slip: 0, steer: 0 };
}

/** Knock a kart away along (nx, ny). Never exceeds top speed, so the program's bound still holds. */
export function knockKart(k: KartBody, nx: number, ny: number, impulse: number, maxSpeed: number): void {
  k.vx += nx * impulse;
  k.vy += ny * impulse;
  const v = Math.hypot(k.vx, k.vy);
  if (v > maxSpeed) { k.vx *= maxSpeed / v; k.vy *= maxSpeed / v; }
  k.speed *= 0.3;
}

export function driveKart(k: KartBody, input: DriveInput, maxSpeed: number, dt: number): void {
  // Speed along heading
  if (input.throttle > 0) {
    k.speed += ACCEL * input.throttle * dt;
  } else if (input.throttle < 0) {
    k.speed += (k.speed > 0 ? BRAKE : ACCEL * 0.6) * input.throttle * dt;
  } else {
    k.speed -= k.speed * Math.min(1, DRAG * dt);
    if (Math.abs(k.speed) < 4) k.speed = 0;
  }
  const maxReverse = maxSpeed * 0.45;
  k.speed = Math.max(-maxReverse, Math.min(maxSpeed, k.speed));

  // Steering scales with speed, and flips when reversing
  const steerScale = Math.min(1, Math.abs(k.speed) / 140) * Math.sign(k.speed || 1);
  k.angle += input.steer * TURN_RATE * steerScale * dt;

  k.steer += (input.steer - k.steer) * Math.min(1, 12 * dt);

  // Velocity eases toward the heading. Turning hard at speed lowers grip: the kart slides.
  const hx = Math.cos(k.angle), hy = Math.sin(k.angle);
  const drifting = input.steer !== 0 && k.speed > maxSpeed * 0.6;
  const t = Math.min(1, (drifting ? DRIFT_GRIP : GRIP) * dt);
  k.vx += (hx * k.speed - k.vx) * t;
  k.vy += (hy * k.speed - k.vy) * t;

  // Never exceed top speed in any direction (matches the program's bound)
  const v = Math.hypot(k.vx, k.vy);
  if (v > maxSpeed) { k.vx *= maxSpeed / v; k.vy *= maxSpeed / v; }

  // Sideways component of velocity relative to the heading
  k.slip = -k.vx * hy + k.vy * hx;

  k.x += k.vx * dt;
  k.y += k.vy * dt;
  collideWorld(k);
}

function collideWorld(k: KartBody): void {
  const r = KART_RADIUS;
  if (k.x < r) { k.x = r; k.vx = Math.abs(k.vx) * 0.3; k.speed *= 0.5; }
  if (k.x > ARENA_W - r) { k.x = ARENA_W - r; k.vx = -Math.abs(k.vx) * 0.3; k.speed *= 0.5; }
  if (k.y < r) { k.y = r; k.vy = Math.abs(k.vy) * 0.3; k.speed *= 0.5; }
  if (k.y > ARENA_H - r) { k.y = ARENA_H - r; k.vy = -Math.abs(k.vy) * 0.3; k.speed *= 0.5; }
  for (const p of PILLARS) {
    const cx = Math.max(p.x, Math.min(k.x, p.x + p.w));
    const cy = Math.max(p.y, Math.min(k.y, p.y + p.h));
    const dx = k.x - cx, dy = k.y - cy;
    const d = Math.hypot(dx, dy);
    if (d <= 0.0001) {
      // centre inside the stack (a stack just landed on it): out through the nearest side
      const out = [k.x - p.x, p.x + p.w - k.x, k.y - p.y, p.y + p.h - k.y];
      const m = out.indexOf(Math.min(...out));
      if (m === 0) k.x = p.x - r; else if (m === 1) k.x = p.x + p.w + r; else if (m === 2) k.y = p.y - r; else k.y = p.y + p.h + r;
      k.speed *= 0.4;
      continue;
    }
    if (d < r) {
      const nx = dx / d, ny = dy / d;
      k.x = cx + nx * r; k.y = cy + ny * r;
      const vn = k.vx * nx + k.vy * ny;
      if (vn < 0) { k.vx -= 1.4 * vn * nx; k.vy -= 1.4 * vn * ny; }
      k.speed *= 0.6;
    }
  }
}

/** Push two karts apart so they never overlap; returns true if they touched. */
export function separateKarts(a: KartBody, b: KartBody): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = KART_RADIUS * 2;
  if (d >= min || d < 0.0001) return false;
  const nx = dx / d, ny = dy / d;
  const push = (min - d) / 2;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  // exchange a little momentum along the contact normal
  const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (rel > 0) {
    a.vx -= rel * nx * 0.6; a.vy -= rel * ny * 0.6;
    b.vx += rel * nx * 0.6; b.vy += rel * ny * 0.6;
  }
  return true;
}
