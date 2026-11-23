// Sound, synthesised with Web Audio (no audio files). Everything is made of paper and cardboard:
// thumps, flicks, crumples, a little bell. On by default; turning it off is remembered on this computer.
//
// One shared mix: every sound goes through a gentle low-pass, a short "small room" reverb send and a
// compressor, so layered sounds sit together and loud moments don't clip. Each play is nudged a few
// percent in pitch and level so repeats never sound like the same sample.

const KEY = "duelyard.sound.v1";
let ctx: AudioContext | null = null;
// On by default; off only if the player turned it off on this computer.
let on = true;
try { on = localStorage.getItem(KEY) !== "0"; } catch { /* storage blocked */ }
// Browsers keep audio locked until the first click or key press, so wake the sound up on that first gesture.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  const wake = () => { if (on) audio(); window.removeEventListener("pointerdown", wake); window.removeEventListener("keydown", wake); };
  window.addEventListener("pointerdown", wake); window.addEventListener("keydown", wake);
}

const listeners = new Set<(on: boolean) => void>();
export const soundOn = () => on;
export function onSoundChange(fn: (on: boolean) => void): void { listeners.add(fn); }
export function setSound(v: boolean): void {
  on = v;
  try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* storage blocked */ }
  if (v) audio();
  listeners.forEach((fn) => fn(v));
}

// ---------- the mix ----------

let dry: GainNode | null = null, wet: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

/** While above zero, every sound is silent: the landing's live previews run games inside quiet(). */
let muted = 0;
/** Runs fn with all sound effects muted (for computer-played previews). */
export function quiet<T>(fn: () => T): T { muted++; try { return fn(); } finally { muted--; } }

function audio(): AudioContext | null {
  if (!on || muted > 0) return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
    const master = ctx.createGain(); master.gain.value = 0.9;
    const tone = ctx.createBiquadFilter(); tone.type = "lowpass"; tone.frequency.value = 9000;
    comp.connect(tone).connect(master).connect(ctx.destination);
    dry = ctx.createGain(); dry.connect(comp);
    // a short, soft room: decaying noise as the impulse response
    const verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 0.6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    verb.buffer = ir;
    wet = ctx.createGain(); wet.gain.value = 0.22;
    wet.connect(verb).connect(comp);
    // one second of white noise, reused by every noisy sound
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** A few percent of random variation. */
const vary = (amount = 0.05) => 1 + (Math.random() * 2 - 1) * amount;

/** Sends a node to the mix: mostly dry, some to the room. */
function out(node: AudioNode, room = 0.3): void {
  node.connect(dry!);
  if (room > 0) { const s = ctx!.createGain(); s.gain.value = room; node.connect(s).connect(wet!); }
}

interface NoiseOpts { at?: number; dur: number; gain: number; type?: BiquadFilterType; freq: number; freqTo?: number; q?: number; attack?: number; room?: number }
/** Filtered noise with an attack/decay envelope and an optional filter sweep. */
function noise(o: NoiseOpts): void {
  const a = audio(); if (!a || !noiseBuf) return;
  const t = a.currentTime + (o.at ?? 0), att = o.attack ?? 0.002;
  const src = a.createBufferSource(); src.buffer = noiseBuf;
  src.playbackRate.value = vary(0.1);
  const f = a.createBiquadFilter(); f.type = o.type ?? "bandpass"; f.Q.value = o.q ?? 1;
  f.frequency.setValueAtTime(o.freq * vary(), t);
  if (o.freqTo) f.frequency.exponentialRampToValueAtTime(o.freqTo * vary(), t + o.dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain * vary(0.12), t + att);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(g); out(g, o.room);
  src.start(t, Math.random() * 0.5); src.stop(t + o.dur + 0.05);
}

interface ToneOpts { at?: number; dur: number; gain: number; freq: number; freqTo?: number; type?: OscillatorType; attack?: number; room?: number; glide?: number }
/** An oscillator with an envelope and an optional pitch sweep. */
function tone(o: ToneOpts): void {
  const a = audio(); if (!a) return;
  const t = a.currentTime + (o.at ?? 0), att = o.attack ?? 0.004, p = vary(0.02);
  const osc = a.createOscillator(); osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.freq * p, t);
  if (o.freqTo) osc.frequency.exponentialRampToValueAtTime(o.freqTo * p, t + (o.glide ?? o.dur));
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain * vary(0.1), t + att);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g); out(g, o.room);
  osc.start(t); osc.stop(t + o.dur + 0.05);
}

/** A struck, woody note: a sine with a quick-decaying 4th partial (marimba-like). */
function mallet(freq: number, at = 0, gain = 0.16, dur = 0.5): void {
  tone({ at, freq, dur, gain, room: 0.45 });
  tone({ at, freq: freq * 4, dur: dur * 0.18, gain: gain * 0.45, room: 0.2 });
  noise({ at, dur: 0.02, gain: gain * 0.6, freq: 3000, q: 1.5, room: 0 });
}

/** A paper crumple: many tiny crackles scattered over `dur`. */
function crumple(at: number, dur: number, gain: number): void {
  const n = Math.round(dur * 70);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    noise({ at: at + k * dur + Math.random() * 0.012, dur: 0.012 + Math.random() * 0.02, gain: gain * (1 - k * 0.7) * (0.4 + Math.random() * 0.6), type: "highpass", freq: 1800 + Math.random() * 3500, q: 0.7, room: 0.15 });
  }
}

// ---------- the sounds ----------

export const sfx = {
  /** cardboard lever pulled down: a ratchet of clicks, then a hollow thunk as it springs back */
  lever(): void {
    for (let i = 0; i < 5; i++) noise({ at: i * 0.028, dur: 0.018, gain: 0.25, freq: 2200 - i * 150, q: 4, room: 0.1 });
    tone({ at: 0.17, freq: 150, freqTo: 70, dur: 0.18, gain: 0.35, room: 0.3 });
    noise({ at: 0.17, dur: 0.1, gain: 0.3, freq: 500, q: 1, room: 0.3 });
  },
  /** reels clacking past while they spin, slowing down over `dur` seconds */
  spin(dur = 1.6): void {
    let t = 0, gap = 0.045;
    while (t < dur) { noise({ at: t, dur: 0.02, gain: 0.13, freq: 2600, q: 5, room: 0.05 }); t += gap; gap *= 1.035; }
  },
  /** a reel stops: a soft wooden clunk */
  stop(): void { tone({ freq: 220, freqTo: 110, dur: 0.12, gain: 0.25, room: 0.25 }); noise({ dur: 0.05, gain: 0.25, freq: 900, q: 2 }); },
  /** the duel is picked: a little bell with real bell overtones */
  land(): void {
    for (const [r, g, d] of [[1, 0.16, 1.2], [2.76, 0.07, 0.7], [5.4, 0.04, 0.35], [8.93, 0.02, 0.2]] as const) tone({ freq: 880 * r, dur: d, gain: g, room: 0.55 });
    tone({ at: 0.11, freq: 1320, dur: 1.1, gain: 0.11, room: 0.55 });
    tone({ at: 0.11, freq: 1320 * 2.76, dur: 0.5, gain: 0.04, room: 0.4 });
  },
  /** Quick Draw: the bang, a crack with a boom and a tail in the room */
  bang(): void {
    noise({ dur: 0.05, gain: 0.9, type: "highpass", freq: 2000, q: 0.7, room: 0.6 });
    noise({ dur: 0.45, gain: 0.6, type: "lowpass", freq: 1200, freqTo: 200, q: 0.8, room: 0.7 });
    tone({ freq: 110, freqTo: 40, dur: 0.35, gain: 0.55, room: 0.4 });
  },
  /** a soft paper flick for small UI moments */
  tick(): void { noise({ dur: 0.025, gain: 0.14, freq: 3200, q: 3, room: 0.05 }); },

  // ---- duels ----
  /** two bodies colliding: a cardboard thump with a paper slap on top; `strength` 0..1 */
  hit(strength = 1): void {
    const s = Math.max(0.25, Math.min(1, strength));
    tone({ freq: 150, freqTo: 55, dur: 0.16 + 0.08 * s, gain: 0.45 * s, room: 0.3 });
    noise({ dur: 0.08, gain: 0.35 * s, freq: 900, freqTo: 350, q: 1.2, room: 0.3 });
    noise({ dur: 0.015, gain: 0.25 * s, type: "highpass", freq: 3500, room: 0 });
  },
  /** a ball or puck off a wall or paddle: a short woody tock */
  bounce(): void {
    tone({ freq: 760, freqTo: 600, dur: 0.06, gain: 0.16, type: "triangle", room: 0.2 });
    noise({ dur: 0.02, gain: 0.14, freq: 2500, q: 2, room: 0.05 });
  },
  /** a point: two quick mallet notes going up */
  score(): void { mallet(784, 0, 0.15, 0.45); mallet(1175, 0.08, 0.14, 0.7); },
  /** a dash or a throw: an air swish that sweeps up and fades */
  whoosh(): void { noise({ dur: 0.22, gain: 0.28, freq: 500, freqTo: 2800, q: 1.4, attack: 0.05, room: 0.25 }); },
  /** picking something up: a bright little two-step blip */
  pickup(): void {
    tone({ freq: 880, dur: 0.07, gain: 0.1, type: "square", room: 0.15 });
    tone({ at: 0.055, freq: 1320, dur: 0.12, gain: 0.1, type: "square", room: 0.25 });
  },
  /** a crash or knock-out: a low thud and a paper crumple */
  crash(): void {
    tone({ freq: 120, freqTo: 40, dur: 0.3, gain: 0.5, room: 0.4 });
    noise({ dur: 0.18, gain: 0.35, type: "lowpass", freq: 900, freqTo: 250, room: 0.4 });
    crumple(0.02, 0.32, 0.3);
  },
  /** a jump: a springy rising boing */
  jump(): void {
    tone({ freq: 300, freqTo: 720, dur: 0.16, glide: 0.11, gain: 0.12, type: "triangle", room: 0.2 });
    noise({ dur: 0.03, gain: 0.1, freq: 1600, q: 2, room: 0 });
  },
  /** someone wins the duel: a short mallet fanfare ending on a chord */
  win(): void {
    [523, 659, 784].forEach((f, i) => mallet(f, i * 0.1, 0.13, 0.4));
    for (const f of [1047, 1319, 1568]) mallet(f, 0.32, 0.09, 1.2);
  },
  /** countdown number: a dry wooden knock */
  count(): void { tone({ freq: 520, freqTo: 480, dur: 0.12, gain: 0.18, type: "triangle", room: 0.2 }); noise({ dur: 0.02, gain: 0.15, freq: 2000, q: 2, room: 0 }); },
  /** Go!: a brighter, longer knock with a paper snap */
  go(): void { mallet(1047, 0, 0.17, 0.5); noise({ dur: 0.05, gain: 0.3, type: "highpass", freq: 2500, room: 0.3 }); },
};
