import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { HOBBIES } from "../../other/hobbies";
import { g2Extrude, g2RoundRect } from "../../g2";
import type { Fluid } from "./fluid";

const DRIFT = 16;
const MAX_SPEED = 2200;
const RESTITUTION = 0.6;
const HOVER_POP = 1.08;
const SPARK_MIN = 140;
const SLAB_BACKS: Record<string, THREE.Vector3> = {
  "piano.glb": new THREE.Vector3(0, -1, 0),
  "keyboard.glb": new THREE.Vector3(0, -1, 0),
};
const MAX_BACK_FACING = 0.25;

interface Body {
  file: string;
  i: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  wander: number;
  wanderRate: number;
  axis: THREE.Vector3;
  spin: number;
  extraSpin: number;
  scale: number;
  pop: number;
  popV: number;
  wob: number;
  wobV: number;
  held: boolean;
  hovered: boolean;
  ready: boolean;
  appearAt: number;
  grabDX: number;
  grabDY: number;
  pivot: THREE.Group;
  inner: THREE.Group;
}

export interface Keepout {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  len: number;
  w: number;
}

interface Sample {
  x: number;
  y: number;
  t: number;
}

function seeded(seed: number): () => number {
  let s = seed * 9301 + 49297;
  return () => (s = (s * 9301 + 49297) % 233280) / 233280;
}

function addCarFloor(obj: THREE.Object3D): void {
  const mesh = obj.getObjectByProperty("isMesh", true);
  if (!mesh?.parent) return;
  let metal: THREE.MeshStandardMaterial | null = null;
  obj.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!metal && m && !Array.isArray(m) && m.name === "Metal") metal = m;
  });
  const mat = ((metal as THREE.MeshStandardMaterial | null) ?? new THREE.MeshStandardMaterial()).clone();
  mat.color.set(0x262626);
  mat.roughness = 0.55;
  mat.side = THREE.DoubleSide;
  const pan = new THREE.Mesh(g2Extrude({ outer: g2RoundRect(-0.36, -0.93, 0.72, 1.86, 0.16) }, { depth: 0.02, edge: 0.008 }), mat);
  pan.position.set(0, 0, 0.245);
  const tunnelMat = mat.clone();
  tunnelMat.color.set(0x171717);
  const tunnel = new THREE.Mesh(g2Extrude({ outer: g2RoundRect(-0.08, -0.75, 0.16, 1.5, 0.07) }, { depth: 0.03, edge: 0.01 }), tunnelMat);
  tunnel.position.set(0, -0.05, 0.255);
  mesh.parent.add(pan, tunnel);
}

export interface PropsOptions {
  host: HTMLElement;
  overlay: HTMLElement;
  dpr: number;
  fluid: Fluid;
  coarse: boolean;
  isActive: () => boolean;
}

export class HeroProps {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  private readonly bodies: Body[] = [];
  private readonly sparks: Spark[] = [];
  private readonly renderer: THREE.WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly sparkCanvas: HTMLCanvasElement;
  private readonly sctx: CanvasRenderingContext2D | null;
  private readonly envTex: THREE.Texture;
  private readonly ptr = { x: -1e4, y: -1e4, inside: false, history: [] as Sample[] };
  private held: Body | null = null;
  private hovered: Body | null = null;
  private cursorSet = false;
  private W = 1;
  private H = 1;
  private pxToWorld = 1;
  private R = 50;
  private keepout: Keepout | null = null;
  private disposed = false;
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpN = new THREE.Vector3();
  private readonly tmpT = new THREE.Vector3();
  private readonly off: Array<() => void> = [];
  private readonly opts: PropsOptions;
  private readonly touchGated = document.documentElement.hasAttribute("data-phone");
  private touchFns: [(e: TouchEvent) => void, (e: TouchEvent) => void] | null = null;
  private touchOn = false;

  constructor(opts: PropsOptions) {
    this.opts = opts;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "hero-sig-props";
    this.canvas.setAttribute("aria-hidden", "true");
    opts.overlay.appendChild(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(opts.dpr);
    this.renderer.setClearColor(0x000000, 0);
    const renderer = this.renderer;
    this.camera.position.set(0, 0, 10);
    const pm = new THREE.PMREMGenerator(renderer);
    this.envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.45;
    this.scene.add(new THREE.AmbientLight("#eef1f4", 0.5));
    const light = (c: string, i: number, x: number, y: number, z: number) => {
      const l = new THREE.DirectionalLight(c, i);
      l.position.set(x, y, z);
      this.scene.add(l);
    };
    light("#ffffff", 2.7, 4, 6, 4);
    light("#d7dde3", 0.8, -5, 3, 2);
    light("#ff4f00", 1.1, -2, -1, -5);
    light("#ff6a2a", 0.35, 3, -4, 2);

    const files = HOBBIES.map((h) => h.file);
    for (let i = files.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [files[i], files[j]] = [files[j]!, files[i]!];
    }
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    files.forEach((file, i) => {
      const r = seeded(i + 3);
      const body: Body = {
        file, i, x: 0, y: 0, vx: 0, vy: 0,
        wander: r() * 6.28, wanderRate: 0.25 + r() * 0.3,
        axis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(),
        spin: 0.25 + r() * 0.35, extraSpin: 0,
        scale: 0, pop: 1, popV: 0, wob: 0, wobV: 0,
        held: false, hovered: false, ready: false,
        appearAt: 0.15 * i, grabDX: 0, grabDY: 0,
        pivot: new THREE.Group(), inner: new THREE.Group(),
      };
      body.pivot.add(body.inner);
      body.pivot.visible = false;
      body.inner.quaternion.setFromEuler(new THREE.Euler((r() - 0.5) * 1.2, (r() - 0.5) * 2, (r() - 0.5) * 1.2));
      this.scene.add(body.pivot);
      this.bodies.push(body);
      loader.load(`/hobbies/${file}`, (gltf) => {
        if (this.disposed) return;
        const obj = gltf.scene;
        const box = new THREE.Box3().setFromObject(obj);
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        const k = sphere.radius > 0 ? 1 / sphere.radius : 1;
        obj.scale.setScalar(k);
        obj.position.copy(box.getCenter(new THREE.Vector3()).multiplyScalar(-k));
        obj.traverse((o) => {
          const m = (o as THREE.Mesh).material;
          if (!m) return;
          for (const mm of Array.isArray(m) ? m : [m]) {
            const sm = mm as THREE.MeshStandardMaterial;
            if (sm.isMeshStandardMaterial) sm.roughness = Math.min(sm.roughness ?? 0.5, 0.34);
          }
        });
        if (file === "car.glb") addCarFloor(obj);
        body.inner.add(obj);
        body.ready = true;
      });
    });

    this.sparkCanvas = document.createElement("canvas");
    this.sparkCanvas.className = "hero-sig-sparks";
    this.sparkCanvas.setAttribute("aria-hidden", "true");
    opts.overlay.appendChild(this.sparkCanvas);
    this.sctx = this.sparkCanvas.getContext("2d");

    this.listen();
    (window as unknown as Record<string, unknown>).__heroProps = { bodies: this.bodies };
  }

  private listen(): void {
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      window.addEventListener(type, fn as EventListener, o);
      this.off.push(() => window.removeEventListener(type, fn as EventListener, o));
    };
    const local = (cx: number, cy: number) => {
      const r = this.opts.host.getBoundingClientRect();
      return { x: cx - r.left, y: cy - r.top, inside: cy >= r.top && cy <= r.bottom };
    };
    on("pointermove", (e) => {
      const p = local(e.clientX, e.clientY);
      this.ptr.inside = p.inside;
      this.track(p.x, p.y);
    }, { passive: true });
    on("pointerdown", (e) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      const p = local(e.clientX, e.clientY);
      if (p.inside && this.grab(p.x, p.y)) {
        e.preventDefault();
        this.swallowClick();
      }
    });
    on("pointerup", () => this.release());
    on("pointercancel", () => this.release());
    on("blur", () => this.release());
    const touchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1) return;
      const p = local(t.clientX, t.clientY);
      if (p.inside && this.grab(p.x, p.y)) e.preventDefault();
    };
    const touchMove = (e: TouchEvent) => {
      if (!this.held) return;
      e.preventDefault();
      const t = e.touches[0];
      if (t) {
        const p = local(t.clientX, t.clientY);
        this.track(p.x, p.y);
      }
    };
    if (this.touchGated) {
      this.touchFns = [touchStart, touchMove];
      this.off.push(() => this.setTouch(false));
      this.syncTouch();
    } else {
      on("touchstart", touchStart, { passive: false });
      on("touchmove", touchMove, { passive: false });
    }
    on("touchend", () => this.release());
  }

  syncTouch(): void {
    if (!this.touchGated || this.disposed) return;
    this.setTouch(this.held !== null || this.opts.isActive());
  }

  private setTouch(on: boolean): void {
    const fns = this.touchFns;
    if (!fns || on === this.touchOn) return;
    this.touchOn = on;
    const o: AddEventListenerOptions = { passive: false };
    if (on) {
      window.addEventListener("touchstart", fns[0], o);
      window.addEventListener("touchmove", fns[1], o);
    } else {
      window.removeEventListener("touchstart", fns[0], o);
      window.removeEventListener("touchmove", fns[1], o);
    }
  }

  private swallowClick(): void {
    const eat = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("click", eat, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", eat, { capture: true }), 600);
  }

  private track(x: number, y: number): void {
    const t = performance.now();
    this.ptr.x = x;
    this.ptr.y = y;
    const h = this.ptr.history;
    h.push({ x, y, t });
    while (h.length > 2 && t - h[0]!.t > 160) h.shift();
  }

  private pick(x: number, y: number): Body | null {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i]!;
      if (!b.ready || b.scale < 0.5) continue;
      if (Math.hypot(x - b.x, y - b.y) < this.R * b.pop * 1.05) return b;
    }
    return null;
  }

  private grab(x: number, y: number): boolean {
    if (!this.opts.isActive()) return false;
    const b = this.pick(x, y);
    if (!b) return false;
    this.held = b;
    b.held = true;
    b.grabDX = b.x - x;
    b.grabDY = b.y - y;
    b.popV += 2;
    this.ptr.history = [];
    this.track(x, y);
    return true;
  }

  private release(): void {
    const b = this.held;
    if (!b) return;
    const now = performance.now();
    const h = this.ptr.history.filter((q) => now - q.t <= 100);
    let vx = 0;
    let vy = 0;
    const stale = !h.length || now - h[h.length - 1]!.t > 60;
    if (h.length >= 3 && !stale) {
      const t0 = h[0]!.t;
      let st = 0, sx = 0, sy = 0, stt = 0, stx = 0, sty = 0;
      for (const q of h) {
        const t = (q.t - t0) / 1000;
        st += t; sx += q.x; sy += q.y; stt += t * t; stx += t * q.x; sty += t * q.y;
      }
      const n = h.length;
      const den = n * stt - st * st;
      if (den > 1e-9) {
        vx = (n * stx - st * sx) / den;
        vy = (n * sty - st * sy) / den;
      }
    }
    const s = Math.hypot(vx, vy);
    if (s > MAX_SPEED) {
      vx *= MAX_SPEED / s;
      vy *= MAX_SPEED / s;
    }
    b.vx = vx;
    b.vy = vy;
    b.extraSpin = Math.min(8, s / 250);
    b.held = false;
    this.held = null;
  }

  private spark(x: number, y: number, nx: number, ny: number, impact: number): void {
    if (impact < SPARK_MIN) return;
    const n = Math.min(5, 2 + Math.floor((impact - SPARK_MIN) / 260));
    const tx = -ny;
    const ty = nx;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const a = (Math.random() - 0.5) * 0.9;
      const dx = tx * side * Math.cos(a) - nx * Math.abs(Math.sin(a)) * 0.6;
      const dy = ty * side * Math.cos(a) - ny * Math.abs(Math.sin(a)) * 0.6;
      const l = Math.hypot(dx, dy) || 1;
      const sp = 260 + Math.random() * 220 + Math.min(500, impact * 0.25);
      this.sparks.push({
        x, y, vx: (dx / l) * sp, vy: (dy / l) * sp, age: 0,
        life: 0.18 + Math.random() * 0.12, len: 10 + Math.random() * 8, w: 3 + Math.random() * 1.5,
      });
    }
    if (this.sparks.length > 80) this.sparks.splice(0, this.sparks.length - 80);
  }

  private drawSparks(dt: number): void {
    const g = this.sctx;
    if (!g) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(this.W * dpr);
    if (this.sparkCanvas.width !== cw) {
      this.sparkCanvas.width = cw;
      this.sparkCanvas.height = Math.round(this.H * dpr);
    }
    if (!this.sparks.length && !this.sparksDrawn) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);
    this.sparksDrawn = this.sparks.length > 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.age += dt;
      if (s.age >= s.life) {
        this.sparks.splice(i, 1);
        continue;
      }
      const k = s.age / s.life;
      const drag = Math.exp(-dt * 7);
      s.vx *= drag;
      s.vy *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const sp = Math.hypot(s.vx, s.vy) || 1;
      const ux = s.vx / sp;
      const uy = s.vy / sp;
      const len = s.len * (1 - k * 0.6);
      const w = s.w * (1 - k * 0.5);
      g.beginPath();
      g.moveTo(s.x + uy * w * 0.5, s.y - ux * w * 0.5);
      g.lineTo(s.x - uy * w * 0.5, s.y + ux * w * 0.5);
      g.lineTo(s.x - ux * len, s.y - uy * len);
      g.closePath();
      g.globalAlpha = 1 - k * k;
      g.fillStyle = k < 0.35 ? "#ffffff" : "#ffd3b8";
      g.fill();
    }
    g.globalAlpha = 1;
  }
  private sparksDrawn = false;

  resize(w: number, h: number): void {
    const first = this.W === 1;
    this.W = w;
    this.H = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const visH = 2 * this.camera.position.z * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.pxToWorld = visH / h;
    this.R = Math.max(34, Math.min(w, h) * (this.opts.coarse ? 0.085 : 0.08));
    if (first) this.place();
    for (const b of this.bodies) {
      b.x = Math.min(w - this.R, Math.max(this.R, b.x));
      b.y = Math.min(h - this.R, Math.max(this.R, b.y));
    }
  }

  setKeepout(k: Keepout): void {
    this.keepout = k;
  }

  private stayOffText(b: Body, dt: number): void {
    const k = this.keepout;
    if (!k || b.held) return;
    const { W, H } = this;
    const r = this.R * b.pop;
    if (b.x <= k.left - r || b.x >= k.right + r || b.y <= k.top - r || b.y >= k.bottom + r) return;
    const exits: Array<[number, number, number]> = [];
    if (k.left >= 2 * r) exits.push([b.x - (k.left - r), -1, 0]);
    if (W - k.right >= 2 * r) exits.push([k.right + r - b.x, 1, 0]);
    if (k.top >= 2 * r) exits.push([b.y - (k.top - r), 0, -1]);
    if (H - k.bottom >= 2 * r) exits.push([k.bottom + r - b.y, 0, 1]);
    if (!exits.length) return;
    const [depth, nx, ny] = exits.reduce((a, c) => (c[0] < a[0] ? c : a));
    const grazing = depth < 4 + Math.hypot(b.vx, b.vy) * dt;
    const step = grazing ? depth : depth * (1 - Math.exp(-dt * 7));
    b.x += nx * step;
    b.y += ny * step;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= (1 + RESTITUTION) * vn * nx;
      b.vy -= (1 + RESTITUTION) * vn * ny;
      b.wobV += Math.min(8, -vn / 120);
    }
  }

  private place(): void {
    const n = this.bodies.length;
    this.bodies.forEach((b, i) => {
      const a = (i / n) * Math.PI * 2 + 0.4;
      b.x = this.W / 2 + Math.cos(a) * this.W * 0.41;
      b.y = this.H / 2 + Math.sin(a) * this.H * 0.38;
      b.vx = Math.cos(b.wander) * DRIFT;
      b.vy = Math.sin(b.wander) * DRIFT;
    });
  }

  update(dt: number, t: number): void {
    const { W, H, R } = this;
    const active = this.opts.isActive();
    if (!active) this.release();

    const over = this.held ?? (active && this.ptr.inside ? this.pick(this.ptr.x, this.ptr.y) : null);
    if (over !== this.hovered) {
      if (this.hovered) this.hovered.hovered = false;
      this.hovered = over;
      if (over) {
        over.hovered = true;
        over.popV += 1.5;
        over.wobV += 2.5;
      }
      this.setCursor(!!over);
    }

    for (const b of this.bodies) {
      if (!b.ready) continue;
      const target = t > 1.1 + b.appearAt ? 1 : 0;
      b.scale += (target - b.scale) * (1 - Math.exp(-dt * 6));

      if (b.held) {
        const nx = this.ptr.x + b.grabDX;
        const ny = this.ptr.y + b.grabDY;
        const px = b.x;
        const py = b.y;
        b.x += (nx - b.x) * (1 - Math.exp(-dt * 30));
        b.y += (ny - b.y) * (1 - Math.exp(-dt * 30));
        const f = 1 - Math.exp(-dt * 8);
        b.vx += ((b.x - px) / Math.max(dt, 1 / 120) - b.vx) * f;
        b.vy += ((b.y - py) / Math.max(dt, 1 / 120) - b.vy) * f;
      } else {
        b.wander += Math.sin(t * b.wanderRate + b.i) * 0.6 * dt;
        const s = Math.hypot(b.vx, b.vy);
        const tx = Math.cos(b.wander) * DRIFT;
        const ty = Math.sin(b.wander) * DRIFT;
        const k = s > DRIFT * 2 ? 1 - Math.exp(-dt * 1.1) : 1 - Math.exp(-dt * 0.6);
        b.vx += (tx - b.vx) * k;
        b.vy += (ty - b.vy) * k;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        this.stayOffText(b, dt);
        const r = R * b.pop;
        if (b.x < r) { this.spark(0, b.y, -1, 0, Math.abs(b.vx)); b.x = r; b.vx = Math.abs(b.vx) * RESTITUTION; b.wobV += Math.min(8, Math.abs(b.vx) / 120); }
        if (b.x > W - r) { this.spark(W, b.y, 1, 0, Math.abs(b.vx)); b.x = W - r; b.vx = -Math.abs(b.vx) * RESTITUTION; b.wobV += Math.min(8, Math.abs(b.vx) / 120); }
        if (b.y < r) { this.spark(b.x, 0, 0, -1, Math.abs(b.vy)); b.y = r; b.vy = Math.abs(b.vy) * RESTITUTION; b.wobV += Math.min(8, Math.abs(b.vy) / 120); }
        if (b.y > H - r) { this.spark(b.x, H, 0, 1, Math.abs(b.vy)); b.y = H - r; b.vy = -Math.abs(b.vy) * RESTITUTION; b.wobV += Math.min(8, Math.abs(b.vy) / 120); }
      }
      const sp = Math.hypot(b.vx, b.vy);
      if (!b.held && sp > 300) {
        const f = this.opts.fluid;
        f.splat(b.x / W, 1 - b.y / H, (b.vx / W) * f.res * 0.12 * (W / H), (-b.vy / H) * f.res * 0.12, this.opts.coarse ? 0.0012 : 0.0006, Math.min(0.45, sp / 3500));
      }

      const popTarget = b.held ? HOVER_POP * 1.05 : b.hovered ? HOVER_POP : 1;
      b.popV += (popTarget - b.pop) * 220 * dt;
      b.popV *= Math.exp(-dt * 14);
      b.pop += b.popV * dt;
      b.wobV += -b.wob * 300 * dt;
      b.wobV *= Math.exp(-dt * 7);
      b.wob += b.wobV * dt;

      b.extraSpin *= Math.exp(-dt * 1.2);
      this.tmpQ.setFromAxisAngle(b.axis, (b.spin + b.extraSpin) * dt);
      b.inner.quaternion.premultiply(this.tmpQ);
      this.keepBackAway(b);
    }

    const bs = this.bodies;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const a = bs[i]!;
        const c = bs[j]!;
        if (!a.ready || !c.ready || a.scale < 0.5 || c.scale < 0.5) continue;
        const dx = c.x - a.x;
        const dy = c.y - a.y;
        const d = Math.hypot(dx, dy) || 0.001;
        const min = R * (a.pop + c.pop) * 0.92;
        if (d >= min) continue;
        const nx = dx / d;
        const ny = dy / d;
        const push = (min - d) * 0.5;
        if (!a.held) { a.x -= nx * push * (c.held ? 2 : 1); a.y -= ny * push * (c.held ? 2 : 1); }
        if (!c.held) { c.x += nx * push * (a.held ? 2 : 1); c.y += ny * push * (a.held ? 2 : 1); }
        const rel = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (rel < 0) {
          const imp = Math.min(1500, -(1 + RESTITUTION) * rel * 0.5);
          if (!a.held) { a.vx -= imp * nx; a.vy -= imp * ny; }
          if (!c.held) { c.vx += imp * nx; c.vy += imp * ny; }
          const hit = Math.min(8, Math.abs(rel) / 150);
          a.wobV += hit;
          c.wobV += hit;
          this.spark(a.x + nx * R * a.pop, a.y + ny * R * a.pop, nx, ny, Math.abs(rel));
        }
      }
    }

    for (const b of bs) {
      const spd = Math.hypot(b.vx, b.vy);
      if (spd > MAX_SPEED && !b.held) {
        b.vx *= MAX_SPEED / spd;
        b.vy *= MAX_SPEED / spd;
      }
      b.pivot.position.set((b.x - W / 2) * this.pxToWorld, -(b.y - H / 2) * this.pxToWorld, 0);
      const s = R * this.pxToWorld * b.pop * b.scale;
      b.pivot.scale.set(s * (1 + b.wob * 0.12), s * (1 - b.wob * 0.12), s);
      b.pivot.visible = b.ready && b.scale > 0.01;
    }
    this.drawSparks(dt);
  }

  private keepBackAway(b: Body): void {
    const back = SLAB_BACKS[b.file];
    if (!back) return;
    const n = this.tmpN.copy(back).applyQuaternion(b.inner.quaternion);
    if (n.z <= MAX_BACK_FACING) return;
    const xy = Math.hypot(n.x, n.y);
    const r = Math.sqrt(1 - MAX_BACK_FACING * MAX_BACK_FACING);
    const t = xy > 1e-4
      ? this.tmpT.set((n.x / xy) * r, (n.y / xy) * r, MAX_BACK_FACING)
      : this.tmpT.set(0, -r, MAX_BACK_FACING);
    this.tmpQ.setFromUnitVectors(n, t);
    b.inner.quaternion.premultiply(this.tmpQ);
  }

  private setCursor(on: boolean): void {
    if (on === this.cursorSet) return;
    this.cursorSet = on;
    document.body.style.cursor = on ? "pointer" : "";
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    this.off.forEach((f) => f());
    this.setCursor(false);
    this.sparkCanvas.remove();
    this.renderer.dispose();
    this.canvas.remove();
    this.envTex.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
    });
  }
}
