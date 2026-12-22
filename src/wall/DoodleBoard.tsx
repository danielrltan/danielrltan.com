import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { reducedMotion } from "../motion";
import { useIsMobile } from "../useIsMobile";
import { DoodleCanvas } from "./DoodleCanvas";
import { fetchWall, type Posted } from "./doodle";

const SPARE = 3;

export function DoodleBoard({ mine }: { mine: Posted[] }) {
  const phone = useIsMobile();
  const rows = phone ? 4 : 5;
  const [old, setOld] = useState<Posted[]>([]);
  const [width, setWidth] = useState(0);
  const [first, setFirst] = useState(0);
  const [edge, setEdge] = useState({ start: true, end: true });
  const view = useRef<HTMLDivElement>(null);
  const loading = useRef(false);
  const done = useRef(false);
  const lastId = useRef<number | undefined>(undefined);
  const drag = useRef<{ id: number; x: number; left: number } | null>(null);

  const across = phone ? 2.6 : width > 1600 ? 10.5 : 7.5;
  const cell = width / across;
  const mineIds = new Set(mine.map((n) => n.id));
  const all = [...mine, ...old.filter((n) => !mineIds.has(n.id))];
  const cols = Math.ceil(all.length / rows);

  const more = useCallback(async () => {
    if (loading.current || done.current) return;
    loading.current = true;
    const page = await fetchWall(lastId.current);
    loading.current = false;
    if (!page.length) {
      done.current = true;
      return;
    }
    lastId.current = page[page.length - 1]!.id;
    setOld((o) => [...o, ...page.filter((n) => !o.some((x) => x.id === n.id))]);
  }, []);

  const sync = useCallback(() => {
    const v = view.current;
    if (!v || !cell) return;
    setFirst(Math.floor(v.scrollLeft / cell));
    const start = v.scrollLeft < 2;
    const end = v.scrollLeft + v.clientWidth > v.scrollWidth - 2;
    setEdge((e) => (e.start === start && e.end === end ? e : { start, end }));
    if (v.scrollLeft + v.clientWidth * 2 > cols * cell) void more();
  }, [cell, cols, more]);

  useLayoutEffect(() => {
    const v = view.current!;
    const measure = () => setWidth(v.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(v);
    return () => ro.disconnect();
  }, []);
  useEffect(sync, [sync]);
  useEffect(() => {
    if (mine.length) view.current!.scrollTo({ left: 0 });
  }, [mine.length]);

  const step = (dir: number) =>
    view.current!.scrollBy({ left: dir * Math.floor(across) * cell, behavior: reducedMotion.value ? "auto" : "smooth" });
  const drop = (e: PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  return (
    <div className="wall-board">
      <div className="wall-steps">
        <button type="button" className="wall-btn wall-round" aria-label="Newer doodles" disabled={edge.start} onClick={() => step(-1)}>
          ←
        </button>
        <button type="button" className="wall-btn wall-round" aria-label="Older doodles" disabled={edge.end} onClick={() => step(1)}>
          →
        </button>
      </div>
      <div
        ref={view}
        className="wall-view"
        style={{ "--cell": `${cell}px`, height: rows * cell * 0.75 } as CSSProperties}
        tabIndex={0}
        role="group"
        aria-label="Doodles"
        data-lenis-prevent-horizontal=""
        onScroll={sync}
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse" || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, left: e.currentTarget.scrollLeft };
        }}
        onPointerMove={(e) => {
          const g = drag.current;
          if (g?.id === e.pointerId) e.currentTarget.scrollLeft = g.left - (e.clientX - g.x);
        }}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        <ul style={{ width: cols * cell }}>
          {all.slice(Math.max(0, first - SPARE) * rows, (first + Math.ceil(across) + SPARE) * rows).map((n, k) => {
            const i = Math.max(0, first - SPARE) * rows + k;
            return (
              <li
                key={n.id}
                data-mine={mineIds.has(n.id) || undefined}
                style={{ left: Math.floor(i / rows) * cell, top: (i % rows) * cell * 0.75 }}
              >
                <DoodleCanvas doodle={n} />
                {n.name && <span aria-hidden>{n.name}</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
