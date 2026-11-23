// The landing's centrepiece: a black-glass match machine, rendered physically (Three.js).
// Three reels behind a clear front glass: YOU on the left, the duel in the middle, your
// opponent on the right. Chrome bezels, lit amber edges, an LED sign and a lever.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GAMES } from "../shop/games";

const AMBER = 0xffb547;
const FONT = "'Bricolage Grotesque Variable', sans-serif";
const FACES = 8;

// reel strips
const LEFT = Array.from({ length: FACES }, (_, i) => (i % 2 ? ["YOU", "PLAYER 1"] : ["YOU", "W A S D"]));
const RIGHT = [["P2", "SAME KEYBOARD"], ["AI", "COMING SOON"], ["P2", "ARROWS"], ["FRIEND", "BY LINK, SOON"], ["P2", "SAME KEYBOARD"], ["AI", "COMING SOON"], ["P2", "ARROWS"], ["FRIEND", "BY LINK, SOON"]];
const MID = GAMES.map((g) => g.id).slice(0, FACES);

const easeBack = (t: number) => { const c1 = 1.2, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };

export interface SpinResult { duel: string }

export class Spinner3D {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  private machine = new THREE.Group();
  private reels: THREE.Mesh[] = [];
  private spinState: { from: number; to: number; start: number; dur: number }[] = [];
  private lever = new THREE.Group();
  private leverT = -1;
  private hoverLever = false;
  private ray = new THREE.Raycaster();
  private edges: THREE.MeshStandardMaterial[] = [];
  private sign!: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  private visible = true;
  private mx = 0; private my = 0;
  private last = performance.now();
  private dist = 14;
  private landedAt = 0;
  private phrase = 0; private phraseT = 0;
  spinning = false;
  onLanded: (r: SpinResult) => void = () => {};

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.canvas = this.renderer.domElement;
    this.canvas.className = "sp-canvas";
    host.append(this.canvas);

    // reflections: a soft studio room, so glass and chrome have something to mirror
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 1.0;

    this.build();
    host.addEventListener("pointermove", (e) => {
      const r = host.getBoundingClientRect();
      this.mx = ((e.clientX - r.left) / r.width) * 2 - 1; this.my = ((e.clientY - r.top) / r.height) * 2 - 1;
      this.hoverLever = this.overLever(e);
      this.canvas.style.cursor = this.hoverLever ? "grab" : "pointer";
    });
    host.addEventListener("pointerleave", () => { this.mx = this.my = 0; this.hoverLever = false; });
    new ResizeObserver(() => this.resize()).observe(host);
    new IntersectionObserver((es) => { this.visible = es[0].isIntersecting; }).observe(host);
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------- materials ----------

  private blackGlass(): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({ color: 0x0b0d12, roughness: 0.12, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04, reflectivity: 0.7 });
  }
  /** The shell: tinted glass you can see the lit core through. */
  private shellGlass(): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({ color: 0x3c4352, roughness: 0.03, metalness: 0, transmission: 1, thickness: 0.5, ior: 1.45, attenuationColor: new THREE.Color(0x272c38), attenuationDistance: 4, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 1 });
  }
  private smokedGlass(): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({ color: 0x1a1d26, roughness: 0.06, metalness: 0, transmission: 0.55, thickness: 0.6, ior: 1.45, transparent: true, opacity: 0.95, clearcoat: 1 });
  }
  private clearGlass(): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transmission: 1, thickness: 0.15, ior: 1.5, transparent: true, opacity: 0.08, clearcoat: 1, depthWrite: false });
  }
  private chrome(): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color: 0xd9dde6, roughness: 0.16, metalness: 1 });
  }
  private edge(): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: 0x1a1206, emissive: AMBER, emissiveIntensity: 1.6, roughness: 0.4 });
    this.edges.push(m);
    return m;
  }

  // ---------- the scene ----------

  private build(): void {
    const s = this.scene, m = this.machine;
    s.add(m);
    // light: a soft key from above, a cool rim, a warm fill from the amber edges
    const key = new THREE.SpotLight(0xffffff, 140, 30, 0.45, 0.7, 1.5);
    key.position.set(0.8, 15, 5); key.target.position.set(0, 3, 0);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0003;
    s.add(key, key.target);
    const rim = new THREE.DirectionalLight(0x9fb6ff, 1.2); rim.position.set(-6, 6, -6); s.add(rim);
    const reelLight = new THREE.PointLight(0xfff1dc, 10, 4); reelLight.position.set(0, 4.6, 2.4); s.add(reelLight);

    s.add(new THREE.AmbientLight(0xffffff, 0.08));

    // floor: dark, glossy, catches the shadow and a faint reflection of the machine's light
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.55 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(11, 7), new THREE.MeshBasicMaterial({ map: this.poolTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.01, 0.6); s.add(pool);

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; m.add(o); return o;
    };

    // body: black glass with chrome cap and base, amber light lines down the front edges
    add(new RoundedBoxGeometry(4.4, 0.45, 2.5, 6, 0.18), this.chrome(), 0, 0.22, 0);
    add(new RoundedBoxGeometry(3.1, 5.0, 1.3, 6, 0.2), this.blackGlass(), 0, 3.2, -0.15);
    // inside the shell: lit ribs, seen through the glass on the sides
    const rib = new THREE.MeshStandardMaterial({ color: 0x1a1206, emissive: AMBER, emissiveIntensity: 3.2, roughness: 0.4 });
    for (const x of [-1.72, 1.72]) for (let k = 0; k < 10; k++) add(new THREE.BoxGeometry(0.16, 0.04, 1.3), rib, x, 0.95 + k * 0.52, -0.15);
    const shell = add(new RoundedBoxGeometry(4.0, 5.5, 2.1, 8, 0.32), this.shellGlass(), 0, 3.2, 0);
    shell.castShadow = false;
    add(new RoundedBoxGeometry(4.15, 0.3, 2.2, 6, 0.12), this.chrome(), 0, 6.05, 0);
    for (const x of [-1.98, 1.98]) add(new THREE.BoxGeometry(0.05, 5.0, 0.05), this.edge(), x, 3.2, 1.06);

    // the window: chrome bezel, a dark recess, three reels, then clear glass in front
    add(new RoundedBoxGeometry(3.7, 2.05, 0.18, 6, 0.14), this.chrome(), 0, 3.85, 1.02);
    add(new RoundedBoxGeometry(3.45, 1.8, 0.22, 6, 0.1), new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.9 }), 0, 3.85, 1.03);
    const reelGeo = new THREE.CylinderGeometry(0.98, 0.98, 1.05, 72, 1, false);
    reelGeo.rotateZ(Math.PI / 2);
    [-1.12, 0, 1.12].forEach((x) => {
      const r = new THREE.Mesh(reelGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }));
      r.position.set(x, 3.85, 0.38);
      r.rotation.x = -7.5 * ((Math.PI * 2) / FACES);
      m.add(r); this.reels.push(r);
      this.spinState.push({ from: 0, to: 0, start: 0, dur: 0 });
    });
    for (const x of [-0.56, 0.56]) add(new THREE.BoxGeometry(0.05, 1.7, 0.2), this.chrome(), x, 3.85, 1.25);
    // a thin amber pay line across the middle of the reels
    add(new THREE.BoxGeometry(3.3, 0.025, 0.02), this.edge(), 0, 3.85, 1.37);
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.72), new THREE.MeshBasicMaterial({ map: this.shadeTex(), transparent: true, depthWrite: false }));
    shade.position.set(0, 3.85, 1.36); m.add(shade);
    const glass = new THREE.Mesh(new RoundedBoxGeometry(3.45, 1.78, 0.06, 4, 0.03), this.clearGlass());
    glass.position.set(0, 3.85, 1.42); m.add(glass);

    // LED sign on top, behind smoked glass
    add(new RoundedBoxGeometry(3.6, 1.0, 0.6, 6, 0.16), this.blackGlass(), 0, 6.75, 0.3);
    const sc = document.createElement("canvas"); sc.width = 1024; sc.height = 224;
    const stex = new THREE.CanvasTexture(sc); stex.colorSpace = THREE.SRGBColorSpace;
    const led = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 0.72), new THREE.MeshBasicMaterial({ map: stex, toneMapped: false }));
    led.position.set(0, 6.75, 0.61); m.add(led);
    const ledGlass = new THREE.Mesh(new RoundedBoxGeometry(3.38, 0.8, 0.04, 3, 0.02), this.clearGlass());
    ledGlass.position.set(0, 6.75, 0.64); m.add(ledGlass);
    this.sign = { ctx: sc.getContext("2d")!, tex: stex };
    this.setSign("DUELYARD");

    // under the window: three smoked-glass plates, then a recessed chrome tray
    ([["YOU", -1.12], ["DUEL", 0], ["RIVAL", 1.12]] as [string, number][]).forEach(([t, x]) => {
      add(new RoundedBoxGeometry(0.98, 0.34, 0.08, 4, 0.04), this.smokedGlass(), x, 2.55, 1.07);
      const cv = document.createElement("canvas"); cv.width = 256; cv.height = 88;
      const g = cv.getContext("2d")!;
      g.fillStyle = "#e9ecf2"; g.font = `700 44px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(t.split("").join(" "), 128, 46);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
      const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.3), new THREE.MeshBasicMaterial({ map: tx, transparent: true }));
      lab.position.set(x, 2.55, 1.12); m.add(lab);
    });
    add(new RoundedBoxGeometry(3.3, 0.9, 0.2, 6, 0.12), this.chrome(), 0, 1.5, 1.0);
    add(new RoundedBoxGeometry(3.05, 0.66, 0.2, 6, 0.1), new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.8 }), 0, 1.5, 1.04);
    add(new THREE.BoxGeometry(2.9, 0.03, 0.02), this.edge(), 0, 1.84, 1.11);
    {
      const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 200;
      const g = cv.getContext("2d")!;
      const draw = () => { g.clearRect(0, 0, 1024, 200); g.fillStyle = "#ffc266"; g.font = `700 64px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("P U L L   T H E   L E V E R", 512, 104); tx.needsUpdate = true; };
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
      document.fonts.load(`700 64px ${FONT}`).then(draw); draw();
      const t = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.53), new THREE.MeshBasicMaterial({ map: tx, transparent: true, toneMapped: false, opacity: 0.85 }));
      t.position.set(0, 1.5, 1.15); m.add(t);
    }

    // lever on the right: chrome arm, amber glass knob
    this.lever.position.set(2.15, 3.3, 0.2); m.add(this.lever);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.32, 32), this.chrome()); hub.rotation.z = Math.PI / 2; hub.castShadow = true;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.8, 24), this.chrome()); arm.position.set(0.16, 0.9, 0); arm.castShadow = true;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.28, 32, 24), new THREE.MeshPhysicalMaterial({ color: AMBER, roughness: 0.05, transmission: 0.6, thickness: 0.5, ior: 1.4, clearcoat: 1, emissive: AMBER, emissiveIntensity: 0.25 }));
    knob.position.set(0.16, 1.85, 0); knob.castShadow = true;
    this.lever.add(hub, arm, knob);

    this.drawReels();
  }

  private poolTex(): THREE.Texture {
    const c = document.createElement("canvas"); c.width = 256; c.height = 160;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(128, 80, 0, 128, 80, 128);
    grad.addColorStop(0, "rgba(255,181,71,.32)"); grad.addColorStop(.45, "rgba(255,150,40,.08)"); grad.addColorStop(1, "rgba(0,0,0,0)");
    g.setTransform(1, 0, 0, 0.625, 0, 30); g.fillStyle = grad; g.fillRect(0, -50, 256, 260);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  private shadeTex(): THREE.Texture {
    const c = document.createElement("canvas"); c.width = 64; c.height = 256;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "rgba(0,0,0,.92)"); grad.addColorStop(.26, "rgba(0,0,0,0)");
    grad.addColorStop(.74, "rgba(0,0,0,0)"); grad.addColorStop(1, "rgba(0,0,0,.92)");
    g.fillStyle = grad; g.fillRect(0, 0, 64, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  /** Reel strips: each face a 256 x 256 cell around the drum, set in type. */
  private async drawReels(): Promise<void> {
    await document.fonts.load(`800 80px ${FONT}`);
    const strip = (draw: (g: CanvasRenderingContext2D, i: number) => void) => {
      const cell = 256, c = document.createElement("canvas");
      c.width = cell * FACES; c.height = cell;
      const g = c.getContext("2d")!;
      for (let i = 0; i < FACES; i++) {
        g.save(); g.translate(i * cell, 0); g.beginPath(); g.rect(0, 0, cell, cell); g.clip();
        g.fillStyle = "#f1f2f5"; g.fillRect(0, 0, cell, cell);
        g.translate(cell / 2, cell / 2); g.rotate(Math.PI / 2); g.translate(-cell / 2, -cell / 2);
        g.fillStyle = "#0b0d12"; g.textAlign = "center"; g.textBaseline = "middle";
        draw(g, i);
        g.restore();
        g.fillStyle = "#c9ccd4"; g.fillRect(i * cell, 0, 2, cell);
      }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
    };
    const two = (big: string, small: string, accent = false) => (g: CanvasRenderingContext2D) => {
      g.font = `800 ${big.length > 4 ? 66 : 92}px ${FONT}`;
      g.fillStyle = accent ? "#b36400" : "#0b0d12";
      g.fillText(big, 128, 112);
      let fs = 30; g.font = `700 ${fs}px ${FONT}`; while (g.measureText(small).width > 220 && fs > 16) { fs -= 2; g.font = `700 ${fs}px ${FONT}`; }
      g.fillStyle = "#3d4250"; g.fillText(small, 128, 186);
    };
    const mat = (t: THREE.Texture) => new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
    this.reels[0].material = mat(strip((g, i) => two(LEFT[i][0], LEFT[i][1], true)(g)));
    this.reels[2].material = mat(strip((g, i) => two(RIGHT[i][0], RIGHT[i][1])(g)));
    this.reels[1].material = mat(strip((g, i) => {
      const game = GAMES.find((x) => x.id === MID[i])!;
      const words = game.title.toUpperCase().split(" ");
      const size = words.some((w) => w.length > 5) ? 54 : 64;
      g.font = `800 ${size}px ${FONT}`;
      words.forEach((w, k) => g.fillText(w, 128, 124 + (k - (words.length - 1) / 2) * size * 0.98));
    }));
  }

  // ---------- LED sign ----------

  setSign(text: string): void {
    const g = this.sign.ctx, W = 1024, H = 224, dot = 7;
    g.fillStyle = "#050608"; g.fillRect(0, 0, W, H);
    const mask = document.createElement("canvas"); mask.width = Math.floor(W / dot); mask.height = Math.floor(H / dot);
    const m = mask.getContext("2d")!;
    m.fillStyle = "#000"; m.fillRect(0, 0, mask.width, mask.height);
    m.fillStyle = "#fff"; m.textBaseline = "middle"; m.textAlign = "center";
    let fs = Math.round(mask.height * 0.74); m.font = `800 ${fs}px ${FONT}`;
    while (m.measureText(text).width > mask.width - 6 && fs > 10) { fs--; m.font = `800 ${fs}px ${FONT}`; }
    m.fillText(text, mask.width / 2, mask.height / 2 + 1);
    const px = m.getImageData(0, 0, mask.width, mask.height).data;
    for (let y = 0; y < mask.height; y++) for (let x = 0; x < mask.width; x++) {
      const on = px[(y * mask.width + x) * 4] > 110;
      g.fillStyle = on ? "#ffc266" : "#1c1508";
      g.beginPath(); g.arc(x * dot + dot / 2, y * dot + dot / 2, dot * 0.38, 0, Math.PI * 2); g.fill();
    }
    this.sign.tex.needsUpdate = true;
  }

  // ---------- spinning ----------

  /** Spin all three reels; they stop left to right. Lands YOU, a random duel, P2. */
  spin(): void {
    if (this.spinning) return;
    this.spinning = true;
    this.leverT = 0;
    this.setSign("SPINNING");
    const duelIdx = Math.floor(Math.random() * FACES);
    const targets = [0, duelIdx, 0];
    const now = performance.now(), step = (Math.PI * 2) / FACES;
    this.reels.forEach((r, i) => {
      const cur = r.rotation.x;
      let to = (targets[i] - 7.5) * step; // faces run the opposite way round the drum
      to -= Math.ceil((cur - to) / (Math.PI * 2)) * Math.PI * 2;
      to -= (3 + i) * Math.PI * 2;
      this.spinState[i] = { from: cur, to, start: now + 150 + i * 120, dur: 1500 + i * 520 };
    });
    setTimeout(() => {
      this.spinning = false;
      const duel = MID[duelIdx];
      this.setSign(GAMES.find((g) => g.id === duel)!.title.toUpperCase());
      this.landedAt = performance.now();
      this.onLanded({ duel });
    }, 150 + 1500 + 2 * 520 + 240 + 150);
  }

  private overLever(e: PointerEvent): boolean {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    return this.ray.intersectObject(this.lever, true).length > 0;
  }

  // ---------- loop ----------

  private resize(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // fit the machine (about 5 wide by 8 tall) with room around it, at any aspect
    const half = (this.camera.fov * Math.PI) / 360;
    this.dist = Math.max(8.0 / 2 / Math.tan(half), 5.7 / 2 / (Math.tan(half) * (w / h))) * 1.14;
    this.camera.updateProjectionMatrix();
  }

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.visible) return;
    this.reels.forEach((r, i) => {
      const s = this.spinState[i];
      if (!s.dur) return;
      const k = Math.min(1, Math.max(0, (now - s.start) / s.dur));
      r.rotation.x = s.from + (s.to - s.from) * easeBack(k);
      if (k >= 1) s.dur = 0;
    });
    // lever: pull on spin, lean a little on hover
    if (this.leverT >= 0) {
      this.leverT += dt;
      const k = this.leverT;
      this.lever.rotation.x = k < 0.25 ? (k / 0.25) * 1.1 : Math.max(0, 1.1 - ((k - 0.25) / 0.6) * 1.1);
      if (k > 0.9) { this.leverT = -1; this.lever.rotation.x = 0; }
    } else this.lever.rotation.x += ((this.hoverLever ? 0.22 : 0) - this.lever.rotation.x) * 0.2;
    // amber edges breathe; brighter while spinning
    const glow = this.spinning ? 2.4 + Math.sin(now / 70) * 0.8 : 1.4 + Math.sin(now / 900) * 0.25;
    for (const e of this.edges) e.emissiveIntensity = glow;
    // LED: whole words while idle
    if (!this.spinning && now - this.landedAt > 6000) {
      this.phraseT += dt;
      if (this.phraseT > 2.6) {
        this.phraseT = 0;
        const list = ["DUELYARD", "SETTLE IT", "PULL TO SPIN"];
        this.phrase = (this.phrase + 1) % list.length;
        this.setSign(list[this.phrase]);
      }
    }
    // a slow turntable sway, plus the mouse
    this.machine.rotation.y = Math.sin(now / 3200) * 0.06 + this.mx * 0.12;
    this.camera.position.set(this.mx * 0.6, 3.9 - this.my * 0.3, this.dist);
    this.camera.lookAt(0, 3.6, 0);
    this.renderer.render(this.scene, this.camera);
  }
}
