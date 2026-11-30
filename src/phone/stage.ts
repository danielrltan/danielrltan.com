import * as THREE from "three";
import { installObjects } from "./objects";

export interface Station {
  group: THREE.Group;
  object?: THREE.Object3D;
  update?: (dt: number, t: number, st: StageState) => boolean;
  measure?: (vw: number, vh: number) => void;
  drag?: (dx: number) => void;
  tap?: (ndc: { x: number; y: number }, win: HTMLElement) => boolean;
  prepare?: (win: HTMLElement) => void;
  warm?: THREE.Texture[];
}
export type StationKey = "room" | "mac" | "props" | "podium" | "keypad";
export type StationImpl = Omit<Station, "group">;
interface Shot {
  at: StationKey;
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  arrive?: THREE.Vector3;
  P: THREE.Vector3;
  L: THREE.Vector3;
}
interface CamState {
  P: THREE.Vector3;
  L: THREE.Vector3;
  fov: number;
}
type Seg = { y0: number; y1: number; shot: Shot } & ({ k: "dwell" } | { k: "arrive" | "move"; from: CamState; to: CamState });
interface Win {
  el: HTMLElement;
  host: HTMLElement;
  sticky: boolean;
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D | null;
  shot: Shot;
  top: number;
  h: number;
  cw: number;
  ch: number;
  a: Seg;
  d: Seg;
  near: boolean;
  need: boolean;
  full: boolean;
}
export interface StageState {
  y: number;
  arrive: Record<StationKey, number>;
  amb: number;
  wins: Array<{ el: HTMLElement; p: number }>;
}
type PhProbe = { drawn: StationKey[]; frames: number; cam: () => { x: number; y: number; z: number } };
export interface StageCtx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  root: HTMLElement;
  REDUCED: boolean;
  invalidate: () => void;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const AT: Record<StationKey, THREE.Vector3> = {
  room: V(0, -3.4, 0),
  mac: V(3.2, -3.5, 0),
  props: V(6.8, -3.3, 0),
  podium: V(10.5, -3.4, 0),
  keypad: V(14.4, -3.7, 0),
};
const SHOT_SPEC: Record<string, { at: StationKey; pos: THREE.Vector3; look: THREE.Vector3; fov: number; arrive?: THREE.Vector3 }> = {
  room: { at: "room", pos: V(0, 1.6, 10), look: V(0, -0.1, 0), fov: 30, arrive: V(-0.8, 1.6, 2.2) },
  mac0: { at: "mac", pos: V(-1.7, 1.7, 7.9), look: V(0, 0.7, 0), fov: 30, arrive: V(-1.6, 0.5, 2.4) },
  mac1: { at: "mac", pos: V(2.3, 1.3, 7.7), look: V(0, 0.7, 0), fov: 30 },
  mac2: { at: "mac", pos: V(-1.1, 0.75, 8.0), look: V(0, 0.75, 0), fov: 30 },
  mac3: { at: "mac", pos: V(0.6, 1.2, 7.3), look: V(0, 0.78, 0), fov: 30 },
  mac4: { at: "mac", pos: V(-2.0, 1.05, 7.6), look: V(0, 0.74, 0), fov: 30 },
  props: { at: "props", pos: V(0, 1.4, 6.9), look: V(0, -0.15, 0), fov: 30, arrive: V(1.2, 1.6, 2.2) },
  podium: { at: "podium", pos: V(2.0, 1.5, 7.0), look: V(0, 0.58, 0), fov: 30, arrive: V(1.0, 0.5, 3.0) },
  keypad: { at: "keypad", pos: V(2.5, 1.4, 8.6), look: V(0, -0.22, 0.3), fov: 32, arrive: V(0.9, 0.5, 3.6) },
};
const SHOTS: Record<string, Shot> = Object.fromEntries(
  Object.entries(SHOT_SPEC).map(([k, s]) => [k, { ...s, P: s.pos.clone().add(AT[s.at]), L: s.look.clone().add(AT[s.at]) }]),
);
const UP = V(0, 1, 0);
const DRIFT_A = THREE.MathUtils.degToRad(4);
const DRIFT_D = 0.025;
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const AMBIENT_MS = 4000;
const AMBIENT_FRAME = 1000 / 30;

export function installStage(root: HTMLElement): () => void {
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const main = root.querySelector<HTMLElement>(".ph-site")!;
  const offs: Array<() => void> = [];
  let alive = true;
  const on = <K extends keyof WindowEventMap>(k: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
    window.addEventListener(k, f, o);
    offs.push(() => window.removeEventListener(k, f, o));
  };

  const glc = document.createElement("canvas");
  glc.className = "ph-stage";
  const renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(DPR);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  let dirty = true;

  const stations = {} as Record<StationKey, Station>;
  for (const k of Object.keys(AT) as StationKey[]) {
    const g = new THREE.Group();
    g.position.copy(AT[k]);
    g.visible = false;
    scene.add(g);
    stations[k] = { group: g };
  }
  const mount = (key: StationKey, impl: StationImpl) => {
    const st = stations[key];
    Object.assign(st, impl);
    if (impl.object) st.group.add(impl.object);
    warm(key);
    dirty = true;
    kick();
  };

  const jobs: Array<() => Promise<unknown> | void> = [];
  let pumping = false;
  const idle = (f: () => void) =>
    typeof requestIdleCallback === "function" ? requestIdleCallback(f, { timeout: 1200 }) : setTimeout(f, 50);
  function pump() {
    if (pumping || !jobs.length || !alive) return;
    pumping = true;
    idle(() => {
      const job = jobs.shift()!;
      Promise.resolve()
        .then(() => (alive ? job() : undefined))
        .catch(() => {})
        .then(() => {
          pumping = false;
          pump();
        });
    });
  }
  function warm(key: StationKey) {
    const st = stations[key];
    const texs = new Set<THREE.Texture>(st.warm ?? []);
    st.group.traverse((o) => {
      const mats = (o as THREE.Mesh).material;
      for (const mt of Array.isArray(mats) ? mats : mats ? [mats] : []) {
        for (const v of Object.values(mt)) if ((v as THREE.Texture | null)?.isTexture) texs.add(v as THREE.Texture);
        const u = (mt as THREE.ShaderMaterial).uniforms;
        if (u) for (const { value } of Object.values(u)) if ((value as THREE.Texture | null)?.isTexture) texs.add(value as THREE.Texture);
      }
    });
    for (const t of texs) jobs.push(() => renderer.initTexture(t));
    jobs.push(() => renderer.compileAsync(st.group, camera, scene));
    pump();
  }

  let arrivals: Partial<Record<StationKey, Seg>> = {};
  let vw = document.documentElement.clientWidth;
  let svh = window.innerHeight;
  const docTop = (el: Element) => el.getBoundingClientRect().top + window.scrollY;
  const svhProbe = document.createElement("div");
  svhProbe.setAttribute("aria-hidden", "true");
  svhProbe.style.cssText = "position:absolute;left:0;top:0;width:0;height:100svh;visibility:hidden;pointer-events:none";
  root.appendChild(svhProbe);
  const readSvh = () => svhProbe.offsetHeight || window.innerHeight;

  function stateOf(shot: Shot, q: number): CamState {
    const o = shot.P.clone().sub(shot.L).applyAxisAngle(UP, q * DRIFT_A).multiplyScalar(1 - q * DRIFT_D);
    return { P: shot.L.clone().add(o), L: shot.L.clone(), fov: shot.fov };
  }

  const wins: Win[] = [...main.querySelectorAll<HTMLElement>(".ph-win[data-shot]")].map((el) => {
    const pin = el.querySelector<HTMLElement>(".ph-play-pin");
    const host = pin ?? el;
    const cv = document.createElement("canvas");
    cv.className = "ph-gl";
    cv.setAttribute("aria-hidden", "true");
    cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none";
    cv.width = cv.height = 0;
    host.prepend(cv);
    const shot = SHOTS[el.dataset.shot!];
    const seg: Seg = { k: "dwell", y0: 0, y1: 0, shot };
    return { el, host, sticky: !!pin, cv, g: cv.getContext("2d"), shot, top: 0, h: 0, cw: 0, ch: 0, a: seg, d: seg, near: false, need: true, full: false };
  });
  offs.push(() => wins.forEach((w) => w.cv.remove()));

  function measure() {
    let prev: Shot | null = null;
    arrivals = {};
    for (const w of wins) {
      w.top = docTop(w.el);
      w.h = w.el.offsetHeight;
      w.cw = w.host.clientWidth;
      w.ch = w.host.clientHeight;
      const { shot, top, h } = w;
      const settle = h > svh ? top : top + h / 2 - svh / 2;
      const enter = top - svh;
      const to = stateOf(shot, -1);
      if (prev?.at === shot.at) {
        w.a = { k: "move", y0: enter, y1: settle, shot, from: stateOf(prev, 1), to };
      } else {
        const from = { P: to.P.clone().add(shot.arrive ?? V(0, 0, 0)), L: to.L.clone(), fov: to.fov };
        w.a = { k: "arrive", y0: enter, y1: settle, shot, from, to };
        arrivals[shot.at] = w.a;
      }
      w.d = { k: "dwell", y0: settle, y1: top + h, shot };
      w.need = true;
      prev = shot;
    }
    sizeGL();
    for (const st of Object.values(stations)) st.measure?.(vw, svh);
    photos.measure();
    dirty = true;
    kick();
  }

  const _p = new THREE.Vector3();
  const _l = new THREE.Vector3();
  const _o = new THREE.Vector3();
  const state: StageState = { y: 0, arrive: { room: 0, mac: 0, props: 0, podium: 0, keypad: 0 }, amb: 0, wins: [] };
  const lastCam = new THREE.Vector3();
  const probe: PhProbe = { drawn: [], frames: 0, cam: () => ({ x: lastCam.x, y: lastCam.y, z: lastCam.z }) };
  (window as Window & { __phStage?: PhProbe }).__phStage = probe;

  const progOf = (s: Seg, y: number) => (s.y1 > s.y0 ? THREE.MathUtils.clamp((y - s.y0) / (s.y1 - s.y0), 0, 1) : 1);
  function camFor(w: Win, y: number) {
    const s = y < w.d.y0 ? w.a : w.d;
    const p = REDUCED && s.k !== "dwell" ? 1 : progOf(s, y);
    let fov: number;
    if (s.k === "dwell") {
      const q = REDUCED ? 0 : Math.sin(((p * 2 - 1) * Math.PI) / 2);
      _o.copy(s.shot.P).sub(s.shot.L).applyAxisAngle(UP, q * DRIFT_A).multiplyScalar(1 - q * DRIFT_D);
      _l.copy(s.shot.L);
      _p.copy(_l).add(_o);
      fov = s.shot.fov;
    } else {
      const k = ease(p);
      const a = s.from;
      const b = s.to;
      if (s.k === "move") {
        const c = AT[s.shot.at];
        const ra = Math.hypot(a.P.x - c.x, a.P.z - c.z);
        const rb = Math.hypot(b.P.x - c.x, b.P.z - c.z);
        const aa = Math.atan2(a.P.x - c.x, a.P.z - c.z);
        const ab = Math.atan2(b.P.x - c.x, b.P.z - c.z);
        const r = THREE.MathUtils.lerp(ra, rb, k);
        const ang = THREE.MathUtils.lerp(aa, ab, k);
        _p.set(c.x + Math.sin(ang) * r, THREE.MathUtils.lerp(a.P.y, b.P.y, k), c.z + Math.cos(ang) * r);
      } else {
        _p.lerpVectors(a.P, b.P, k);
      }
      _l.lerpVectors(a.L, b.L, k);
      fov = THREE.MathUtils.lerp(a.fov, b.fov, k);
    }
    const cw = Math.max(1, w.cw);
    const ch = Math.max(1, w.ch);
    camera.aspect = cw / svh;
    camera.setViewOffset(cw, svh, 0, (svh - ch) / 2, cw, ch);
    camera.position.copy(_p);
    camera.fov = fov;
    camera.lookAt(_l);
    camera.updateProjectionMatrix();
  }
  const hostTop = (w: Win, y: number) =>
    (w.sticky ? THREE.MathUtils.clamp(y, w.top, w.top + w.h - w.ch) : w.top) - y;

  let glW = 0;
  let glH = 0;
  function sizeGL() {
    let w = 1;
    let h = 1;
    for (const v of wins) {
      w = Math.max(w, v.cw);
      h = Math.max(h, v.ch);
    }
    if (w + 1 !== glW || h + 1 !== glH) {
      glW = w + 1;
      glH = h + 1;
      renderer.setSize(glW, glH, false);
    }
  }
  function resize() {
    const w = document.documentElement.clientWidth;
    if (w === vw) return;
    vw = w;
    svh = readSvh();
    measure();
  }
  on("resize", resize);
  const ro = new ResizeObserver(() => measure());
  ro.observe(main);
  offs.push(() => ro.disconnect());

  let running = !document.hidden;
  let raf = 0;
  let last = performance.now();
  let lastY = NaN;
  let lastDraw = 0;
  let lastInput = performance.now();
  let ambT = 0;
  let landed = "";
  const moving = new Set<StationKey>();
  const updated = new Set<StationKey>();
  function frame(now: number) {
    raf = 0;
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const y = window.scrollY;
    const scrolled = y !== lastY;
    lastY = y;
    const ambOn = !REDUCED && now - lastInput < AMBIENT_MS;
    if (ambOn) ambT += dt;
    const vhNow = window.innerHeight;
    const M = svh * 0.25;
    const near: Win[] = [];
    const seen = new Set<Win>();
    let landedNow = "";
    for (const w of wins) {
      const t = hostTop(w, y);
      if (t >= vhNow + M || t + w.ch <= -M) {
        w.near = false;
        continue;
      }
      if (!w.near) w.need = true;
      w.near = true;
      near.push(w);
      if (t < vhNow && t + w.ch > 0) {
        seen.add(w);
        if (!landedNow && y >= w.d.y0) landedNow = w.shot.at;
      }
    }
    if (landedNow !== landed) {
      landed = landedNow;
      main.dataset.landed = landedNow;
    }
    state.y = y;
    state.amb = ambOn ? dt : 0;
    state.wins = near.map((w) => ({ el: w.el, p: REDUCED ? 1 : progOf(w.a, y) }));
    for (const k of Object.keys(state.arrive) as StationKey[]) {
      const a = arrivals[k];
      state.arrive[k] = REDUCED || !a ? 1 : progOf(a, y);
    }
    moving.clear();
    updated.clear();
    for (const w of near) {
      const k = w.shot.at;
      const st = stations[k];
      if (updated.has(k) || !st.update || !st.object) continue;
      updated.add(k);
      camFor(w, y);
      if (st.update(dt, ambT, state)) moving.add(k);
    }
    const all = dirty;
    const amb = ambOn && now - lastDraw >= AMBIENT_FRAME - 1;
    const scr = scrolled && !REDUCED;
    dirty = false;
    let drew = false;
    for (const w of near) {
      if (!(all || w.need || (seen.has(w) && (scr || amb || moving.has(w.shot.at))))) continue;
      w.need = false;
      drew = drawWin(w, y) || drew;
    }
    if (drew) {
      lastDraw = now;
      probe.frames++;
    }
    const shown = new Set<StationKey>();
    for (const w of seen) if (w.full) shown.add(w.shot.at);
    probe.drawn = [...shown];
    if ((moving.size && seen.size) || (ambOn && seen.size)) raf = requestAnimationFrame(frame);
  }
  function drawWin(w: Win, y: number) {
    const st = stations[w.shot.at];
    const g = w.g;
    if (!g || !st.object || !w.cw || !w.ch) {
      if (g && w.full) g.clearRect(0, 0, w.cv.width, w.cv.height);
      w.full = false;
      return false;
    }
    const pw = Math.round(w.cw * DPR);
    const ph = Math.round(w.ch * DPR);
    if (w.cv.width !== pw || w.cv.height !== ph) {
      w.cv.width = pw;
      w.cv.height = ph;
    }
    camFor(w, y);
    st.prepare?.(w.el);
    for (const s of Object.values(stations)) s.group.visible = s === st;
    renderer.setViewport(0, 0, w.cw, w.ch);
    renderer.setScissor(0, 0, w.cw, w.ch);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
    st.group.visible = false;
    g.clearRect(0, 0, pw, ph);
    g.drawImage(glc, 0, glc.height - ph, pw, ph, 0, 0, pw, ph);
    w.full = true;
    lastCam.copy(camera.position);
    return true;
  }
  function kick() {
    if (!raf && running && alive) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  const input = () => {
    lastInput = performance.now();
    kick();
  };
  const onVis = () => {
    running = !document.hidden;
    dirty = true;
    kick();
  };
  document.addEventListener("visibilitychange", onVis);
  offs.push(() => document.removeEventListener("visibilitychange", onVis));
  const onRestored = () => {
    wins.forEach((w) => (w.need = true));
    (Object.keys(stations) as StationKey[]).forEach((k) => stations[k].object && warm(k));
    dirty = true;
    kick();
  };
  glc.addEventListener("webglcontextrestored", onRestored);
  offs.push(() => glc.removeEventListener("webglcontextrestored", onRestored));

  for (const w of wins) {
    const el = w.el;
    const station = () => stations[w.shot.at];
    let d: { x: number; y: number; lx: number; drag: boolean; id: number } | null = null;
    let dragged = false;
    const down = (e: PointerEvent) => {
      d = { x: e.clientX, y: e.clientY, lx: e.clientX, drag: false, id: e.pointerId };
      dragged = false;
      input();
    };
    const move = (e: PointerEvent) => {
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.drag && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) d.drag = dragged = true;
      if (d.drag) {
        station().drag?.((e.clientX - d.lx) / vw);
        dirty = true;
        input();
      }
      d.lx = e.clientX;
    };
    const end = () => (d = null);
    const click = (e: MouseEvent) => {
      if (dragged || (e.target as Element).closest("a, button")) return;
      const st = station();
      if (!st.tap || !st.object) return;
      const r = w.cv.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const ndc = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
      camFor(w, window.scrollY);
      st.tap(ndc, el);
      dirty = true;
      input();
    };
    const opt = { passive: true };
    el.addEventListener("pointerdown", down, opt);
    el.addEventListener("pointermove", move, opt);
    el.addEventListener("pointerup", end, opt);
    el.addEventListener("pointercancel", end, opt);
    el.addEventListener("click", click);
    offs.push(() => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      el.removeEventListener("click", click);
    });
  }

  const photos = (() => {
    const box = main.querySelector<HTMLElement>(".ph-photos")!;
    let cols: HTMLElement[] = [];
    let lift = [0, 0, 0];
    let boxTop = 0;
    let boxH = 1;
    const measureP = () => {
      if (!cols.length) return;
      const hs = cols.map((c) => c.scrollHeight);
      const lo = Math.min(...hs);
      lift = hs.map((h) => h - lo);
      if (!REDUCED) box.style.height = Math.round(lo + 6 + 40) + "px";
      boxTop = docTop(box);
      boxH = Math.max(1, box.offsetHeight);
      drift();
    };
    const drift = () => {
      if (REDUCED || !cols.length) return;
      const top = boxTop - window.scrollY;
      if (top + boxH < -svh || top > svh * 2) return;
      const k = THREE.MathUtils.clamp((svh - top) / boxH, 0, 1);
      cols.forEach((c, i) => (c.style.transform = `translate3d(0, ${(-k * lift[i]).toFixed(1)}px, 0)`));
    };
    void fetch("/photos/manifest.json")
      .then((r) => r.json() as Promise<Array<{ src: string; w: number; h: number }>>)
      .then((list) => {
        if (!alive) return;
        box.replaceChildren();
        cols = [0, 1, 2].map(() => {
          const c = document.createElement("div");
          c.className = "ph-pcol";
          box.appendChild(c);
          return c;
        });
        const colH = [0, 0, 0];
        for (const p of list) {
          const k = colH.indexOf(Math.min(...colH));
          const img = new Image(p.w, p.h);
          img.loading = "lazy";
          img.decoding = "async";
          img.alt = "";
          img.src = p.src;
          cols[k].appendChild(img);
          colH[k] += p.h / p.w;
        }
        measure();
      })
      .catch(() => {});
    on("scroll", drift, { passive: true });
    return { measure: measureP };
  })();

  if (!REDUCED && "IntersectionObserver" in window) {
    root.classList.add("ph-rv");
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.add("ph-in");
          io.unobserve(e.target);
        }),
      { rootMargin: "0px 0px -8% 0px" },
    );
    main.querySelectorAll<HTMLElement>(".ph-head, .ph-sheet").forEach((el) => {
      [...el.children].forEach((c, i) => (c as HTMLElement).style.setProperty("--i", String(Math.min(i, 6))));
      io.observe(el);
    });
    offs.push(() => io.disconnect());
  }

  svh = readSvh();
  measure();
  void document.fonts?.ready.then(() => alive && measure());
  on("load", measure);
  on("scroll", input, { passive: true });
  kick();
  const disposeObjects = installObjects(
    {
      renderer,
      scene,
      camera,
      root,
      REDUCED,
      invalidate: () => {
        dirty = true;
        kick();
      },
    },
    mount,
  );

  return () => {
    alive = false;
    running = false;
    if (raf) cancelAnimationFrame(raf);
    offs.forEach((f) => f());
    disposeObjects();
    delete (window as Window & { __phStage?: PhProbe }).__phStage;
    root.classList.remove("ph-rv");
    svhProbe.remove();
    jobs.length = 0;
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      mats.forEach((mt) => {
        Object.values(mt).forEach((v) => (v as THREE.Texture | null)?.isTexture && (v as THREE.Texture).dispose());
        mt.dispose();
      });
    });
    renderer.dispose();
    renderer.forceContextLoss();
  };
}
