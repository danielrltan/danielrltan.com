import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { track } from "../analytics";
import { requestScrollRefresh } from "../portfolio/scrollRefresh";
import { DoodleCanvas } from "./DoodleCanvas";
import {
  BLANK_ART,
  COLS,
  NAME_MAX,
  PALETTE,
  PEN_CELLS,
  ROWS,
  TEXT_MAX,
  cut,
  fetchWall,
  paintDoodle,
  postDoodle,
  refusal,
  stroke,
  tidy,
  useFontTick,
  type Doodle,
  type Posted,
  type TextBox,
} from "./doodle";
import "./wall.css";

const TOOLS = ["pen", "erase", "text"] as const;
type Tool = (typeof TOOLS)[number];
const SIZES = ["small", "medium", "large"] as const;
const BLANK: Doodle = { art: BLANK_ART, text: "", tx: 0.5, ty: 0.5, tc: 0, ts: 2 };
const UNIT = 30;
const NUDGE: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

type Point = { x: number; y: number };

export function DoodleWall() {
  const [wall, setWall] = useState<Posted[]>([]);
  const [d, setD] = useState<Doodle>(BLANK);
  const [undo, setUndo] = useState<Partial<Doodle>[]>([]);
  const [tool, setTool] = useState<Tool>("pen");
  const [ink, setInk] = useState(0);
  const [pen, setPen] = useState(1);
  const [name, setName] = useState("");
  const [hover, setHover] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<TextBox | null>(null);
  const drag = useRef<{ id: number; last: Point; grab: Point } | null>(null);
  const font = useFontTick();
  const empty = d.art === BLANK_ART && !tidy(d.text);
  const cells = PEN_CELLS[pen - 1]!;

  useEffect(() => {
    let live = true;
    void fetchWall().then((w) => live && setWall(w));
    return () => {
      live = false;
    };
  }, []);
  useEffect(requestScrollRefresh, [wall.length > 0]);

  useEffect(() => {
    const c = canvas.current!;
    box.current = paintDoodle(c, d);
    const ctx = c.getContext("2d")!;
    ctx.strokeStyle = PALETTE[0][1];
    ctx.lineWidth = 3;
    if (tool === "text") {
      const b = box.current ?? { x: d.tx * COLS - 0.25, y: d.ty * ROWS - 3.5, w: 0.5, h: 7 };
      ctx.setLineDash([12, 9]);
      ctx.strokeRect((b.x - 0.5) * UNIT, (b.y - 0.5) * UNIT, (b.w + 1) * UNIT, (b.h + 1) * UNIT);
      ctx.setLineDash([]);
    } else if (hover) {
      const at = (v: number) => Math.round(v - cells / 2) * UNIT;
      ctx.strokeRect(at(hover.x), at(hover.y), cells * UNIT, cells * UNIT);
    }
  }, [d, tool, hover, cells, font]);

  const pointOf = (e: PointerEvent): Point => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * COLS, y: ((e.clientY - r.top) / r.height) * ROWS };
  };
  const draw = (a: Point, b: Point) =>
    setD((v) => ({ ...v, art: stroke(v.art, a.x, a.y, b.x, b.y, cells, tool === "erase" ? "." : String(ink)) }));
  const place = (p: Point) =>
    setD((v) => ({ ...v, tx: Math.min(1, Math.max(0, p.x / COLS)), ty: Math.min(1, Math.max(0, p.y / ROWS)) }));
  const remember = (was: Partial<Doodle>) => setUndo((u) => [...u, was]);

  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || drag.current) return;
    const p = pointOf(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    setSaid("");
    let grab = { x: 0, y: 0 };
    if (tool === "text") {
      const b = box.current;
      const on = b && p.x >= b.x - 1 && p.x <= b.x + b.w + 1 && p.y >= b.y - 1 && p.y <= b.y + b.h + 1;
      if (on) grab = { x: b.x + b.w / 2 - p.x, y: b.y + b.h / 2 - p.y };
      remember({ tx: d.tx, ty: d.ty });
      place({ x: p.x + grab.x, y: p.y + grab.y });
    } else {
      remember({ art: d.art });
      draw(p, p);
    }
    drag.current = { id: e.pointerId, last: p, grab };
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = pointOf(e);
    if (e.pointerType === "mouse") setHover(p);
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    if (tool === "text") place({ x: p.x + g.grab.x, y: p.y + g.grab.y });
    else draw(g.last, p);
    g.last = p;
  };
  const up = (e: PointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    if (tool === "text" && !tidy(d.text)) input.current?.focus({ preventScroll: true });
  };
  const nudge = (e: KeyboardEvent) => {
    const n = NUDGE[e.key];
    if (tool !== "text" || !n) return;
    e.preventDefault();
    const b = box.current;
    remember({ tx: d.tx, ty: d.ty });
    place({ x: (b ? b.x + b.w / 2 : d.tx * COLS) + n[0], y: (b ? b.y + b.h / 2 : d.ty * ROWS) + n[1] });
  };

  const submit = async () => {
    if (empty || busy) return;
    setBusy(true);
    setSaid("");
    const code = await postDoodle(d, name);
    setBusy(false);
    if (code) return setSaid(refusal(code));
    track("doodle_post");
    setD((v) => (v === d ? BLANK : v));
    setUndo([]);
    setSaid("Sent. It goes up once I approve it.");
  };

  const color = tool === "text" ? d.tc : ink;
  const size = tool === "text" ? d.ts : pen;

  return (
    <div className="wall">
      <form
        className="wall-edit"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="wall-paper">
          <canvas
            ref={canvas}
            width={COLS * UNIT}
            height={ROWS * UNIT}
            data-tool={tool}
            tabIndex={0}
            role="img"
            aria-label="Your doodle"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onPointerLeave={() => setHover(null)}
            onKeyDown={nudge}
          />
        </div>
        <div className="wall-tools">
          <div className="wall-row" role="group" aria-label="Tool">
            {TOOLS.map((t) => (
              <button key={t} type="button" className="wall-btn" aria-pressed={tool === t} onClick={() => setTool(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className="wall-row wall-colors" role="group" aria-label="Colour">
            {PALETTE.map(([label, hex], i) => (
              <button
                key={label}
                type="button"
                className="wall-dot"
                style={{ background: hex }}
                aria-label={label}
                aria-pressed={color === i && tool !== "erase"}
                onClick={() => {
                  if (tool === "text") return setD((v) => ({ ...v, tc: i }));
                  setInk(i);
                  setTool("pen");
                }}
              />
            ))}
          </div>
          <div className="wall-row" role="group" aria-label="Size">
            {SIZES.map((s, i) => (
              <button
                key={s}
                type="button"
                className="wall-btn wall-size"
                aria-label={s}
                aria-pressed={size === i + 1}
                onClick={() => (tool === "text" ? setD((v) => ({ ...v, ts: i + 1 })) : setPen(i + 1))}
              >
                <i style={{ width: 5 + i * 5, height: 5 + i * 5 }} />
              </button>
            ))}
            <button
              type="button"
              className="wall-btn wall-push"
              disabled={!undo.length}
              onClick={() => {
                setD((v) => ({ ...v, ...undo[undo.length - 1] }));
                setUndo((u) => u.slice(0, -1));
              }}
            >
              undo
            </button>
            <button
              type="button"
              className="wall-btn"
              disabled={empty}
              onClick={() => {
                remember({ art: d.art, text: d.text });
                setD((v) => ({ ...v, art: BLANK_ART, text: "" }));
              }}
            >
              clear
            </button>
          </div>
          <input
            ref={input}
            className="wall-input"
            aria-label="Text on the doodle"
            placeholder="Text"
            autoComplete="off"
            value={d.text}
            onFocus={() => setTool("text")}
            onChange={(e) => {
              const text = cut(e.target.value, TEXT_MAX);
              setSaid("");
              setD((v) => ({ ...v, text }));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
          <input
            className="wall-input"
            aria-label="Your name (optional)"
            placeholder="Name (optional)"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(cut(e.target.value, NAME_MAX))}
          />
          <button type="submit" className="wall-btn wall-post" disabled={empty || busy}>
            post
          </button>
          <p className="wall-said" role="status">
            {said}
          </p>
        </div>
      </form>
      {wall.length > 0 && (
        <ul className="wall-grid" aria-label="Doodles">
          {wall.map((n) => (
            <li key={n.id}>
              <DoodleCanvas doodle={n} />
              {n.name && <span aria-hidden>{n.name}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WallSection() {
  return (
    <section className="wall-section" aria-labelledby="wall-heading">
      <h2 id="wall-heading">Leave a doodle</h2>
      <DoodleWall />
    </section>
  );
}
