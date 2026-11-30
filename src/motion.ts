export const DUR = {
  press: 0.12, fast: 0.18, base: 0.28, med: 0.4, morph: 0.42, slow: 0.54,
  handoff: 0.32, coverIn: 0.12, coverOut: 0.2,
} as const;
export const toMs = (s: number) => Math.round(s * 1000);
export const STAGGER = 0.06;
export const STAGGER_MAX_STEPS = 5;
export const REVEAL_LIFT_PX = 16;
export const CHROME_LIFT_PX = 8;

export const EASE_CSS = {
  out: "cubic-bezier(0.22, 1, 0.36, 1)",
  inOut: "cubic-bezier(0.65, 0, 0.35, 1)",
  in: "cubic-bezier(0.55, 0, 1, 0.45)",
  bounce: "cubic-bezier(0.34, 1.56, 0.64, 1)",
  soft: "cubic-bezier(0.2, 0.7, 0.2, 1)",
  entrance: "cubic-bezier(0.22, 0.61, 0.36, 1)",
  steps4: "steps(4, jump-end)",
} as const;

export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) { const e = sx(t) - x; const d = dx(t); if (Math.abs(e) < 1e-5) return sy(t); if (Math.abs(d) < 1e-6) break; t -= e / d; }
    let lo = 0, hi = 1; t = x;
    for (let i = 0; i < 20; i++) { const v = sx(t); if (Math.abs(v - x) < 1e-5) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
    return sy(t);
  };
}

export const ease = {
  linear: (t: number) => t,
  out: cubicBezier(0.22, 1, 0.36, 1),
  inOut: cubicBezier(0.65, 0, 0.35, 1),
  in: cubicBezier(0.55, 0, 1, 0.45),
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inCubic: (t: number) => t * t * t,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outQuart: (t: number) => 1 - (1 - t) ** 4,
  inQuad: (t: number) => t * t,
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t: number, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2,
  expoOut: (t: number) => Math.min(1, 1.001 - 2 ** (-10 * t)),
};
export const GSAP_EASE = { inOut: "power2.inOut", settle: "sine.inOut", out: "power3.out", in: "power2.in" } as const;

export const DECAY = {
  press: 40,
  snap: 24,
  fast: 18,
  follow: 12,
  standard: 10,
  soft: 6,
  lazy: 4,
} as const;
export const MAX_DT = 0.1;
export const clampDt = (dt: number) => Math.min(Math.max(dt, 0), MAX_DT);
export const damp = (cur: number, target: number, rate: number, dt: number) =>
  cur + (target - cur) * (1 - Math.exp(-rate * clampDt(dt)));
export const approach = (cur: number, target: number, maxPerSec: number, dt: number) => {
  const s = maxPerSec * clampDt(dt);
  return cur + Math.max(-s, Math.min(s, target - cur));
};
export function stepSpring(x: number, v: number, target: number, dt: number, omega: number, zeta = 1): [number, number] {
  let rem = clampDt(dt);
  while (rem > 0) {
    const h = Math.min(rem, 1 / 240);
    v += (-2 * zeta * omega * v - omega * omega * (x - target)) * h;
    x += v * h; rem -= h;
  }
  return [x, v];
}
export const SPRING = { dial: { omega: 20, zeta: 1 } } as const;

export const LENIS = { duration: 0.6, easing: ease.expoOut, smoothWheel: true, wheelMultiplier: 1, syncTouch: false, touchMultiplier: 1 } as const;
export const SCRUB = false as const;

export const SCROLL = {
  cutThresholdVh: 3,
  glide: { base: 0.4, perVh: 0.14, min: 0.45, max: 0.9, easing: ease.inOutCubic },
  nudge: { base: 0.3, perVh: 0.2, min: 0.3, max: 0.45, easing: ease.outCubic },
} as const;
export function presetDuration(dyPx: number, vh: number, p: { base: number; perVh: number; min: number; max: number }, maxOverride?: number) {
  const d = p.base + p.perVh * (Math.abs(dyPx) / Math.max(1, vh));
  return Math.min(maxOverride ?? p.max, Math.max(p.min, d));
}

export const HERO = {
  diveStartVh: 0.06, diveEndVh: 0.7,
  diveMinSec: 0.35,
  handoffVh: 0.78, showVh: 0.74,
  clearByVh: 0.98,
  hudRevealVh: 1.0,
} as const;

export const BREAKPOINT = { phone: 600, mobile: 768, narrow: 900 } as const;

const SHORT_LANDSCAPE = "(orientation: landscape) and (max-height: 500px)";
export const MQ = {
  phone: `(max-width: ${BREAKPOINT.mobile}px)`,
  shortLandscape: SHORT_LANDSCAPE,
  compact: `(max-width: ${BREAKPOINT.mobile}px), ${SHORT_LANDSCAPE}`,
  narrow: `(max-width: ${BREAKPOINT.narrow}px), ${SHORT_LANDSCAPE}`,
  roomless: `(max-width: ${BREAKPOINT.phone}px), ${SHORT_LANDSCAPE}`,
  finePointer: "(hover: hover) and (pointer: fine)",
  touchPrimary: "(hover: none) and (pointer: coarse)",
} as const;
export const matches = (q: string) => typeof window !== "undefined" && !!window.matchMedia?.(q).matches;

export const reducedMotion = (() => {
  const mq = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  let value = !!mq?.matches;
  const subs = new Set<(v: boolean) => void>();
  mq?.addEventListener?.("change", (e) => { value = e.matches; subs.forEach((f) => f(value)); });
  return { get value() { return value; }, subscribe(f: (v: boolean) => void) { subs.add(f); return () => { subs.delete(f); }; } };
})();
export const isCoarsePointer = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

export const SEAM = {
  overlayZ: 12,
  cell: 8,
  holdEdgeVh: 0.3,
  holdEdgeFrac: 0.4,
  relayDockAt: 0.28,
  relayPx: 12,
  irisCell: 16, irisCellPhone: 12, irisRimCells: 2,
  bootGapMs: 110,
  oneShotMs: 560,
} as const;

export const SEAM_MQ = {
  queries: [MQ.narrow, MQ.compact, MQ.touchPrimary] as readonly string[],
  motion: () => !reducedMotion.value,
  desk: () => !matches(MQ.narrow) && !reducedMotion.value,
  wide: () => !matches(MQ.compact) && !reducedMotion.value,
  fine: () => !matches(MQ.narrow) && !reducedMotion.value && !matches(MQ.touchPrimary),
} as const;
