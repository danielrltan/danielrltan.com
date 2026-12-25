import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { lockScroll, unlockScroll } from "../scroll";
import { DoodleBoard } from "./DoodleBoard";
import { DoodleEditor } from "./DoodleEditor";
import type { Posted } from "./doodle";
import "./wall.css";

const PENCIL = [
  ".....kk",
  "....okk",
  "...ooo.",
  "..ooo..",
  ".ooo...",
  ".ko....",
  "k......",
];
const PENCIL_FILL: Record<string, string> = { k: "var(--ink)", o: "var(--accent)" };

function Pencil() {
  return (
    <svg viewBox="0 0 7 7" width="28" height="28" shapeRendering="crispEdges" aria-hidden="true">
      {PENCIL.flatMap((row, y) =>
        [...row].map((c, x) => PENCIL_FILL[c] && <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={PENCIL_FILL[c]} />),
      )}
    </svg>
  );
}

export function DoodleWall() {
  const [mine, setMine] = useState<Posted[]>([]);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const add = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const root = document.getElementById("root")!;
    const opener = add.current;
    lockScroll("doodle");
    root.inert = true;
    close.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(false);
      } else if (!(e.target instanceof HTMLInputElement) && /^[m/]$/i.test(e.key)) e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      root.inert = false;
      unlockScroll("doodle");
      opener?.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <div className="wall">
      <button
        ref={add}
        type="button"
        className="wall-btn wall-post wall-add"
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
      >
        <i>
          <Pencil />
        </i>
        add a doodle
      </button>
      <DoodleBoard mine={mine} />
      <p className="wall-said" role="status">
        {mine.length > 0 && "Sent. Only you can see yours until I approve it."}
      </p>
      {mounted &&
        createPortal(
          <div
            className={`wall-over${open ? " is-open" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label="Add a doodle"
            data-lenis-prevent=""
            onClick={(e) => e.target === e.currentTarget && setOpen(false)}
          >
            <div className="wall-panel">
              <button ref={close} type="button" className="wall-btn wall-close" aria-label="Close" onClick={() => setOpen(false)}>
                <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
                  <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" />
                </svg>
              </button>
              <DoodleEditor
                onSent={(n) => {
                  setMine((m) => [n, ...m]);
                  setOpen(false);
                }}
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

export function WallSection() {
  return (
    <section className="wall-section" aria-labelledby="wall-heading">
      <h2 id="wall-heading">Doodle wall</h2>
      <DoodleWall />
    </section>
  );
}
