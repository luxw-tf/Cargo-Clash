// 3D view of the match: a cut-paper cargo-yard diorama built from Three.js primitives.
// Game logic stays 2D (x right, y down, in world units). This file only draws it:
// 2D (x, y) maps to 3D (x, z) at SCALE, and y-up is height.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { OutlineEffect } from "three/examples/jsm/effects/OutlineEffect.js";
import { ARENA_H, ARENA_W, BANK, CRATE_SPAWN, LAYOUTS, PLAYER_COLORS, RARITIES, Rect } from "../game/constants";
import type { KartBody } from "../game/kart";
import type { MatchState } from "../game/rules";

const S = 1 / 20; // world units -> 3D units
const AW = ARENA_W * S, AH = ARENA_H * S; // 64 x 36
const PAD = 3; // floor margin around the drivable area
const to3 = (x: number, y: number) => new THREE.Vector3(x * S - AW / 2, 0, y * S - AH / 2);

// Duelyard house palette: cream and kraft card, orange (Rush), acid lime (Vex), ink.
const CREAM = 0xf3e6cf, KRAFT = 0xc08a55, ORANGE = 0xff5a1f, LIME = 0xc6ff2e, INK = 0x16120f, PAGE = 0x0b0b0b;
const PALETTE = {
  lot: 0xe8d6b4, line: 0xfff6ea, dock: LIME, steel: INK,
  containers: [ORANGE, LIME, 0x35d3ff, 0x1d2040, 0xfff6ea],
};

// Three-step toon ramp, soft enough that shaded sides read as card in shade, not as black
const TOON_RAMP = (() => {
  const data = new Uint8Array([128, 128, 128, 255, 196, 196, 196, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter; tex.needsUpdate = true;
  return tex;
})();

/** Seeded random, so the yard looks the same on every load. */
function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Paper grain: near-white fibres and specks, multiplied into a material's colour. Built synchronously
 *  so the landing's cover snapshot (rendered on the first frame) already has it. */
function grainTexture(seed: number, size = 256): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
  const r = rng(seed);
  for (let i = 0; i < 2600; i++) {
    const v = 214 + Math.floor(r() * 36);
    g.fillStyle = `rgba(${v},${v - 6},${v - 16},${0.35 + r() * 0.4})`;
    g.fillRect(r() * size, r() * size, 1 + r() * 1.6, 1 + r() * 1.6);
  }
  g.lineWidth = 1;
  for (let i = 0; i < 90; i++) {
    const x = r() * size, y = r() * size, a = r() * Math.PI, l = 4 + r() * 14;
    g.strokeStyle = `rgba(150,120,90,${0.08 + r() * 0.1})`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const GRAIN = grainTexture(11);
const GRAIN_FLOOR = (() => { const t = grainTexture(29, 512); t.repeat.set(3, 2); return t; })();

type MatOpts = { emissive?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number; roughness?: number; metalness?: number; outline?: boolean; map?: THREE.Texture | null; side?: THREE.Side };
function mat(color: number, opts: MatOpts = {}) {
  const m = new THREE.MeshToonMaterial({
    color, gradientMap: TOON_RAMP, map: opts.map === undefined ? GRAIN : opts.map,
    emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: opts.transparent ?? false, opacity: opts.opacity ?? 1, side: opts.side ?? THREE.FrontSide,
  });
  if (opts.outline === false) m.userData.outlineParameters = { visible: false };
  return m;
}
function shadowed<T extends THREE.Object3D>(o: T, cast = true, receive = true): T {
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = cast; c.receiveShadow = receive; } });
  return o;
}

/** A soft round contact shadow (radial falloff), shared by every blob under karts, crates and stacks. */
const BLOB_TEX = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, "rgba(22,18,15,0.62)");
  grad.addColorStop(0.55, "rgba(22,18,15,0.32)");
  grad.addColorStop(1, "rgba(22,18,15,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const BLOB_GEO = (() => { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g; })();
function blob(w: number, d: number, opacity = 1): THREE.Mesh {
  const m = new THREE.MeshBasicMaterial({ map: BLOB_TEX, transparent: true, depthWrite: false, opacity });
  m.userData.outlineParameters = { visible: false };
  const mesh = new THREE.Mesh(BLOB_GEO, m);
  mesh.scale.set(w, 1, d);
  mesh.renderOrder = 1;
  return mesh;
}

/** Torn-edge polygon path on a 2D canvas (for the paper labels drawn into textures). */
function tornRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number, jag = 6): void {
  const r = rng(seed * 7 + 3);
  g.beginPath();
  const n = 14, m = 4;
  for (let i = 0; i <= n; i++) g.lineTo(x + (w * i) / n, y + r() * jag);
  for (let i = 1; i <= m; i++) g.lineTo(x + w - r() * jag, y + (h * i) / m);
  for (let i = n - 1; i >= 0; i--) g.lineTo(x + (w * i) / n, y + h - r() * jag);
  for (let i = m - 1; i >= 1; i--) g.lineTo(x + r() * jag, y + (h * i) / m);
  g.closePath();
}

const ELEVATION = 54; // camera tilt in degrees: high enough to read the yard, low enough to see the card base
const FONT = "'Bricolage Grotesque Variable', 'Arial Narrow', sans-serif";
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

interface KartView {
  root: THREE.Group; // position + heading
  chassis: THREE.Group; // roll / pitch / bounce / spin-out
  frontWheels: THREE.Group[];
  wheels: THREE.Mesh[];
  carry: THREE.Group;
  carryBand: THREE.MeshStandardMaterial;
  shadow: THREE.Mesh;
  pitch: number; roll: number; lastSpeed: number; spin: number; squash: number;
  wheelSpin: number; pop: number;
}

interface Puff { mesh: THREE.Mesh; life: number; max: number; vel: THREE.Vector3; grow: number; }
interface Shard { mesh: THREE.Mesh; life: number; max: number; vel: THREE.Vector3; spin: THREE.Vector3; }

export class World3D {
  readonly renderer: THREE.WebGLRenderer;
  private outline: OutlineEffect;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private karts: KartView[] = [];
  private crate!: THREE.Group;
  private crateBand!: THREE.MeshStandardMaterial;
  private crateLight!: THREE.PointLight;
  private crateShadow!: THREE.Mesh;
  private crateRing!: THREE.Mesh;
  private crateTag!: THREE.Sprite;
  private tagTex: THREE.Texture[] = [];
  private rollingRing!: THREE.Mesh;
  private dockLight!: THREE.MeshStandardMaterial;
  private dockSign!: THREE.MeshBasicMaterial;
  private dockFlash = 0;
  private puffs: Puff[] = [];
  private puffGeo = new THREE.IcosahedronGeometry(0.35, 0);
  private shards: Shard[] = [];
  private shardGeo = (() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-0.32, 0, -0.2, 0.34, 0, -0.12, -0.05, 0, 0.3], 3));
    g.computeVertexNormals();
    return g;
  })();
  private shake = 0;
  private camTarget = new THREE.Vector3();
  private frame = { dist: 70, yaw: 0, fov: 34 };
  private t = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.outline = new OutlineEffect(this.renderer, { defaultThickness: 0.004, defaultColor: [0.086, 0.07, 0.06], defaultAlpha: 1 });

    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 400);
    this.scene.background = new THREE.Color(PAGE);
    this.scene.fog = new THREE.Fog(PAGE, 120, 210);

    this.addLights();
    this.buildDiorama();
    this.yards = LAYOUTS.map((l, i) => this.buildContainers(l.stacks, i));
    this.yards.forEach((y, i) => { y.visible = i === 0; });
    this.buildDock();
    this.buildProps();
    this.buildCrate();
    for (let i = 0; i < 2; i++) this.karts.push(this.buildKart(PLAYER_COLORS[i]));

    this.resize();
    this.camera.position.copy(this.cameraSpot(this.camTarget));
    this.camera.lookAt(this.camTarget);
    window.addEventListener("resize", () => this.resize());
    // Paper labels are drawn into canvases; redraw them once the display face has loaded.
    document.fonts?.ready.then(() => this.paintLabels());
  }

  // ---------- scene building ----------

  private addLights(): void {
    // Warm key from the top left, a cool bounce from below, a faint back light for the rim of each cut-out
    this.scene.add(new THREE.HemisphereLight(0xfff6ea, 0x4a3a4a, 1.25));
    const sun = new THREE.DirectionalLight(0xfff0d6, 2.5);
    sun.position.set(-26, 58, 30);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -42; sc.right = 42; sc.top = 32; sc.bottom = -32; sc.near = 10; sc.far = 130;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun);
    const back = new THREE.DirectionalLight(0xdfe8ff, 0.45);
    back.position.set(30, 24, -40);
    this.scene.add(back);
  }

  private buildDiorama(): void {
    const W = AW + PAD * 2, D = AH + PAD * 2;
    // Stacked card base: cream sheet, kraft board, an orange sheet, ink, and a thick kraft block.
    // Each sheet is a touch out of square, as if cut and glued by hand.
    const layers: [number, number, number, number][] = [
      [0.9, CREAM, 0, 0], [0.5, KRAFT, 0.15, 0.08], [1.1, ORANGE, 0.35, -0.1], [0.45, INK, 0.5, 0.06], [2.6, KRAFT, 0.7, -0.05],
    ];
    let y = 0;
    for (const [h, color, inset, rot] of layers) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(W - inset * 2, h, D - inset * 2), mat(color));
      slab.position.y = y - h / 2; slab.rotation.y = rot * 0.02;
      this.scene.add(shadowed(slab, false, true));
      y -= h;
    }
    // Drivable lot: a slightly warmer sheet laid on top
    const lot = new THREE.Mesh(new THREE.BoxGeometry(AW, 0.12, AH), mat(PALETTE.lot, { map: GRAIN_FLOOR }));
    lot.position.y = 0.06;
    this.scene.add(shadowed(lot, false, true));

    const lineMat = mat(PALETTE.line, { outline: false });
    const addLine = (x: number, z: number, w: number, d: number) => {
      const l = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), lineMat);
      l.position.set(x, 0.13, z); l.receiveShadow = true; this.scene.add(l);
    };
    // Wear: scuffed patches, oil marks and tyre arcs (fixed seed so it never changes between loads)
    const rnd = rng(7);
    const patchMat = mat(0xdcc59c, { outline: false });
    for (let i = 0; i < 12; i++) {
      const p = new THREE.Mesh(new THREE.CircleGeometry(1 + rnd() * 2.4, 7), patchMat);
      p.rotation.x = -Math.PI / 2; p.rotation.z = rnd() * 6;
      p.position.set((rnd() - 0.5) * (AW - 6), 0.125, (rnd() - 0.5) * (AH - 6));
      p.scale.set(1, 0.6 + rnd() * 0.6, 1); p.receiveShadow = true; this.scene.add(p);
    }
    for (let i = 0; i < 15; i++) rnd(); // (keeps the tyre marks where they always were)
    const markMat = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.14, depthWrite: false });
    markMat.userData.outlineParameters = { visible: false };
    for (let i = 0; i < 8; i++) {
      const cx = (rnd() - 0.5) * (AW - 10), cz = (rnd() - 0.5) * (AH - 10), r = 3 + rnd() * 5, start = rnd() * 6;
      for (const off of [-0.5, 0.5]) {
        const arc = new THREE.Mesh(new THREE.RingGeometry(r + off - 0.12, r + off + 0.12, 24, 1, start, 1 + rnd() * 1.4), markMat);
        arc.rotation.x = -Math.PI / 2; arc.position.set(cx, 0.135, cz); this.scene.add(arc);
      }
    }

    // dashed centre lines
    for (let x = -AW / 2 + 3; x < AW / 2 - 2; x += 4) addLine(x + 1, 0, 2, 0.25);
    for (let z = -AH / 2 + 2; z < AH / 2 - 6; z += 4) addLine(0, z + 1, 0.25, 2);
    // drop circle at centre
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.14, 6, 40), lineMat);
    const c = to3(CRATE_SPAWN.x, CRATE_SPAWN.y);
    ring.rotation.x = Math.PI / 2; ring.position.set(c.x, 0.14, c.z);
    this.scene.add(ring);

    // Orange / cream card kerbs around the edge
    const kr = mat(ORANGE), kw = mat(0xfff6ea);
    const kerbGeo = new RoundedBoxGeometry(1.6, 0.7, 0.9, 1, 0.12);
    let n = 0;
    const kerb = (x: number, z: number, rotY: number) => {
      const m = new THREE.Mesh(kerbGeo, n++ % 2 ? kr : kw);
      m.position.set(x, 0.35, z); m.rotation.y = rotY;
      this.scene.add(shadowed(m));
    };
    for (let x = -AW / 2 + 0.8; x < AW / 2; x += 1.6) { kerb(x, -AH / 2 - 0.45, 0); kerb(x, AH / 2 + 0.45, 0); }
    for (let z = -AH / 2 + 0.8; z < AH / 2; z += 1.6) { kerb(-AW / 2 - 0.45, z, Math.PI / 2); kerb(AW / 2 + 0.45, z, Math.PI / 2); }
  }

  // One group of stacks per layout, built once. setYard sinks the old one and drops the new one in.
  private yards: THREE.Group[] = [];
  private yardOn = 0;
  private yardOff = -1;
  private yardT = 1;

  setYard(i: number): void {
    if (i === this.yardOn) return;
    if (this.yardOff >= 0 && this.yardOff !== i) this.yards[this.yardOff].visible = false;
    this.yardOff = this.yardOn; this.yardOn = i; this.yardT = 0;
    const y = this.yards[i];
    y.visible = true; y.position.y = 14;
  }

  private updateYard(dt: number): void {
    if (this.yardT >= 1) return;
    this.yardT = Math.min(1, this.yardT + dt / 0.9);
    const t = this.yardT;
    // old stacks sink into the ground over the first half
    if (this.yardOff >= 0) {
      const o = this.yards[this.yardOff];
      o.position.y = -6 * Math.min(1, t * 2) ** 2;
      if (t >= 0.5) { o.visible = false; o.position.y = 0; this.yardOff = -1; }
    }
    // new stacks drop from above and land with a small bounce, then a dust ring
    const k = Math.max(0, (t - 0.3) / 0.7);
    const n = this.yards[this.yardOn];
    const fall = 1 - k * k;
    const bounce = k > 0.85 ? Math.sin((k - 0.85) / 0.15 * Math.PI) * 0.5 : 0;
    n.position.y = 14 * fall + bounce;
    if (t >= 1) {
      n.position.y = 0;
      this.shake = Math.max(this.shake, 0.35);
      for (const p of LAYOUTS[this.yardOn].stacks) {
        const c = to3(p.x + p.w / 2, p.y + p.h / 2);
        for (let j = 0; j < 6; j++) {
          const a = (j / 6) * Math.PI * 2;
          this.puff(new THREE.Vector3(c.x, 0.5, c.z), 0xfff1c9, 0.45, 0.6, new THREE.Vector3(Math.cos(a) * 5, 1.5, Math.sin(a) * 5), 0.6);
        }
      }
    }
  }

  private buildContainers(stacks: Rect[], seed: number): THREE.Group {
    const yard = new THREE.Group();
    this.scene.add(yard);
    const doorMat = mat(0x2b2f36);
    stacks.forEach((p, i0) => {
      const i = i0 + seed;
      const c = to3(p.x + p.w / 2, p.y + p.h / 2);
      const w = p.w * S, d = p.h * S;
      const g = new THREE.Group();
      g.position.set(c.x, 0, c.z);
      // soft contact shadow on the lot, a bit wider than the footprint
      const sh = blob(w + 2.4, d + 2.4, 0.85);
      sh.position.y = 0.145;
      g.add(sh);
      // two containers side by side, a third stacked across them
      const cols = PALETTE.containers;
      const box = (len: number, wid: number, h: number, color: number, x: number, y: number, z: number, rotY: number) => {
        const body = new THREE.Mesh(new THREE.BoxGeometry(len, h, wid), mat(color));
        const b = new THREE.Group(); b.add(body);
        // corrugation ribs
        const ribMat = mat(new THREE.Color(color).multiplyScalar(0.82).getHex(), { outline: false });
        for (let r = -len / 2 + 0.3; r < len / 2 - 0.1; r += 0.45) {
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.12, h * 0.86, wid + 0.06), ribMat);
          rib.position.x = r; b.add(rib);
        }
        // door end
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.9, wid * 0.9), doorMat);
        door.position.x = len / 2; b.add(door);
        b.position.set(x, y + h / 2, z); b.rotation.y = rotY;
        g.add(shadowed(b));
      };
      if (Math.max(w, d) / Math.min(w, d) < 1.5) {
        box(w, d / 2 - 0.05, 1.7, cols[i % cols.length], 0, 0, -d / 4, 0);
        box(w, d / 2 - 0.05, 1.7, cols[(i + 1) % cols.length], 0, 0, d / 4, 0);
        box(d, w / 2, 1.6, cols[(i + 2) % cols.length], 0, 1.7, 0, Math.PI / 2 + (i % 2 ? 0.12 : -0.08));
      } else {
        // a long wall: a row of containers end to end along the long side, some with one stacked on top
        const long = Math.max(w, d), short = Math.min(w, d), along = w >= d;
        const n = Math.max(2, Math.round(long / 4));
        const len = long / n;
        for (let j = 0; j < n; j++) {
          const off = -long / 2 + len * (j + 0.5);
          const [x, z] = along ? [off, 0] : [0, off];
          box(len - 0.12, short - 0.05, 1.7, cols[(i + j) % cols.length], x, 0, z, along ? 0 : Math.PI / 2);
          if ((j + i) % 2 === 0) box(len * 0.9, short * 0.9, 1.6, cols[(i + j + 2) % cols.length], x, 1.7, z, (along ? 0 : Math.PI / 2) + (j % 2 ? 0.06 : -0.05));
        }
      }
      yard.add(g);
    });
    return yard;
  }

  private buildDock(): void {
    const c = to3(BANK.x + BANK.w / 2, BANK.y + BANK.h / 2);
    const w = BANK.w * S, d = BANK.h * S;
    const g = new THREE.Group();
    g.position.set(c.x, 0, c.z);
    const padMat = mat(PALETTE.dock, { emissive: 0x3a5200, emissiveIntensity: 0.3 });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), padMat);
    pad.position.y = 0.15; g.add(shadowed(pad, false, true));
    // chevron stripes, ink on lime
    const stripe = mat(INK, { outline: false });
    for (let i = -3; i <= 3; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, d * 0.7), stripe);
      s.position.set(i * 1.2, 0.21, 0); s.rotation.y = 0.5; g.add(s);
    }
    // arch: two posts and a beam with a light strip
    const steel = mat(PALETTE.steel);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.7, 4.2, 0.7, 1, 0.12), steel);
      post.position.set(sx * (w / 2 + 0.2), 2.1, d / 2 - 0.2); g.add(shadowed(post));
    }
    const beam = new THREE.Mesh(new RoundedBoxGeometry(w + 1.4, 0.9, 0.9, 1, 0.15), steel);
    beam.position.set(0, 4.4, d / 2 - 0.2); g.add(shadowed(beam));
    this.dockLight = new THREE.MeshStandardMaterial({ color: 0xeaffb0, emissive: LIME, emissiveIntensity: 1.2, flatShading: true });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.25, 0.2), this.dockLight);
    strip.position.set(0, 4.05, d / 2 - 0.7); g.add(strip);
    // sign: a torn lime label stuck to the beam
    this.dockSign = new THREE.MeshBasicMaterial({ transparent: true });
    this.dockSign.userData.outlineParameters = { visible: false };
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2), this.dockSign);
    sign.position.set(0, 5.9, d / 2 - 0.1); sign.rotation.set(-0.35, 0, -0.03); g.add(sign);
    this.scene.add(g);
  }

  /** A torn paper label drawn to a canvas texture: the dock sign and the rarity tags. */
  private labelTexture(text: string, sub: string, paper: number, ink: number, seed: number): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 160;
    const g = c.getContext("2d")!;
    // hard paper shadow, then the sheet, then a cream die-cut rim
    g.save(); g.translate(8, 10); tornRect(g, 14, 14, 484, 124, seed); g.fillStyle = "rgba(0,0,0,0.45)"; g.fill(); g.restore();
    tornRect(g, 10, 10, 484, 124, seed);
    g.fillStyle = "#f3e6cf"; g.fill();
    tornRect(g, 18, 18, 468, 108, seed + 1, 5);
    g.fillStyle = hex(paper); g.fill();
    // a little grain on the paper
    const r = rng(seed + 5);
    for (let i = 0; i < 380; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.07})`; g.fillRect(20 + r() * 464, 20 + r() * 104, 2, 2); }
    g.fillStyle = hex(ink); g.textBaseline = "middle";
    if (sub) {
      g.font = `800 66px ${FONT}`; g.textAlign = "left";
      const tw = g.measureText(text).width;
      g.font = `800 50px ${FONT}`;
      const sw = g.measureText(sub).width;
      const x0 = 256 - (tw + 22 + sw) / 2;
      g.font = `800 66px ${FONT}`; g.fillText(text, x0, 80);
      g.font = `800 50px ${FONT}`; g.fillText(sub, x0 + tw + 22, 82);
    } else {
      g.font = `800 82px ${FONT}`; g.textAlign = "center";
      g.fillText(text, 256, 80);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }

  private paintLabels(): void {
    const old = [this.dockSign.map, ...this.tagTex];
    this.dockSign.map = this.labelTexture("BANK", "", LIME, INK, 3);
    this.dockSign.needsUpdate = true;
    this.tagTex = RARITIES.map((r, i) => this.labelTexture(r.name.toUpperCase(), `+${r.points}`, r.color, INK, 20 + i));
    (this.crateTag.material as THREE.SpriteMaterial).map = this.tagTex[this.tagRarity];
    (this.crateTag.material as THREE.SpriteMaterial).needsUpdate = true;
    old.forEach((t) => t?.dispose());
  }

  private buildProps(): void {
    // Card drums and cones on the margin, a crane in one corner, cacti outside
    const drumMat = [mat(ORANGE), mat(LIME), mat(0xfff6ea)];
    const barrel = (x: number, z: number, m: THREE.Material) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.3, 10), m);
      b.position.set(x, 0.65, z); this.scene.add(shadowed(b));
    };
    barrel(-AW / 2 - 2, -AH / 2 - 1.8, drumMat[0]); barrel(-AW / 2 - 0.9, -AH / 2 - 2.2, drumMat[2]);
    barrel(AW / 2 + 2, AH / 2 + 1.6, drumMat[1]); barrel(AW / 2 + 1.9, -AH / 2 - 1.9, drumMat[0]);

    const cone = (x: number, z: number) => {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.9), mat(INK));
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.0, 8), mat(ORANGE));
      top.position.y = 0.55; base.position.y = 0.06; g.add(base, top);
      g.position.set(x, 0, z); this.scene.add(shadowed(g));
    };
    const bank = to3(BANK.x, BANK.y + BANK.h);
    cone(bank.x - 1.6, bank.z - 0.4); cone(bank.x + BANK.w * S + 1.6, bank.z - 0.4);

    // Crane tower, top-left corner outside the lot
    const crane = new THREE.Group();
    const yellow = mat(0xffb020);
    const mast = new THREE.Mesh(new THREE.BoxGeometry(1, 13, 1), yellow);
    mast.position.y = 6.5; crane.add(mast);
    const jib = new THREE.Mesh(new THREE.BoxGeometry(14, 0.7, 0.7), yellow);
    jib.position.set(5, 13, 0); crane.add(jib);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.6), mat(INK));
    cab.position.set(0, 12.2, 0); crane.add(cab);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 4), mat(INK));
    cable.position.set(9, 10, 0); crane.add(cable);
    const hook = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 1.2), mat(PALETTE.containers[3]));
    hook.position.set(9, 6.6, 0); crane.add(hook);
    crane.position.set(-AW / 2 - 1.6, 0, -AH / 2 - 1.6); crane.rotation.y = -0.6;
    this.scene.add(shadowed(crane));

    // Cacti on the far side, outside the base, for silhouette
    const cactusMat = mat(0x9fd60f);
    for (const [x, z, s] of [[AW / 2 + 6, -6, 1.2], [AW / 2 + 8, 4, 0.9], [-AW / 2 - 7, 8, 1.1]] as const) {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 4, 7), cactusMat);
      trunk.position.y = 2; g.add(trunk);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.8, 7), cactusMat);
      arm.position.set(0.8, 2.6, 0); g.add(arm);
      const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 7), cactusMat);
      elbow.position.set(0.5, 1.9, 0); elbow.rotation.z = Math.PI / 2; g.add(elbow);
      const sandMound = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3, 1, 9), mat(KRAFT));
      sandMound.position.y = -0.3; g.add(sandMound);
      g.position.set(x, -2, z); g.scale.setScalar(s);
      this.scene.add(shadowed(g));
    }
  }

  private crateMesh(size: number): { group: THREE.Group; band: THREE.MeshStandardMaterial } {
    const group = new THREE.Group();
    const wood = mat(KRAFT);
    const plank = mat(0x8f5a2b);
    const box = new THREE.Mesh(new RoundedBoxGeometry(size, size, size, 1, size * 0.08), wood);
    group.add(box);
    // edge planks
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(size * 0.16, size * 1.02, size * 0.16), plank);
      e.position.set(sx * size * 0.45, 0, sz * size * 0.45); group.add(e);
    }
    // a wide rarity band and a rarity cap: the colour reads from across the yard
    const band = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.55, flatShading: true });
    const strap = new THREE.Mesh(new THREE.BoxGeometry(size * 1.05, size * 0.3, size * 1.05), band);
    group.add(strap);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(size * 0.6, size * 0.06, size * 0.6), band);
    cap.position.y = size * 0.52; group.add(cap);
    return { group: shadowed(group), band };
  }

  private tagRarity = 0;

  private buildCrate(): void {
    const { group, band } = this.crateMesh(1.7);
    this.crate = new THREE.Group();
    this.crate.add(group);
    this.crateBand = band;
    this.crateLight = new THREE.PointLight(0xffffff, 18, 9, 2);
    this.crateLight.position.y = 1.2;
    this.crate.add(this.crateLight);
    this.scene.add(this.crate);

    this.crateShadow = blob(3.2, 3.2);
    this.scene.add(this.crateShadow);
    // a rarity-coloured ring on the lot under the loose crate
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
    ringMat.userData.outlineParameters = { visible: false };
    this.crateRing = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.3, 28), ringMat);
    this.crateRing.rotation.x = -Math.PI / 2;
    this.crateRing.renderOrder = 2;
    this.scene.add(this.crateRing);

    // the paper rarity tag that floats over the crate (loose or carried)
    const tagMat = new THREE.SpriteMaterial({ depthTest: false, transparent: true });
    tagMat.userData.outlineParameters = { visible: false };
    this.crateTag = new THREE.Sprite(tagMat);
    this.crateTag.renderOrder = 10;
    this.crateTag.center.set(0.5, 0);
    this.scene.add(this.crateTag);

    this.rollingRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.6, 0.12, 6, 32, Math.PI * 1.4),
      new THREE.MeshBasicMaterial({ color: 0xfff6ea, transparent: true, opacity: 0.85 }),
    );
    this.rollingRing.rotation.x = -Math.PI / 2;
    const c = to3(CRATE_SPAWN.x, CRATE_SPAWN.y);
    this.rollingRing.position.set(c.x, 0.3, c.z);
    this.scene.add(this.rollingRing);
    this.paintLabels();
  }

  private buildKart(color: number): KartView {
    const root = new THREE.Group();
    const chassis = new THREE.Group();
    root.add(chassis);
    const paint = mat(color);
    const dark = mat(0x23272e);
    const trim = mat(0xfff6ea);

    // Body: tub, nose, side pods, rear wing
    const tub = new THREE.Mesh(new RoundedBoxGeometry(2.2, 0.55, 1.35, 2, 0.2), paint);
    tub.position.y = 0.55; chassis.add(tub);
    const nose = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.35, 1.0, 2, 0.15), paint);
    nose.position.set(1.25, 0.45, 0); chassis.add(nose);
    const bumper = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.3, 1.5, 1, 0.1), dark);
    bumper.position.set(1.75, 0.35, 0); chassis.add(bumper);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 0.28), trim);
    stripe.position.set(0.25, 0.84, 0); chassis.add(stripe);
    const wing = new THREE.Mesh(new RoundedBoxGeometry(0.35, 0.12, 1.6, 1, 0.05), dark);
    wing.position.set(-1.15, 1.15, 0); chassis.add(wing);
    for (const sz of [-0.5, 0.5]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.4, 0.1), dark);
      strut.position.set(-1.1, 0.92, sz); chassis.add(strut);
    }
    // Driver: seat, torso, helmet with visor
    const seat = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.5, 0.8, 1, 0.12), dark);
    seat.position.set(-0.35, 0.95, 0); chassis.add(seat);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.55, 8), trim);
    torso.position.set(-0.15, 1.1, 0); chassis.add(torso);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), paint);
    helmet.position.set(-0.1, 1.58, 0); chassis.add(helmet);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.5), mat(0x161a20, { map: null }));
    visor.position.set(0.17, 1.6, 0); chassis.add(visor);
    const wheelArm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.08), dark);
    wheelArm.position.set(0.3, 1.05, 0); wheelArm.rotation.z = 0.5; chassis.add(wheelArm);

    // Wheels on the root so they stay planted while the chassis rolls
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.42, 12);
    wheelGeo.rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.44, 8);
    hubGeo.rotateX(Math.PI / 2);
    const rubber = mat(0x1d2026, { map: null });
    const hub = mat(0xd8dde3, { map: null });
    const wheels: THREE.Mesh[] = [];
    const frontWheels: THREE.Group[] = [];
    for (const [wx, wz, front] of [[0.95, 0.85, true], [0.95, -0.85, true], [-0.85, 0.9, false], [-0.85, -0.9, false]] as const) {
      const holder = new THREE.Group();
      holder.position.set(wx, 0.42, wz);
      const w = new THREE.Mesh(wheelGeo, rubber);
      w.add(new THREE.Mesh(hubGeo, hub));
      if (!front) w.scale.set(1.12, 1.12, 1.2);
      holder.add(w);
      root.add(holder);
      wheels.push(w);
      if (front) frontWheels.push(holder);
    }

    // Crate carried on the back
    const { group: carryCrate, band } = this.crateMesh(0.95);
    const carry = new THREE.Group();
    carry.add(carryCrate);
    carry.position.set(-1.05, 1.55, 0);
    carry.visible = false;
    chassis.add(carry);

    root.scale.setScalar(1.25);
    shadowed(root);
    this.scene.add(root);
    // contact shadow: a soft oval that stays on the lot while the body bounces
    const shadow = blob(3.6, 2.6);
    this.scene.add(shadow);
    return { root, chassis, frontWheels, wheels, carry, carryBand: band, shadow, pitch: 0, roll: 0, lastSpeed: 0, spin: 0, squash: 0, wheelSpin: 0, pop: 0 };
  }

  // ---------- effects ----------

  private puff(pos: THREE.Vector3, color: number, size: number, life: number, vel: THREE.Vector3, grow = 1.6): void {
    let p = this.puffs.find((q) => q.life <= 0);
    if (!p) {
      if (this.puffs.length >= 90) return;
      const pm = new THREE.MeshToonMaterial({ color, transparent: true, gradientMap: TOON_RAMP });
      pm.userData.outlineParameters = { visible: false };
      const m = new THREE.Mesh(this.puffGeo, pm);
      this.scene.add(m);
      p = { mesh: m, life: 0, max: 1, vel: new THREE.Vector3(), grow };
      this.puffs.push(p);
    }
    (p.mesh.material as THREE.MeshToonMaterial).color.setHex(color);
    p.mesh.position.copy(pos);
    p.mesh.scale.setScalar(size);
    p.mesh.visible = true;
    p.life = p.max = life;
    p.vel.copy(vel);
    p.grow = grow;
  }

  /** Paper shards: flat torn triangles that burst out, tumble and flutter down. */
  private burst(pos: THREE.Vector3, colors: number[], n: number, speed: number, up: number): void {
    for (let i = 0; i < n; i++) {
      let s = this.shards.find((q) => q.life <= 0);
      if (!s) {
        if (this.shards.length >= 110) return;
        const m = new THREE.Mesh(this.shardGeo, mat(0xffffff, { outline: false, side: THREE.DoubleSide }));
        this.scene.add(m);
        s = { mesh: m, life: 0, max: 1, vel: new THREE.Vector3(), spin: new THREE.Vector3() };
        this.shards.push(s);
      }
      const a = Math.random() * Math.PI * 2, sp = speed * (0.45 + Math.random() * 0.7);
      (s.mesh.material as THREE.MeshToonMaterial).color.setHex(colors[i % colors.length]);
      s.mesh.position.copy(pos);
      s.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      s.mesh.scale.setScalar(0.8 + Math.random() * 0.9);
      s.mesh.visible = true;
      s.vel.set(Math.cos(a) * sp, up * (0.6 + Math.random() * 0.7), Math.sin(a) * sp);
      s.spin.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
      s.life = s.max = 0.9 + Math.random() * 0.7;
    }
  }

  /** Called by the game on ram / bank so the world can react. `by` is the rammer, when known. */
  onRam(victim: number, by = 1 - victim): void {
    const k = this.karts[victim];
    k.spin = Math.PI * 2;
    k.squash = 1;
    this.shake = 0.7;
    const p = k.root.position;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.puff(new THREE.Vector3(p.x, 0.8, p.z), 0xfff1c9, 0.5, 0.5, new THREE.Vector3(Math.cos(a) * 6, 2.5, Math.sin(a) * 6), 0.6);
    }
    this.burst(new THREE.Vector3(p.x, 1.4, p.z), [PLAYER_COLORS[by], CREAM, INK], 16, 7, 7);
  }

  onPickup(seat: number, rarity: number): void {
    const k = this.karts[seat];
    k.pop = 1;
    const p = k.root.position;
    this.burst(new THREE.Vector3(p.x, 1.8, p.z), [RARITIES[rarity].color, CREAM], 10, 4, 6);
  }

  onBank(rarity: number, seat?: number): void {
    this.dockFlash = 1;
    this.shake = Math.max(this.shake, 0.45);
    const c = to3(BANK.x + BANK.w / 2, BANK.y + BANK.h / 2);
    const color = RARITIES[rarity].color;
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 4;
      this.puff(new THREE.Vector3(c.x, 1, c.z), i % 3 ? color : 0xffffff, 0.35, 0.8,
        new THREE.Vector3(Math.cos(a) * sp, 6 + Math.random() * 4, Math.sin(a) * sp), 0.2);
    }
    const cols = seat === undefined ? [color, CREAM, INK] : [color, PLAYER_COLORS[seat], CREAM, INK];
    this.burst(new THREE.Vector3(c.x, 2, c.z), cols, 18 + rarity * 8, 7, 12);
  }

  onSpawn(): void {
    this.crate.scale.setScalar(0.01);
  }

  // ---------- per frame ----------

  /** Draw the current state. `follow` = seat the camera favours (null = frame both). */
  render(state: MatchState, karts: KartBody[], maxSpeeds: number[], now: number, dt: number, follow: number | null): void {
    this.t += dt;
    for (let i = 0; i < 2; i++) this.updateKart(i, karts[i], state, maxSpeeds[i], now, dt);
    this.updateCrate(state, dt);
    this.updateYard(dt);
    this.updatePuffs(dt);
    this.updateShards(dt);

    this.dockFlash = Math.max(0, this.dockFlash - dt * 1.5);
    this.dockLight.emissiveIntensity = 1.2 + this.dockFlash * 4 + Math.sin(this.t * 3) * 0.15;

    this.updateCamera(karts, follow, dt);
    this.outline.render(this.scene, this.camera);
    this.onFrame?.(this.renderer.domElement);
  }

  /** Called right after each frame renders, while the WebGL canvas still holds it. */
  onFrame?: (canvas: HTMLCanvasElement) => void;

  /** Render a framed shot of the arena for the shop box cover. Returns a data URL. */
  snapshot(state: MatchState, karts: KartBody[], width = 640, height = 400): string {
    const prevSize = new THREE.Vector2();
    this.renderer.getSize(prevSize);
    const prevAspect = this.camera.aspect, prevFov = this.camera.fov;
    const prevPos = this.camera.position.clone();
    for (let i = 0; i < 2; i++) this.updateKart(i, karts[i], state, 300, 0, 0.016);
    this.updateCrate(state, 0.016);
    this.crate.scale.setScalar(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height; this.camera.fov = 34;
    this.camera.position.set(-6, 30, 34);
    this.camera.lookAt(0, 0, 1);
    this.camera.updateProjectionMatrix();
    this.outline.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL("image/jpeg", 0.9);
    this.renderer.setSize(prevSize.x, prevSize.y);
    this.camera.aspect = prevAspect; this.camera.fov = prevFov;
    this.camera.position.copy(prevPos); this.camera.lookAt(this.camTarget);
    this.camera.updateProjectionMatrix();
    return url;
  }

  private updateKart(i: number, k: KartBody, state: MatchState, maxSpeed: number, now: number, dt: number): void {
    const v = this.karts[i];
    const p = to3(k.x, k.y);
    v.root.position.set(p.x, 0.12, p.z);
    v.root.rotation.y = -k.angle;
    v.shadow.position.set(p.x + 0.35, 0.15, p.z + 0.3);
    v.shadow.rotation.y = -k.angle;

    // Body motion: pitch from acceleration, roll from slide, bounce from speed
    const accel = (k.speed - v.lastSpeed) / Math.max(dt, 1e-3);
    v.lastSpeed = k.speed;
    const targetPitch = THREE.MathUtils.clamp(-accel / 2600, -0.16, 0.16);
    const targetRoll = THREE.MathUtils.clamp(k.slip / 900, -0.22, 0.22);
    v.pitch += (targetPitch - v.pitch) * Math.min(1, 8 * dt);
    v.roll += (targetRoll - v.roll) * Math.min(1, 8 * dt);
    const speed01 = Math.min(1, Math.hypot(k.vx, k.vy) / maxSpeed);
    const bounce = Math.sin(this.t * 22 + i) * 0.03 * speed01;

    // Spin-out after being rammed, and squash
    if (v.spin > 0) v.spin = Math.max(0, v.spin - dt * 14);
    v.squash = Math.max(0, v.squash - dt * 3);
    const sq = 1 - Math.sin(v.squash * Math.PI) * 0.22;

    v.chassis.rotation.set(v.roll, v.spin, v.pitch, "YXZ");
    v.chassis.position.y = bounce;
    v.chassis.scale.set(1 + (1 - sq) * 0.5, sq, 1 + (1 - sq) * 0.5);

    // Wheels: spin with speed, front wheels steer
    v.wheelSpin -= (k.speed / 20) * dt / 0.42;
    for (const w of v.wheels) w.rotation.z = v.wheelSpin;
    for (const fw of v.frontWheels) fw.rotation.y = -k.steer * 0.45;

    // Carried crate: pops in on pickup, bobs while held
    const carrying = state.crate.kind === "carried" && state.crate.by === i;
    v.carry.visible = carrying;
    v.pop = Math.max(0, v.pop - dt * 3.2);
    if (carrying && state.crate.kind === "carried") {
      const col = RARITIES[state.crate.rarity].color;
      v.carryBand.color.setHex(col); v.carryBand.emissive.setHex(col);
      v.carry.position.y = 1.55 + Math.sin(this.t * 6) * 0.05 + Math.sin(v.pop * Math.PI) * 0.6;
      v.carry.scale.setScalar(1 + Math.sin(v.pop * Math.PI) * 0.45);
    }

    // Cooldown blink
    const cooling = now < state.seats[i].cooldownUntil;
    v.root.visible = !cooling || Math.floor(this.t * 12) % 2 === 0;

    // Drift smoke and dust
    if (dt <= 0) return;
    const back = new THREE.Vector3(-1.1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -k.angle).add(v.root.position);
    if (Math.abs(k.slip) > 70 && Math.random() < 0.8) {
      const side = new THREE.Vector3(0, 0, Math.sign(k.slip) * 0.8).applyAxisAngle(new THREE.Vector3(0, 1, 0), -k.angle);
      this.puff(back.clone().add(side).setY(0.35), 0xf7efe2, 0.45, 0.7, new THREE.Vector3(0, 1.2, 0));
    } else if (speed01 > 0.55 && Math.random() < 0.25) {
      this.puff(back.clone().setY(0.25), 0xd9c39b, 0.3, 0.5, new THREE.Vector3(0, 0.8, 0));
    }
  }

  private updateCrate(state: MatchState, dt: number): void {
    const c = state.crate;
    this.rollingRing.visible = c.kind === "rolling";
    this.rollingRing.rotation.z += dt * 5;
    const loose = c.kind === "loose";
    this.crate.visible = loose;
    this.crateShadow.visible = loose;
    this.crateRing.visible = loose;
    this.crateTag.visible = c.kind !== "rolling";
    // 8 fps stop-motion boil on the tag, like the paper HUD
    const step = Math.floor(this.t * 8);
    const jit = rng(step % 97 + 1);
    const tagMat = this.crateTag.material as THREE.SpriteMaterial;
    tagMat.rotation = (jit() - 0.5) * 0.08;

    if (c.kind === "rolling") return;
    if (c.rarity !== this.tagRarity) {
      this.tagRarity = c.rarity;
      tagMat.map = this.tagTex[c.rarity];
      tagMat.needsUpdate = true;
    }
    const r = RARITIES[c.rarity];
    if (c.kind === "carried") {
      // the tag rides above the carrier, a little smaller
      const kp = this.karts[c.by].root.position;
      this.crateTag.position.set(kp.x, 3.6 + (jit() - 0.5) * 0.08, kp.z);
      this.crateTag.scale.set(5, 1.56, 1);
      return;
    }
    const p = to3(c.x, c.y);
    const hover = Math.sin(this.t * 3) * 0.2;
    this.crate.position.set(p.x, 1.35 + hover, p.z);
    this.crate.rotation.y += dt * 1.2;
    const s = this.crate.scale.x + (1 - this.crate.scale.x) * Math.min(1, dt * 10);
    this.crate.scale.setScalar(s);
    this.crateBand.color.setHex(r.color);
    this.crateBand.emissive.setHex(r.color);
    this.crateLight.color.setHex(r.color);
    this.crateLight.intensity = 14 + Math.sin(this.t * 4) * 4 + (c.rarity >= 2 ? 10 : 0);
    this.crateShadow.position.set(p.x + 0.3, 0.15, p.z + 0.25);
    const sh = 2.9 - hover * 0.8;
    this.crateShadow.scale.set(sh * s, 1, sh * s);
    this.crateRing.position.set(p.x, 0.16, p.z);
    (this.crateRing.material as THREE.MeshBasicMaterial).color.setHex(r.color);
    this.crateRing.scale.setScalar((1 + Math.sin(this.t * 4) * 0.06) * Math.max(0.01, s));
    this.crateTag.position.set(p.x, 3 + hover + (jit() - 0.5) * 0.08, p.z);
    this.crateTag.scale.set(6.2 * s, 1.94 * s, 1);
  }

  private updatePuffs(dt: number): void {
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.mesh.visible = false; continue; }
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.y -= (p.grow < 1 ? 14 : 0) * dt; // confetti falls, smoke rises
      const k = p.life / p.max;
      p.mesh.scale.multiplyScalar(1 + (p.grow - 1) * dt);
      (p.mesh.material as THREE.MeshToonMaterial).opacity = Math.min(1, k * 1.4);
    }
  }

  private updateShards(dt: number): void {
    const drag = Math.exp(-2.2 * dt);
    for (const s of this.shards) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { s.mesh.visible = false; continue; }
      s.vel.x *= drag; s.vel.z *= drag;
      s.vel.y = Math.max(-3.2, s.vel.y - 16 * dt); // paper falls slowly once it tumbles
      s.mesh.position.addScaledVector(s.vel, dt);
      if (s.mesh.position.y < 0.2) { s.mesh.position.y = 0.2; s.vel.set(0, 0, 0); s.spin.multiplyScalar(0.5); }
      s.mesh.rotation.x += s.spin.x * dt; s.mesh.rotation.y += s.spin.y * dt; s.mesh.rotation.z += s.spin.z * dt;
      if (s.life < 0.25) s.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 6));
    }
  }

  /** Where the camera sits for a given look target: elevated, at the fitted distance and yaw. */
  private cameraSpot(target: THREE.Vector3): THREE.Vector3 {
    const el = THREE.MathUtils.degToRad(ELEVATION);
    const { dist, yaw } = this.frame;
    return new THREE.Vector3(
      target.x + Math.sin(yaw) * Math.cos(el) * dist,
      target.y + Math.sin(el) * dist,
      target.z + Math.cos(yaw) * Math.cos(el) * dist,
    );
  }

  private updateCamera(karts: KartBody[], follow: number | null, dt: number): void {
    // The whole diorama stays in frame; the camera only leans a little toward the action.
    const a = to3(karts[0].x, karts[0].y), b = to3(karts[1].x, karts[1].y);
    const focus = follow === null ? a.clone().add(b).multiplyScalar(0.5) : (follow === 0 ? a : b);
    const target = focus.multiplyScalar(0.06).add(this.baseTarget());
    this.camTarget.lerp(target, Math.min(1, 2.5 * dt));
    this.camera.position.lerp(this.cameraSpot(this.camTarget), Math.min(1, 3 * dt));
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const m = this.shake * this.shake * 0.6;
      this.camera.position.x += (Math.random() - 0.5) * m;
      this.camera.position.y += (Math.random() - 0.5) * m;
    }
    this.camera.lookAt(this.camTarget);
  }

  /** Look point: the lot's centre, nudged so the diorama sits under the score bar. */
  private baseTarget(): THREE.Vector3 {
    const shift = this.frame.yaw ? 0 : -1.6;
    return this.frame.yaw ? new THREE.Vector3(-1.2, 0, 0) : new THREE.Vector3(0, 0, shift);
  }

  private resize(): void {
    const el = this.renderer.domElement.parentElement!;
    const w = el.clientWidth || window.innerWidth, h = el.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Portrait screens turn the yard sideways so it fills the height instead of a thin strip.
    const portrait = aspect < 0.9;
    const yaw = portrait ? Math.PI / 2 : 0;
    const fov = portrait ? 40 : 32;
    this.camera.fov = fov;
    // Fit the diorama: its near edge sits closer to the lens, so add that to the distance.
    const elv = THREE.MathUtils.degToRad(ELEVATION);
    // fit the lot and its kerbs; the card base and the props may run off the sides
    const halfW = (portrait ? AH : AW) / 2 + 1.8; // across the screen
    const halfD = (portrait ? AW : AH) / 2 + 2.6; // into the screen
    const tv = Math.tan(THREE.MathUtils.degToRad(fov) / 2), th = tv * aspect;
    // leave the top ~12% of the screen for the score bar; the near edge sits closer, so it needs more room
    const fitW = halfW / th + halfD * Math.cos(elv) * 0.9;
    const fitD = (halfD * Math.sin(elv)) / (tv * 0.84) + halfD * Math.cos(elv) * 0.7;
    this.frame = { dist: Math.max(fitW, fitD), yaw, fov };
    this.camera.updateProjectionMatrix();
    this.camTarget.copy(this.baseTarget());
    this.camera.position.copy(this.cameraSpot(this.camTarget));
    this.camera.lookAt(this.camTarget);
  }
}
