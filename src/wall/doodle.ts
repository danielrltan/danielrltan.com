import { useEffect, useState } from "react";
import { PODDLE } from "../stats/poddle";

export const COLS = 48;
export const ROWS = 36;
export const TEXT_MAX = 40;
export const NAME_MAX = 24;
export const PALETTE = [
  ["black", "#0d0e10"],
  ["grey", "#8b8f98"],
  ["orange", "#ff4f00"],
  ["red", "#d81e3a"],
  ["yellow", "#ffc700"],
  ["green", "#1f9d4d"],
  ["blue", "#1f62ff"],
  ["pink", "#ff7ac0"],
] as const;
export const PEN_CELLS = [1, 2, 4] as const;
const TEXT_CELLS = [5, 7, 10] as const;
const MARGIN = 1;

export type Doodle = { art: string; text: string; tx: number; ty: number; tc: number; ts: number };
export type Posted = Doodle & { id: number; name: string; at: number };

export const BLANK_ART = ".".repeat(COLS * ROWS);
export const API = `${PODDLE}/api/wall`;

export const tidy = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();
export const cut = (s: string, n: number) => [...s].slice(0, n).join("");
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function stroke(art: string, x0: number, y0: number, x1: number, y1: number, size: number, ch: string) {
  const cells = art.split("");
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2));
  for (let i = 0; i <= steps; i++) {
    const left = Math.round(x0 + ((x1 - x0) * i) / steps - size / 2);
    const top = Math.round(y0 + ((y1 - y0) * i) / steps - size / 2);
    for (let y = Math.max(0, top); y < Math.min(ROWS, top + size); y++)
      for (let x = Math.max(0, left); x < Math.min(COLS, left + size); x++) cells[y * COLS + x] = ch;
  }
  return cells.join("");
}

function wrap(ctx: CanvasRenderingContext2D, text: string, w: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= w) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const ch of word) {
      if (line && ctx.measureText(line + ch).width > w) {
        lines.push(line);
        line = "";
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export type TextBox = { x: number; y: number; w: number; h: number };

export function paintDoodle(canvas: HTMLCanvasElement, d: Doodle): TextBox | null {
  const ctx = canvas.getContext("2d")!;
  const u = canvas.width / COLS;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < d.art.length; i++) {
    const c = PALETTE[Number(d.art[i])];
    if (!c) continue;
    ctx.fillStyle = c[1];
    ctx.fillRect((i % COLS) * u, Math.floor(i / COLS) * u, u, u);
  }
  const text = tidy(d.text);
  if (!text) return null;
  let em = TEXT_CELLS[d.ts - 1] ?? TEXT_CELLS[0];
  let lines: string[] = [];
  for (; em >= 3; em -= 0.5) {
    ctx.font = `700 ${em * u}px Offbit, monospace`;
    lines = wrap(ctx, text, (COLS - MARGIN * 2) * u);
    if (lines.length * em <= ROWS - MARGIN * 2) break;
  }
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) / u;
  const h = lines.length * em;
  const cx = clamp(d.tx * COLS, MARGIN + w / 2, COLS - MARGIN - w / 2);
  const cy = clamp(d.ty * ROWS, MARGIN + h / 2, ROWS - MARGIN - h / 2);
  ctx.fillStyle = (PALETTE[d.tc] ?? PALETTE[0])[1];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, cx * u, (cy - h / 2 + (i + 0.5) * em) * u));
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

export const SLOTS = 40;
export function placed(notes: Posted[]) {
  const board: (Posted | null)[] = Array(SLOTS).fill(null);
  for (const n of notes.slice(0, SLOTS)) {
    let at = (n.id * 17) % SLOTS;
    while (board[at]) at = (at + 1) % SLOTS;
    board[at] = n;
  }
  return board;
}

export function useFontTick() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    document.fonts.addEventListener("loadingdone", bump);
    void document.fonts.load("700 32px Offbit").then(bump, () => {});
    return () => document.fonts.removeEventListener("loadingdone", bump);
  }, []);
  return tick;
}

export const describe = (d: Doodle, name: string) =>
  [tidy(d.text) || "Drawing", name && `by ${name}`].filter(Boolean).join(", ");

export async function fetchWall(): Promise<Posted[]> {
  try {
    const r = await fetch(API);
    const j = r.ok ? await r.json() : null;
    return Array.isArray(j?.notes) ? j.notes : [];
  } catch {
    return [];
  }
}

export async function postDoodle(d: Doodle, name: string): Promise<Posted | string> {
  try {
    const r = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ ...d, text: tidy(d.text), name: tidy(name) }),
    });
    const j = await r.json().catch(() => null);
    return r.ok && j?.note ? j.note : String(j?.error ?? "off");
  } catch {
    return "off";
  }
}

export function refusal(code: string) {
  if (code === "length") return "That text is too long.";
  if (code === "link" || code === "email" || code === "handle") return "No links, emails or handles.";
  if (code === "profanity") return "No swearing, please.";
  if (code === "rate") return "That's enough doodles for now. Try again later.";
  return "Posting is off right now.";
}
