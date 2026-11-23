// Opt-in sound for the landing, synthesised with Web Audio (no audio files): a cardboard lever clunk,
// reel ticks while it spins, a bell when it lands, and the Quick Draw bang. Off until the player turns
// it on; the choice is remembered on this computer.

const KEY = "duelyard.sound.v1";
let ctx: AudioContext | null = null;
let on = false;
try { on = localStorage.getItem(KEY) === "1"; } catch { /* storage blocked */ }

const listeners = new Set<(on: boolean) => void>();
export const soundOn = () => on;
export function onSoundChange(fn: (on: boolean) => void): void { listeners.add(fn); }
export function setSound(v: boolean): void {
  on = v;
  try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* storage blocked */ }
  if (v) audio();
  listeners.forEach((fn) => fn(v));
}

function audio(): AudioContext | null {
  if (!on) return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** A short burst of filtered noise: paper, cardboard, hits. */
function noise(dur: number, freq: number, q: number, gain: number, at = 0): void {
  const a = audio(); if (!a) return;
  const t = a.currentTime + at;
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
  const g = a.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(a.destination); src.start(t);
}

/** A plucked tone with a quick decay. */
function tone(freq: number, dur: number, gain: number, at = 0, type: OscillatorType = "triangle"): void {
  const a = audio(); if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  const g = a.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}

export const sfx = {
  /** cardboard lever pulled down and snapping back */
  lever(): void { noise(0.12, 220, 1.2, 0.5); noise(0.08, 900, 2, 0.25, 0.18); },
  /** reels clacking past while they spin, for `dur` seconds */
  spin(dur = 1.6): void { for (let k = 0; k < dur / 0.07; k++) noise(0.03, 1800 + (k % 3) * 300, 6, 0.12 * (1 - k * 0.07 / dur) + 0.03, k * 0.07); },
  /** a reel stops */
  stop(): void { noise(0.06, 600, 3, 0.35); },
  /** the duel is picked: a little two-note bell */
  land(): void { tone(880, 0.5, 0.18); tone(1320, 0.7, 0.14, 0.09); },
  /** Quick Draw: the bang */
  bang(): void { noise(0.35, 400, 0.6, 0.9); tone(90, 0.25, 0.4, 0, "sine"); },
  /** a soft paper tick for small UI moments */
  tick(): void { noise(0.025, 2600, 5, 0.12); },
  /** someone wins: a short rising run */
  win(): void { [660, 880, 1100, 1320].forEach((f, i) => tone(f, 0.25, 0.14, i * 0.08)); },

  // ---- for the duels (all quiet, short, and silent unless the player turned sound on) ----
  /** two bodies colliding: a cardboard thud */
  hit(strength = 1): void { noise(0.09, 180, 1, 0.45 * Math.min(1, strength)); },
  /** a ball or puck off a wall or paddle: a light paper tap */
  bounce(): void { noise(0.04, 1400, 4, 0.2); },
  /** a point scored: a bright two-note chime */
  score(): void { tone(740, 0.22, 0.14); tone(1110, 0.32, 0.12, 0.07); },
  /** a dash or a throw: a short air swish */
  whoosh(): void { noise(0.14, 1200, 0.8, 0.18); },
  /** picking something up: a little pop */
  pickup(): void { tone(980, 0.09, 0.12, 0, "square"); },
  /** a crash or a knock-out: a crumple */
  crash(): void { noise(0.28, 300, 0.7, 0.5); noise(0.12, 2200, 2, 0.15, 0.03); },
  /** a jump: a quick rising blip */
  jump(): void { const a = audio(); if (!a) return; const t = a.currentTime; const o = a.createOscillator(); o.type = "triangle"; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(820, t + 0.08); const g = a.createGain(); g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.12); },
};
