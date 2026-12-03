import { SEAM, SEAM_MQ } from "../motion";
import { claimOverlay, releaseOverlay } from "../seams/overlay";
import { mountSeam, type SeamCtx } from "../seams/seam";
import { seamBus } from "../seams/bus";
import { clamp01, lerp, seg } from "../seams/curves";
import type { SoftHold } from "../seams/softHold";
import { MAC_BEATS } from "../macintosh/macBeats";

const ORANGE = "#ff4f00";
const CORNER_PX = 140;
const LANE_CLEAR_PX = 24;
const RAMP = 0.2;
const cruise = (t: number) => {
  const v = 1 / (1 - RAMP);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (t < RAMP) return (v * t * t) / (2 * RAMP);
  if (t > 1 - RAMP) return 1 - (v * (1 - t) * (1 - t)) / (2 * RAMP);
  return v * (t - RAMP / 2);
};

type Pt = { x: number; y: number };
function denseTrace(pts: Pt[]): Pt[] {
  const dense: Pt[] = [pts[0]!];
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1]!;
    const c = pts[i]!;
    const p1 = pts[i + 1]!;
    const l0 = Math.hypot(c.x - p0.x, c.y - p0.y);
    const l1 = Math.hypot(p1.x - c.x, p1.y - c.y);
    const r = Math.min(CORNER_PX, l0 / 2, l1 / 2);
    if (!(r > 0.5)) {
      dense.push(c);
      continue;
    }
    const a = { x: c.x + ((p0.x - c.x) / l0) * r, y: c.y + ((p0.y - c.y) / l0) * r };
    const b = { x: c.x + ((p1.x - c.x) / l1) * r, y: c.y + ((p1.y - c.y) / l1) * r };
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      const u = 1 - t;
      dense.push({ x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y });
    }
  }
  dense.push(pts[pts.length - 1]!);
  return dense;
}

function screenPaced(dense: Pt[], budget: number) {
  const n = dense.length - 1;
  const len: number[] = [];
  const dy: number[] = [];
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(dense[i + 1]!.x - dense[i]!.x, dense[i + 1]!.y - dense[i]!.y);
    len.push(l);
    dy.push(l > 0 ? (dense[i + 1]!.y - dense[i]!.y) / l : 0);
  }
  const tau = (c: number, i: number) => len[i]! / (dy[i]! + Math.sqrt(dy[i]! * dy[i]! - 1 + c * c));
  const total = (c: number) => {
    let t = 0;
    for (let i = 0; i < n; i++) t += tau(c, i);
    return t;
  };
  let lo = 1;
  let hi = 1;
  if (total(1) > budget) {
    hi = 2;
    while (total(hi) > budget && hi < 64) hi *= 2;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (total(mid) > budget) lo = mid;
      else hi = mid;
    }
  }
  const c = hi;
  const cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i]! + tau(c, i));
  return cum;
}

function pacedPoint(dense: Pt[], cum: number[], f: number): Pt {
  const want = clamp01(f) * cum[cum.length - 1]!;
  for (let i = 1; i < dense.length; i++) {
    if (cum[i]! >= want) {
      const seg0 = cum[i]! - cum[i - 1]!;
      const t = seg0 > 0 ? (want - cum[i - 1]!) / seg0 : 0;
      return { x: lerp(dense[i - 1]!.x, dense[i]!.x, t), y: lerp(dense[i - 1]!.y, dense[i]!.y, t) };
    }
  }
  return dense[dense.length - 1]!;
}

export function mountMacRelay(opts: {
  hold: SoftHold;
  sticky: HTMLElement;
}): () => void {
  const { hold, sticky } = opts;
  const startFrac = 1 + MAC_BEATS.dotFadeLead;
  const endFrac = SEAM.relayDockAt;
  const a = MAC_BEATS.dotFadeLead / (startFrac - endFrac);

  let dot: HTMLElement | null = null;
  let lastP = 0;
  let start = 0;
  let workTop = 0;
  let n0: { x: number; y: number; size: number } | null = null;
  let stickyLeft = 0;
  let fallback = { x: 0, y: 0 };
  let laneMinX = -Infinity;
  let gapY = 0;
  let ctxRef: SeamCtx | null = null;
  let pathKey = "";
  let pathDense: Pt[] = [];
  let pathCum: number[] = [0];

  const work = () => document.querySelector<HTMLElement>(".portfolio-work");

  const draw = (p: number, ctx: SeamCtx) => {
    if (!dot) return;
    if (!n0 || p <= 0 || p >= 1) {
      dot.style.opacity = "0";
      return;
    }
    const s = start + p * ctx.len;
    const crt = seamBus.crtLocal ?? fallback;
    const wt = workTop - s;
    const S = { x: stickyLeft + crt.x, y: hold.stageTopAt(s) + crt.y - wt };
    const T = { x: n0.x, y: n0.y };
    const lane = Math.max(S.x, laneMinX);
    const w = cruise(seg(p, a, 1));
    const key = `${Math.round(S.x * 2)},${Math.round(S.y * 2)},${Math.round(lane * 2)},${Math.round(gapY * 2)},${Math.round(T.x * 2)},${Math.round(T.y * 2)},${Math.round(ctx.len)}`;
    if (key !== pathKey) {
      pathKey = key;
      pathDense = denseTrace([S, { x: lane, y: gapY }, { x: T.x, y: gapY }, T]);
      pathCum = screenPaced(pathDense, Math.max(1, (1 - a) * ctx.len));
    }
    const q = pacedPoint(pathDense, pathCum, w);
    const x = q.x;
    const y = q.y + wt;
    const size = w < 0.92 ? SEAM.relayPx : lerp(SEAM.relayPx, n0.size, seg(w, 0.92, 1));
    dot.style.transform = `translate3d(${(x - size / 2).toFixed(2)}px, ${(y - size / 2).toFixed(2)}px, 0) scale(${(size / SEAM.relayPx).toFixed(4)})`;
    dot.style.opacity = clamp01(seg(p, 0, a / 2)).toFixed(3);
  };

  return mountSeam({
    id: "projects-work",
    when: SEAM_MQ.fine,
    trigger: work,
    start: `top ${Math.round(startFrac * 100)}%`,
    end: `top ${Math.round(endFrac * 100)}%`,
    measure(ctx) {
      ctxRef = ctx;
      const el = work();
      const sy = window.scrollY;
      workTop = el ? el.getBoundingClientRect().top + sy : 0;
      start = workTop - startFrac * ctx.vh;
      const sr = sticky.getBoundingClientRect();
      stickyLeft = sr.left;
      fallback = { x: sticky.offsetWidth / 2, y: sticky.offsetHeight / 2 };
      const t = document.querySelector<HTMLElement>('[data-seam-target="work-node-0"]');
      const ledger = el?.querySelector<HTMLElement>(".work-ledger");
      const refTop = ledger ? ledger.getBoundingClientRect().top + sy : workTop;
      if (el && t) {
        const r = t.getBoundingClientRect();
        n0 = {
          x: r.left + r.width / 2,
          y: r.top + sy + r.height / 2 - refTop,
          size: Math.max(1, Math.min(r.width, r.height)),
        };
        const title = el.querySelector("h2");
        if (title) {
          const range = document.createRange();
          range.selectNodeContents(title);
          const tr = range.getBoundingClientRect();
          laneMinX = tr.width > 0 ? tr.right + LANE_CLEAR_PX + SEAM.relayPx / 2 : -Infinity;
        } else laneMinX = -Infinity;
        const head = el.querySelector("header") ?? title;
        const headBottom = head ? head.getBoundingClientRect().bottom + sy - refTop : n0.y - 4 * SEAM.relayPx;
        const row = t.closest("li");
        const rowTop = row ? row.getBoundingClientRect().top + sy - refTop : n0.y - 2 * SEAM.relayPx;
        gapY = Math.min((headBottom + rowTop) / 2, n0.y - SEAM.relayPx);
      } else n0 = null;
    },
    render(p, ctx) {
      lastP = p;
      draw(p, ctx);
    },
    activate(on) {
      if (on && n0) {
        dot = claimOverlay("projects-work");
        if (!dot) return;
        const st = dot.style;
        st.position = "absolute";
        st.left = "0";
        st.top = "0";
        st.width = `${SEAM.relayPx}px`;
        st.height = `${SEAM.relayPx}px`;
        st.background = ORANGE;
        st.borderRadius = "var(--radius-2xs)";
        st.boxShadow = "0 0 0 2px rgba(255,79,0,.25), 0 0 0 4px rgba(255,79,0,.12)";
        st.transformOrigin = "0 0";
        st.willChange = "transform, opacity";
        st.opacity = "0";
        if (ctxRef) draw(lastP, ctxRef);
      } else {
        dot = null;
        releaseOverlay("projects-work");
      }
    },
    final() {
    },
    reset() {
      dot = null;
      releaseOverlay("projects-work");
    },
  });
}
