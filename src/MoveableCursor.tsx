import { useEffect, useRef } from "react";
import { reducedMotion } from "./motion";
import { ARROW, SPARKS, VOXEL, drawVoxels, sparkBurst, type Pose } from "./voxelArt";

interface Props {
  hot: boolean;
}

const CLICKABLE_SEL =
  'a[href], button, [role="button"], [role="link"], [role="menuitem"], summary, label[for], select, [data-clickable]';

const CANVAS = 128;
const HALF = CANVAS / 2;
const REST: Pose = { rx: 0.42, ry: -0.6, depth: 1, scale: 1 };
const SETTLE_MS = 900;
const HOVER_ON_MS = 70;
const POP_COOLDOWN_MS = 300;

interface Spring {
  x: number;
  v: number;
}
function step(s: Spring, target: number, dt: number, k: number, zeta: number, snap: boolean) {
  if (snap) {
    s.x = target;
    s.v = 0;
    return false;
  }
  s.v += (k * (target - s.x) - 2 * zeta * Math.sqrt(k) * s.v) * dt;
  s.x += s.v * dt;
  return Math.abs(target - s.x) > 1e-3 || Math.abs(s.v) > 1e-3;
}

export function MoveableCursor({ hot }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hotRef = useRef(hot);
  const wakeRef = useRef<() => void>(() => {});
  useEffect(() => {
    hotRef.current = hot;
    wakeRef.current();
  }, [hot]);

  useEffect(() => {
    const rootEl = root.current;
    const canvas = canvasRef.current;
    if (!rootEl || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let dpr = 1;
    const fitCanvas = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = CANVAS * dpr;
      canvas.height = CANVAS * dpr;
    };
    fitCanvas();

    let px = 0;
    let py = 0;
    let revealed = false;
    let frame = 0;
    let running = false;
    let dirty = true;
    let lastT = 0;
    let lx = 0, ly = 0, vx = 0, vy = 0, ax = 0, ay = 0, pvx = 0, pvy = 0;

    let hovering = false;
    let hoverEl: Element | null = null;
    let down = false;
    let settleUntil = 0;
    let pendingOnSince = -1;
    let lastPop = -1e9;

    const rx: Spring = { x: REST.rx, v: 0 };
    const ry: Spring = { x: REST.ry, v: 0 };
    const depth: Spring = { x: 1, v: 0 };
    const scale: Spring = { x: 1, v: 0 };
    const spark: Spring = { x: 0, v: 0 };
    const bursts: { t: number }[] = [];

    rootEl.style.opacity = "0";

    const place = () => {
      rootEl.style.transform = `translate3d(${px}px,${py}px,0)`;
    };

    const isMouse = (e: PointerEvent) => !e.pointerType || e.pointerType === "mouse";

    const onMove = (e: PointerEvent) => {
      if (!isMouse(e)) return;
      px = e.clientX;
      py = e.clientY;
      place();
      if (!revealed) {
        revealed = true;
        lx = px;
        ly = py;
        rootEl.style.opacity = "1";
        document.documentElement.classList.add("custom-cursor");
      }
      dirty = true;
      schedule();
    };

    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      const reduced = reducedMotion.value;

      if (now < settleUntil) dirty = true;
      if (!dirty && hovering && hoverEl) {
        const r = hoverEl.getBoundingClientRect();
        const gone =
          !hoverEl.isConnected ||
          px < r.left || px > r.right || py < r.top || py > r.bottom ||
          (typeof hoverEl.checkVisibility === "function" &&
            !hoverEl.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
        if (gone) dirty = true;
      }
      let pending = false;
      if (dirty) {
        dirty = false;
        let el: Element | null = null;
        if (revealed) {
          const hit = document.elementFromPoint(px, py);
          el = hit && hit.closest ? hit.closest(CLICKABLE_SEL) : null;
          if (
            el &&
            typeof el.checkVisibility === "function" &&
            !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
          )
            el = null;
        }
        const next = !!el || hotRef.current || document.body.style.cursor === "pointer";
        if (!next) {
          hovering = false;
          hoverEl = null;
          pendingOnSince = -1;
        } else if (hovering) {
          hoverEl = el;
        } else {
          if (pendingOnSince < 0) pendingOnSince = now;
          if (now - pendingOnSince >= HOVER_ON_MS) {
            hovering = true;
            hoverEl = el;
            pendingOnSince = -1;
            if (!reduced && now - lastPop > POP_COOLDOWN_MS) {
              scale.v += 5;
              lastPop = now;
            }
          } else {
            pending = true;
            dirty = true;
          }
        }
      }

      const rvx = (px - lx) / dt, rvy = (py - ly) / dt;
      lx = px;
      ly = py;
      const kv = 1 - Math.exp(-20 * dt), ka = 1 - Math.exp(-12 * dt);
      vx += (rvx - vx) * kv;
      vy += (rvy - vy) * kv;
      ax += ((vx - pvx) / dt - ax) * ka;
      ay += ((vy - pvy) / dt - ay) * ka;
      pvx = vx;
      pvy = vy;
      const moving = Math.hypot(vx, vy) > 4 || Math.hypot(ax, ay) > 30;

      const cl = (v: number) => Math.max(-0.85, Math.min(0.85, v));
      const tx = reduced ? REST.rx : REST.rx + cl(-ay / 7000 - vy / 4200);
      const ty = reduced ? REST.ry : REST.ry + cl(ax / 7000 + vx / 4200);
      let busy = false;
      busy = step(rx, tx, dt, 110, 0.32, reduced) || busy;
      busy = step(ry, ty, dt, 110, 0.32, reduced) || busy;
      busy = step(depth, down ? 0.18 : 1, dt, 520, down ? 0.9 : 0.3, reduced) || busy;
      busy = step(scale, down ? 0.88 : 1, dt, 380, down ? 0.9 : 0.4, reduced) || busy;
      const sparkOn = hovering && !down && !bursts.length;
      busy = step(spark, sparkOn ? 1 : 0, dt, sparkOn ? 300 : 600, sparkOn ? 0.45 : 1, reduced) || busy;
      if (!sparkOn && spark.x < 0) {
        spark.x = 0;
        spark.v = 0;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, CANVAS, CANVAS);
      const pose: Pose = { rx: rx.x, ry: ry.x, depth: Math.max(0.05, depth.x), scale: scale.x };
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.t += dt / 0.4;
        if (b.t >= 1) {
          bursts.splice(i, 1);
          continue;
        }
        const e = 1 - Math.pow(1 - b.t, 3);
        ctx.globalAlpha = b.t < 0.55 ? 1 : 1 - (b.t - 0.55) / 0.45;
        drawVoxels(ctx, sparkBurst(13 + 22 * e, 4.5 - 3 * b.t), HALF, HALF, { ...pose, depth: 0.5 }, dpr, { shadow: false });
        ctx.globalAlpha = 1;
        busy = true;
      }
      if (spark.x > 0.04) {
        ctx.globalAlpha = Math.min(1, spark.x * 1.6);
        drawVoxels(ctx, SPARKS, HALF, HALF, { ...pose, depth: pose.depth * 0.5 }, dpr, {
          lift: spark.x * VOXEL * 4,
          shadow: false,
        });
        ctx.globalAlpha = 1;
      }
      drawVoxels(ctx, ARROW, HALF, HALF, pose, dpr);

      if (busy || moving || dirty || pending || bursts.length || now < settleUntil) frame = requestAnimationFrame(tick);
      else running = false;
    };
    const schedule = () => {
      if (!running) {
        running = true;
        lastT = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    wakeRef.current = () => {
      dirty = true;
      schedule();
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !isMouse(e)) return;
      down = true;
      schedule();
    };
    const onUp = () => {
      if (!down) return;
      down = false;
      if (!reducedMotion.value) bursts.push({ t: 0 });
      settleUntil = performance.now() + SETTLE_MS;
      dirty = true;
      schedule();
    };
    const onScroll = () => {
      dirty = true;
      schedule();
    };
    const onResize = () => {
      fitCanvas();
      schedule();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onUp);
    schedule();
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onUp);
      cancelAnimationFrame(frame);
      wakeRef.current = () => {};
      document.documentElement.classList.remove("custom-cursor");
    };
  }, []);

  return (
    <div ref={root} className="moveable-cursor" aria-hidden>
      <canvas
        ref={canvasRef}
        className="moveable-cursor__canvas"
        style={{ left: -HALF, top: -HALF, width: CANVAS, height: CANVAS }}
      />
    </div>
  );
}
