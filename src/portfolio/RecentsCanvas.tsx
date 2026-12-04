import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { lockScroll, unlockScroll } from "../scroll";
import { MQ, SEAM, matches, reducedMotion } from "../motion";
import { bayer4, cellMask, seg } from "../seams";
import { RECENTS_TAGS } from "./recentsTags";
import { cssG2Radius, g2RoundRectPath } from "../g2/canvas";

interface Photo {
  src: string;
  w: number;
  h: number;
  tag: string;
}

interface Props {
  progressRef: React.MutableRefObject<number>;
  panPxRef: React.MutableRefObject<number>;
  irisRef: React.MutableRefObject<number>;
  wakeRef: React.MutableRefObject<(() => void) | null>;
}

const COLS = 6;
const SEED = 7;
const SCROLL_TRAVEL_VH = 0.92;
const IDLE_V = { x: -0.018, y: -0.011 };
const IDLE_MS = 2400;
const DRAG_SLOP = 6;
const MAX_FLING = 4.5;

interface Item {
  i: number;
  y: number;
  h: number;
}
interface Col {
  items: Item[];
  period: number;
  off: number;
  drift: number;
}
interface Hit {
  x: number;
  y: number;
  w: number;
  h: number;
  i: number;
  key: string;
  rot?: number;
  r?: number;
}

function insideHit(r: Hit, x: number, y: number): boolean {
  let lx = x - (r.x + r.w / 2);
  let ly = y - (r.y + r.h / 2);
  if (r.rot) {
    const c = Math.cos(r.rot);
    const s = Math.sin(r.rot);
    const ux = c * lx + s * ly;
    ly = -s * lx + c * ly;
    lx = ux;
  }
  const hx = r.w / 2;
  const hy = r.h / 2;
  if (Math.abs(lx) > hx || Math.abs(ly) > hy) return false;
  const rr = Math.min(r.r ?? 0, hx, hy);
  if (rr <= 0) return true;
  const qx = Math.abs(lx) - (hx - rr);
  const qy = Math.abs(ly) - (hy - rr);
  if (qx <= 0 || qy <= 0) return true;
  const ax = qx / rr;
  const ay = qy / rr;
  return ax * ax * ax * ax + ay * ay * ay * ay <= 1;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function makeRng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

type RGB = [number, number, number];
const BG_FALLBACK: RGB = [238, 240, 243];

function toRGB(css: string, fallback: RGB): RGB {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return fallback;
  c.fillStyle = "#000";
  c.fillStyle = css;
  const v = String(c.fillStyle);
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(v);
  return m ? [+m[1], +m[2], +m[3]] : fallback;
}

interface RecentsDebug {
  iris: number;
  coveredCells: number;
  whiteCells: number;
  totalCells: number;
  cell: number;
  seedX: number;
  seedY: number;
  camY: number;
}
declare global {
  interface Window {
    __recents?: RecentsDebug;
  }
}

export const RecentsCanvas = memo(function RecentsCanvas({ progressRef, panPxRef, irisRef, wakeRef }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const openRef = useRef<number | null>(null);
  openRef.current = open;
  const fromRectRef = useRef<Hit | null>(null);
  const rectsRef = useRef<Hit[]>([]);
  const wakeLoopRef = useRef<() => void>(() => {});

  useEffect(() => {
    let cancelled = false;
    fetch("/photos/manifest.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !Array.isArray(d)) return;
        setPhotos(
          d
            .filter((p: Partial<Photo>) => p && p.src && p.w && p.h)
            .map((p: Photo) => ({
              src: p.src,
              w: p.w,
              h: p.h,
              tag: RECENTS_TAGS[p.src.split("/").pop() ?? ""] ?? "",
            })),
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const openFocus = useCallback((i: number, from: Hit | null) => {
    fromRectRef.current = from;
    setOpen(i);
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current;
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    const N = photos.length;
    if (!wrap || !cv || !ctx || N === 0) return;
    const reduced = reducedMotion.value;

    const ready: boolean[] = new Array(N).fill(false);
    let decodeRaf = 0;
    const imgs = photos.map((p, i) => {
      const im = new Image();
      im.decoding = "async";
      im.src = p.src;
      im.decode()
        .then(() => {
          ready[i] = true;
          dirty = true;
          if (!decodeRaf) decodeRaf = requestAnimationFrame(() => {
            decodeRaf = 0;
            wake();
          });
        })
        .catch(() => {});
      return im;
    });

    const rnd0 = makeRng(SEED);
    const order = photos.map((_, i) => i).sort(() => rnd0() - 0.5);

    let W = 0;
    let H = 0;
    let dpr = 1;
    let colW = 200;
    let gap = 14;
    let cols: Col[] = [];
    let bg = "#eef0f3";
    let ghost = "#d8dade";
    let accent = "#ff4f00";
    let chipFont = '600 11px "Zalando Sans SemiExpanded", system-ui, sans-serif';
    let photoR = 15;
    let chipR = 7;
    let cell: number = SEAM.irisCell;
    let gridCols = 0;
    let gridRows = 0;
    let seedX = 0;
    let seedY = 0;
    let bgRGB: RGB = BG_FALLBACK;
    let rFar = 0;

    function layout() {
      const r = wrap!.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width));
      H = Math.max(1, Math.round(r.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv!.width = Math.round(W * dpr);
      cv!.height = Math.round(H * dpr);
      const phone = W < 600;
      colW = phone ? 124 : Math.round(Math.min(230, Math.max(170, W / 7.2)));
      gap = phone ? 7 : 14;
      const cs = getComputedStyle(wrap!);
      bg = cs.getPropertyValue("--bg-page").trim() || bg;
      ghost = cs.getPropertyValue("--bg-deep").trim() || ghost;
      accent = cs.getPropertyValue("--accent").trim() || accent;
      chipFont = `600 11px ${cs.getPropertyValue("--font-mono").trim() || "system-ui, sans-serif"}`;
      photoR = cssG2Radius(cs, phone ? "--radius-xs" : "--radius-sm", phone ? 7 : 15);
      chipR = cssG2Radius(cs, "--radius-xs", 7);
      bgRGB = toRGB(bg, BG_FALLBACK);
      cell = matches(MQ.compact) ? SEAM.irisCellPhone : SEAM.irisCell;
      gridCols = Math.ceil(W / cell);
      gridRows = Math.ceil(H / cell);
      seedX = W / 2;
      seedY = H / 2;
      if (matches(MQ.compact)) {
        seedX = W / 2;
        seedY = Math.min(seedY, Math.round(window.innerHeight * 0.22));
      }
      rFar = Math.max(
        Math.hypot(seedX, seedY),
        Math.hypot(gridCols * cell - seedX, seedY),
        Math.hypot(seedX, gridRows * cell - seedY),
        Math.hypot(gridCols * cell - seedX, gridRows * cell - seedY),
      );
      const rnd = makeRng(SEED);
      cols = Array.from({ length: COLS }, (_, c) => {
        const items: Item[] = [];
        let y = 0;
        for (let k = c; k < N; k += COLS) {
          const i = order[k];
          const p = photos[i];
          const h = Math.round((colW * p.h) / p.w);
          items.push({ i, y, h });
          y += h + gap;
        }
        const period = Math.max(y, 1);
        return { items, period, off: Math.round(rnd() * period), drift: 1 + (rnd() - 0.5) * 0.14 };
      });
      dirty = true;
    }

    let px = 0;
    let py = 0;
    let vx = 0;
    let vy = 0;
    let zoom = 1;
    let zoomT = 1;
    let warp = 0;
    let warpT = 0;
    let tilt = 0;
    let lastWarpVar = -1;
    let dragging = false;
    let idleSince = performance.now();
    let hoverKey = "";
    let ownsCursor = false;
    let dirty = true;
    let lastProgress = progressRef.current;
    let lastIris = -1;

    const irisOpen = () => reducedMotion.value || irisRef.current >= 1;
    let irisR = 0;
    const rim = () => SEAM.irisRimCells * cell;
    function setIris() {
      const q = seg(irisRef.current, 0.5, 1);
      irisR = (rFar + rim()) * Math.pow(q, 1.3);
    }
    function irisState(i: number, j: number): 0 | 1 | 2 {
      const rw = rim();
      const t = (irisR - Math.hypot((i + 0.5) * cell - seedX, (j + 0.5) * cell - seedY)) / rw;
      if (t >= 1) return 0;
      if (t <= 0) return 1;
      return bayer4(i & 3, j & 3) / 16 < t ? 2 : 1;
    }
    function coveredAt(x: number, y: number) {
      if (irisOpen()) return false;
      setIris();
      return irisState(Math.floor(x / cell), Math.floor(y / cell)) !== 0;
    }
    let kbFocus = false;
    function centreTarget(rects: Hit[]): Hit | undefined {
      let best: Hit | undefined;
      let bestD = Infinity;
      for (const r of rects) {
        const x = r.x + r.w / 2;
        const y = r.y + r.h / 2;
        if (coveredAt(x, y)) continue;
        const d = Math.hypot(x - seedX, y - seedY);
        if (d < bestD) {
          bestD = d;
          best = r;
        }
      }
      return best;
    }
    const debug: RecentsDebug = {
      iris: 1,
      coveredCells: 0,
      whiteCells: 0,
      totalCells: 0,
      cell,
      seedX: 0,
      seedY: 0,
      camY: 0,
    };
    window.__recents = debug;

    function draw() {
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.globalAlpha = 1;
      ctx!.fillStyle = bg;
      ctx!.fillRect(0, 0, W, H);
      const cx = W / 2;
      const cy = H / 2;
      const R2 = cx * cx + cy * cy;
      const rects: Hit[] = [];
      const draws: Array<Hit & { mx: number; my: number; rot: number; r2: number }> = [];
      const pitch = colW + gap;
      const travel = panPxRef.current > 0 ? panPxRef.current : H * SCROLL_TRAVEL_VH;
      const camY = (progressRef.current - 0.5) * travel;
      const yCam = py - camY;
      const c0 = Math.floor((-px - colW * 2) / pitch);
      const c1 = Math.ceil((W - px + colW * 2) / pitch);
      for (let cg = c0; cg <= c1; cg++) {
        const c = ((cg % COLS) + COLS) % COLS;
        const col = cols[c];
        if (!col || col.items.length === 0) continue;
        const tile = Math.floor(cg / COLS);
        const yoff = col.off + tile * col.period * 0.37 + yCam * col.drift;
        const x0 = cg * pitch + px;
        const k0 = Math.floor((-yoff - col.period) / col.period);
        const k1 = Math.ceil((H - yoff + col.period) / col.period);
        for (let k = k0; k <= k1; k++) {
          for (const it of col.items) {
            const y0 = yoff + k * col.period + it.y;
            if (y0 > H + 200 || y0 + it.h < -200) continue;
            const dx = x0 + colW / 2 - cx;
            const dy = y0 + it.h / 2 - cy;
            const r2 = (dx * dx + dy * dy) / R2;
            const f = 1 - warp * 0.3 * r2;
            const s = zoom * (1 - warp * 0.34 * r2);
            const mx = cx + dx * f * zoom;
            const my = cy + dy * f * zoom;
            const w = colW * s;
            const h = it.h * s;
            const x = mx - w / 2;
            const y = my - h / 2;
            if (x > W || x + w < 0 || y > H || y + h < 0) continue;
            const key = `${cg}:${k}:${it.i}`;
            const rot = tilt * (0.6 + 0.8 * Math.min(1, r2 * 2)) * (dx < 0 ? 1 : 0.85);
            draws.push({ x, y, w, h, i: it.i, key, mx, my, rot, r2 });
          }
        }
      }
      draws.sort((p, q) => q.r2 - p.r2);
      for (const d of draws) {
        const dr = photoR * (d.w / colW);
        rects.push({ x: d.x, y: d.y, w: d.w, h: d.h, i: d.i, key: d.key, rot: d.rot, r: dr });
        ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx!.translate(d.mx, d.my);
        if (d.rot) ctx!.rotate(d.rot);
        ctx!.beginPath();
        g2RoundRectPath(ctx!, -d.w / 2, -d.h / 2, d.w, d.h, dr);
        if (ready[d.i]) {
          ctx!.save();
          ctx!.clip();
          ctx!.drawImage(imgs[d.i], -d.w / 2, -d.h / 2, d.w, d.h);
          ctx!.restore();
        } else {
          ctx!.fillStyle = ghost;
          ctx!.fill();
        }
      }
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.globalAlpha = 1;
      rectsRef.current = rects;
      const hr = dragging
        ? undefined
        : hoverKey
          ? rects.find((r) => r.key === hoverKey)
          : kbFocus
            ? centreTarget(rects)
            : undefined;
      if (hr) {
        const hrR = hr.r ?? 0;
        ctx!.strokeStyle = accent;
        ctx!.lineWidth = 2;
        ctx!.save();
        ctx!.translate(hr.x + hr.w / 2, hr.y + hr.h / 2);
        if (hr.rot) ctx!.rotate(hr.rot);
        ctx!.beginPath();
        g2RoundRectPath(ctx!, -hr.w / 2 - 1, -hr.h / 2 - 1, hr.w + 2, hr.h + 2, hrR + 1);
        ctx!.stroke();
        ctx!.restore();
        const tag = photos[hr.i].tag;
        const label = `${pad2(hr.i + 1)}${tag ? ` · ${tag}` : ""}`;
        ctx!.font = chipFont;
        const tw = ctx!.measureText(label).width + 16;
        const chipY = hr.y + hr.h + 5;
        ctx!.fillStyle = accent;
        ctx!.beginPath();
        g2RoundRectPath(ctx!, hr.x - 1, chipY, tw, 22, chipR);
        ctx!.fill();
        ctx!.fillStyle = "#fff";
        ctx!.textBaseline = "middle";
        ctx!.fillText(label, hr.x + 7, chipY + 11.5);
      }
      let covered = 0;
      let white = 0;
      const irisDone = irisOpen();
      if (!irisDone) {
        setIris();
        cellMask(ctx!, {
          w: gridCols * cell,
          h: gridRows * cell,
          cell,
          color: bgRGB,
          state: (i, j) => {
            const st = irisState(i, j);
            if (st) {
              covered++;
              if (st === 2) white++;
            }
            return st;
          },
        });
      }
      debug.iris = irisDone ? 1 : irisRef.current;
      debug.coveredCells = covered;
      debug.whiteCells = white;
      debug.totalCells = gridCols * gridRows;
      debug.cell = cell;
      debug.seedX = seedX;
      debug.seedY = seedY;
      debug.camY = camY;
      const wv = Math.round(warp * 100) / 100;
      if (wv !== lastWarpVar) {
        lastWarpVar = wv;
        wrap!.parentElement?.style.setProperty("--rv-warp", String(wv));
      }
    }

    let visible = false;
    let running = false;
    let raf = 0;
    let last = performance.now();
    let samples: Array<{ t: number; x: number; y: number }> = [];

    function settledRM() {
      return !dragging && Math.abs(vx) < 1e-3 && Math.abs(vy) < 1e-3;
    }
    function tick(now: number) {
      const dt = Math.min(48, now - last);
      last = now;
      if (!dragging && !reduced) {
        const decay = Math.exp(-dt / 340);
        vx *= decay;
        vy *= decay;
        if (now - idleSince > IDLE_MS && openRef.current === null) {
          vx += (IDLE_V.x - vx) * (1 - Math.exp(-dt / 900));
          vy += (IDLE_V.y - vy) * (1 - Math.exp(-dt / 900));
        }
        px += vx * dt;
        py += vy * dt;
      }
      if (!reduced) {
        const speed = Math.hypot(vx, vy);
        warpT = dragging ? Math.min(1, 0.45 + speed * 0.35) : Math.min(1, speed * 0.5);
        zoomT = dragging ? 0.9 : 1;
        warp += (warpT - warp) * (1 - Math.exp(-dt / 140));
        const vxNow =
          dragging && samples.length > 1
            ? (samples[samples.length - 1].x - samples[0].x) /
              Math.max(16, samples[samples.length - 1].t - samples[0].t)
            : vx;
        const tiltT = Math.max(-0.07, Math.min(0.07, vxNow * 0.025));
        tilt += (tiltT - tilt) * (1 - Math.exp(-dt / 120));
        zoom += (zoomT - zoom) * (1 - Math.exp(-dt / (dragging ? 160 : 320)));
      }
      if (progressRef.current !== lastProgress) {
        lastProgress = progressRef.current;
        dirty = true;
      }
      if (irisRef.current !== lastIris) {
        lastIris = irisRef.current;
        dirty = true;
      }
      if (!reduced || dirty) {
        draw();
        dirty = false;
      }
      const keepGoing = visible && !document.hidden && (!reduced || !settledRM() || dirty);
      if (keepGoing) raf = requestAnimationFrame(tick);
      else running = false;
    }
    function drawParked() {
      if (!dirty && progressRef.current === lastProgress && irisRef.current === lastIris) return;
      lastProgress = progressRef.current;
      lastIris = irisRef.current;
      dirty = false;
      draw();
    }
    function wake() {
      if (running) return;
      if (!visible || document.hidden) {
        drawParked();
        return;
      }
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
    wakeLoopRef.current = wake;
    wakeRef.current = wake;

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          visible = e.isIntersecting;
          dirty = true;
          wake();
        }
      },
      { rootMargin: "0px" },
    );
    io.observe(wrap);
    const ro = new ResizeObserver(() => {
      layout();
      wake();
    });
    ro.observe(wrap);
    const onVis = () => wake();
    document.addEventListener("visibilitychange", onVis);
    const offRm = reducedMotion.subscribe(() => {
      lastIris = -1;
      dirty = true;
      wake();
    });
    layout();
    drawParked();
    const fontSet = document.fonts;
    const onFonts = () => {
      dirty = true;
      wake();
    };
    fontSet?.ready.then(onFonts);
    fontSet?.addEventListener("loadingdone", onFonts);

    let down: { x: number; y: number; px: number; py: number; moved: number; touch: boolean } | null = null;

    function hitAt(x: number, y: number): Hit | null {
      if (coveredAt(x, y)) return null;
      const rects = rectsRef.current;
      for (let k = rects.length - 1; k >= 0; k--) {
        const r = rects[k];
        if (insideHit(r, x, y)) return r;
      }
      return null;
    }
    function local(e: PointerEvent) {
      const r = wrap!.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function setHover(key: string) {
      if (key === hoverKey) return;
      hoverKey = key;
      dirty = true;
      if (key) {
        document.body.style.cursor = "pointer";
        ownsCursor = true;
      } else if (ownsCursor) {
        document.body.style.cursor = "";
        ownsCursor = false;
      }
      wake();
    }

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const p = local(e);
      down = { x: p.x, y: p.y, px, py, moved: 0, touch: e.pointerType !== "mouse" };
      samples = [{ t: performance.now(), x: p.x, y: p.y }];
      vx = vy = 0;
      dragging = false;
      idleSince = performance.now();
      wake();
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      if (!down) {
        if (e.pointerType === "mouse") {
          const r = hitAt(p.x, p.y);
          setHover(r ? r.key : "");
        }
        return;
      }
      const dx = p.x - down.x;
      const dy = p.y - down.y;
      down.moved = Math.max(down.moved, Math.hypot(dx, dy));
      if (!dragging && down.moved > DRAG_SLOP) {
        dragging = true;
        try {
          wrap!.setPointerCapture(e.pointerId);
        } catch {
        }
        setHover("");
      }
      if (dragging) {
        px = down.px + dx;
        if (!down.touch) py = down.py + dy;
        dirty = true;
      }
      const t = performance.now();
      samples.push({ t, x: p.x, y: p.y });
      while (samples.length > 2 && t - samples[0].t > 90) samples.shift();
      idleSince = t;
      wake();
    };
    const release = (canOpen: boolean) => {
      if (!down) return;
      const wasDrag = dragging;
      const wasTouch = down.touch;
      if (wasDrag && samples.length > 1 && !reduced) {
        const a = samples[0];
        const b = samples[samples.length - 1];
        const dt = Math.max(16, b.t - a.t);
        vx = (b.x - a.x) / dt;
        vy = wasTouch ? 0 : (b.y - a.y) / dt;
        const sp = Math.hypot(vx, vy);
        if (sp > MAX_FLING) {
          vx *= MAX_FLING / sp;
          vy *= MAX_FLING / sp;
        }
      }
      dragging = false;
      down = null;
      idleSince = performance.now();
      dirty = true;
      clickOk = canOpen && !wasDrag;
      wake();
    };
    let clickOk = false;
    const onUp = () => release(true);
    const onCancel = () => release(false);
    const onClick = (e: MouseEvent) => {
      if (!clickOk) return;
      clickOk = false;
      const box = wrap!.getBoundingClientRect();
      const r = hitAt(e.clientX - box.left, e.clientY - box.top);
      if (!r) return;
      setHover("");
      openFocus(r.i, { ...r, x: r.x + box.left, y: r.y + box.top });
    };
    const onLeave = () => {
      if (!down) setHover("");
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || openRef.current !== null) return;
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      px -= e.deltaX;
      vx = reduced ? 0 : -e.deltaX / 40;
      idleSince = performance.now();
      dirty = true;
      wake();
    };
    const onFocusChange = () => {
      const next = wrap!.matches(":focus-visible");
      if (next === kbFocus) return;
      kbFocus = next;
      dirty = true;
      wake();
    };
    const onKey = (e: KeyboardEvent) => {
      if (openRef.current !== null) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const d = e.key === "ArrowLeft" ? 1 : -1;
        if (reduced) px += d * 160;
        else vx = d * 1.6;
        idleSince = performance.now();
        dirty = true;
        wake();
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const best = centreTarget(rectsRef.current);
        if (best) {
          const box = wrap!.getBoundingClientRect();
          openFocus(best.i, { ...best, x: best.x + box.left, y: best.y + box.top });
        }
      }
    };

    wrap.addEventListener("pointerdown", onDown);
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerup", onUp);
    wrap.addEventListener("pointercancel", onCancel);
    wrap.addEventListener("click", onClick);
    wrap.addEventListener("pointerleave", onLeave);
    wrap.addEventListener("wheel", onWheel, { passive: false });
    wrap.addEventListener("keydown", onKey);
    wrap.addEventListener("focus", onFocusChange);
    wrap.addEventListener("blur", onFocusChange);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(decodeRaf);
      running = false;
      io.disconnect();
      offRm();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      fontSet?.removeEventListener("loadingdone", onFonts);
      wrap.removeEventListener("pointerdown", onDown);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerup", onUp);
      wrap.removeEventListener("pointercancel", onCancel);
      wrap.removeEventListener("click", onClick);
      wrap.removeEventListener("pointerleave", onLeave);
      wrap.removeEventListener("wheel", onWheel);
      wrap.removeEventListener("keydown", onKey);
      wrap.removeEventListener("focus", onFocusChange);
      wrap.removeEventListener("blur", onFocusChange);
      if (ownsCursor) document.body.style.cursor = "";
      if (wakeRef.current === wake) wakeRef.current = null;
      wakeLoopRef.current = () => {};
      if (window.__recents === debug) delete window.__recents;
    };
  }, [photos, progressRef, panPxRef, irisRef, wakeRef, openFocus]);

  const N = photos.length;
  const shown = open !== null && N ? photos[((open % N) + N) % N] : null;
  const shownIdx = open !== null && N ? ((open % N) + N) % N : 0;
  const frameRef = useRef<HTMLDivElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const isOpen = open !== null;

  const close = useCallback(() => {
    setOpen(null);
    wrapRef.current?.focus({ preventScroll: true });
    wakeLoopRef.current();
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    lockScroll("recents-focus");
    nextBtnRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") setOpen((i) => (i === null ? i : i - 1));
      else if (e.key === "ArrowRight") setOpen((i) => (i === null ? i : i + 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      unlockScroll("recents-focus");
    };
  }, [isOpen, close]);

  useLayoutEffect(() => {
    const from = fromRectRef.current;
    fromRectRef.current = null;
    const el = frameRef.current;
    if (!isOpen || !from || !el || reducedMotion.value || typeof el.animate !== "function") return;
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) return;
    el.animate(
      [
        {
          transform: `translate(${from.x + from.w / 2 - (b.left + b.width / 2)}px, ${
            from.y + from.h / 2 - (b.top + b.height / 2)
          }px) scale(${from.w / b.width}, ${from.h / b.height})`,
        },
        { transform: "translate(0, 0) scale(1)" },
      ],
      { duration: 520, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  }, [isOpen, open]);

  return (
    <>
      <div className="recents-head-plate" aria-hidden />
      <div
        ref={wrapRef}
        className="recents-plane"
        tabIndex={0}
        role="group"
        aria-roledescription="photo plane"
        aria-label={`Recents: ${N || ""} photos on an endless plane. Drag or use the left and right arrow keys to pan; Enter opens the photo nearest the centre.`}
      >
        <canvas ref={canvasRef} aria-hidden />
      </div>
      <div className="recents-vignette" aria-hidden />
      {typeof document !== "undefined" &&
        createPortal(
          <div
            className={`recents-focus${isOpen ? " is-open" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label="Recents photo"
            aria-hidden={!isOpen}
            onClick={(e) => {
              if (e.target === e.currentTarget) close();
            }}
          >
            <figure>
              <div ref={frameRef} className="recents-focus-frame" onClick={close}>
                {shown && (
                  <img
                    src={shown.src}
                    width={shown.w}
                    height={shown.h}
                    alt={`Recents photo ${shownIdx + 1} of ${N}${shown.tag ? `: ${shown.tag}` : ""}`}
                  />
                )}
              </div>
              <figcaption>
                <button
                  type="button"
                  className="recents-focus-btn"
                  aria-label="Previous photo"
                  tabIndex={isOpen ? 0 : -1}
                  onClick={() => setOpen((i) => (i === null ? i : i - 1))}
                >
                  <span className="recents-chev" />
                </button>
                <span>
                  <b>{pad2(shownIdx + 1)}</b> / {pad2(N)}
                  {shown?.tag ? (
                    <>
                      {" "}&middot; <span className="recents-focus-tag">{shown.tag}</span>
                    </>
                  ) : null}
                </span>
                <button
                  ref={nextBtnRef}
                  type="button"
                  className="recents-focus-btn"
                  aria-label="Next photo"
                  tabIndex={isOpen ? 0 : -1}
                  onClick={() => setOpen((i) => (i === null ? i : i + 1))}
                >
                  <span className="recents-chev recents-chev--r" />
                </button>
              </figcaption>
            </figure>
          </div>,
          document.body,
        )}
    </>
  );
});
