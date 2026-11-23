// 3D view of the match: a low-poly cargo-yard diorama built from Three.js primitives.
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
const to3 = (x: number, y: number) => new THREE.Vector3(x * S - AW / 2, 0, y * S - AH / 2);

// Duelyard brand palette, cel-shaded: cream lot, teal diorama, lime + hot magenta accents.
const PALETTE = {
  sand: 0xfff1dc, sandDark: 0xf4ddb8, clay: 0xff5a1f, clayDark: 0x1d2040, rock: 0x08091a,
  line: 0xffffff, kerbRed: 0xff5a1f, kerbWhite: 0xfff6ea, dock: 0xc6ff2e, steel: 0x08091a,
  skyTop: "#0b0b0b", skyBottom: "#1c1a17",
  containers: [0xff5a1f, 0xc6ff2e, 0x35d3ff, 0x1d2040, 0xfff6ea],
};
const INK = 0x08091a;

// Three-step toon ramp: the cel-shading look of the brand
const TOON_RAMP = (() => {
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter; tex.needsUpdate = true;
  return tex;
})();

type MatOpts = { emissive?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number; roughness?: number; metalness?: number; outline?: boolean };
function mat(color: number, opts: MatOpts = {}) {
  const m = new THREE.MeshToonMaterial({
    color, gradientMap: TOON_RAMP,
    emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: opts.transparent ?? false, opacity: opts.opacity ?? 1,
  });
  if (opts.outline === false) m.userData.outlineParameters = { visible: false };
  return m;
}
function shadowed<T extends THREE.Object3D>(o: T, cast = true, receive = true): T {
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = cast; c.receiveShadow = receive; } });
  return o;
}

interface KartView {
  root: THREE.Group; // position + heading
  chassis: THREE.Group; // roll / pitch / bounce / spin-out
  frontWheels: THREE.Group[];
  wheels: THREE.Mesh[];
  carry: THREE.Group;
  carryBand: THREE.MeshStandardMaterial;
  pitch: number; roll: number; lastSpeed: number; spin: number; squash: number;
  wheelSpin: number;
}

interface Puff { mesh: THREE.Mesh; life: number; max: number; vel: THREE.Vector3; grow: number; }

export class World3D {
  readonly renderer: THREE.WebGLRenderer;
  private outline: OutlineEffect;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private karts: KartView[] = [];
  private crate!: THREE.Group;
  private crateBand!: THREE.MeshStandardMaterial;
  private crateLight!: THREE.PointLight;
  private rollingRing!: THREE.Mesh;
  private dockLight!: THREE.MeshStandardMaterial;
  private dockFlash = 0;
  private puffs: Puff[] = [];
  private puffGeo = new THREE.IcosahedronGeometry(0.35, 0);
  private shake = 0;
  private camTarget = new THREE.Vector3();
  private t = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.outline = new OutlineEffect(this.renderer, { defaultThickness: 0.0035, defaultColor: [0.03, 0.035, 0.1], defaultAlpha: 1 });

    this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 400);
    this.scene.background = this.skyTexture();
    this.scene.fog = new THREE.Fog(0x1c1a17, 110, 190);

    this.addLights();
    this.buildDiorama();
    this.yards = LAYOUTS.map((l, i) => this.buildContainers(l.stacks, i));
    this.yards.forEach((y, i) => { y.visible = i === 0; });
    this.buildDock();
    this.buildProps();
    this.buildCrate();
    for (let i = 0; i < 2; i++) this.karts.push(this.buildKart(PLAYER_COLORS[i]));

    this.camera.position.set(0, 46, 40);
    this.camTarget.set(0, 0, 2);
    this.camera.lookAt(this.camTarget);
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  // ---------- scene building ----------

  private skyTexture(): THREE.Texture {
    const c = document.createElement("canvas");
    c.width = 4; c.height = 256;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, PALETTE.skyTop);
    grad.addColorStop(1, PALETTE.skyBottom);
    g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private addLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xfff6ea, 0x5a3a6a, 1.6));
    const sun = new THREE.DirectionalLight(0xfff4dc, 2.2);
    sun.position.set(-30, 55, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -44; sc.right = 44; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 140;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
  }

  private buildDiorama(): void {
    const pad = 3; // floor margin around the drivable area
    const W = AW + pad * 2, D = AH + pad * 2;
    // Layered "cake" base: sand top, clay, dark rock
    const layers: [number, number, number][] = [[1.2, PALETTE.sand, 0], [2.2, PALETTE.clay, 0.25], [3.4, PALETTE.clayDark, 0.6], [2.6, PALETTE.rock, 1.1]];
    let y = 0;
    for (const [h, color, inset] of layers) {
      const slab = new THREE.Mesh(new RoundedBoxGeometry(W - inset * 2, h, D - inset * 2, 2, 0.35), mat(color));
      slab.position.y = y - h / 2;
      this.scene.add(shadowed(slab, false, true));
      y -= h;
    }
    // Drivable lot: slightly darker sand with painted lines
    const lot = new THREE.Mesh(new THREE.BoxGeometry(AW, 0.12, AH), mat(PALETTE.sandDark, { roughness: 0.95 }));
    lot.position.y = 0.06;
    this.scene.add(shadowed(lot, false, true));

    const lineMat = mat(PALETTE.line, { outline: false });
    const addLine = (x: number, z: number, w: number, d: number) => {
      const l = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), lineMat);
      l.position.set(x, 0.13, z); l.receiveShadow = true; this.scene.add(l);
    };
    // Wear: worn patches, oil stains and tyre marks (fixed seed so it never changes between loads)
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const patchMat = mat(0xf2d9ad, { outline: false });
    for (let i = 0; i < 14; i++) {
      const p = new THREE.Mesh(new THREE.CircleGeometry(1 + rnd() * 2.4, 7), patchMat);
      p.rotation.x = -Math.PI / 2; p.rotation.z = rnd() * 6;
      p.position.set((rnd() - 0.5) * (AW - 6), 0.125, (rnd() - 0.5) * (AH - 6));
      p.scale.set(1, 0.6 + rnd() * 0.6, 1); p.receiveShadow = true; this.scene.add(p);
    }
    const oilMat = new THREE.MeshBasicMaterial({ color: 0x1d2040, transparent: true, opacity: 0.35 });
    oilMat.userData.outlineParameters = { visible: false };
    for (let i = 0; i < 6; i++) {
      const o = new THREE.Mesh(new THREE.CircleGeometry(0.5 + rnd() * 0.7, 9), oilMat);
      o.rotation.x = -Math.PI / 2;
      o.position.set((rnd() - 0.5) * (AW - 8), 0.13, (rnd() - 0.5) * (AH - 8)); this.scene.add(o);
    }
    const markMat = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.18 });
    markMat.userData.outlineParameters = { visible: false };
    for (let i = 0; i < 9; i++) {
      const cx = (rnd() - 0.5) * (AW - 10), cz = (rnd() - 0.5) * (AH - 10), r = 3 + rnd() * 5, start = rnd() * 6;
      for (const off of [-0.5, 0.5]) {
        const arc = new THREE.Mesh(new THREE.RingGeometry(r + off - 0.12, r + off + 0.12, 24, 1, start, 1 + rnd() * 1.4), markMat);
        arc.rotation.x = -Math.PI / 2; arc.position.set(cx, 0.135, cz); this.scene.add(arc);
      }
    }

    // dashed centre lines
    for (let x = -AW / 2 + 3; x < AW / 2 - 2; x += 4) addLine(x + 1, 0, 2, 0.25);
    for (let z = -AH / 2 + 2; z < AH / 2 - 6; z += 4) addLine(0, z + 1, 0.25, 2);
    // spawn circle at centre
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.14, 6, 40), lineMat);
    const c = to3(CRATE_SPAWN.x, CRATE_SPAWN.y);
    ring.rotation.x = Math.PI / 2; ring.position.set(c.x, 0.14, c.z);
    this.scene.add(ring);

    // Red / white kerb blocks around the edge
    const kr = mat(PALETTE.kerbRed), kw = mat(PALETTE.kerbWhite);
    const kerbGeo = new RoundedBoxGeometry(1.6, 0.7, 0.9, 1, 0.15);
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
    stacks.forEach((p, i0) => {
      const i = i0 + seed;
      const c = to3(p.x + p.w / 2, p.y + p.h / 2);
      const w = p.w * S, d = p.h * S;
      const g = new THREE.Group();
      g.position.set(c.x, 0, c.z);
      // two containers side by side, a third stacked across them
      const cols = PALETTE.containers;
      const box = (len: number, wid: number, h: number, color: number, x: number, y: number, z: number, rotY: number) => {
        const body = new THREE.Mesh(new THREE.BoxGeometry(len, h, wid), mat(color, { roughness: 0.6 }));
        const b = new THREE.Group(); b.add(body);
        // corrugation ribs
        const ribMat = mat(new THREE.Color(color).multiplyScalar(0.82).getHex(), { roughness: 0.6 });
        for (let r = -len / 2 + 0.3; r < len / 2 - 0.1; r += 0.45) {
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.12, h * 0.86, wid + 0.06), ribMat);
          rib.position.x = r; b.add(rib);
        }
        // door end
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.9, wid * 0.9), mat(0x2b2f36));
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
    const padMat = mat(PALETTE.dock, { roughness: 0.6, emissive: 0x3a5200, emissiveIntensity: 0.35 });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), padMat);
    pad.position.y = 0.15; g.add(shadowed(pad, false, true));
    // chevron stripes
    const stripe = mat(0xe8fff4, { roughness: 0.5 });
    for (let i = -3; i <= 3; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.02, d * 0.7), stripe);
      s.position.set(i * 1.2, 0.21, 0); s.rotation.y = 0.5; g.add(s);
    }
    // arch: two posts and a beam with a light strip
    const steel = mat(PALETTE.steel, { roughness: 0.5, metalness: 0.2 });
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.7, 4.2, 0.7, 1, 0.12), steel);
      post.position.set(sx * (w / 2 + 0.2), 2.1, d / 2 - 0.2); g.add(shadowed(post));
    }
    const beam = new THREE.Mesh(new RoundedBoxGeometry(w + 1.4, 0.9, 0.9, 1, 0.15), steel);
    beam.position.set(0, 4.4, d / 2 - 0.2); g.add(shadowed(beam));
    this.dockLight = new THREE.MeshStandardMaterial({ color: 0xeaffb0, emissive: 0xc6ff2e, emissiveIntensity: 1.2, flatShading: true });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.25, 0.2), this.dockLight);
    strip.position.set(0, 4.05, d / 2 - 0.7); g.add(strip);
    // sign
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.1), new THREE.MeshBasicMaterial({ map: this.textTexture("BANK", "#08091a", "#c6ff2e"), transparent: true }));
    sign.position.set(0, 5.4, d / 2 - 0.2); sign.rotation.x = -0.35; g.add(sign);
    this.scene.add(g);
  }

  private textTexture(text: string, bg: string, fg: string): THREE.Texture {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(4, 4, 504, 120, 28); g.fill();
    g.fillStyle = fg; g.font = "800 84px 'Bricolage Grotesque Variable', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, 256, 68);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }

  private buildProps(): void {
    // Barrels and cones on the margin, a crane in one corner, cacti outside
    const barrelMat = [mat(0x3b82c4), mat(0xd9534f), mat(0x6c8a3a)];
    const barrel = (x: number, z: number, m: THREE.Material) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.3, 10), m);
      b.position.set(x, 0.65, z); this.scene.add(shadowed(b));
    };
    barrel(-AW / 2 - 2, -AH / 2 - 1.8, barrelMat[0]); barrel(-AW / 2 - 0.9, -AH / 2 - 2.2, barrelMat[1]);
    barrel(AW / 2 + 2, AH / 2 + 1.6, barrelMat[2]); barrel(AW / 2 + 1.9, -AH / 2 - 1.9, barrelMat[0]);

    const cone = (x: number, z: number) => {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.9), mat(0x222831));
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.0, 8), mat(0xff7a2f));
      top.position.y = 0.55; base.position.y = 0.06; g.add(base, top);
      g.position.set(x, 0, z); this.scene.add(shadowed(g));
    };
    const bank = to3(BANK.x, BANK.y + BANK.h);
    cone(bank.x - 1.6, bank.z - 0.4); cone(bank.x + BANK.w * S + 1.6, bank.z - 0.4);

    // Crane tower, top-left corner outside the lot
    const crane = new THREE.Group();
    const yellow = mat(0xf2b134, { roughness: 0.6 });
    const mast = new THREE.Mesh(new THREE.BoxGeometry(1, 13, 1), yellow);
    mast.position.y = 6.5; crane.add(mast);
    const jib = new THREE.Mesh(new THREE.BoxGeometry(14, 0.7, 0.7), yellow);
    jib.position.set(5, 13, 0); crane.add(jib);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.6), mat(0x2b2f36));
    cab.position.set(0, 12.2, 0); crane.add(cab);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 4), mat(0x2b2f36));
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
      const sandMound = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3, 1, 9), mat(PALETTE.sand));
      sandMound.position.y = -0.3; g.add(sandMound);
      g.position.set(x, -2, z); g.scale.setScalar(s);
      this.scene.add(shadowed(g));
    }
  }

  private crateMesh(size: number): { group: THREE.Group; band: THREE.MeshStandardMaterial } {
    const group = new THREE.Group();
    const wood = mat(0xb9793f, { roughness: 0.9 });
    const plank = mat(0x8f5a2b, { roughness: 0.9 });
    const box = new THREE.Mesh(new RoundedBoxGeometry(size, size, size, 1, size * 0.08), wood);
    group.add(box);
    // edge planks
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(size * 0.16, size * 1.02, size * 0.16), plank);
      e.position.set(sx * size * 0.45, 0, sz * size * 0.45); group.add(e);
    }
    const band = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.8, flatShading: true });
    const strap = new THREE.Mesh(new THREE.BoxGeometry(size * 1.04, size * 0.18, size * 1.04), band);
    group.add(strap);
    return { group: shadowed(group), band };
  }

  private buildCrate(): void {
    const { group, band } = this.crateMesh(1.5);
    this.crate = new THREE.Group();
    this.crate.add(group);
    this.crateBand = band;
    this.crateLight = new THREE.PointLight(0xffffff, 18, 9, 2);
    this.crateLight.position.y = 1.2;
    this.crate.add(this.crateLight);
    this.scene.add(this.crate);

    this.rollingRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.6, 0.12, 6, 32, Math.PI * 1.4),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }),
    );
    this.rollingRing.rotation.x = -Math.PI / 2;
    const c = to3(CRATE_SPAWN.x, CRATE_SPAWN.y);
    this.rollingRing.position.set(c.x, 0.3, c.z);
    this.scene.add(this.rollingRing);
  }

  private buildKart(color: number): KartView {
    const root = new THREE.Group();
    const chassis = new THREE.Group();
    root.add(chassis);
    const paint = mat(color, { roughness: 0.45, metalness: 0.1 });
    const dark = mat(0x23272e, { roughness: 0.7 });
    const trim = mat(0xf5f5f0, { roughness: 0.5 });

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
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.5), mat(0x161a20, { roughness: 0.2, metalness: 0.4 }));
    visor.position.set(0.17, 1.6, 0); chassis.add(visor);
    const wheelArm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.08), dark);
    wheelArm.position.set(0.3, 1.05, 0); wheelArm.rotation.z = 0.5; chassis.add(wheelArm);

    // Wheels on the root so they stay planted while the chassis rolls
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.42, 12);
    wheelGeo.rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.44, 8);
    hubGeo.rotateX(Math.PI / 2);
    const rubber = mat(0x1d2026, { roughness: 0.95 });
    const hub = mat(0xd8dde3, { roughness: 0.4, metalness: 0.3 });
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
    const { group: carryCrate, band } = this.crateMesh(0.9);
    const carry = new THREE.Group();
    carry.add(carryCrate);
    carry.position.set(-1.05, 1.55, 0);
    carry.visible = false;
    chassis.add(carry);

    chassis.scale.setScalar(1);
    root.scale.setScalar(1.25);
    shadowed(root);
    this.scene.add(root);
    return { root, chassis, frontWheels, wheels, carry, carryBand: band, pitch: 0, roll: 0, lastSpeed: 0, spin: 0, squash: 0, wheelSpin: 0 };
  }

  // ---------- effects ----------

  private puff(pos: THREE.Vector3, color: number, size: number, life: number, vel: THREE.Vector3, grow = 1.6): void {
    let p = this.puffs.find((q) => q.life <= 0);
    if (!p) {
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

  /** Called by the game on ram / bank so the world can react. */
  onRam(victim: number): void {
    const k = this.karts[victim];
    k.spin = Math.PI * 2;
    k.squash = 1;
    this.shake = 0.6;
    const p = k.root.position;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.puff(new THREE.Vector3(p.x, 0.8, p.z), 0xfff1c9, 0.5, 0.5, new THREE.Vector3(Math.cos(a) * 6, 2.5, Math.sin(a) * 6), 0.6);
    }
  }

  onBank(rarity: number): void {
    this.dockFlash = 1;
    const c = to3(BANK.x + BANK.w / 2, BANK.y + BANK.h / 2);
    const color = RARITIES[rarity].color;
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 5;
      this.puff(new THREE.Vector3(c.x, 1, c.z), i % 3 ? color : 0xffffff, 0.35, 0.9,
        new THREE.Vector3(Math.cos(a) * sp, 6 + Math.random() * 5, Math.sin(a) * sp), 0.2);
    }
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

    // Carried crate
    const carrying = state.crate.kind === "carried" && state.crate.by === i;
    v.carry.visible = carrying;
    if (carrying && state.crate.kind === "carried") {
      const col = RARITIES[state.crate.rarity].color;
      v.carryBand.color.setHex(col); v.carryBand.emissive.setHex(col);
      v.carry.position.y = 1.55 + Math.sin(this.t * 6) * 0.05;
    }

    // Cooldown blink
    const cooling = now < state.seats[i].cooldownUntil;
    v.root.visible = !cooling || Math.floor(this.t * 12) % 2 === 0;

    // Drift smoke and dust
    const back = new THREE.Vector3(-1.1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -k.angle).add(v.root.position);
    if (Math.abs(k.slip) > 70 && Math.random() < 0.8) {
      const side = new THREE.Vector3(0, 0, Math.sign(k.slip) * 0.8).applyAxisAngle(new THREE.Vector3(0, 1, 0), -k.angle);
      this.puff(back.clone().add(side).setY(0.35), 0xf7efe2, 0.45, 0.7, new THREE.Vector3(0, 1.2, 0));
    } else if (speed01 > 0.55 && Math.random() < 0.25) {
      this.puff(back.clone().setY(0.25), 0xe2bf86, 0.3, 0.5, new THREE.Vector3(0, 0.8, 0));
    }
  }

  private updateCrate(state: MatchState, dt: number): void {
    const c = state.crate;
    this.rollingRing.visible = c.kind === "rolling";
    this.rollingRing.rotation.z += dt * 5;
    this.crate.visible = c.kind === "loose";
    if (c.kind !== "loose") return;
    const p = to3(c.x, c.y);
    const r = RARITIES[c.rarity];
    this.crate.position.set(p.x, 1.25 + Math.sin(this.t * 3) * 0.2, p.z);
    this.crate.rotation.y += dt * 1.2;
    const s = this.crate.scale.x + (1 - this.crate.scale.x) * Math.min(1, dt * 10);
    this.crate.scale.setScalar(s);
    this.crateBand.color.setHex(r.color);
    this.crateBand.emissive.setHex(r.color);
    this.crateLight.color.setHex(r.color);
    this.crateLight.intensity = 14 + Math.sin(this.t * 4) * 4 + (c.rarity >= 2 ? 10 : 0);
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

  private updateCamera(karts: KartBody[], follow: number | null, dt: number): void {
    // Frame the action: lean toward the followed kart (online) or the midpoint (local).
    const a = to3(karts[0].x, karts[0].y), b = to3(karts[1].x, karts[1].y);
    const focus = follow === null ? a.clone().add(b).multiplyScalar(0.5) : (follow === 0 ? a : b);
    const target = focus.multiplyScalar(0.35).add(new THREE.Vector3(0, 0, 1.5));
    this.camTarget.lerp(target, Math.min(1, 3 * dt));
    const spread = follow === null ? a.distanceTo(b) : 0;
    const dist = 1 + Math.min(0.12, spread / 400);
    const desired = new THREE.Vector3(this.camTarget.x, 44 * dist, this.camTarget.z + 36 * dist);
    this.camera.position.lerp(desired, Math.min(1, 3 * dt));
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const m = this.shake * this.shake * 0.6;
      this.camera.position.x += (Math.random() - 0.5) * m;
      this.camera.position.y += (Math.random() - 0.5) * m;
    }
    this.camera.lookAt(this.camTarget);
  }

  private resize(): void {
    const el = this.renderer.domElement.parentElement!;
    const w = el.clientWidth, h = el.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Keep the whole arena in view on narrow screens
    this.camera.fov = w / h < 1.5 ? 50 : 38;
    this.camera.updateProjectionMatrix();
  }
}
