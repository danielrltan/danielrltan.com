import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  DUR,
  LENIS,
  MQ,
  SCROLL,
  matches,
  presetDuration,
  reducedMotion,
} from "./motion";
import { SECTION_REGISTRY } from "./sectionRegistry";
import { isHoldTrigger } from "./seams/holds";

gsap.registerPlugin(ScrollTrigger);

export type ScrollMode = "auto" | "smooth" | "cut";
export interface ScrollOpts {
  preset?: "glide" | "nudge" | "jump";
  mode?: ScrollMode;
  cover?: boolean;
  duration?: number;
  maxDuration?: number;
  easing?: (t: number) => number;
  immediate?: boolean;
  force?: boolean;
  lock?: boolean;
  offset?: number;
  onComplete?: () => void;
}
export interface ScrollJumpEvent {
  phase: "start" | "end";
  mode: "smooth" | "cut";
  from: number;
  to: number;
}

let lenisInstance: Lenis | null = null;
let coreInstalled = false;
let nativeMode = false;

export function getLenis(): Lenis | null {
  return lenisInstance;
}

export function ensureLenis(): void {
  if (coreInstalled || typeof window === "undefined") return;
  coreInstalled = true;
  if (matches(MQ.touchPrimary)) {
    nativeMode = true;
  } else {
    createLenis();
  }

  applyLocks();

  const html = document.documentElement;
  let lastLoading = html.classList.contains("loading-active");
  if (lastLoading) lockScroll("loader");
  new MutationObserver(() => {
    const now = html.classList.contains("loading-active");
    if (now === lastLoading) return;
    lastLoading = now;
    if (now) lockScroll("loader");
    else unlockScroll("loader");
  }).observe(html, { attributes: true, attributeFilter: ["class"] });
}

function createLenis(): void {
  const lenis = new Lenis({
    ...LENIS,
    smoothWheel: LENIS.smoothWheel && !reducedMotion.value,
  });
  lenisInstance = lenis;
  lenis.scrollTo(0, { immediate: true });
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);

  reducedMotion.subscribe((v) => {
    lenis.options.smoothWheel = LENIS.smoothWheel && !v;
  });

  ScrollTrigger.addEventListener("refresh", () => lenis.resize());
}

const locks = new Set<string>();

const blockTouchScroll = (e: TouchEvent) => {
  if (e.cancelable) e.preventDefault();
};
let touchGuard = false;

function applyLocks() {
  const locked = locks.size > 0;
  if (lenisInstance) {
    if (locked) lenisInstance.stop();
    else lenisInstance.start();
  }
  if (nativeMode && typeof window !== "undefined") {
    if (locked) activeTween?.cancel();
    if (locked !== touchGuard) {
      touchGuard = locked;
      if (locked) window.addEventListener("touchmove", blockTouchScroll, { passive: false });
      else window.removeEventListener("touchmove", blockTouchScroll);
    }
  }
  if (typeof document !== "undefined") {
    document.documentElement.style.overflow = locked ? "hidden" : "";
  }
}

interface Tween {
  cancel(): void;
}
let activeTween: Tween | null = null;

function nativeTween(
  y: number,
  duration: number,
  easing: (t: number) => number,
  lock: boolean,
  onArrive: () => void,
): Tween {
  activeTween?.cancel();
  const from = window.scrollY;
  const t0 = performance.now();
  let raf = 0;
  let live = true;
  const inputs = lock ? ["touchstart"] : ["touchstart", "wheel", "keydown"];
  const tween: Tween = {
    cancel() {
      if (!live) return;
      live = false;
      cancelAnimationFrame(raf);
      for (const t of inputs) window.removeEventListener(t, takeOver, true);
      if (activeTween === tween) activeTween = null;
    },
  };
  const takeOver = () => tween.cancel();
  const step = (now: number) => {
    if (!live) return;
    const t = duration > 0 ? Math.min(1, (now - t0) / (duration * 1000)) : 1;
    window.scrollTo(0, from + (y - from) * easing(t));
    if (t >= 1) {
      tween.cancel();
      onArrive();
      return;
    }
    raf = requestAnimationFrame(step);
  };
  for (const t of inputs) window.addEventListener(t, takeOver, { passive: true, capture: true });
  activeTween = tween;
  raf = requestAnimationFrame(step);
  return tween;
}

export function lockScroll(reason: string): void {
  if (locks.has(reason)) return;
  locks.add(reason);
  if (locks.size === 1) applyLocks();
}

export function unlockScroll(reason: string): void {
  if (!locks.delete(reason)) return;
  if (locks.size === 0) applyLocks();
}

export function isScrollLocked(): boolean {
  return locks.size > 0;
}

const jumpSubs = new Set<(e: ScrollJumpEvent) => void>();

export function onScrollJump(cb: (e: ScrollJumpEvent) => void): () => void {
  jumpSubs.add(cb);
  return () => {
    jumpSubs.delete(cb);
  };
}

function emit(e: ScrollJumpEvent) {
  jumpSubs.forEach((f) => {
    try {
      f(e);
    } catch (err) {
      console.error(err);
    }
  });
}

let coverEl: HTMLDivElement | null = null;
function getCover(): HTMLDivElement {
  if (!coverEl || !coverEl.isConnected) {
    coverEl = document.createElement("div");
    coverEl.className = "scroll-cover";
    coverEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(coverEl);
    void coverEl.offsetWidth;
  }
  return coverEl;
}

const COVER_IN_SAFETY_MS = 50;

function coverOpaque(el: HTMLElement): Promise<void> {
  if (getComputedStyle(el).opacity === "1") return Promise.resolve();
  return new Promise<void>((resolve) => {
    let timer = 0;
    const done = () => {
      el.removeEventListener("transitionend", onEnd);
      window.clearTimeout(timer);
      resolve();
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target === el && e.propertyName === "opacity") done();
    };
    el.addEventListener("transitionend", onEnd);
    timer = window.setTimeout(done, DUR.coverIn * 1000 + COVER_IN_SAFETY_MS);
  });
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function currentY(): number {
  return lenisInstance ? lenisInstance.animatedScroll : window.scrollY;
}

function maxY(): number {
  if (lenisInstance) return lenisInstance.limit;
  const d = document.documentElement;
  return Math.max(0, d.scrollHeight - window.innerHeight);
}

function docTop(el: Element): number {
  const parent = el.parentElement;
  const box = parent && parent.classList.contains("pin-spacer") ? parent : el;
  return box.getBoundingClientRect().top + window.scrollY;
}

function resolveY(target: number | HTMLElement, offset = 0): number {
  const y = typeof target === "number" ? target : docTop(target);
  return Math.min(maxY(), Math.max(0, y + offset));
}

let settleActiveSmooth: (() => void) | null = null;

let scrollSeq = 0;
let coverOwner = 0;

function cutNow(y: number, from: number) {
  activeTween?.cancel();
  if (lenisInstance) lenisInstance.scrollTo(y, { immediate: true, force: true });
  else window.scrollTo(0, y);
  ScrollTrigger.update();
  emit({ phase: "end", mode: "cut", from, to: y });
}

export function scrollToY(target: number | HTMLElement, opts: ScrollOpts = {}): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  settleActiveSmooth?.();
  const seq = ++scrollSeq;
  const presetName = opts.preset ?? "glide";
  const preset = presetName === "nudge" ? SCROLL.nudge : SCROLL.glide;
  const from = currentY();
  const y = resolveY(target, opts.offset);
  const dy = y - from;
  const vh = window.innerHeight || 1;

  let mode: ScrollMode = opts.mode ?? (presetName === "jump" ? "auto" : "smooth");
  let cover = opts.cover ?? true;
  if (opts.immediate) {
    mode = "cut";
    cover = false;
  }
  if (reducedMotion.value) {
    mode = "cut";
    cover = false;
  }
  if (mode === "auto") {
    mode = Math.abs(dy) > SCROLL.cutThresholdVh * vh ? "cut" : "smooth";
  }
  if (mode === "smooth" && isScrollLocked()) {
    mode = "cut";
    cover = false;
  }

  if (mode === "cut") {
    if (!cover) {
      cutNow(y, from);
      opts.onComplete?.();
      return Promise.resolve();
    }
    return (async () => {
      const el = getCover();
      coverOwner = seq;
      el.classList.add("is-on");
      await coverOpaque(el);
      await nextFrame();
      if (seq !== scrollSeq) {
        if (coverOwner === seq) el.classList.remove("is-on");
        return;
      }
      const reason = `jump:${seq}`;
      lockScroll(reason);
      try {
        cutNow(resolveY(target, opts.offset), from);
        await nextFrame();
        await nextFrame();
      } finally {
        unlockScroll(reason);
        if (coverOwner === seq) el.classList.remove("is-on");
      }
      if (seq === scrollSeq) opts.onComplete?.();
    })();
  }

  const duration =
    opts.duration ?? presetDuration(dy, vh, preset, opts.maxDuration);
  const easing = opts.easing ?? preset.easing;
  emit({ phase: "start", mode: "smooth", from, to: y });
  if (!lenisInstance && !nativeMode) {
    window.scrollTo(0, y);
    ScrollTrigger.update();
    emit({ phase: "end", mode: "smooth", from, to: y });
    opts.onComplete?.();
    return Promise.resolve();
  }
  const lenis = lenisInstance;
  return new Promise<void>((resolve) => {
    let done = false;
    let timer = 0;
    let tween: Tween | null = null;
    const finish = (arrived: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      tween?.cancel();
      if (settleActiveSmooth === settle) settleActiveSmooth = null;
      emit({ phase: "end", mode: "smooth", from, to: y });
      if (arrived) opts.onComplete?.();
      resolve();
    };
    const atTarget = () => Math.abs(currentY() - y) <= 1;
    const settle = () => finish(atTarget());
    timer = window.setTimeout(settle, (duration + 0.25) * 1000);
    settleActiveSmooth = settle;
    if (!lenis) {
      tween = nativeTween(y, duration, easing, opts.lock ?? false, () => finish(true));
      return;
    }
    lenis.scrollTo(y, {
      duration,
      easing,
      force: opts.force ?? true,
      lock: opts.lock ?? false,
      onComplete: () => finish(true),
    });
  });
}

export function jumpToSection(which: number | string, opts: ScrollOpts = {}): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  const entry =
    typeof which === "number"
      ? SECTION_REGISTRY[which]
      : SECTION_REGISTRY.find((e) => e.label.toLowerCase() === which.toLowerCase());
  if (!entry) return Promise.resolve();
  const el = document.querySelector<HTMLElement>(entry.selector);
  if (!el) return Promise.resolve();
  const progress = Number(el.dataset.jumpProgress ?? entry.jumpProgress);
  const st = entry.pinId ? ScrollTrigger.getById(entry.pinId) : undefined;
  const y =
    st && Number.isFinite(progress)
      ? st.start + progress * (st.end - st.start)
      : docTop(el) - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0);
  return scrollToY(y, { preset: "jump", ...opts });
}

export function panScrollTo(y: number): void {
  if (typeof window === "undefined") return;
  ensureLenis();
  activeTween?.cancel();
  if (lenisInstance) {
    lenisInstance.scrollTo(y, { immediate: true });
  } else {
    window.scrollTo(0, y);
  }
}

function domOrder(a: ScrollTrigger, b: ScrollTrigger): number {
  const pa = a.vars.refreshPriority ?? 0;
  const pb = b.vars.refreshPriority ?? 0;
  if (pa !== pb) return pb - pa;
  const ca = a.vars.containerAnimation ? 1 : 0;
  const cb = b.vars.containerAnimation ? 1 : 0;
  if (ca !== cb) return ca - cb;
  const ea = a.trigger && a.trigger.isConnected ? a.trigger : null;
  const eb = b.trigger && b.trigger.isConnected ? b.trigger : null;
  if (!ea || !eb) return ea ? -1 : eb ? 1 : 0;
  if (ea === eb) return 0;
  const pos = ea.compareDocumentPosition(eb);
  if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
  if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
  return 0;
}

interface SectionGeom {
  top: number;
  pin: number;
}
type Geom = Array<SectionGeom | null>;
interface BeatLoc {
  i: number;
  seg: "pin" | "rest";
  f: number;
  s: number;
  srcPin: number;
  tailVh: number | null;
}
const TAIL_VH = 1;

const RESTORE_WINDOW_MS = 2000;

function measureGeom(): Geom {
  return SECTION_REGISTRY.map((e) => {
    const el = document.querySelector<HTMLElement>(e.selector);
    if (!el) return null;
    const st = e.pinId ? ScrollTrigger.getById(e.pinId) : undefined;
    const pin = st && (st.pin || isHoldTrigger(st)) ? Math.max(0, st.end - st.start) : 0;
    return { top: docTop(el), pin };
  });
}

function span(g: Geom, i: number, max: number) {
  const a = g[i]!;
  let next = max;
  for (let j = i + 1; j < g.length; j++) {
    const b = g[j];
    if (b) {
      next = b.top;
      break;
    }
  }
  const pinEnd = a.top + a.pin;
  return { top: a.top, pin: a.pin, pinEnd, next: Math.max(next, pinEnd) };
}

function locateBeat(y: number, g: Geom, max: number, vh: number): BeatLoc | null {
  let i = -1;
  g.forEach((a, k) => {
    if (a && a.top <= y + 0.5) i = k;
  });
  if (i < 0) return null;
  const sp = span(g, i, max);
  const s = (y - sp.top) / Math.max(1, sp.next - sp.top);
  if (sp.pin > 0 && y <= sp.pinEnd) return { i, seg: "pin", f: (y - sp.top) / sp.pin, s, srcPin: sp.pin, tailVh: null };
  const rest = sp.next - sp.pinEnd;
  const tail = (sp.next - y) / Math.max(1, vh);
  return {
    i,
    seg: "rest",
    f: rest > 0 ? (y - sp.pinEnd) / rest : 0,
    s,
    srcPin: sp.pin,
    tailVh: sp.pin === 0 && sp.next < max && tail < TAIL_VH ? tail : null,
  };
}

function resolveBeat(loc: BeatLoc, g: Geom, max: number): number | null {
  if (!g[loc.i]) return null;
  const sp = span(g, loc.i, max);
  if (loc.seg === "pin") {
    return sp.pin > 0 ? sp.top + loc.f * sp.pin : sp.top + loc.s * (sp.next - sp.top);
  }
  if (loc.srcPin === 0 && sp.pin > 0) return sp.top + loc.s * (sp.next - sp.top);
  if (loc.tailVh != null && sp.pin === 0) return Math.max(sp.top, sp.next - loc.tailVh * window.innerHeight);
  return sp.pinEnd + loc.f * (sp.next - sp.pinEnd);
}

function docMax(): number {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

let geomCache: { w: number; h: number; max: number; geom: Geom } | null = null;
let stableY = 0;
let inputSinceResize = false;
let restoreIntent: { loc: BeatLoc; until: number; seq: number } | null = null;

function viewportChanged(): boolean {
  if (!geomCache) return false;
  if (window.innerWidth !== geomCache.w) return true;
  if (window.innerHeight === geomCache.h) return false;
  return !window.matchMedia("(pointer: coarse)").matches;
}

function hasJumpLock(): boolean {
  for (const r of locks) if (r.startsWith("jump:")) return true;
  return false;
}

function installRefreshDiscipline() {
  const st = ScrollTrigger as unknown as { __danSort?: boolean };
  if (typeof window === "undefined" || st.__danSort) return;
  st.__danSort = true;

  const baseSort = ScrollTrigger.sort.bind(ScrollTrigger);
  ScrollTrigger.sort = ((func?: (a: ScrollTrigger, b: ScrollTrigger) => number) =>
    baseSort(func ?? domOrder)) as typeof ScrollTrigger.sort;

  ScrollTrigger.addEventListener("refreshInit", () => {
    ScrollTrigger.sort();
    const now = performance.now();
    if (geomCache && viewportChanged()) {
      const loc = inputSinceResize ? null : locateBeat(stableY, geomCache.geom, geomCache.max, geomCache.h);
      restoreIntent = loc ? { loc, until: now + RESTORE_WINDOW_MS, seq: scrollSeq } : null;
    } else if (restoreIntent && (now > restoreIntent.until || restoreIntent.seq !== scrollSeq)) {
      restoreIntent = null;
    }
  });

  ScrollTrigger.addEventListener("refresh", () => {
    const geom = measureGeom();
    const intent = restoreIntent;
    if (
      intent &&
      performance.now() <= intent.until &&
      intent.seq === scrollSeq &&
      !settleActiveSmooth &&
      !hasJumpLock()
    ) {
      lenisInstance?.resize();
      const y = resolveBeat(intent.loc, geom, docMax());
      if (y != null) {
        const to = Math.round(Math.min(maxY(), Math.max(0, y)));
        const from = currentY();
        if (Math.abs(to - from) > 1) cutNow(to, from);
      }
    }
    geomCache = { w: window.innerWidth, h: window.innerHeight, max: docMax(), geom };
    stableY = window.scrollY;
    inputSinceResize = false;
  });

  window.addEventListener(
    "scroll",
    () => {
      if (geomCache && window.innerWidth === geomCache.w && window.innerHeight === geomCache.h) {
        stableY = window.scrollY;
      }
    },
    { passive: true },
  );
  const onInput = () => {
    restoreIntent = null;
    if (viewportChanged()) inputSinceResize = true;
  };
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) {
    window.addEventListener(type, onInput, { passive: true, capture: true });
  }
}
installRefreshDiscipline();

if (typeof window !== "undefined") {
  (window as unknown as { __scroll?: unknown }).__scroll = {
    scrollToY,
    jumpToSection,
    getLenis,
    isScrollLocked,
    onScrollJump,
    ScrollTrigger,
  };
}
