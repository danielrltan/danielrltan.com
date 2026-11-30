import { ScrollTrigger } from "gsap/ScrollTrigger";
import { DUR, HERO, MQ, ease, reducedMotion } from "../motion";
import { getLenis, onScrollJump } from "../scroll";
import { heroHandoff, heroState } from "./heroState";

const IRIS_START_VH = HERO.diveStartVh;
export const IRIS_END_VH = 0.9;
const HIDE_REMAIN = 0.03;
const IRIS_CELLS = 15;
const SEED_Y_MIN = 0.2;
const SEED_Y_MAX = 0.8;
const NAME_GUARD_P = 1 / 3;
const K_MIN = 1.15;
const K_MAX = 1.8;
const RIM_LEVELS = [4 / 16, 1 / 16];
const RIM_OPACITY: Keyframe[] = [
  { opacity: 0, offset: 0 },
  { opacity: 1, offset: 0.06 },
  { opacity: 1, offset: 0.72 },
  { opacity: 0, offset: 0.95 },
  { opacity: 0, offset: 1 },
];
const CUE_P = 1 / 3;
const CUE_P_MIN = 1 / 3;
const CUE_P_MAX = 0.85;
const HERO_PUSH = 1.12;
const ABOUT_PULL = 1.06;
const PUSH_EASE = "cubic-bezier(0.5, 0, 0.8, 0.9)";
const PULL_EASE = "cubic-bezier(0.2, 0.6, 0.35, 1)";

const FADE_AT_VH = HERO.handoffVh;
const FADE_SHOW_VH = HERO.showVh;

const SCRUB_FROM_VH = 0.05;
const SCRUB_TO_VH = 0.6;
const SCRUB_SHIFT = 0.45;
const SCRUB_CUE_P = 0.35;

const BUILD_MIN_PX = 0.5;
const TEARDOWN_VH = 1.1;

const inside = (i: number, j: number, n: number) =>
  (i + 0.5) * (i + 0.5) + (j + 0.5) * (j + 0.5) <= n * n;

function columnHeights(n: number): number[] {
  const h: number[] = [];
  for (let i = 0; i < n; i++) {
    let k = 0;
    while (inside(i, k, n)) k++;
    h.push(k);
  }
  return h;
}

function pixelCircle(n: number): Array<[number, number]> {
  const h = columnHeights(n);
  const q: Array<[number, number]> = [[0, h[0]!]];
  for (let i = 0; i < n; i++) {
    const hi = h[i]!;
    const next = i + 1 < n ? h[i + 1]! : 0;
    q.push([i + 1, hi]);
    if (next !== hi) q.push([i + 1, next]);
  }
  const pts: Array<[number, number]> = [];
  for (const [x, y] of q) pts.push([x, -y]);
  for (let i = q.length - 2; i >= 0; i--) pts.push([q[i]![0], q[i]![1]]);
  for (let i = 1; i < q.length; i++) pts.push([-q[i]![0], q[i]![1]]);
  for (let i = q.length - 2; i > 0; i--) pts.push([-q[i]![0], -q[i]![1]]);
  return pts;
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (i: number, j: number) =>
  BAYER4[(((j % 4) + 4) % 4) * 4 + (((i % 4) + 4) % 4)]! / 16;

function rimCells(n: number): Array<[number, number]> {
  const m = 2 * n + RIM_LEVELS.length + 2;
  const size = 2 * m;
  const idx = (a: number, b: number) => (b + m) * size + (a + m);
  const dist = new Int8Array(size * size).fill(-1);
  for (let b = -m; b < m; b++) {
    for (let a = -m; a < m; a++) {
      if (inside(Math.floor(a / 2), Math.floor(b / 2), n)) dist[idx(a, b)] = 0;
    }
  }
  const cells: Array<[number, number]> = [];
  RIM_LEVELS.forEach((level, k) => {
    const ring: Array<[number, number]> = [];
    for (let b = -m + 1; b < m - 1; b++) {
      for (let a = -m + 1; a < m - 1; a++) {
        if (dist[idx(a, b)] !== -1) continue;
        let near = false;
        for (let db = -1; db <= 1 && !near; db++) {
          for (let da = -1; da <= 1; da++) {
            if (dist[idx(a + da, b + db)] === k) {
              near = true;
              break;
            }
          }
        }
        if (near) ring.push([a, b]);
      }
    }
    for (const [a, b] of ring) {
      dist[idx(a, b)] = k + 1;
      if (bayer(a, b) < level) cells.push([a, b]);
    }
  });
  return cells;
}

const HOLE = pixelCircle(IRIS_CELLS);
const HEIGHTS = columnHeights(IRIS_CELLS);
const RIM = rimCells(IRIS_CELLS);

function coverCell(sx: number, sy: number, w: number, h: number): number {
  const corners: Array<[number, number]> = [
    [sx, sy],
    [w - sx, sy],
    [sx, h - sy],
    [w - sx, h - sy],
  ];
  const covers = (c: number) =>
    corners.every(([dx, dy]) => {
      const col = Math.ceil(Math.max(0, dx) / c) - 1;
      return col < IRIS_CELLS && (col < 0 || HEIGHTS[col]! >= Math.max(0, dy) / c);
    });
  let lo = 0.5;
  let hi = Math.hypot(w, h);
  for (let it = 0; it < 40; it++) {
    const mid = (lo + hi) / 2;
    if (covers(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

function remainingFraction(sx: number, sy: number, cell: number, w: number, h: number): number {
  if (cell <= 0) return 1;
  let hole = 0;
  for (let i = 0; i < IRIS_CELLS; i++) {
    const half = HEIGHTS[i]! * cell;
    const ch = Math.max(0, Math.min(h, sy + half) - Math.max(0, sy - half));
    if (ch <= 0) continue;
    const a = i * cell;
    const b = (i + 1) * cell;
    const right = Math.max(0, Math.min(w, sx + b) - Math.max(0, sx + a));
    const left = Math.max(0, Math.min(w, sx - a) - Math.max(0, sx - b));
    hole += (right + left) * ch;
  }
  return Math.max(0, 1 - hole / (w * h));
}

type Geometry = {
  w: number;
  vh: number;
  sx: number;
  sy: number;
  cellEnd: number;
  k: number;
  stageLeft: number;
  stageTop: number;
  holeFrom: string;
  holeTo: string;
  rimFrom: string;
  rimTo: string;
  cellEasing: string;
  cueP: number;
  hideVh: number;
};

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();
const pt = (g: { sx: number; sy: number }, x: number, y: number, cell: number) =>
  `${f1(g.sx + x * cell)}px ${f1(g.sy + y * cell)}px`;

function holeClip(g: { sx: number; sy: number }, cell: number): string {
  const hole = HOLE.map(([x, y]) => pt(g, x, y, cell)).join(", ");
  return `polygon(evenodd, -1% -1%, 101% -1%, 101% 101%, -1% 101%, -1% -1%, ${hole}, ${pt(g, HOLE[0]![0], HOLE[0]![1], cell)}, -1% -1%)`;
}
function rimClip(g: { sx: number; sy: number }, cell: number): string {
  const c = cell / 2;
  const parts: string[] = [pt(g, 0, 0, c)];
  for (const [a, b] of RIM) {
    parts.push(
      pt(g, a, b, c),
      pt(g, a + 1, b, c),
      pt(g, a + 1, b + 1, c),
      pt(g, a, b + 1, c),
      pt(g, a, b, c),
      pt(g, 0, 0, c),
    );
  }
  return `polygon(${parts.join(", ")})`;
}

function powEasing(k: number): string {
  const supportsLinear =
    typeof CSS !== "undefined" && CSS.supports?.("transition-timing-function", "linear(0, 1)");
  if (!supportsLinear) return "cubic-bezier(0.45, 0.05, 0.75, 0.6)";
  const N = 24;
  const pts: string[] = [];
  for (let i = 0; i <= N; i++) pts.push((Math.pow(i / N, k)).toFixed(4));
  return `linear(${pts.join(", ")})`;
}

function revealedFraction(sx: number, sy: number, R: number, w: number, h: number): number {
  if (R <= 0) return 0;
  const N = 64;
  let area = 0;
  for (let i = 0; i < N; i++) {
    const x = ((i + 0.5) / N) * w;
    const dx = x - sx;
    if (Math.abs(dx) >= R) continue;
    const half = Math.sqrt(R * R - dx * dx);
    area += Math.max(0, Math.min(h, sy + half) - Math.max(0, sy - half));
  }
  return Math.min(1, (area * (w / N)) / (w * h));
}

const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v);

function translateY(el: Element): number {
  const t = getComputedStyle(el).translate;
  if (!t || t === "none") return 0;
  const parts = t.split(/\s+/);
  return parts.length > 1 ? parseFloat(parts[1]!) || 0 : 0;
}

function bobDy(frame: Element | null): number {
  if (!frame) return 0;
  const m42 = (t: string | null | undefined) => {
    if (!t || t === "none") return 0;
    try {
      return new DOMMatrixReadOnly(t).m42;
    } catch {
      return 0;
    }
  };
  const anim = frame
    .getAnimations?.()
    .find((a) => (a as CSSAnimation).animationName === "about-room-bob");
  const first = (anim?.effect as KeyframeEffect | null | undefined)?.getKeyframes?.()[0];
  const rest = typeof first?.transform === "string" ? m42(first.transform) : 0;
  return m42(getComputedStyle(frame).transform) - rest;
}

type Driven = { anim: Animation; start: number; end: number };

export function installHeroWipe(): void {
  if (typeof window === "undefined") return;
  const root = document.documentElement;
  const roomlessQ = window.matchMedia(MQ.roomless);
  const narrowQ = window.matchMedia(MQ.narrow);
  const compactQ = window.matchMedia(MQ.compact);
  const params = new URLSearchParams(window.location.search);
  const forceManual = params.has("nost");
  const hasST = typeof (window as unknown as { ScrollTimeline?: unknown }).ScrollTimeline === "function";
  let hasScrollTimeline = !forceManual && hasST;
  const cssPark =
    !forceManual &&
    typeof CSS !== "undefined" &&
    !!CSS.supports?.("animation-timeline: scroll()") &&
    !!CSS.supports?.("animation-range: 0px 100vh");

  let vh = window.innerHeight || 1;
  let geo: Geometry | null = null;
  const driven: Driven[] = [];
  const parkDriven: Driven[] = [];
  let built = false;
  let irisHidden = false;
  let parked: string | null = null;
  let lastPointer = "";
  let lastLayerPointer = "";
  let covering: boolean | null = null;
  let lastDiving = false;
  let lastY = -1;

  const q = <T extends Element>(sel: string) => document.querySelector<T>(sel);
  const heroLayer = () => q<HTMLElement>(".scroll-layer--hero");
  const irisMode = () => !roomlessQ.matches && !reducedMotion.value;
  const scrubMode = () => !irisMode() && compactQ.matches && !reducedMotion.value;
  const isPhone = root.hasAttribute("data-phone");
  const phoneMode = () => isPhone && !irisMode();

  const measure = (): Geometry | null => {
    const w = window.innerWidth || 1;
    const nameBox = q<HTMLElement>(".hero-name-box");
    if (!nameBox) return null;
    const { left: L, top: T, right: R, bottom: B } = nameBox.getBoundingClientRect();
    const stage = q<HTMLElement>(".portfolio-about .about-stage");
    const hold =
      q<HTMLElement>(".portfolio-about .about-hold") ?? q<HTMLElement>(".portfolio-about");
    const st = stage?.getBoundingClientRect();
    const box = hold?.getBoundingClientRect();
    const parkTy = stage ? translateY(stage) : 0;
    const parkDy = st && box ? -parkTy - box.top : 0;
    const stageLeft = st ? st.left : 0;
    const stageTop = st ? st.top + parkDy : 0;
    const roomEl = q<HTMLElement>(".portfolio-about .about-room");
    const room = roomEl?.getBoundingClientRect();
    const card = roomEl?.closest<HTMLElement>(".card");
    const cardT = card ? getComputedStyle(card).transform : "none";
    const lift = cardT && cardT !== "none" ? new DOMMatrixReadOnly(cardT).m42 : 0;
    const bob = bobDy(roomEl?.closest(".render-frame") ?? null);
    const roomTop = room ? room.top - lift - bob + parkDy : 0;
    const roomBottom = room ? roomTop + room.height : 0;
    const roomOk = !!room && room.width > 0 && room.height > 0 && roomBottom > 0 && roomTop < vh;
    const roomMid = (roomTop + roomBottom) / 2;
    const roomAim =
      roomMid > 0 && roomMid < vh ? roomMid : (Math.max(0, roomTop) + Math.min(vh, roomBottom)) / 2;
    const sx = roomOk ? room.left + room.width / 2 : w / 2;
    const sy = roomOk ? Math.min(vh * SEED_Y_MAX, Math.max(vh * SEED_Y_MIN, roomAim)) : vh / 2;
    const cellEnd = coverCell(sx, sy, w, vh) * 1.01;
    const rEnd = cellEnd * IRIS_CELLS;
    const nx = Math.max(L, Math.min(sx, R));
    const ny = Math.max(T, Math.min(sy, B));
    const dist = Math.hypot(sx - nx, sy - ny);
    const allowed = (dist * 0.92) / (1 + 1 / IRIS_CELLS);
    const k =
      allowed <= 0
        ? K_MAX
        : Math.min(K_MAX, Math.max(K_MIN, Math.log(allowed / rEnd) / Math.log(NAME_GUARD_P)));
    let cueP = CUE_P;
    const title = q<HTMLElement>(".portfolio-about .about-banner-title");
    if (title) {
      const range = document.createRange();
      range.selectNodeContents(title);
      const t = range.getBoundingClientRect();
      const tTop = t.top + parkDy;
      const tBottom = t.bottom + parkDy;
      if (t.width > 0 && tBottom > 0 && tTop < vh) {
        const tx = Math.max(t.left, Math.min(sx, t.right));
        const ty = Math.max(tTop, Math.min(sy, tBottom));
        const d = Math.hypot(sx - tx, sy - ty);
        cueP = Math.min(CUE_P_MAX, Math.max(CUE_P_MIN, Math.pow(Math.min(1, d / rEnd), 1 / k)));
      }
    }
    let lo = 0;
    let hi = 1;
    if (HIDE_REMAIN > 0) {
      for (let it = 0; it < 30; it++) {
        const mid = (lo + hi) / 2;
        if (remainingFraction(sx, sy, cellEnd * Math.pow(mid, k), w, vh) <= HIDE_REMAIN) hi = mid;
        else lo = mid;
      }
    }
    const hideVh = IRIS_START_VH + (IRIS_END_VH - IRIS_START_VH) * hi;
    const g0 = { sx, sy };
    return {
      w,
      vh,
      sx,
      sy,
      cellEnd,
      k,
      stageLeft,
      stageTop,
      cueP,
      hideVh,
      holeFrom: holeClip(g0, 0),
      holeTo: holeClip(g0, cellEnd),
      rimFrom: rimClip(g0, 0),
      rimTo: rimClip(g0, cellEnd),
      cellEasing: powEasing(k),
    };
  };
  const ensureGeo = () => {
    const w = window.innerWidth || 1;
    if (!geo || geo.w !== w || geo.vh !== vh) geo = measure();
    return geo;
  };

  const setPointer = (v: string) => {
    if (v === lastPointer) return;
    const el = heroLayer();
    if (!el) return;
    lastPointer = v;
    el.style.setProperty("--hero-pointer-events", v);
  };

  const setLayerPointer = (v: "auto" | "none") => {
    if (v === lastLayerPointer) return;
    const el = heroLayer();
    if (!el) return;
    lastLayerPointer = v;
    el.style.pointerEvents = v;
  };

  const setCulled = (culled: boolean) => {
    heroState.culled = culled;
    if (covering === !culled) return;
    covering = !culled;
    if (covering) root.setAttribute("data-hero-covering", "");
    else root.removeAttribute("data-hero-covering");
  };

  const setIrisHidden = (hide: boolean) => {
    if (hide === irisHidden) return;
    const el = heroLayer();
    if (!el) return;
    irisHidden = hide;
    el.style.visibility = hide ? "hidden" : "";
    setCulled(hide);
  };

  const setPark = (v: string | null) => {
    if (v === parked) return;
    parked = v;
    if (v === null) root.removeAttribute("data-hero-park");
    else root.setAttribute("data-hero-park", v);
  };

  const scrollTimeline = () => {
    const ST = (window as unknown as {
      ScrollTimeline: new (o: { source: Element; axis: string }) => AnimationTimeline;
    }).ScrollTimeline;
    return new ST({ source: document.scrollingElement || root, axis: "block" });
  };

  const make = (
    list: Driven[],
    el: Element,
    keyframes: Keyframe[],
    start: number,
    end: number,
    scrollDriven: boolean,
    pseudoElement?: string,
  ): boolean => {
    const opts: KeyframeAnimationOptions = { fill: "both" };
    if (pseudoElement) opts.pseudoElement = pseudoElement;
    if (scrollDriven) {
      try {
        const anim = el.animate(keyframes, {
          ...opts,
          timeline: scrollTimeline(),
          rangeStart: `${start}px`,
          rangeEnd: `${end}px`,
        } as KeyframeAnimationOptions);
        list.push({ anim, start, end });
        return true;
      } catch {
        return false;
      }
    }
    try {
      const anim = el.animate(keyframes, { ...opts, duration: 1000 });
      anim.pause();
      list.push({ anim, start, end });
    } catch {
    }
    return true;
  };

  const cancelAll = (list: Driven[]) => {
    for (const d of list) d.anim.cancel();
    list.length = 0;
  };

  const teardown = () => {
    cancelAll(driven);
    built = false;
    heroState.wiping = false;
    root.removeAttribute("data-hero-wipe");
    const comp = q<HTMLElement>(".hero-composition");
    const stage = q<HTMLElement>(".portfolio-about .about-stage");
    comp?.style.removeProperty("transform-origin");
    stage?.style.removeProperty("transform-origin");
  };

  const build = () => {
    const layer = heroLayer();
    const comp = q<HTMLElement>(".hero-composition");
    const g = ensureGeo();
    if (!layer || !comp || !g) return;
    const rim = q<HTMLElement>(".hero-iris-rim");
    const stage = q<HTMLElement>(".portfolio-about .about-stage");
    const s = IRIS_START_VH * vh;
    const e = IRIS_END_VH * vh;
    const sd = hasScrollTimeline;

    comp.style.transformOrigin = `${f1(g.sx)}px ${f1(g.sy)}px`;
    let ok =
      make(driven, layer, [{ clipPath: g.holeFrom, easing: g.cellEasing }, { clipPath: g.holeTo }], s, e, sd) &&
      make(driven, comp, [{ scale: "1", easing: PUSH_EASE }, { scale: String(HERO_PUSH) }], s, e, sd);
    if (ok && rim) {
      ok =
        make(driven, rim, [{ clipPath: g.rimFrom, easing: g.cellEasing }, { clipPath: g.rimTo }], s, e, sd) &&
        make(driven, rim, RIM_OPACITY, s, e, sd);
    }
    if (ok && stage && !narrowQ.matches) {
      stage.style.transformOrigin = `${f1(g.sx - g.stageLeft)}px ${f1(g.sy - g.stageTop)}px`;
      ok = make(driven, stage, [{ scale: String(ABOUT_PULL), easing: PULL_EASE }, { scale: "1" }], s, e, sd);
    }
    if (!ok) {
      cancelAll(driven);
      hasScrollTimeline = false;
      build();
      return;
    }
    root.setAttribute("data-hero-wipe", hasScrollTimeline ? "" : "manual");
    built = true;
  };

  const buildPark = () => {
    const stage = q<HTMLElement>(".portfolio-about .about-stage");
    const hold = q<HTMLElement>(".portfolio-about .about-hold");
    if (!stage || !hold) return;
    const kf = [{ translate: `0 ${-vh}px` }, { translate: "0 0" }];
    make(parkDriven, stage, kf, 0, vh, false);
    make(parkDriven, hold, kf, 0, vh, false, "::after");
  };

  const scrub = (list: Driven[], y: number) => {
    for (const d of list) {
      const p = clamp01((y - d.start) / Math.max(1, d.end - d.start));
      d.anim.currentTime = p * 1000;
    }
  };

  let rangesVerified = false;
  let rangeMisses = 0;
  const verifyRanges = () => {
    if (rangesVerified || !built || !hasScrollTimeline) return;
    const d = driven[0];
    if (!d || d.anim.pending) return;
    const ct = (d.anim.timeline?.currentTime ?? null) as unknown;
    const pct =
      typeof ct === "number"
        ? ct
        : ct && typeof (ct as { value?: unknown }).value === "number"
          ? (ct as { value: number }).value
          : null;
    if (pct == null) return;
    const se = document.scrollingElement || root;
    const offset = (pct / 100) * Math.max(1, se.scrollHeight - se.clientHeight);
    const expected = (offset - d.start) / Math.max(1, d.end - d.start);
    if (expected < 0.2 || expected > 0.9) return;
    const actual = d.anim.effect?.getComputedTiming().progress;
    if (actual != null && Math.abs(actual - expected) <= 0.1) {
      rangesVerified = true;
      return;
    }
    if (++rangeMisses < 2) return;
    rangesVerified = true;
    hasScrollTimeline = false;
    teardown();
    build();
  };

  let fadeShown = window.scrollY / vh < FADE_AT_VH;
  let fadeOpacity = fadeShown ? 1 : 0;
  let fadeFrom = fadeOpacity;
  let fadeTo = fadeOpacity;
  let fadeT0 = 0;
  let fadeDur = 0;
  let fadeRaf = 0;
  let scrubShift = 0;
  let lastShift = "";
  let phoneH = 0;
  let phoneClip = "";
  let lastClip = "";
  const measurePhone = () => {
    if (!isPhone) return;
    const s00 = document.getElementById("s00");
    const el = heroLayer();
    if (!s00 || !el) {
      phoneH = 0;
      return;
    }
    const h = s00.getBoundingClientRect().bottom + window.scrollY;
    phoneH = h > 0 ? h : 0;
    const trim = phoneH ? Math.max(0, el.offsetHeight - phoneH) : 0;
    phoneClip = trim >= 0.5 ? `inset(0 0 ${trim.toFixed(1)}px 0)` : "";
  };
  const setPhoneClip = (on: boolean) => {
    if (!isPhone) return;
    const el = heroLayer();
    const v = on ? phoneClip : "";
    if (!el || v === lastClip) return;
    lastClip = v;
    el.style.clipPath = v;
  };
  const writeFade = () => {
    const el = heroLayer();
    if (el) {
      const shift = scrubShift ? `translate3d(0, ${scrubShift.toFixed(1)}px, 0)` : "";
      if (shift !== lastShift) {
        lastShift = shift;
        el.style.transform = shift;
      }
      el.style.opacity = fadeOpacity >= 1 ? "" : fadeOpacity.toFixed(3);
      el.style.visibility = fadeOpacity <= 0 ? "hidden" : "";
    }
    setCulled(fadeOpacity <= 0);
  };
  const fadeLoop = (now: number) => {
    const t = fadeDur > 0 ? clamp01((now - fadeT0) / fadeDur) : 1;
    fadeOpacity = fadeFrom + (fadeTo - fadeFrom) * ease.out(t);
    if (t >= 1) fadeOpacity = fadeTo;
    writeFade();
    fadeRaf = t < 1 ? requestAnimationFrame(fadeLoop) : 0;
  };
  const startFade = (to: number) => {
    if (fadeTo === to && (fadeRaf || fadeOpacity === to)) return;
    fadeFrom = fadeOpacity;
    fadeTo = to;
    fadeT0 = performance.now();
    fadeDur = DUR.handoff * 1000 * Math.abs(to - fadeFrom);
    if (!fadeRaf) fadeRaf = requestAnimationFrame(fadeLoop);
  };
  const snapFade = () => {
    if (fadeRaf) cancelAnimationFrame(fadeRaf);
    fadeRaf = 0;
    scrubShift = 0;
    fadeOpacity = fadeTo = fadeFrom = fadeShown ? 1 : 0;
    writeFade();
  };

  const update = (force = false) => {
    const y = window.scrollY;
    if (!force && y === lastY) return;
    lastY = y;
    const ratio = y / vh;

    if (y > 0) heroHandoff.set("armed");

    const diving = ratio > IRIS_START_VH * 0.5;
    if (diving !== lastDiving) {
      lastDiving = diving;
      if (diving) root.setAttribute("data-hero-diving", "");
      else root.removeAttribute("data-hero-diving");
    }
    setPointer(diving ? "none" : "auto");

    if (irisMode()) {
      setPhoneClip(false);
      if (fadeRaf || fadeOpacity !== 1 || scrubShift) {
        fadeShown = true;
        snapFade();
        irisHidden = false;
      }
      const parkRange = ratio < TEARDOWN_VH;
      setPark(parkRange ? (cssPark ? "" : "manual") : null);
      if (!cssPark) {
        if (parkRange && parkDriven.length === 0) buildPark();
        else if (!parkRange && parkDriven.length) cancelAll(parkDriven);
        scrub(parkDriven, y);
      }

      const inRange = y > BUILD_MIN_PX && y < vh * TEARDOWN_VH;
      if (inRange && !built) build();
      else if (!inRange && built) teardown();
      if (built) {
        verifyRanges();
        if (!hasScrollTimeline) scrub(driven, y);
      }
      const hide = ratio >= (geo?.hideVh ?? IRIS_END_VH);
      heroState.wiping = built && !hide;
      if (hide || ratio >= IRIS_START_VH + (IRIS_END_VH - IRIS_START_VH) * (geo?.cueP ?? CUE_P)) heroHandoff.set("cue");
      setIrisHidden(hide);
      setCulled(irisHidden);
      setLayerPointer(irisHidden ? "none" : "auto");
    } else {
      const fromIris = built || irisHidden;
      if (built) teardown();
      if (parkDriven.length) cancelAll(parkDriven);
      setPark(null);
      setIrisHidden(false);
      setLayerPointer("none");
      heroState.wiping = false;
      if (fromIris) writeFade();
      if (phoneMode()) {
        if (fadeRaf) cancelAnimationFrame(fadeRaf);
        fadeRaf = 0;
        if (!phoneH) measurePhone();
        const H = phoneH || vh;
        const gone = y >= H;
        fadeOpacity = fadeFrom = fadeTo = gone ? 0 : 1;
        fadeShown = !gone;
        scrubShift = -Math.min(y, H);
        setPhoneClip(true);
        writeFade();
        if (gone || ratio >= SCRUB_FROM_VH + SCRUB_CUE_P * (SCRUB_TO_VH - SCRUB_FROM_VH)) heroHandoff.set("cue");
        return;
      }
      setPhoneClip(false);
      if (scrubMode()) {
        if (fadeRaf) cancelAnimationFrame(fadeRaf);
        fadeRaf = 0;
        const p = clamp01((ratio - SCRUB_FROM_VH) / (SCRUB_TO_VH - SCRUB_FROM_VH));
        fadeOpacity = fadeFrom = fadeTo = 1 - ease.inOutSine(p);
        if (p >= 1) fadeOpacity = fadeFrom = fadeTo = 0;
        fadeShown = p < 1;
        scrubShift = -SCRUB_SHIFT * Math.min(y, SCRUB_TO_VH * vh);
        writeFade();
        if (p >= SCRUB_CUE_P) heroHandoff.set("cue");
        return;
      }
      if (scrubShift) {
        scrubShift = 0;
        writeFade();
      }
      if (fadeShown && ratio >= FADE_AT_VH) fadeShown = false;
      else if (!fadeShown && ratio < FADE_SHOW_VH) fadeShown = true;
      if (!fadeShown) heroHandoff.set("cue");
      if (reducedMotion.value) {
        if (fadeRaf || fadeOpacity !== (fadeShown ? 1 : 0)) snapFade();
      } else {
        startFade(fadeShown ? 1 : 0);
      }
    }
  };

  const mirror = {
    get mode() {
      return irisMode() ? (hasScrollTimeline ? "iris" : "iris-manual") : "fade";
    },
    get r() {
      return window.scrollY / Math.max(1, vh);
    },
    get dive() {
      if (!irisMode()) return 0;
      return clamp01((this.r - IRIS_START_VH) / (IRIS_END_VH - IRIS_START_VH));
    },
    get opacity() {
      if (!irisMode()) return fadeOpacity;
      const d = this.dive;
      if (d >= 1 || irisHidden) return 0;
      const g = geo;
      if (!g || d <= 0) return 1;
      const R = g.cellEnd * IRIS_CELLS * Math.pow(d, g.k);
      return 1 - revealedFraction(g.sx, g.sy, R, g.w, g.vh);
    },
    get phase() {
      if (!irisMode()) {
        if (fadeRaf || (fadeOpacity > 0 && fadeOpacity < 1)) return "clearing";
        return fadeOpacity <= 0 ? "cleared" : "rest";
      }
      const r = this.r;
      if (r < IRIS_START_VH) return "rest";
      if (r < IRIS_END_VH && !irisHidden) return "dive";
      return "cleared";
    },
    get seed() {
      return geo
        ? { x: geo.sx, y: geo.sy, k: geo.k, cellEnd: geo.cellEnd, cueP: geo.cueP, hideVh: geo.hideVh }
        : null;
    },
  };
  Object.defineProperty(window, "__heroMotion", { configurable: true, value: mirror });

  if (!irisMode()) writeFade();
  else setCulled(false);
  if (window.scrollY > 0) heroHandoff.set("armed");

  let lenisAttached = false;
  const attachLenis = () => {
    if (lenisAttached) return;
    const lenis = getLenis();
    if (!lenis) return;
    lenisAttached = true;
    lenis.on("scroll", () => update());
  };
  const onScroll = () => {
    attachLenis();
    update();
  };
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  const onResize = () => {
    vh = window.innerHeight || 1;
    if (resizeTimer !== undefined) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (built) teardown();
      if (parkDriven.length) cancelAll(parkDriven);
      geo = measure();
      measurePhone();
      update(true);
    }, 120);
  };
  const onModeChange = () => {
    if (built) teardown();
    if (parkDriven.length) cancelAll(parkDriven);
    update(true);
  };

  const remeasure = () => {
    if (isPhone) {
      const h = phoneH;
      const c = phoneClip;
      measurePhone();
      if (phoneH !== h || phoneClip !== c) update(true);
    }
    const next = measure();
    if (!next) return;
    const g = geo;
    if (g && g.w === next.w && g.vh === next.vh && Math.abs(g.sx - next.sx) < 1.5 && Math.abs(g.sy - next.sy) < 1.5) return;
    if (built) teardown();
    geo = next;
    update(true);
  };
  ScrollTrigger.addEventListener("refresh", remeasure);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize, { passive: true });
  roomlessQ.addEventListener("change", onModeChange);
  narrowQ.addEventListener("change", onModeChange);
  compactQ.addEventListener("change", onModeChange);
  reducedMotion.subscribe(onModeChange);
  onScrollJump((ev) => {
    if (ev.phase !== "end" || ev.mode !== "cut") return;
    update(true);
    if (!irisMode() && !scrubMode() && !phoneMode()) snapFade();
  });
  window.addEventListener(
    "hero-composed",
    () => {
      heroHandoff.set("armed");
      requestAnimationFrame(() => {
        if (!built) geo = measure();
      });
      const roomImg = q<HTMLImageElement>(".portfolio-about .about-room");
      if (roomImg && !roomImg.complete) roomImg.addEventListener("load", remeasure, { once: true });
    },
    { once: true },
  );
  requestAnimationFrame(() => {
    attachLenis();
    update(true);
  });
}
