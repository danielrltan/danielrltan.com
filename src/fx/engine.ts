import { getLenis, onScrollJump } from "../scroll";
import { damp, reducedMotion } from "../motion";
import { EMPTY_GRAPH, buildGraph, type Graph } from "./graph";
import { LEVEL, toLevel, type Level } from "./level";
import { NEUTRAL, aberrationMap, fisheyeMap, noiseTile, smoothstep, snapTileMap } from "./maps";
import { storeLevel } from "./gate";

const SVG_NS = "http://www.w3.org/2000/svg";
const FILTER_ID = "ccfx-filter";
const FILTER_URL = `url(#${FILTER_ID})`;
const SG = "SourceGraphic";
const PAUSE_SEL = '.navx-spill-root[data-open="true"], .theater.is-open, .recents-focus.is-open';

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
  tapSlop: 10,
} as const;
const LENS = { amount: 0.2, swell: 0.15, swellAt: 3, phone: 0.6, steps: 20 } as const;
const lensGain = (k: number) => k / (1 + k);
const ABER = { amount: 0.35, maxPx: 14, deskH: 900, phoneH: 844 } as const;
const BLOOM = {
  sigma: 0.05,
  rise: [0.03, 0.18],
  fall: [0.22, 0.42],
  field: [0.3, 0.75],
  fieldMix: 0.6,
  guard: [0.1, 0.5, 0.82, 0.9],
  floor: 0.55,
  color: [1, 0.45, 0.15],
  strength: 0.26,
  phone: 0.6,
  boost: 0.45,
  boostAt: 2.5,
  taps: 48,
  guardTaps: 64,
} as const;
const GRAIN = { tile: 128, chroma: 0.1, fps: 12, base: 0.042, speed: 0.3, frames: 16 } as const;
const INTRO_S = 0.7;
const STEP = { sim: 0.05, real: 0.25, fresh: 1 / 60 } as const;
const RATE = { vel: 8, ptr: 14 } as const;
const TAIL = { ms: 300, frames: 6 } as const;
const HOLD_MS = 220;
const DOG = {
  window: 48,
  slowMs: 34,
  ratio: 0.6,
  severeMs: 50,
  heavyMs: 70,
  run: 3,
  skipMs: 1000,
  shedMs: 1500,
  shedMin: 10,
  trial: 30,
  trialMs: 4000,
  probeEvery: 4000,
  probeFrames: 20,
  probeQuiet: 3,
  pauseCheckMs: 250,
} as const;

export interface FxOptions {
  overlay: HTMLElement;
  grain: HTMLElement;
  defs: HTMLElement;
  phone: boolean;
  level: Level;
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

interface Size {
  W: number;
  H: number;
  dpr: number;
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

const numSlot = (el: Element | null, name: string, inv: number): NumSlot => {
  const v = el ? Number(el.getAttribute(name)) : NaN;
  return { el, name, inv, last: Number.isFinite(v) ? v : NaN };
};
const strSlot = (el: Element | null, name: string): StrSlot => ({ el, name, last: el?.getAttribute(name) ?? "" });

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

const cubicOut = (t: number) => 1 - (1 - t) * (1 - t) * (1 - t);

const tableCache = new Map<number, string>();
function bloomTable(gain: number): string {
  const key = Math.round(gain * 200);
  let s = tableCache.get(key);
  if (s !== undefined) return s;
  const g = key / 200;
  const vals: string[] = [];
  for (let i = 0; i <= BLOOM.taps; i++) {
    const x = i / BLOOM.taps;
    const band = smoothstep(BLOOM.rise[0], BLOOM.rise[1], x) * (1 - smoothstep(BLOOM.fall[0], BLOOM.fall[1], x));
    const v = g * (band + BLOOM.fieldMix * smoothstep(BLOOM.field[0], BLOOM.field[1], x));
    vals.push(Math.min(1, v).toFixed(4));
  }
  s = vals.join(" ");
  tableCache.set(key, s);
  return s;
}

function guardTable(): string {
  const [a, b, c, d] = BLOOM.guard;
  const vals: string[] = [];
  for (let i = 0; i <= BLOOM.guardTaps; i++) {
    const x = i / BLOOM.guardTaps;
    vals.push(((BLOOM.floor + (1 - BLOOM.floor) * smoothstep(a, b, x)) * (1 - smoothstep(c, d, x))).toFixed(4));
  }
  return vals.join(" ");
}

export function startChromeCanvas(o: FxOptions): () => void {
  const { overlay, grain, defs, phone, forced } = o;
  const html = document.documentElement;
  let level: Level = o.level;
  const kMax = (phone ? LENS.phone : 1) * LENS.amount * LENS.swell;
  const bloomScale = phone ? BLOOM.phone : 1;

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
  const built: Size = { W: 0, H: 0, dpr: 0 };
  const mapped: Size = { W: 0, H: 0, dpr: 0 };

  let data = new Float32Array(2);
  let offs = new Int16Array(2);
  let gridCols = 0;
  let gridRows = 0;
  let mapCanvas: HTMLCanvasElement | null = null;
  let mapCtx: CanvasRenderingContext2D | null = null;
  let mapImg: ImageData | null = null;
  let live = false;
  let mapLive = false;

  let aberR = numSlot(null, "scale", 2);
  let aberB = numSlot(null, "scale", 2);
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
  let shedding = false;

  const effLevel = (): Level => (shedding ? LEVEL.grain : level);
  const sameAs = (b: Size) => b.W === W && b.H === H && b.dpr === dpr;
  const bloomSigma = () => Math.round(BLOOM.sigma * H * 10) / 10;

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
    mapped.W = W;
    mapped.H = H;
    mapped.dpr = dpr;
    if (level >= LEVEL.grain) return;
    fishURL = level < LEVEL.noLens ? fisheyeMap(W, H, kMax, S) : "";
    aberURL = aberrationMap(W, H);
    snapURL = snapTileMap(T, dpr);
  };

  const regrid = () => {
    gridCols = cols;
    gridRows = rows;
    data = new Float32Array(cols * rows * 2);
    offs = new Int16Array(cols * rows * 2);
    live = false;
    mapLive = false;
    mapCanvas = null;
    mapCtx = null;
    mapImg = null;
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
    built.W = W;
    built.H = H;
    built.dpr = dpr;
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
      bloomSigma: bloomSigma(),
      bloomColor: BLOOM.color,
      bloomGuard: guardTable(),
      bloomTable: bloomTable(0),
    });
    aberR = numSlot(graph.aberR, "scale", 2);
    aberB = numSlot(graph.aberB, "scale", 2);
    litIn2 = strSlot(graph.lit, "in2");
    geoIn = strSlot(graph.geo, "in");
    geoIn2 = strSlot(graph.geo, "in2");
    geoScale = numSlot(graph.geo, "scale", 20);
    sumK3 = numSlot(graph.sum, "k3", 1000);
    sumK4 = numSlot(graph.sum, "k4", 1e6);
    bloomA = strSlot(graph.bloomAlpha, "tableValues");
    wakeHref = strSlot(graph.wake, "href");
    outIn = strSlot(graph.out, "in");
    offs.fill(0x7fff);
    filterOn = null;
    overlay.dataset.fxLevel = String(level);
  };

  const applySize = () => {
    built.W = W;
    built.H = H;
    built.dpr = dpr;
    const regridded = cols !== gridCols || rows !== gridRows;
    if (regridded) regrid();
    for (const el of graph.sized) {
      el.setAttribute("width", str(W));
      el.setAttribute("height", str(H));
    }
    graph.bloomBlur?.setAttribute("stdDeviation", str(bloomSigma()));
    if (graph.wake && regridded) {
      graph.wake.setAttribute("width", str(cols * T));
      graph.wake.setAttribute("height", str(rows * T));
      setStr(wakeHref, neutralURL);
    }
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
    grainFrames.push(`translate3d(${Math.floor(Math.random() * GRAIN.tile)}px, ${Math.floor(Math.random() * GRAIN.tile)}px, 0)`);
  }
  grain.style.backgroundImage = `url("${noiseTile(GRAIN.tile, GRAIN.chroma)}")`;
  grain.style.backgroundSize = `${GRAIN.tile}px ${GRAIN.tile}px`;
  let grainIndex = 0;
  let grainNext = 0;

  const ptr = { x: -1, y: -1, px: NaN, py: NaN, vx: 0, vy: 0, inside: false, seen: false };
  const tap = { id: -1, x: 0, y: 0 };
  const rings = new Float32Array(WAKE.rings * 3);
  let ringCount = 0;
  const clicks = new Float32Array(WAKE.rings * 2);
  let clickCount = 0;

  let vel = 0;
  let scrollAt = -Infinity;
  let yPrev = NaN;
  let intro = reducedMotion.value ? 1 : 0;
  let chainIn = intro;
  let running = false;
  let raf = 0;
  let last = 0;
  let fresh = true;
  let inputAt = -1e9;
  let inputFrames: number = TAIL.frames;
  let paused = false;
  let pauseAt = -1e9;
  let resizeTimer = 0;
  let resizePending = false;

  const samples = new Uint8Array(DOG.window);
  let sampleCount = 0;
  let sampleHead = 0;
  let slowCount = 0;
  let severeRun = 0;
  let heavyRun = 0;
  let settle = 0;
  let shedUntil = 0;
  let shedFast = 0;
  let shedSlow = 0;
  let pendingDrop = 0;
  let trialOn = false;
  let trialSeen = 0;
  let trialSlow = 0;
  let trialUntil = 0;
  let probeLeft = 0;
  let probeSlow = 0;
  let quietProbes = 0;
  let probeTimer = 0;

  const resetRuns = () => {
    samples.fill(0);
    sampleCount = 0;
    sampleHead = 0;
    slowCount = 0;
    severeRun = 0;
    heavyRun = 0;
  };

  const demote = (to: number) => {
    const next = toLevel(Math.max(level + 1, to));
    if (next <= level) return;
    level = next;
    storeLevel(level);
    resetRuns();
    trialOn = false;
    quietProbes = 0;
    if (level >= LEVEL.grain) {
      shedding = false;
      pendingDrop = 0;
      delete overlay.dataset.fxShed;
      ringCount = 0;
      clickCount = 0;
    }
    makeMaps();
    regrid();
    rebuild();
  };

  const shed = (now: number) => {
    shedding = true;
    shedUntil = now + DOG.shedMs;
    shedFast = 0;
    shedSlow = 0;
    trialOn = false;
    resetRuns();
    overlay.dataset.fxShed = "1";
  };

  const restore = (now: number) => {
    shedding = false;
    delete overlay.dataset.fxShed;
    chainIn = reducedMotion.value ? 1 : 0;
    settle = 1;
    trialOn = true;
    trialSeen = 0;
    trialSlow = 0;
    trialUntil = now + DOG.trialMs;
    quietProbes = 0;
    resetRuns();
  };

  const watch = (gap: number, now: number, counted: boolean) => {
    if (forced || level >= LEVEL.grain || gap > DOG.skipMs) return;
    const slow = gap > DOG.slowMs ? 1 : 0;
    if (shedding) {
      if (slow) shedSlow++;
      else shedFast++;
      if (now < shedUntil || shedFast + shedSlow < DOG.shedMin) return;
      if (shedSlow > shedFast) {
        shedUntil = now + DOG.shedMs;
        shedFast = 0;
        shedSlow = 0;
        pendingDrop = 0;
        return;
      }
      const drop = pendingDrop;
      pendingDrop = 0;
      if (drop > 0) demote(level + drop);
      if (level < LEVEL.grain) restore(now);
      return;
    }
    if (trialOn && now > trialUntil) trialOn = false;
    if (!counted) {
      severeRun = 0;
      heavyRun = 0;
      return;
    }
    if (settle > 0) {
      settle--;
      return;
    }
    severeRun = gap > DOG.severeMs ? severeRun + 1 : 0;
    heavyRun = gap > DOG.heavyMs ? heavyRun + 1 : 0;
    if (sampleCount === DOG.window) slowCount -= samples[sampleHead];
    else sampleCount++;
    samples[sampleHead] = slow;
    slowCount += slow;
    sampleHead = (sampleHead + 1) % DOG.window;
    const inTrial = trialOn;
    let hit = (!inTrial && severeRun >= DOG.run) || (sampleCount === DOG.window && slowCount >= DOG.window * DOG.ratio);
    if (inTrial) {
      trialSeen++;
      trialSlow += slow;
      if (trialSeen >= DOG.trial) {
        trialOn = false;
        if (trialSlow >= DOG.trial * DOG.ratio) hit = true;
      }
    }
    if (!hit) return;
    const drop = inTrial ? (heavyRun >= DOG.run ? 2 : 1) : 0;
    shed(now);
    pendingDrop = drop;
  };

  const simulate = (dt: number, real: number): boolean => {
    for (let c = 0; c < clickCount; c++) {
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
      const age = rings[i * 3 + 2] + real;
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
    const sd = ptr.seen ? Math.max(-4, Math.min(4, vel)) * WAKE.drag * 0.22 : 0;
    const moving = ptr.inside && (Math.abs(vx) + Math.abs(vy) > 1e-4 || Math.abs(sd) > 1e-4);
    if (!live && !moving && n === 0) return false;
    const decay = Math.pow(WAKE.relax, real * 60);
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
        if (n > 0) {
          const m0 = Math.sqrt(ax * ax + ay * ay);
          let hitRing = false;
          for (let r = 0; r < n; r++) {
            const rx = cx - rings[r * 3];
            const ry = cy - rings[r * 3 + 1];
            const age = rings[r * 3 + 2];
            const rd = Math.sqrt(rx * rx + ry * ry);
            if (rd > 1e-4 && Math.abs(rd - age * ringStep) < cell) {
              const w = (WAKE.ripple * side * (1 - age / WAKE.life) * dt) / rd;
              ax += rx * w;
              ay += ry * w;
              hitRing = true;
            }
          }
          if (hitRing) {
            const m1 = Math.sqrt(ax * ax + ay * ay);
            const lim = Math.max(cap, m0);
            if (m1 > lim) {
              ax *= lim / m1;
              ay *= lim / m1;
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

  const clearWake = () => {
    ringCount = 0;
    clickCount = 0;
    if (!live && !mapLive) return;
    data.fill(0);
    live = false;
    encodeWake();
  };

  const applyChain = (eff: Level, speed: number, ease: number, rm: boolean) => {
    if (eff >= LEVEL.grain) {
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
    const bloomOn = eff === LEVEL.full;
    if (bloomOn) {
      setStr(litIn2, base);
      const boost = rm ? 1 : 1 + BLOOM.boost * Math.min(1, speed / BLOOM.boostAt);
      setStr(bloomA, bloomTable(BLOOM.strength * bloomScale * boost * ease));
    }
    const src = bloomOn ? "lit" : base;
    let q = 0;
    if (eff < LEVEL.noLens && !rm && speed > 0) {
      const k = kMax * smoothstep(0, LENS.swellAt, speed);
      q = Math.round((lensGain(k) / lensGain(kMax)) * ease * LENS.steps) / LENS.steps;
    }
    const lensOn = q > 0;
    const geoOn = lensOn || mapLive;
    if (geoOn) {
      setStr(geoIn, src);
      if (lensOn && mapLive) {
        setStr(geoIn2, "map");
        setNum(geoScale, S);
        setNum(sumK3, q);
        setNum(sumK4, -q * NEUTRAL);
      } else if (lensOn) {
        setStr(geoIn2, "fmap");
        setNum(geoScale, S * q);
      } else {
        setStr(geoIn2, "wmap");
        setNum(geoScale, S);
      }
    } else setStr(geoIn, SG);
    setStr(outIn, geoOn ? "geo" : src);
    setFilter(bloomOn || aberOn || geoOn);
  };

  const applyGrain = (now: number, speed: number, ease: number, still: boolean) => {
    const op = Math.round(GRAIN.base * (1 + GRAIN.speed * speed) * ease * 1000) / 1000;
    if (op !== grainOp) {
      grainOp = op;
      grain.style.opacity = str(op);
    }
    if (still || now < grainNext) return;
    grainNext = now + 1000 / GRAIN.fps;
    grainIndex = (grainIndex + 1) % GRAIN.frames;
    grain.style.transform = grainFrames[grainIndex];
  };

  const resizeNow = () => {
    const prevDpr = dpr;
    measure();
    if (sameAs(built)) return;
    if (dpr !== prevDpr) {
      makeMaps();
      if (cols !== gridCols || rows !== gridRows) regrid();
      rebuild();
    } else applySize();
  };

  const resizeSettled = () => {
    measure();
    if (level < LEVEL.grain && !sameAs(mapped)) {
      makeMaps();
      if (cols !== gridCols || rows !== gridRows) regrid();
      rebuild();
    } else if (!sameAs(built)) applySize();
  };

  const wantProbe = () =>
    !forced &&
    level < LEVEL.grain &&
    !document.hidden &&
    (shedding || (filterOn === true && (trialOn || quietProbes < DOG.probeQuiet)));

  const scheduleProbe = () => {
    if (probeTimer || !wantProbe()) return;
    const delay = shedding ? Math.max(0, shedUntil - performance.now()) + 50 : DOG.probeEvery;
    probeTimer = window.setTimeout(() => {
      probeTimer = 0;
      if (running || !wantProbe()) return;
      probeLeft = DOG.probeFrames;
      probeSlow = 0;
      kick();
    }, delay);
  };

  const frame = (now: number) => {
    raf = 0;
    const gap = now - last;
    last = now;
    const wasFresh = fresh;
    const real = fresh ? STEP.fresh : Math.min(STEP.real, Math.max(0.001, gap / 1000));
    const dt = Math.min(STEP.sim, real);
    if (now - pauseAt >= DOG.pauseCheckMs) {
      pauseAt = now;
      paused = document.querySelector(PAUSE_SEL) !== null;
    }
    if (!fresh) {
      watch(gap, now, filterOn === true && !paused);
      if (probeLeft > 0) {
        probeLeft--;
        if (gap > DOG.slowMs) probeSlow++;
        if (probeLeft === 0) quietProbes = probeSlow === 0 ? quietProbes + 1 : 0;
      }
    }
    if (!resizePending && (window.devicePixelRatio || 1) !== dpr) onResize();
    if (resizePending) {
      resizePending = false;
      resizeNow();
    }
    const rm = reducedMotion.value;
    const grow = rm ? 1 : real / INTRO_S;
    intro = Math.min(1, intro + grow);

    const lenis = getLenis();
    const y = lenis ? lenis.animatedScroll : window.scrollY;
    if (Number.isNaN(yPrev)) yPrev = y;
    const dy = y - yPrev;
    yPrev = y;
    if (Math.abs(dy) > H * 1.5) vel = 0;
    else {
      vel = damp(vel, dy / H / real, RATE.vel, real);
      if (dy === 0 && Math.abs(vel) < 0.02) vel = 0;
    }
    const speed = Math.min(4, Math.abs(vel));
    if (dy !== 0 || vel !== 0) scrollAt = now;
    const scrolling = now - scrollAt < HOLD_MS;
    chainIn = scrolling ? 0 : Math.min(1, chainIn + grow);
    const ease = cubicOut(Math.min(intro, chainIn));

    const mvx = Number.isNaN(ptr.px) || wasFresh ? 0 : (ptr.x - ptr.px) / real;
    const mvy = Number.isNaN(ptr.py) || wasFresh ? 0 : (ptr.y - ptr.py) / real;
    if (ptr.inside) {
      ptr.px = ptr.x;
      ptr.py = ptr.y;
    }
    ptr.vx = damp(ptr.vx, mvx, RATE.ptr, real);
    ptr.vy = damp(ptr.vy, mvy, RATE.ptr, real);
    if (mvx === 0 && mvy === 0 && Math.abs(ptr.vx) + Math.abs(ptr.vy) < 5) {
      ptr.vx = 0;
      ptr.vy = 0;
    }
    fresh = false;

    const eff = effLevel();
    let wakeBusy = false;
    if (eff < LEVEL.grain && !paused && !rm && !scrolling) {
      wakeBusy = simulate(dt, real);
      if (wakeBusy || mapLive) encodeWake();
    } else clearWake();
    if (scrolling) setFilter(false);
    else applyChain(eff, speed, ease, rm);

    const active = now - inputAt < TAIL.ms || inputFrames < TAIL.frames;
    inputFrames++;
    const motion =
      active ||
      intro < 1 ||
      chainIn < 1 ||
      dy !== 0 ||
      vel !== 0 ||
      ptr.vx !== 0 ||
      ptr.vy !== 0 ||
      wakeBusy ||
      mapLive ||
      resizePending;
    applyGrain(now, speed, cubicOut(intro), rm || !motion);

    const busy = motion || wasFresh || probeLeft > 0 || trialOn || (shedding && shedFast + shedSlow < DOG.shedMin);
    if (busy && !document.hidden) raf = requestAnimationFrame(frame);
    else {
      running = false;
      scheduleProbe();
    }
  };

  function kick(): void {
    if (running || document.hidden) return;
    running = true;
    fresh = true;
    raf = requestAnimationFrame(frame);
  }

  const markInput = () => {
    inputAt = performance.now();
    inputFrames = 0;
  };

  const queueRing = (x: number, y: number) => {
    if (effLevel() >= LEVEL.grain || reducedMotion.value || clickCount >= WAKE.rings) return;
    if (document.querySelector(PAUSE_SEL)) return;
    clicks[clickCount * 2] = x;
    clicks[clickCount * 2 + 1] = y;
    clickCount++;
  };

  const onScroll = () => {
    markInput();
    quietProbes = 0;
    kick();
  };
  const onMove = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    if (e.pointerId === tap.id && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > WAKE.tapSlop) tap.id = -1;
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.inside = true;
    ptr.seen = true;
    markInput();
    kick();
  };
  const onDown = (e: PointerEvent) => {
    if (!e.isTrusted || !e.isPrimary) return;
    const mouse = e.pointerType === "mouse";
    if (mouse && e.button !== 0) return;
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    if (!mouse || !ptr.inside) {
      ptr.px = e.clientX;
      ptr.py = e.clientY;
    }
    ptr.inside = true;
    ptr.seen = true;
    if (mouse) queueRing(e.clientX, e.clientY);
    else {
      tap.id = e.pointerId;
      tap.x = e.clientX;
      tap.y = e.clientY;
    }
    markInput();
    kick();
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    if (
      e.type === "pointerup" &&
      e.isTrusted &&
      e.pointerId === tap.id &&
      Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= WAKE.tapSlop
    ) {
      queueRing(e.clientX, e.clientY);
      markInput();
      kick();
    }
    if (e.pointerId === tap.id) tap.id = -1;
    ptr.inside = false;
    ptr.px = NaN;
    ptr.py = NaN;
  };
  const onLeave = () => {
    tap.id = -1;
    ptr.inside = false;
    ptr.px = NaN;
    ptr.py = NaN;
  };
  const onResize = () => {
    resizePending = true;
    quietProbes = 0;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      resizeTimer = 0;
      resizeSettled();
      kick();
    }, 150);
    kick();
  };
  let dprQuery: MediaQueryList | null = null;
  const onDpr = () => {
    armDpr();
    onResize();
  };
  const armDpr = () => {
    dprQuery?.removeEventListener("change", onDpr);
    dprQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
        : null;
    dprQuery?.addEventListener("change", onDpr);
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
  armDpr();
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
      quietProbes = 0;
      kick();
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
    window.clearTimeout(probeTimer);
    probeTimer = 0;
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("pointermove", onMove, capture);
    window.removeEventListener("pointerdown", onDown, capture);
    window.removeEventListener("pointerup", onUp, capture);
    window.removeEventListener("pointercancel", onUp, capture);
    window.removeEventListener("blur", onLeave);
    window.removeEventListener("resize", onResize);
    html.removeEventListener("pointerleave", onLeave);
    document.removeEventListener("visibilitychange", onVisibility);
    dprQuery?.removeEventListener("change", onDpr);
    offMotion();
    offJump();
    tierWatch.disconnect();
    overlay.style.backdropFilter = "";
    delete overlay.dataset.fxLevel;
    delete overlay.dataset.fxShed;
    grain.style.backgroundImage = "";
    grain.style.opacity = "";
    grain.style.transform = "";
    svg.remove();
  };
}
