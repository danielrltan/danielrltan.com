import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { panScrollTo } from "./scroll";
import { PAN_DOWN, PAN_NEUTRAL, PAN_UP, drawVoxels } from "./voxelArt";
import "./pan-cursor.css";

const PAN_W = 72;
const PAN_H = 112;
const PAN_POSE = { rx: 0.42, ry: -0.6, depth: 1, scale: 1 };

const DEADZONE = 16;
const MAX_SPEED = 3400;
const SPEED_GAIN = 32;

function placeRoot(el: HTMLDivElement | null, p: { x: number; y: number }) {
  if (el) el.style.transform = `translate3d(${p.x}px,${p.y}px,0)`;
}

export function PanCursor() {
  const [active, setActive] = useState(false);
  const [dir, setDir] = useState(0);
  const posRef = useRef({ x: 0, y: 0 });
  const rootRef = useRef<HTMLDivElement>(null);

  const activeRef = useRef(false);
  const anchorRef = useRef({ x: 0, y: 0 });
  const offsetRef = useRef(0);
  const dirRef = useRef(0);
  const targetRef = useRef(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = canvasRef.current;
    if (!active || !c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = PAN_W * dpr;
    c.height = PAN_H * dpr;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, PAN_W, PAN_H);
    const cells = dir === 0 ? PAN_NEUTRAL : dir > 0 ? PAN_DOWN : PAN_UP;
    drawVoxels(ctx, cells, PAN_W / 2, PAN_H / 2, PAN_POSE, dpr);
  }, [active, dir]);

  useLayoutEffect(() => {
    if (active) placeRoot(rootRef.current, posRef.current);
  }, [active]);

  useEffect(() => {
    const html = document.documentElement;

    const enter = (x: number, y: number) => {
      activeRef.current = true;
      anchorRef.current = { x, y };
      offsetRef.current = 0;
      dirRef.current = 0;
      targetRef.current = window.scrollY;
      posRef.current = { x, y };
      setDir(0);
      setActive(true);
      html.classList.add("pan-scrolling");
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const exit = () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      setActive(false);
      html.classList.remove("pan-scrolling");
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        if (activeRef.current) exit();
        else enter(e.clientX, e.clientY);
      } else if (activeRef.current) {
        exit();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!activeRef.current) return;
      posRef.current = { x: e.clientX, y: e.clientY };
      const off = e.clientY - anchorRef.current.y;
      offsetRef.current = off;
      const d = Math.abs(off) < DEADZONE ? 0 : off > 0 ? 1 : -1;
      if (d !== dirRef.current) {
        dirRef.current = d;
        setDir(d);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exit();
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", exit);

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      placeRoot(rootRef.current, posRef.current);
      if (activeRef.current) {
        const off = offsetRef.current;
        const over = Math.abs(off) - DEADZONE;
        if (over > 0) {
          const vps = Math.sign(off) * Math.min(over * SPEED_GAIN, MAX_SPEED);
          const max = Math.max(
            0,
            document.documentElement.scrollHeight - window.innerHeight,
          );
          targetRef.current = Math.max(
            0,
            Math.min(max, targetRef.current + vps * dt),
          );
          panScrollTo(targetRef.current);
        } else {
          targetRef.current = window.scrollY;
        }
      }
      if (activeRef.current) raf = requestAnimationFrame(tick);
      else raf = 0;
    };

    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", exit);
      cancelAnimationFrame(raf);
      html.classList.remove("pan-scrolling");
    };
  }, []);

  if (!active) return null;

  return (
    <div className="pan-cursor" aria-hidden ref={rootRef}>
      <div className="pan-cursor__pop">
        <canvas
          ref={canvasRef}
          className={`pan-cursor__art${dir > 0 ? " is-down" : dir < 0 ? " is-up" : ""}`}
          style={{ left: -PAN_W / 2, top: -PAN_H / 2, width: PAN_W, height: PAN_H }}
        />
      </div>
    </div>
  );
}
