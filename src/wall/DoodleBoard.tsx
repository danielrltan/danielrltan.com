import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { reducedMotion } from "../motion";
import { useIsMobile } from "../useIsMobile";
import { COLS, ROWS, describe, fetchWall, paintDoodle, useFontTick, type Posted } from "./doodle";
import { reach, slotsIn, type Slot } from "./sheet";

const ZOOMS = [0.35, 0.6, 1, 1.6];
const REPEAT_FROM = 60;
const FEW = 16;
const SPRITES_MAX = 320;
const PAN: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function DoodleBoard({ mine }: { mine: Posted[] }) {
  const phone = useIsMobile();
  const font = useFontTick();
  const [old, setOld] = useState<Posted[]>([]);
  const [level, setLevel] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const cam = useRef({ x: 0, y: 0, z: ZOOMS[1]!, vx: 0, vy: 0, to: null as null | { x: number; y: number } });
  const notes = useRef<Posted[]>([]);
  const mineIds = useRef(new Set<number>());
  const sprites = useRef(new Map<string, HTMLCanvasElement>());
  const pages = useRef({ loading: false, done: false, last: undefined as number | undefined });
  const drag = useRef<{ id: number; x: number; y: number; t: number; far: number } | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const raf = useRef(0);
  const frame = useRef<(t: number) => void>(() => {});
  const zoomTo = ZOOMS[level]!;
  const unit = phone ? 138 : 178;

  mineIds.current = new Set(mine.map((n) => n.id));
  notes.current = [...mine, ...old.filter((n) => !mineIds.current.has(n.id))];

  const wake = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame((t) => frame.current(t));
  }, []);

  const more = useCallback(async () => {
    const p = pages.current;
    if (p.loading || p.done) return;
    p.loading = true;
    const page = await fetchWall(p.last);
    p.loading = false;
    if (!p.last && page.length < FEW) setLevel(2);
    if (page.length && page[page.length - 1]!.id !== p.last) {
      p.last = page[page.length - 1]!.id;
      setOld((o) => [...o, ...page.filter((n) => !o.some((x) => x.id === n.id))]);
    } else {
      p.done = true;
      wake();
    }
  }, [wake]);

  const sprite = (n: Posted, px: number) => {
    const u = px > COLS * 8 ? 16 : px > COLS * 4 ? 8 : 4;
    const key = `${n.id}:${u}`;
    const all = sprites.current;
    let c = all.get(key);
    if (c) all.delete(key);
    else {
      c = document.createElement("canvas");
      c.width = COLS * u;
      c.height = ROWS * u;
      paintDoodle(c, n, false);
    }
    all.set(key, c);
    if (all.size > SPRITES_MAX) all.delete(all.keys().next().value!);
    return c;
  };

  const before = useRef(0);
  frame.current = (now) => {
    raf.current = 0;
    const el = canvas.current;
    if (!el) return;
    const dt = Math.min(0.05, (now - before.current) / 1000 || 0.016);
    before.current = now;
    const c = cam.current;
    const still = reducedMotion.value;
    let moving = false;
    const dz = zoomTo - c.z;
    c.z = still || Math.abs(dz) < 0.002 ? zoomTo : c.z + dz * (1 - Math.exp(-14 * dt));
    if (c.z !== zoomTo) moving = true;
    if (c.to) {
      const k = still ? 1 : 1 - Math.exp(-10 * dt);
      c.x += (c.to.x - c.x) * k;
      c.y += (c.to.y - c.y) * k;
      if (Math.hypot(c.to.x - c.x, c.to.y - c.y) < 0.002) c.to = null;
      moving = true;
    } else if (!drag.current && Math.hypot(c.vx, c.vy) > 0.02) {
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      const k = still ? 0 : Math.exp(-4 * dt);
      c.vx *= k;
      c.vy *= k;
      moving = true;
    }
    const list = notes.current;
    const repeat = pages.current.done && list.length >= REPEAT_FROM;
    if (!repeat && pages.current.done) {
      const r = reach(list.length) + 0.5;
      c.x = Math.min(r * 3, Math.max(-r * 3, c.x));
      c.y = Math.min(r * 2, Math.max(-r * 2, c.y));
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    const ctx = el.getContext("2d")!;
    const ux = unit * c.z;
    const uy = ux * (ROWS / COLS);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    const seen = slotsIn(c.x - w / 2 / ux, c.y - h / 2 / uy, c.x + w / 2 / ux, c.y + h / 2 / uy);
    let deepest = 0;
    let drawn = 0;
    let named: { s: Slot; n: Posted } | null = null;
    const at = (s: Slot) => ({ x: (s.x - c.x) * ux + w / 2, y: (s.y - c.y) * uy + h / 2, w: s.w * ux, h: s.h * uy });
    for (const s of seen) {
      deepest = Math.max(deepest, s.i);
      const n = repeat ? list[s.i % list.length] : list[s.i];
      if (!n) continue;
      const r = at(s);
      const img = sprite(n, r.w * dpr);
      ctx.imageSmoothingEnabled = r.w * dpr < img.width;
      ctx.drawImage(img, r.x, r.y, r.w, r.h);
      drawn++;
      if (mineIds.current.has(n.id) && s.i < list.length) {
        ctx.strokeStyle = "#ff4f00";
        ctx.lineWidth = 3;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      }
      const p = pointer.current;
      if (n.name && p && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) named = { s, n };
    }
    if (named) {
      const r = at(named.s);
      ctx.font = "700 16px Offbit, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const tw = ctx.measureText(named.n.name).width + 16;
      const x = Math.min(w - tw - 6, Math.max(6, r.x + r.w / 2 - tw / 2));
      const y = Math.min(h - 32, r.y + r.h - 6);
      ctx.fillStyle = "#0d0e10";
      ctx.beginPath();
      ctx.roundRect(x, y, tw, 26, 5);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(named.n.name, x + tw / 2, y + 12);
    }
    el.dataset.drawn = String(drawn);
    el.dataset.loaded = String(list.length);
    el.dataset.at = `${c.x.toFixed(2)},${c.y.toFixed(2)}`;
    if (deepest + 20 > list.length) void more();
    if (moving) wake();
  };

  useEffect(() => {
    void more();
    const ro = new ResizeObserver(wake);
    ro.observe(canvas.current!);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [more, wake]);
  useEffect(() => {
    sprites.current.clear();
  }, [font]);
  useEffect(wake);
  useEffect(() => {
    if (!mine.length) return;
    Object.assign(cam.current, { vx: 0, vy: 0, to: { x: 0, y: 0 } });
    wake();
  }, [mine.length, wake]);

  useEffect(() => {
    const el = canvas.current!;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      cam.current.to = null;
      cam.current.x += e.deltaX / (unit * cam.current.z);
      wake();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [unit, wake]);

  const local = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || drag.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, far: 0 };
    Object.assign(cam.current, { vx: 0, vy: 0, to: null });
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const g = drag.current;
    if (e.pointerType === "mouse") pointer.current = g ? null : local(e);
    if (g?.id === e.pointerId) {
      const c = cam.current;
      const ux = unit * c.z;
      const dx = -(e.clientX - g.x) / ux;
      const dy = -(e.clientY - g.y) / (ux * (ROWS / COLS));
      const dt = Math.max(0.004, (e.timeStamp - g.t) / 1000);
      c.x += dx;
      c.y += dy;
      c.vx += (dx / dt - c.vx) * 0.5;
      c.vy += (dy / dt - c.vy) * 0.5;
      g.far += Math.hypot(e.clientX - g.x, e.clientY - g.y);
      Object.assign(g, { x: e.clientX, y: e.clientY, t: e.timeStamp });
    }
    wake();
  };
  const up = (e: PointerEvent<HTMLCanvasElement>) => {
    const g = drag.current;
    if (g?.id !== e.pointerId) return;
    drag.current = null;
    if (e.type === "pointercancel" || e.timeStamp - g.t > 80) Object.assign(cam.current, { vx: 0, vy: 0 });
    if (e.pointerType !== "mouse") pointer.current = g.far < 8 && e.type === "pointerup" ? local(e) : null;
    wake();
  };
  const zoom = (dir: number) => setLevel((l) => Math.min(ZOOMS.length - 1, Math.max(0, l + dir)));
  const key = (e: KeyboardEvent) => {
    const p = PAN[e.key];
    if (p) {
      const c = cam.current;
      const from = c.to ?? c;
      Object.assign(c, { vx: 0, vy: 0, to: { x: from.x + p[0], y: from.y + p[1] } });
      wake();
    } else if (e.key === "+" || e.key === "=") zoom(1);
    else if (e.key === "-") zoom(-1);
    else return;
    e.preventDefault();
  };

  return (
    <div className="wall-board">
      <div className="wall-steps">
        <button type="button" className="wall-btn wall-round" aria-label="Zoom out" disabled={level === 0} onClick={() => zoom(-1)}>
          <svg viewBox="0 0 9 9" width="18" height="18" shapeRendering="crispEdges" aria-hidden="true">
            <path d="M1 4h7v1H1z" fill="currentColor" />
          </svg>
        </button>
        <button type="button" className="wall-btn wall-round" aria-label="Zoom in" disabled={level === ZOOMS.length - 1} onClick={() => zoom(1)}>
          <svg viewBox="0 0 9 9" width="18" height="18" shapeRendering="crispEdges" aria-hidden="true">
            <path d="M1 4h7v1H1zM4 1h1v7H4z" fill="currentColor" />
          </svg>
        </button>
      </div>
      <canvas
        ref={canvas}
        className="wall-view"
        tabIndex={0}
        role="application"
        aria-label="Doodle wall. Arrow keys move it, plus and minus zoom."
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={(e) => {
          if (e.pointerType !== "mouse") return;
          pointer.current = null;
          wake();
        }}
        onKeyDown={key}
      />
      <ul className="sr-only">
        {notes.current.slice(0, 40).map((n) => (
          <li key={n.id}>{describe(n, n.name)}</li>
        ))}
      </ul>
    </div>
  );
}
