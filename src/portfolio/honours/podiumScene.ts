import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { G2_BLOCK_R, G2_PODIUM_R, g2RoundedBox } from "../../g2";

export interface PodiumEntry {
  category: string;
  title: string;
  metric?: string;
  context?: string;
  featured?: boolean;
}

interface PodiumSceneOptions {
  reduced: boolean;
  onFocus: (index: number | null) => void;
}

export interface PodiumScene {
  start(): void;
  setProgress(p: number): void;
  dispose(): void;
}

const ORANGE = 0xff4f00;
const SLATE = "#4a4f58";
const DEEP = "#c23d00";
const MUTED = "#8a8f98";
const READY_MS = 2050;
const READY_ON_P = 0.98;
const READY_OFF_P = 0.9;
const SHADOW_SPIN_STEP = 0.03;
const FREE_BOX = { x0: 0.262, x1: 0.99, y0: 0.15, y1: 0.93 };

export const plaqueFont = (px: number) => `600 ${px}px "Zalando Sans SemiExpanded", system-ui, sans-serif`;
const labelFont = (px: number) => `700 ${px}px Offbit, monospace`;

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

export function createPodiumScene(
  host: HTMLElement,
  entries: readonly PodiumEntry[],
  opts: PodiumSceneOptions,
): PodiumScene {
  const { reduced, onFocus } = opts;
  const canvas = document.createElement("canvas");
  canvas.className = "bp-podium-canvas";
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    "The trophy wall in 3D: headline wins on a podium, the other honours stacked in a tower. Use the left and right arrow keys to step through them.",
  );
  host.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = envTex;
  scene.environmentIntensity = 0.6;

  scene.add(new THREE.HemisphereLight(0xffffff, 0xe4e6ea, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(5, 14, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 });
  key.shadow.radius = 6;
  key.shadow.bias = -0.0004;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.35);
  fill.position.set(-8, 4, 4);
  scene.add(fill);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.ShadowMaterial({ color: 0x6b7280, opacity: 0.13 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const world = new THREE.Group();
  scene.add(world);

  const disposables: Array<{ dispose(): void }> = [envTex];
  const track = <T extends { dispose(): void }>(d: T) => (disposables.push(d), d);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  function canvasTex(c: HTMLCanvasElement) {
    const tex = track(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    return tex;
  }
  function podiumTex(t: PodiumEntry, w: number, h: number, onOrange: boolean) {
    const PX = 220;
    const c = document.createElement("canvas");
    c.width = Math.round(w * PX);
    c.height = Math.round(h * PX);
    const g = c.getContext("2d")!;
    const ink = onOrange ? "#ffffff" : SLATE;
    const pad = 0.16 * PX;
    g.fillStyle = onOrange ? "rgba(255,255,255,.82)" : DEEP;
    g.font = labelFont(0.2 * PX);
    g.fillText(t.category.toLowerCase(), pad, pad + 0.16 * PX);
    const metric = t.metric ?? "";
    g.fillStyle = onOrange ? "#ffffff" : "#ff4f00";
    const maxW = c.width - pad * 2;
    let fs = 0.78 * PX;
    g.font = `700 ${fs}px Offbit, monospace`;
    while (g.measureText(metric).width > maxW && fs > 20) {
      fs -= 4;
      g.font = `700 ${fs}px Offbit, monospace`;
    }
    const y0 = pad + 0.3 * PX + fs * 0.82;
    g.fillText(metric, pad, y0);
    g.fillStyle = ink;
    let ts = 0.25 * PX;
    g.font = plaqueFont(ts);
    const tw = g.measureText(t.title).width;
    if (tw > maxW) {
      ts = Math.max(0.23 * PX, Math.floor((ts * maxW) / tw));
      g.font = plaqueFont(ts);
    }
    const lines = wrapLines(g, t.title, maxW);
    lines.forEach((l, k) => g.fillText(l, pad, y0 + 0.38 * PX + k * 0.3 * PX));
    if (t.context) {
      g.fillStyle = onOrange ? "rgba(255,255,255,.85)" : MUTED;
      g.font = plaqueFont(0.15 * PX);
      g.fillText(t.context, pad, y0 + 0.38 * PX + lines.length * 0.3 * PX + 0.08 * PX);
    }
    return canvasTex(c);
  }
  function blockTex(t: PodiumEntry, w: number, h: number) {
    const PX = 300;
    const c = document.createElement("canvas");
    c.width = Math.round(w * PX);
    c.height = Math.round(h * PX);
    const g = c.getContext("2d")!;
    const pad = 0.16 * PX;
    const mid = c.height / 2;
    g.textBaseline = "middle";
    const COL = 1.08 * PX;
    const role = !t.metric && /^VP of /.test(t.title);
    const metric = t.metric ?? (role ? "VP" : "");
    const title = role ? t.title.replace(/^VP of /, "") : t.title;
    g.fillStyle = "#ff4f00";
    let fs = 0.42 * PX;
    g.font = `700 ${fs}px Offbit, monospace`;
    while (metric && g.measureText(metric).width > COL && fs > 12) {
      fs -= 2;
      g.font = `700 ${fs}px Offbit, monospace`;
    }
    g.fillText(metric, pad, mid + fs * 0.04);
    const x2 = pad + COL + 0.12 * PX;
    g.fillStyle = "rgba(13,14,16,0.08)";
    g.fillRect(x2 - 0.07 * PX, mid - 0.24 * PX, 0.012 * PX, 0.48 * PX);
    const ts = 0.18 * PX;
    g.font = plaqueFont(ts);
    const tl = wrapLines(g, title, c.width - x2 - pad).slice(0, 2);
    const top = mid - (0.19 * PX + tl.length * 0.21 * PX) / 2;
    g.fillStyle = MUTED;
    g.font = labelFont(0.17 * PX);
    g.fillText(t.category.toLowerCase(), x2, top + 0.07 * PX);
    g.fillStyle = SLATE;
    g.font = plaqueFont(ts);
    tl.forEach((l, k) => g.fillText(l, x2, top + 0.3 * PX + k * 0.21 * PX));
    return canvasTex(c);
  }

  const clay = (hex: number, r = 0.55) =>
    track(new THREE.MeshStandardMaterial({ color: hex, roughness: r, metalness: 0 }));
  const gloss = (hex: number) =>
    track(new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.3, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.18 }));
  const M_WHITE = clay(0xf7f8fa, 0.6);
  const M_ORANGE = clay(ORANGE, 0.5);
  const M_CUP_ORANGE = gloss(ORANGE);
  const M_CUP_WHITE = gloss(0xffffff);

  interface Item {
    i: number;
    group: THREE.Group;
    kind: "podium" | "block";
    cup?: THREE.Group;
    base?: THREE.Vector3;
    yaw?: number;
    start: number;
    pull: number;
  }
  const items: Item[] = [];
  const pickables: THREE.Object3D[] = [];

  const CUP_PROFILE: Array<[number, number]> = [
    [0, 0], [0.36, 0], [0.39, 0.025], [0.39, 0.075], [0.35, 0.105], [0.16, 0.125], [0.1, 0.16], [0.085, 0.3],
    [0.11, 0.35], [0.26, 0.43], [0.37, 0.56], [0.42, 0.74], [0.43, 0.9], [0.415, 0.925], [0.39, 0.92],
    [0.38, 0.78], [0.33, 0.62], [0.2, 0.52], [0, 0.5],
  ];
  function trophy(mat: THREE.Material, size: number) {
    const g = new THREE.Group();
    const lathe = track(new THREE.LatheGeometry(CUP_PROFILE.map(([x, y]) => new THREE.Vector2(x * size, y * size)), 56));
    const parts: THREE.Mesh[] = [new THREE.Mesh(lathe, mat)];
    const ear = track(new THREE.TorusGeometry(0.15 * size, 0.036 * size, 14, 36, Math.PI));
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(ear, mat);
      h.position.set(s * 0.4 * size, 0.7 * size, 0);
      h.rotation.z = -s * (Math.PI / 2);
      parts.push(h);
    }
    for (const m of parts) {
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }

  const featured = entries.map((e, i) => ({ e, i })).filter(({ e }) => e.featured).slice(0, 3);
  const rest = entries.map((e, i) => ({ e, i })).filter(({ i }) => !featured.some((f) => f.i === i));
  const PW = 3.6;
  const PD = 2.8;
  const podiumSpots = [
    { x: -3.72, h: 3.55 },
    { x: 0, h: 4.75 },
    { x: 3.72, h: 2.65 },
  ];
  const podiumOrder = [featured[1], featured[0], featured[2]];
  podiumOrder.forEach((f, k) => {
    if (!f) return;
    const { x, h } = podiumSpots[k]!;
    const onOrange = f === featured[0];
    const g = new THREE.Group();
    g.position.set(x, 0, 0);
    const body = new THREE.Mesh(track(g2RoundedBox(PW, h, PD, G2_PODIUM_R, { segs: 8 })), onOrange ? M_ORANGE : M_WHITE);
    body.position.y = h / 2;
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    const faceMat = track(
      new THREE.MeshBasicMaterial({ map: podiumTex(f.e, PW - 0.16, h - 0.16, onOrange), transparent: true, toneMapped: false }),
    );
    const face = new THREE.Mesh(track(new THREE.PlaneGeometry(PW - 0.16, h - 0.16)), faceMat);
    face.position.set(0, h / 2, PD / 2 + 0.002);
    g.add(face);
    const cupG = new THREE.Group();
    cupG.position.y = h;
    cupG.add(trophy(onOrange ? M_CUP_WHITE : M_CUP_ORANGE, onOrange ? 1.3 : 1.05));
    g.add(cupG);
    for (const m of [body, face]) {
      m.userData.i = f.i;
      pickables.push(m);
    }
    world.add(g);
    items.push({ i: f.i, group: g, kind: "podium", cup: cupG, start: 120 + k * 140, pull: 0 });
  });

  const BW = 4.15;
  const BH = 0.84;
  const BD = 1.8;
  const TX = 8.0;
  rest.forEach(({ e, i }, k) => {
    const g = new THREE.Group();
    const y = k * (BH + 0.05);
    const yaw = 0;
    g.position.set(TX, y, -0.15);
    g.rotation.y = yaw;
    const body = new THREE.Mesh(track(g2RoundedBox(BW, BH, BD, G2_BLOCK_R, { segs: 6 })), M_WHITE);
    body.position.y = BH / 2;
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    const faceMat = track(
      new THREE.MeshBasicMaterial({ map: blockTex(e, BW - 0.1, BH - 0.08), transparent: true, toneMapped: false }),
    );
    const face = new THREE.Mesh(track(new THREE.PlaneGeometry(BW - 0.1, BH - 0.08)), faceMat);
    face.position.set(0, BH / 2, BD / 2 + 0.002);
    g.add(face);
    for (const m of [body, face]) {
      m.userData.i = i;
      pickables.push(m);
    }
    world.add(g);
    items.push({ i, group: g, kind: "block", base: g.position.clone(), yaw, start: 560 + k * 105, pull: 0 });
  });

  const towerH = Math.max(1, rest.length) * (BH + 0.05) + 0.05;
  const CONTENT = new THREE.Box3(
    new THREE.Vector3(-5.6, 0, -1.5),
    new THREE.Vector3(TX + BW / 2 + 0.1, Math.max(towerH, 5.6), 1.6),
  );
  const target = new THREE.Vector3();
  const baseCam = new THREE.Vector3();
  let W = 1;
  let H = 1;
  let E = 0;
  function layout() {
    W = Math.max(1, host.clientWidth);
    H = Math.max(1, host.clientHeight);
    E = Math.max(0, canvas.clientHeight - H);
    renderer.setSize(W, H + E, false);
    camera.aspect = W / H;
    const b = FREE_BOX;
    const fw = b.x1 - b.x0;
    const fh = b.y1 - b.y0;
    CONTENT.getCenter(target);
    const dir = new THREE.Vector3(0.28, 0.32, 1).normalize();
    const pts: THREE.Vector3[] = [];
    for (const x of [CONTENT.min.x, CONTENT.max.x])
      for (const y of [CONTENT.min.y, CONTENT.max.y])
        for (const z of [CONTENT.min.z, CONTENT.max.z]) pts.push(new THREE.Vector3(x, y, z));
    let dist = 20;
    let ndc = { x0: -1, x1: 1, y0: -1, y1: 1 };
    camera.clearViewOffset();
    for (let k = 0; k < 4; k++) {
      camera.position.copy(target).addScaledVector(dir, dist);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const p = pts.map((v) => v.clone().project(camera));
      ndc = {
        x0: Math.min(...p.map((v) => v.x)),
        x1: Math.max(...p.map((v) => v.x)),
        y0: Math.min(...p.map((v) => v.y)),
        y1: Math.max(...p.map((v) => v.y)),
      };
      dist *= Math.max((ndc.x1 - ndc.x0) / 2 / fw, (ndc.y1 - ndc.y0) / 2 / fh) * 1.03;
    }
    const cxN = (ndc.x0 + ndc.x1) / 2;
    const cyN = (ndc.y0 + ndc.y1) / 2;
    const dx = ((b.x0 + b.x1) / 2 - 0.5) * W - (cxN * W) / 2;
    const dy = ((b.y0 + b.y1) / 2 - 0.5) * H + (cyN * H) / 2;
    camera.setViewOffset(W, H, -dx, -dy - E, W, H + E);
    camera.updateProjectionMatrix();
    baseCam.copy(camera.position);
    if (!running) renderer.render(scene, camera);
  }

  const ray = new THREE.Raycaster();
  const ptr = new THREE.Vector2();
  const parallax = new THREE.Vector2();
  let hoverI = -1;
  let sel = featured[0]?.i ?? 0;
  let ready = false;
  let ownsCursor = false;
  let lastFocus = -2;
  const focusI = () => (hoverI >= 0 ? hoverI : sel);
  const emitFocus = () => {
    if (!ready) return;
    const f = focusI();
    if (f !== lastFocus) {
      lastFocus = f;
      onFocus(f);
    }
  };
  function pick(cx: number, cy: number) {
    const r = canvas.getBoundingClientRect();
    ptr.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects(pickables, false)[0];
    return hit ? (hit.object.userData.i as number) : -1;
  }
  function setCursor(on: boolean) {
    if (on) {
      document.body.style.cursor = "pointer";
      ownsCursor = true;
    } else if (ownsCursor) {
      document.body.style.cursor = "";
      ownsCursor = false;
    }
  }
  const onMove = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    parallax.set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
    if (e.pointerType !== "mouse") return;
    const i = pick(e.clientX, e.clientY);
    if (i !== hoverI) {
      hoverI = i;
      setCursor(i >= 0);
      emitFocus();
    }
  };
  const onLeave = () => {
    hoverI = -1;
    parallax.set(0, 0);
    setCursor(false);
    emitFocus();
  };
  const onClick = (e: MouseEvent) => {
    const i = pick(e.clientX, e.clientY);
    if (i >= 0) {
      sel = i;
      hoverI = -1;
      emitFocus();
    }
  };
  const order = [...podiumOrder.filter(Boolean).map((f) => f!.i), ...rest.map((r) => r.i)].sort((a, b) => a - b);
  const onKey = (e: KeyboardEvent) => {
    if (!ready) return;
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const k = order.indexOf(sel);
    sel = order[(k + (e.key === "ArrowRight" ? 1 : order.length - 1)) % order.length]!;
    hoverI = -1;
    emitFocus();
  };
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("click", onClick);
  canvas.addEventListener("keydown", onKey);

  const backOut = (t: number) => {
    const c = 1.6;
    return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
  };
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  let last = 0;
  let raf = 0;
  let running = false;
  let visible = false;
  let started = false;
  let disposed = false;
  let prog: number | null = null;
  let shadowSpin = -1;
  const offset = new THREE.Vector3();

  function frame(now: number) {
    raf = 0;
    if (disposed) return;
    const t = reduced ? 1e6 : (prog ?? 0) * READY_MS;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const f = focusI();
    for (const it of items) {
      const u = started ? clamp01((t - it.start) / (it.kind === "podium" ? 620 : 420)) : 0;
      const active = ready && it.i === f;
      it.pull += ((active ? 1 : 0) - it.pull) * (1 - Math.exp(-dt * 10));
      if (it.kind === "podium") {
        it.group.scale.y = Math.max(0.001, backOut(u));
        it.group.position.y = it.pull * 0.12;
        const cu = started ? clamp01((t - it.start - 420) / 520) : 0;
        it.cup!.scale.setScalar(Math.max(0.001, backOut(cu)));
        if (!reduced) it.cup!.rotation.y += dt * (0.35 + it.pull * 2.2);
      } else {
        const fall = u * u;
        const drop = (1 - fall) * 7.5;
        const settle = u >= 1 ? Math.max(0, 1 - (t - it.start - 420) / 220) : 0;
        const b = it.base!;
        it.group.position.set(b.x, b.y + drop - Math.sin(settle * Math.PI) * 0.05 + it.pull * 0.04, b.z + it.pull * 1.05);
        it.group.rotation.y = it.yaw! * (1 - it.pull);
        it.group.visible = started && t >= it.start;
      }
    }
    const settledWall =
      prog === 1 && !items.some((it) => Math.abs((ready && it.i === f ? 1 : 0) - it.pull) > 1e-3);
    if (settledWall) {
      const spin = items.find((it) => it.cup)?.cup!.rotation.y ?? 0;
      if (renderer.shadowMap.autoUpdate || Math.abs(spin - shadowSpin) >= SHADOW_SPIN_STEP) {
        renderer.shadowMap.needsUpdate = true;
        shadowSpin = spin;
      }
      renderer.shadowMap.autoUpdate = false;
    } else {
      renderer.shadowMap.autoUpdate = true;
    }
    if (!reduced) {
      offset.set(parallax.x * 0.9, -parallax.y * 0.5, 0).add(baseCam);
      camera.position.lerp(offset, 1 - Math.exp(-dt * 3));
      camera.lookAt(target);
    }
    renderer.render(scene, camera);
    const keepGoing =
      started &&
      prog !== 0 &&
      visible &&
      !document.hidden &&
      (!reduced || items.some((it) => Math.abs((ready && it.i === f ? 1 : 0) - it.pull) > 1e-3));
    if (keepGoing) {
      running = true;
      raf = requestAnimationFrame(frame);
    } else running = false;
  }
  function wake() {
    if (running || disposed || !visible || document.hidden) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  const io = new IntersectionObserver((es) => {
    visible = es.some((e) => e.isIntersecting);
    wake();
  });
  io.observe(host);
  const ro = new ResizeObserver(() => layout());
  ro.observe(host);
  ro.observe(canvas);
  const onVis = () => wake();
  document.addEventListener("visibilitychange", onVis);
  const wakeOnInput = () => wake();
  canvas.addEventListener("pointermove", wakeOnInput);
  canvas.addEventListener("keydown", wakeOnInput);
  canvas.addEventListener("click", wakeOnInput);
  layout();

  return {
    start() {
      if (started || disposed) return;
      started = true;
      if (reduced) {
        ready = true;
        emitFocus();
      }
      wake();
    },
    setProgress(p) {
      if (disposed) return;
      prog = Math.max(0, Math.min(1, p));
      started = true;
      if (!ready && prog >= READY_ON_P) {
        ready = true;
        emitFocus();
      } else if (ready && prog < READY_OFF_P) {
        ready = false;
        hoverI = -1;
        setCursor(false);
        lastFocus = -2;
        onFocus(null);
      }
      canvas.classList.toggle("is-building", !ready);
      wake();
      if (!running && !raf) raf = requestAnimationFrame(frame);
    },
    dispose() {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("keydown", onKey);
      canvas.removeEventListener("pointermove", wakeOnInput);
      canvas.removeEventListener("keydown", wakeOnInput);
      canvas.removeEventListener("click", wakeOnInput);
      setCursor(false);
      for (const d of disposables) d.dispose();
      for (const it of items) it.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
