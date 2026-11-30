import { useEffect, useRef, useState } from "react";
import {
  loadSignatureData,
  type SignatureData,
  type SignatureEvent,
} from "../hero/signatureGeometry";
import { matches, MQ, reducedMotion } from "../motion";

interface Props {
  height?: number;
  color?: string;
  brushRadius?: number;
  speed?: number;
  replayRef?: { current: (() => void) | null };
}

const STAMP_ALPHA = 0.55;
const STEP_PX = 4;

const resolveHeight = (base: number): number => (matches(MQ.compact) ? 84 : base);

export function FooterSignature({
  height = 120,
  color = "255, 79, 0",
  brushRadius = 6,
  speed = 2.4,
  replayRef,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [effHeight, setEffHeight] = useState(() => resolveHeight(height));

  useEffect(() => {
    const onMeasure = () => setEffHeight(resolveHeight(height));
    onMeasure();
    window.addEventListener("resize", onMeasure);
    window.addEventListener("orientationchange", onMeasure);
    return () => {
      window.removeEventListener("resize", onMeasure);
      window.removeEventListener("orientationchange", onMeasure);
    };
  }, [height]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReduced = reducedMotion.value;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = Math.max(1, wrap.clientWidth);
    let h = effHeight;

    const setupCanvas = () => {
      w = Math.max(1, wrap.clientWidth);
      h = effHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
    };
    setupCanvas();

    let cancelled = false;
    let raf = 0;
    let cachedSig: SignatureData | null = null;
    let hasPlayed = false;

    const render = (sig: SignatureData, animated: boolean) => {
      ctx.clearRect(0, 0, w, h);

      const bounds = sig.bounds ?? { minX: 0, minY: 0, maxX: 1000, maxY: 300 };
      const aspect =
        (bounds.maxX - bounds.minX) /
        Math.max(1, bounds.maxY - bounds.minY);
      const xMargin = brushRadius;
      let targetW = w - xMargin * 2;
      let targetH = targetW / aspect;
      if (targetH > h * 0.7) {
        targetH = h * 0.7;
        targetW = targetH * aspect;
      }
      const x0 = xMargin;
      const y0 = (h - targetH) / 2;
      const projectX = (nx: number) => x0 + nx * targetW;
      const projectY = (ny: number) => y0 + ny * targetH;

      const refW = h * 0.7 * aspect;
      const r = Math.max(2, brushRadius * (targetW / Math.max(1, refW)));
      const step = Math.max(1, STEP_PX * (r / brushRadius));

      const brushSize = r * 2;
      const brushCanvas = document.createElement("canvas");
      brushCanvas.width = Math.max(2, Math.ceil(brushSize * dpr));
      brushCanvas.height = Math.max(2, Math.ceil(brushSize * dpr));
      const bctx = brushCanvas.getContext("2d")!;
      bctx.scale(dpr, dpr);
      const grad = bctx.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, `rgba(${color}, ${STAMP_ALPHA})`);
      grad.addColorStop(0.55, `rgba(${color}, ${STAMP_ALPHA * 0.85})`);
      grad.addColorStop(1, `rgba(${color}, 0)`);
      bctx.fillStyle = grad;
      bctx.fillRect(0, 0, brushSize, brushSize);

      const stamp = (x: number, y: number) => {
        ctx.drawImage(brushCanvas, x - r, y - r, brushSize, brushSize);
      };

      let nextIdx = 0;
      let lastX: number | null = null;
      let lastY: number | null = null;

      const drawEvent = (ev: SignatureEvent) => {
        const px = projectX(ev.nx);
        const py = projectY(ev.ny);
        if (ev.type === "down") {
          lastX = px;
          lastY = py;
          stamp(px, py);
        } else if (ev.type === "move") {
          if (lastX != null && lastY != null) {
            const dx = px - lastX;
            const dy = py - lastY;
            const dist = Math.hypot(dx, dy);
            const steps = Math.max(1, Math.ceil(dist / step));
            for (let i = 1; i <= steps; i++) {
              const t = i / steps;
              stamp(lastX + dx * t, lastY + dy * t);
            }
          } else {
            stamp(px, py);
          }
          lastX = px;
          lastY = py;
        } else {
          lastX = null;
          lastY = null;
        }
      };

      if (prefersReduced || !animated) {
        for (const ev of sig.events) drawEvent(ev);
        return;
      }

      cancelAnimationFrame(raf);
      const startWallMs = performance.now();
      const tick = () => {
        if (cancelled) return;
        const elapsed = (performance.now() - startWallMs) * speed;
        while (nextIdx < sig.events.length && sig.events[nextIdx]!.t <= elapsed) {
          drawEvent(sig.events[nextIdx]!);
          nextIdx++;
        }
        if (nextIdx < sig.events.length) {
          raf = requestAnimationFrame(tick);
        }
      };
      raf = requestAnimationFrame(tick);
    };

    const ensureRendered = async (animated: boolean) => {
      if (!cachedSig) cachedSig = await loadSignatureData();
      if (!cachedSig || cancelled) return;
      render(cachedSig, animated && !hasPlayed && !prefersReduced);
      hasPlayed = true;
    };

    if (replayRef) {
      replayRef.current = () => {
        if (cancelled || prefersReduced) return;
        ctx.clearRect(0, 0, w, h);
        hasPlayed = false;
        void ensureRendered(true);
      };
      void ensureRendered(false);
    }

    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            obs.disconnect();
            void ensureRendered(true);
            break;
          }
        }
      },
      { threshold: 0.25 },
    );
    if (!replayRef) obs.observe(wrap);

    const onResize = () => {
      setupCanvas();
      if (cachedSig) void ensureRendered(false);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => onResize())
        : null;
    ro?.observe(wrap);

    return () => {
      cancelled = true;
      if (replayRef) replayRef.current = null;
      obs.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      ro?.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [effHeight, color, brushRadius, speed, replayRef]);

  return (
    <div
      ref={wrapRef}
      style={{
        position: "relative",
        width: "100%",
        height: effHeight,
        marginBottom: 24,
        overflow: "hidden",
      }}
    >
      <canvas ref={canvasRef} aria-hidden style={{ display: "block" }} />
    </div>
  );
}
