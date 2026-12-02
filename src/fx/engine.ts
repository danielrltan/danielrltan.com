import { getLenis, onScrollJump } from "../scroll";
import { reducedMotion } from "../motion";
import { EMPTY_GRAPH, LEVEL, buildGraph, type Graph } from "./graph";
import { NEUTRAL, aberrationMap, fisheyeMap, noiseTile, snapTileMap } from "./maps";
import { storeLevel } from "./gate";

const SVG_NS = "http://www.w3.org/2000/svg";
const FILTER_ID = "ccfx-filter";
const FILTER_URL = `url(#${FILTER_ID})`;
const SG = "SourceGraphic";

const TILE = 30;
const TEXELS = 4;
const WAKE = {
  amount: 0.5,
  radius: 0.14,
  relax: 0.92,
  drag: 0.5,
  ripple: 0.2,
  life: 1.2,
  speed: 0.6,
  rings: 2,
  capPx: 8,
  maxD: 0.05,
  quantPx: 2,
} as const;
const LENS = { amount: 0.2, distortion: 0.25, swell: 0.15, phone: 0.6, mix: 0 } as const;
const K_MAX = LENS.amount * (LENS.distortion + LENS.swell);
const lensGain = (k: number) => k / (1 + k);
const ABER = { amount: 0.35, maxPx: 14, deskH: 900, phoneH: 844 } as const;
const BLOOM = {
  sigma: 0.02,
  wide: 0.07,
  suppress: 1.3,
  color: [1, 0.45, 0.15] as const,
  strength: 0.32,
  rise: 0.25,
  fallFrom: 0.4,
  fallTo: 0.75,
  boost: 0.45,
  boostAt: 2.5,
} as const;
const GRAIN = { tile: 128, chroma: 0.1, fps: 12, base: 0.042, speed: 0.3, frames: 16 } as const;
const INTRO_S = 0.7;
const INPUT_TAIL_MS = 300;
const DOG = { window: 48, slowMs: 34, ratio: 0.6, severeMs: 50, fatalMs: 100, run: 4, skipMs: 1000, settle: 3 } as const;

export interface FxOptions {
  overlay: HTMLElement;
  grain: HTMLElement;
  defs: HTMLElement;
  phone: boolean;
  level: number;
  forced: boolean;
}

interface NumSlot {
  el: Element | null;
  name: string;
  inv: number;
  last: number;
}

interface StrSlot {
  el: Element | null;
  name: string;
  last: string;
}

const strCache = new Map<number, string>();
function str(v: number): string {
  let s = strCache.get(v);
  if (s === undefined) {
    s = String(v);
    if (strCache.size < 8192) strCache.set(v, s);
  }
  return s;
}

const numSlot = (el: Element | null, name: string, inv: number): NumSlot => ({ el, name, inv, last: NaN });
const strSlot = (el: Element | null, name: string): StrSlot => ({ el, name, last: "" });

function setNum(s: NumSlot, v: number): void {
  if (!s.el) return;
  const q = Math.round(v * s.inv) / s.inv;
  if (q === s.last) return;
  s.last = q;
  s.el.setAttribute(s.name, str(q));
}

function setStr(s: StrSlot, v: string): void {
  if (!s.el || s.last === v) return;
  s.last = v;
  s.el.setAttribute(s.name, v);
}

const smoothstep01 = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const tableCache = new Map<number, string>();
function bloomTable(gain: number): string {
  const key = Math.round(gain * 100);
  let s = tableCache.get(key);
  if (s !== undefined) return s;
  const g = key / 100;
  const vals: string[] = [];
  for (let i = 0; i <= 32; i++) {
    const x = i / 32;
    const rise = 1 - (1 - Math.min(1, x / BLOOM.rise)) ** 2;
    const fall = 1 - smoothstep01((x - BLOOM.fallFrom) / (BLOOM.fallTo - BLOOM.fallFrom));
    vals.push(Math.min(1, g * rise * fall).toFixed(4));
  }
  s = vals.join(" ");
  tableCache.set(key, s);
  return s;
}

export function startChromeCanvas(o: FxOptions): () => void {
  const { overlay, grain, defs, phone, forced } = o;
  const html = document.documentElement;
  let level = Math.min(LEVEL.grain, Math.max(LEVEL.full, o.level));
  const lensScale = phone ? LENS.phone : 1;
  const kMax = K_MAX * lensScale;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const filter = document.createElementNS(SVG_NS, "filter");
  filter.setAttribute("id", FILTER_ID);
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  filter.setAttribute("width", "1");
  filter.setAttribute("height", "1");
  filter.setAttribute("primitiveUnits", "userSpaceOnUse");
  filter.setAttribute("color-interpolation-filters", "sRGB");
  svg.appendChild(filter);
  defs.appendChild(svg);

  let W = 1;
  let H = 1;
  let dpr = 1;
  let T = TILE;
  let cols = 1;
  let rows = 1;
  let S = 96;
  let fishURL = "";
  let aberURL = "";
  let snapURL = "";
  let neutralURL = "";
  let graph: Graph = EMPTY_GRAPH;

  let data = new Float32Array(2);
  let offs = new Int16Array(2);
  let mapCanvas: HTMLCanvasElement | null = null;
  let mapCtx: CanvasRenderingContext2D | null = null;
  let mapImg: ImageData | null = null;
  let live = false;
  let mapLive = false;

  let aberR = numSlot(null, "scale", 4);
  let aberB = numSlot(null, "scale", 4);
  let litIn2 = strSlot(null, "in2");
  let geoIn = strSlot(null, "in");
  let geoIn2 = strSlot(null, "in2");
  let geoScale = numSlot(null, "scale", 20);
  let sumK3 = numSlot(null, "k3", 1000);
  let sumK4 = numSlot(null, "k4", 1e6);
  let bloomA = strSlot(null, "tableValues");
  let wakeHref = strSlot(null, "href");
  let outIn = strSlot(null, "in");
  let filterOn: boolean | null = null;
  let grainOp = NaN;

  const measure = () => {
    W = Math.max(1, overlay.clientWidth || window.innerWidth || 1);
    H = Math.max(1, overlay.clientHeight || window.innerHeight || 1);
    dpr = window.devicePixelRatio || 1;
    T = Math.round(TILE * dpr) / dpr;
    cols = Math.ceil(W / T);
    rows = Math.ceil(H / T);
    S = Math.min(96, Math.floor(250 / dpr));
  };

  const makeMaps = () => {
    if (level >= LEVEL.grain) return;
    fishURL = level < LEVEL.noLens ? fisheyeMap(W, H, kMax, S) : "";
    aberURL = aberrationMap(W, H);
    snapURL = snapTileMap(T, dpr);
  };

  const regrid = () => {
    data = new Float32Array(cols * rows * 2);
    offs = new Int16Array(cols * rows * 2);
    live = false;
    mapLive = false;
    if (level >= LEVEL.grain) return;
    mapCanvas = document.createElement("canvas");
    mapCanvas.width = cols * TEXELS;
    mapCanvas.height = rows * TEXELS;
    mapCtx = mapCanvas.getContext("2d");
    if (!mapCtx) return;
    mapImg = mapCtx.createImageData(mapCanvas.width, mapCanvas.height);
    const px = mapImg.data;
    for (let i = 0; i < px.length; i += 4) {
      px[i] = 128;
      px[i + 1] = 128;
      px[i + 2] = 0;
      px[i + 3] = 255;
    }
    mapCtx.putImageData(mapImg, 0, 0);
    neutralURL = mapCanvas.toDataURL("image/png");
  };

  const rebuild = () => {
    graph = buildGraph(filter, {
      level,
      W,
      H,
      T,
      cols,
      rows,
      S,
      fishURL,
      aberURL,
      snapURL,
      wakeURL: neutralURL,
      bloomSigma: Math.round(BLOOM.sigma * H * 10) / 10,
      bloomWide: Math.round(BLOOM.wide * H * 10) / 10,
      bloomSuppress: BLOOM.suppress,
      bloomColor: BLOOM.color,
      bloomTable: bloomTable(0),
    });
    aberR = numSlot(graph.aberR, "scale", 4);
    aberB = numSlot(graph.aberB, "scale", 4);
    litIn2 = strSlot(graph.lit, "in2");
    geoIn = strSlot(level === LEVEL.full ? null : graph.geo, "in");
    geoIn2 = strSlot(level < LEVEL.noLens ? graph.geo : null, "in2");
    geoScale = numSlot(level < LEVEL.noLens ? graph.geo : null, "scale", 20);
    sumK3 = numSlot(graph.sum, "k3", 1000);
    sumK4 = numSlot(graph.sum, "k4", 1e6);
    bloomA = strSlot(graph.bloomAlpha, "tableValues");
    wakeHref = strSlot(graph.wake, "href");
    wakeHref.last = neutralURL;
    outIn = strSlot(graph.out, "in");
    offs.fill(0x7fff);
    filterOn = null;
    overlay.dataset.fxLevel = String(level);
  };

  const setFilter = (on: boolean) => {
    if (on === filterOn) return;
    filterOn = on;
    overlay.style.backdropFilter = on ? FILTER_URL : "none";
  };

  measure();
  makeMaps();
  regrid();
  rebuild();
  setFilter(false);

  const grainFrames: string[] = [];
  for (let i = 0; i < GRAIN.frames; i++) {
    grainFrames.push(`${Math.floor(Math.random() * GRAIN.tile)}px ${Math.floor(Math.random() * GRAIN.tile)}px`);
  }
  grain.style.backgroundImage = `url("${noiseTile(GRAIN.tile, GRAIN.chroma)}")`;
  grain.style.backgroundSize = `${GRAIN.tile}px ${GRAIN.tile}px`;
  let grainIndex = 0;
  let grainNext = 0;

  const ptr = { x: -1, y: -1, px: NaN, py: NaN, vx: 0, vy: 0, inside: false, seen: false };
  const rings = new Float32Array(WAKE.rings * 3);
  let ringCount = 0;
  const clicks = new Float32Array(WAKE.rings * 2);
  let clickCount = 0;

  let vel = 0;
  let yPrev = NaN;
  let intro = reducedMotion.value ? 1 : 0;
  let running = false;
  let raf = 0;
  let last = 0;
  let fresh = true;

  const samples = new Uint8Array(DOG.window);
  let sampleCount = 0;
  let sampleHead = 0;
  let slowCount = 0;
  let severeRun = 0;
  let fatalRun = 0;
  let settle = 0;

  const demote = (to: number) => {
    const next = Math.min(LEVEL.grain, Math.max(level + 1, to));
    if (next <= level) return;
    level = next;
    storeLevel(level);
    samples.fill(0);
    sampleCount = 0;
    sampleHead = 0;
    slowCount = 0;
    severeRun = 0;
    fatalRun = 0;
    settle = DOG.settle;
    if (level >= LEVEL.grain) {
      ringCount = 0;
      clickCount = 0;
    }
    makeMaps();
    regrid();
    rebuild();
  };

  const watch = (gap: number) => {
    if (forced || level >= LEVEL.grain) return;
    if (gap > DOG.skipMs) {
      severeRun = 0;
      fatalRun = 0;
      return;
    }
    if (settle > 0) {
      settle--;
      return;
    }
    severeRun = gap > DOG.severeMs ? severeRun + 1 : 0;
    fatalRun = gap > DOG.fatalMs ? fatalRun + 1 : 0;
    const slow = gap > DOG.slowMs ? 1 : 0;
    if (sampleCount === DOG.window) slowCount -= samples[sampleHead];
    else sampleCount++;
    samples[sampleHead] = slow;
    slowCount += slow;
    sampleHead = (sampleHead + 1) % DOG.window;
    if (fatalRun >= DOG.run) demote(LEVEL.grain);
    else if (severeRun >= DOG.run || (sampleCount === DOG.window && slowCount >= DOG.window * DOG.ratio)) demote(level + 1);
  };

  const simulate = (dt: number, rm: boolean): boolean => {
    for (let c = 0; c < clickCount; c++) {
      if (rm) break;
      let slot = ringCount;
      if (slot >= WAKE.rings) {
        slot = 0;
        for (let i = 1; i < WAKE.rings; i++) if (rings[i * 3 + 2] > rings[slot * 3 + 2]) slot = i;
      } else ringCount++;
      rings[slot * 3] = clicks[c * 2] / H;
      rings[slot * 3 + 1] = clicks[c * 2 + 1] / H;
      rings[slot * 3 + 2] = 0;
    }
    clickCount = 0;
    let n = 0;
    for (let i = 0; i < ringCount; i++) {
      const age = rings[i * 3 + 2] + dt;
      if (age < WAKE.life) {
        rings[n * 3] = rings[i * 3];
        rings[n * 3 + 1] = rings[i * 3 + 1];
        rings[n * 3 + 2] = age;
        n++;
      }
    }
    ringCount = n;
    const side = Math.min(W / H, 1);
    const R = WAKE.radius * side;
    const mx = ptr.x / H;
    const my = ptr.y / H;
    const vx = (ptr.vx / H) * 0.7;
    const vy = (ptr.vy / H) * 0.7;
    const sd = ptr.seen ? Math.max(-4, Math.min(4, vel)) * WAKE.drag * (rm ? 0.11 : 0.22) : 0;
    const moving = ptr.inside && (Math.abs(vx) + Math.abs(vy) > 1e-4 || Math.abs(sd) > 1e-4);
    if (!live && !moving && n === 0) return false;
    const decay = Math.pow(WAKE.relax, dt * 60);
    const maxD = WAKE.maxD * side;
    const cap = WAKE.capPx / H / WAKE.amount;
    const cell = T / H;
    const ringStep = WAKE.speed * side;
    let peak = 0;
    for (let j = 0; j < rows; j++) {
      const cy = (j + 0.5) * cell;
      const py = cy - my;
      for (let i = 0; i < cols; i++) {
        const idx = (j * cols + i) * 2;
        let ax = data[idx] * decay;
        let ay = data[idx + 1] * decay;
        const cx = (i + 0.5) * cell;
        if (moving) {
          const px = cx - mx;
          const d = Math.sqrt(px * px + py * py);
          if (d < R) {
            const f = (1 - d / R) * (1 - d / R) * dt;
            ax += vx * f;
            ay += (vy + sd) * f;
          }
        }
        for (let r = 0; r < n; r++) {
          const rx = cx - rings[r * 3];
          const ry = cy - rings[r * 3 + 1];
          const age = rings[r * 3 + 2];
          const rd = Math.sqrt(rx * rx + ry * ry);
          if (rd > 1e-4 && Math.abs(rd - age * ringStep) < cell) {
            const w = (WAKE.ripple * side * (1 - age / WAKE.life) * dt) / rd;
            ax += rx * w;
            ay += ry * w;
            const m = Math.sqrt(ax * ax + ay * ay);
            if (m > cap) {
              ax *= cap / m;
              ay *= cap / m;
            }
          }
        }
        const mag = Math.sqrt(ax * ax + ay * ay);
        if (mag > maxD) {
          ax *= maxD / mag;
          ay *= maxD / mag;
        }
        if (mag < 2e-5) {
          ax = 0;
          ay = 0;
        }
        data[idx] = ax;
        data[idx + 1] = ay;
        if (mag > peak) peak = mag;
      }
    }
    live = peak >= 2e-5;
    return live || moving || n > 0;
  };

  const encodeWake = () => {
    if (!mapCanvas || !mapCtx || !mapImg) return;
    const px = mapImg.data;
    const amt = (WAKE.amount * H) / WAKE.quantPx;
    const stride = cols * TEXELS;
    let changed = false;
    let any = false;
    for (let j = 0; j < rows; j++) {
      const lo = Math.min(H, (j + 1) * T) - H;
      const hi = j * T;
      for (let i = 0; i < cols; i++) {
        const idx = (j * cols + i) * 2;
        let ox = Math.round(data[idx] * amt) * WAKE.quantPx;
        let oy = Math.round(data[idx + 1] * amt) * WAKE.quantPx;
        ox = Math.min(i * T, Math.max(Math.min(W, (i + 1) * T) - W, ox));
        oy = Math.min(hi, Math.max(lo, oy));
        if (ox !== 0 || oy !== 0) any = true;
        if (ox === offs[idx] && oy === offs[idx + 1]) continue;
        changed = true;
        offs[idx] = ox;
        offs[idx + 1] = oy;
        const r = Math.round(128 - (ox / S) * 255);
        const g = Math.round(128 - (oy / S) * 255);
        for (let b = 0; b < TEXELS; b++) {
          let a = ((j * TEXELS + b) * stride + i * TEXELS) * 4;
          for (let c = 0; c < TEXELS; c++, a += 4) {
            px[a] = r;
            px[a + 1] = g;
          }
        }
      }
    }
    mapLive = any;
    if (!changed) return;
    if (any) {
      mapCtx.putImageData(mapImg, 0, 0);
      setStr(wakeHref, mapCanvas.toDataURL("image/png"));
    } else setStr(wakeHref, neutralURL);
  };

  const applyChain = (speed: number, ease: number, rm: boolean) => {
    if (level >= LEVEL.grain) {
      setFilter(false);
      return;
    }
    let s = 0;
    if (!rm && speed > 0) {
      const n = Math.min(speed, 4) / 4;
      const shaped = n * (1.5 - 0.5 * n);
      const P = ABER.maxPx * ABER.amount * shaped * (H / (phone ? ABER.phoneH : ABER.deskH));
      s = 2 * P * Math.sign(vel) * ease;
    }
    const aberOn = Math.abs(s) >= 0.5;
    setNum(aberR, aberOn ? s : 0);
    setNum(aberB, aberOn ? -s : 0);
    const base = aberOn ? "ab" : SG;
    if (level === LEVEL.full) {
      setStr(litIn2, base);
      const boost = 1 + BLOOM.boost * Math.min(1, speed / BLOOM.boostAt);
      setStr(bloomA, bloomTable(BLOOM.strength * boost * ease));
    } else setStr(geoIn, base);
    if (level < LEVEL.noLens) {
      const swell = rm ? 0 : smoothstep01(speed / 3);
      const k = lensScale * LENS.amount * (LENS.distortion + LENS.swell * swell);
      const q = Math.round((lensGain(k) / lensGain(kMax)) * ease * LENS.mix * 1000) / 1000;
      if (mapLive) {
        setStr(geoIn2, "map");
        setNum(geoScale, S);
        setNum(sumK3, q);
        setNum(sumK4, -q * NEUTRAL);
      } else {
        setStr(geoIn2, "fmap");
        setNum(geoScale, S * q);
      }
      setFilter(true);
    } else {
      setStr(outIn, mapLive ? "geo" : "ab");
      setFilter(mapLive || aberOn);
    }
  };

  const applyGrain = (now: number, speed: number, ease: number, rm: boolean) => {
    const op = Math.round(GRAIN.base * (1 + GRAIN.speed * speed) * ease * 1000) / 1000;
    if (op !== grainOp) {
      grainOp = op;
      grain.style.opacity = str(op);
    }
    if (rm || now < grainNext) return;
    grainNext = now + 1000 / GRAIN.fps;
    grainIndex = (grainIndex + 1) % GRAIN.frames;
    grain.style.backgroundPosition = grainFrames[grainIndex];
  };

  let resizeTimer = 0;
  let resizePending = false;
  let inputAt = -1e9;

  const frame = (now: number) => {
    raf = 0;
    const gap = now - last;
    last = now;
    const wasFresh = fresh;
    const dt = fresh ? 1 / 60 : Math.min(0.05, Math.max(0.001, gap / 1000));
    if (!fresh) watch(gap);
    if (resizePending) {
      resizePending = false;
      const prevDpr = dpr;
      measure();
      if (dpr !== prevDpr) makeMaps();
      regrid();
      rebuild();
    }
    const rm = reducedMotion.value;
    intro = rm ? 1 : Math.min(1, intro + (fresh ? 1 / 60 : Math.min(0.25, gap / 1000)) / INTRO_S);
    const ease = 1 - (1 - intro) * (1 - intro) * (1 - intro);

    const lenis = getLenis();
    const y = lenis ? lenis.animatedScroll : window.scrollY;
    if (fresh || Number.isNaN(yPrev)) yPrev = y;
    const dy = y - yPrev;
    yPrev = y;
    if (Math.abs(dy) > H * 1.5) vel = 0;
    else {
      vel += (dy / H / dt - vel) * (1 - Math.exp(-8 * dt));
      if (dy === 0 && Math.abs(vel) < 0.02) vel = 0;
    }
    const speed = Math.min(4, Math.abs(vel));

    const km = 1 - Math.exp(-14 * dt);
    const mvx = Number.isNaN(ptr.px) || fresh ? 0 : (ptr.x - ptr.px) / dt;
    const mvy = Number.isNaN(ptr.py) || fresh ? 0 : (ptr.y - ptr.py) / dt;
    if (ptr.inside) {
      ptr.px = ptr.x;
      ptr.py = ptr.y;
    }
    ptr.vx += (mvx - ptr.vx) * km;
    ptr.vy += (mvy - ptr.vy) * km;
    if (mvx === 0 && mvy === 0 && Math.abs(ptr.vx) + Math.abs(ptr.vy) < 5) {
      ptr.vx = 0;
      ptr.vy = 0;
    }
    fresh = false;

    let wakeBusy = false;
    if (level < LEVEL.grain) {
      wakeBusy = simulate(dt, rm);
      if (wakeBusy || mapLive) encodeWake();
    }
    applyChain(speed, ease, rm);
    applyGrain(now, speed, ease, rm);

    const busy =
      wasFresh ||
      now - inputAt < INPUT_TAIL_MS ||
      intro < 1 ||
      dy !== 0 ||
      vel !== 0 ||
      ptr.vx !== 0 ||
      ptr.vy !== 0 ||
      wakeBusy ||
      mapLive ||
      resizePending;
    if (busy && !document.hidden) raf = requestAnimationFrame(frame);
    else running = false;
  };

  const kick = () => {
    if (running || document.hidden) return;
    running = true;
    fresh = true;
    raf = requestAnimationFrame(frame);
  };

  const onScroll = () => {
    inputAt = performance.now();
    kick();
  };
  const onMove = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.inside = true;
    ptr.seen = true;
    inputAt = performance.now();
    kick();
  };
  const onDown = (e: PointerEvent) => {
    if (!e.isTrusted || !e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    if (e.pointerType !== "mouse" || !ptr.inside) {
      ptr.px = e.clientX;
      ptr.py = e.clientY;
    }
    ptr.inside = true;
    ptr.seen = true;
    if (level < LEVEL.grain && !reducedMotion.value && clickCount < WAKE.rings) {
      clicks[clickCount * 2] = e.clientX;
      clicks[clickCount * 2 + 1] = e.clientY;
      clickCount++;
    }
    kick();
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    ptr.inside = false;
    ptr.px = NaN;
    ptr.py = NaN;
  };
  const onLeave = () => {
    ptr.inside = false;
    ptr.px = NaN;
    ptr.py = NaN;
  };
  const onResize = () => {
    resizePending = true;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      measure();
      makeMaps();
      regrid();
      rebuild();
      kick();
    }, 150);
    kick();
  };
  const onVisibility = () => {
    if (!document.hidden) {
      kick();
      return;
    }
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    running = false;
  };

  const capture = { capture: true, passive: true } as const;
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("pointermove", onMove, capture);
  window.addEventListener("pointerdown", onDown, capture);
  window.addEventListener("pointerup", onUp, capture);
  window.addEventListener("pointercancel", onUp, capture);
  window.addEventListener("blur", onLeave);
  window.addEventListener("resize", onResize, { passive: true });
  html.addEventListener("pointerleave", onLeave);
  document.addEventListener("visibilitychange", onVisibility);
  const offMotion = reducedMotion.subscribe((v) => {
    if (v) {
      ringCount = 0;
      clickCount = 0;
    }
    kick();
  });
  const offJump = onScrollJump((e) => {
    if (e.phase === "end" && e.mode === "cut") {
      vel = 0;
      yPrev = NaN;
    }
  });
  const tierWatch = new MutationObserver(() => {
    if (!forced && html.getAttribute("data-tier") === "low") demote(LEVEL.grain);
  });
  tierWatch.observe(html, { attributes: true, attributeFilter: ["data-tier"] });

  kick();

  return () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    running = false;
    window.clearTimeout(resizeTimer);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("pointermove", onMove, capture);
    window.removeEventListener("pointerdown", onDown, capture);
    window.removeEventListener("pointerup", onUp, capture);
    window.removeEventListener("pointercancel", onUp, capture);
    window.removeEventListener("blur", onLeave);
    window.removeEventListener("resize", onResize);
    html.removeEventListener("pointerleave", onLeave);
    document.removeEventListener("visibilitychange", onVisibility);
    offMotion();
    offJump();
    tierWatch.disconnect();
    overlay.style.backdropFilter = "";
    delete overlay.dataset.fxLevel;
    grain.style.backgroundImage = "";
    grain.style.opacity = "";
    svg.remove();
  };
}
