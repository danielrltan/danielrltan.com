import { ScrollTrigger } from "gsap/ScrollTrigger";
import { DUR, HERO, MQ, SEAM, ease, reducedMotion } from "../motion";
import { bayer4, cellMask } from "../seams/pixel";
import { getLenis, onScrollJump } from "../scroll";
import { heroHandoff, heroState } from "./heroState";

const IRIS_START_VH = HERO.diveStartVh;
export const IRIS_END_VH = 0.9;
const SEED_Y_MIN = 0.2;
const SEED_Y_MAX = 0.8;
const NAME_GUARD_P = 1 / 3;
const K_MIN = 1.15;
const K_MAX = 1.8;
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

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();

type Geometry = {
  w: number;
  vh: number;
  sx: number;
  sy: number;
  cell: number;
  rw: number;
  rEnd: number;
  cols: number;
  rows: number;
  k: number;
  stageLeft: number;
  stageTop: number;
  cueP: number;
  hideVh: number;
};

function irisRadius(g: Geometry, d: number): number {
  return d <= 0 ? 0 : g.rEnd * Math.pow(Math.min(1, d), g.k);
}

function holePath(g: Geometry, R: number): string {
  const open = R - g.rw;
  if (open <= 0) return "";
  const { cell, sx, sy } = g;
  let out = `M0 0H${f1(g.w)}V${f1(g.vh)}H0Z`;
  let runA = 0;
  let runB = -1;
  let runJ0 = 0;
  let runJ1 = 0;
  const flush = () => {
    if (runB < runA) return;
    out += `M${runA * cell} ${runJ0 * cell}H${(runB + 1) * cell}V${(runJ1 + 1) * cell}H${runA * cell}Z`;
  };
  for (let j = 0; j < g.rows; j++) {
    const dy = (j + 0.5) * cell - sy;
    let a = 0;
    let b = -1;
    if (Math.abs(dy) <= open) {
      const half = Math.sqrt(open * open - dy * dy);
      a = Math.max(0, Math.ceil((sx - half) / cell - 0.5));
      b = Math.min(g.cols - 1, Math.floor((sx + half) / cell - 0.5));
    }
    if (b >= a && runB >= runA && a === runA && b === runB && j === runJ1 + 1) {
      runJ1 = j;
      continue;
    }
    flush();
    runA = a;
    runB = b;
    runJ0 = runJ1 = j;
  }
  flush();
  return `path(evenodd, "${out}")`;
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
    const cell = compactQ.matches ? SEAM.irisCellPhone : SEAM.irisCell;
    const rw = SEAM.irisRimCells * cell;
    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(vh / cell);
    const rFar = Math.max(
      Math.hypot(sx, sy),
      Math.hypot(cols * cell - sx, sy),
      Math.hypot(sx, rows * cell - sy),
      Math.hypot(cols * cell - sx, rows * cell - sy),
    );
    const rEnd = rFar + rw;
    const nx = Math.max(L, Math.min(sx, R));
    const ny = Math.max(T, Math.min(sy, B));
    const dist = Math.hypot(sx - nx, sy - ny);
    const allowed = dist * 0.92 + rw - cell * Math.SQRT1_2;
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
    return {
      w,
      vh,
      sx,
      sy,
      cell,
      rw,
      rEnd,
      cols,
      rows,
      k,
      stageLeft,
      stageTop,
      cueP,
      hideVh: IRIS_END_VH,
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

  let lastHole = "";
  let lastRimKey = "";
  const rimCanvas = () => q<HTMLCanvasElement>("canvas.hero-iris-rim");
  const clearIris = () => {
    const layer = heroLayer();
    if (layer && lastHole) layer.style.removeProperty("clip-path");
    lastHole = "";
    if (lastRimKey) {
      const c = rimCanvas();
      const ctx = c?.getContext("2d");
      if (c && ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, c.width, c.height);
      }
    }
    lastRimKey = "";
  };
  const drawIris = (y: number) => {
    const g = geo;
    const layer = heroLayer();
    if (!g || !layer) return;
    const d = clamp01((y / vh - IRIS_START_VH) / (IRIS_END_VH - IRIS_START_VH));
    const R = irisRadius(g, d);
    const hole = holePath(g, R);
    if (hole !== lastHole) {
      lastHole = hole;
      if (hole) layer.style.clipPath = hole;
      else layer.style.removeProperty("clip-path");
    }
    const c = rimCanvas();
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(g.w * dpr);
    const ch = Math.round(g.vh * dpr);
    const key = `${cw}x${ch}:${Math.round(R * 2)}`;
    if (key === lastRimKey) return;
    lastRimKey = key;
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    if (R <= 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { cell, rw, sx, sy } = g;
    cellMask(ctx, {
      w: g.cols * cell,
      h: g.rows * cell,
      cell,
      color: [255, 255, 255],
      state: (i, j) => {
        const t = (R - Math.hypot((i + 0.5) * cell - sx, (j + 0.5) * cell - sy)) / rw;
        return t > 0 && t < 1 && bayer4(i & 3, j & 3) / 16 < t ? 2 : 0;
      },
    });
  };

  const teardown = () => {
    cancelAll(driven);
    clearIris();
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
    const stage = q<HTMLElement>(".portfolio-about .about-stage");
    const s = IRIS_START_VH * vh;
    const e = IRIS_END_VH * vh;
    const sd = hasScrollTimeline;

    comp.style.transformOrigin = `${f1(g.sx)}px ${f1(g.sy)}px`;
    let ok = make(driven, comp, [{ scale: "1", easing: PUSH_EASE }, { scale: String(HERO_PUSH) }], s, e, sd);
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
        drawIris(y);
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
      return 1 - revealedFraction(g.sx, g.sy, Math.max(0, irisRadius(g, d) - g.rw), g.w, g.vh);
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
        ? { x: geo.sx, y: geo.sy, k: geo.k, cell: geo.cell, rEnd: geo.rEnd, cueP: geo.cueP, hideVh: geo.hideVh }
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
