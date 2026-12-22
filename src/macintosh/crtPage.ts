import { g2PillPath } from "../g2";
import { CRT_LAYOUT, CRT_TEX_H, CRT_TEX_W } from "./macBeats";

type Box = { x: number; y: number; w: number; h: number };
type Op =
  | { kind: "text"; s: string; x: number; y: number; h: number; font: string; spacing: string; color: string; glow: number; page: boolean }
  | ({ kind: "rect"; color: string; page: boolean } & Box)
  | ({ kind: "pill"; color: string; page: boolean } & Box)
  | ({ kind: "paddle"; deg: number } & Box);

const PAD = Math.round(CRT_TEX_W * CRT_LAYOUT.padFrac);
const TOP = CRT_LAYOUT.contentTopFrac * CRT_TEX_H;
const W = CRT_TEX_W - 2 * PAD;
const H = (CRT_LAYOUT.contentBottomFrac - CRT_LAYOUT.contentTopFrac) * CRT_TEX_H;
const PAGE_X = PAD + W * 0.445;
const FILES_Y = TOP + (CRT_TEX_W * CRT_LAYOUT.mediaWFrac * 9) / 16 + 14;

const HAIR = "rgba(255, 96, 30, 0.3)";
const INK = "#0a0806";
const PAPER = "#f4e6d0";
const HOT = "#ffd6a0";
const ACCENT = "#ff4f00";
const DIM = "#e07b34";

let ops: Op[] = [];
let shown = 1;
let repaint: (() => void) | null = null;

export function onCrtPageRepaint(fn: (() => void) | null) {
  repaint = fn;
}
export function clearCrtPage() {
  ops = [];
}
export function revealCrtPage(p: number) {
  shown = p;
  repaint?.();
}

function textColor(el: Element, hot: Element | null): string {
  const button = el.closest(".crt-files button");
  if (button) return button === hot || button.getAttribute("aria-current") === "true" ? HOT : DIM;
  if (el.closest(".crt-link")) return INK;
  if (el.closest("h3")) return "#ff8a3d";
  if (el.closest(".crt-meta")) return DIM;
  return PAPER;
}

export function snapCrtPage(root: HTMLElement, hot: Element | null) {
  const base = root.getBoundingClientRect();
  if (!base.width || !base.height) return;
  const kx = W / base.width;
  const ky = H / base.height;
  const box = (r: DOMRect): Box => ({
    x: PAD + (r.left - base.left) * kx,
    y: TOP + (r.top - base.top) * ky,
    w: r.width * kx,
    h: r.height * ky,
  });
  const next: Op[] = [];

  for (const b of root.querySelectorAll(".crt-files button")) {
    const r = box(b.getBoundingClientRect());
    if (b.getAttribute("aria-current") === "true") {
      next.push({ kind: "rect", ...r, color: "rgba(255, 79, 0, 0.2)", page: false });
      next.push({ kind: "rect", ...r, w: 4, color: ACCENT, page: false });
    }
    next.push({ kind: "rect", ...r, h: 1, color: HAIR, page: false });
  }
  for (const a of root.querySelectorAll(".crt-link"))
    next.push({ kind: "pill", ...box(a.getBoundingClientRect()), color: a === hot ? HOT : ACCENT, page: true });
  for (const svg of root.querySelectorAll("svg")) {
    const deg = /rotate\((-?[\d.]+)/.exec(svg.querySelector("g")?.getAttribute("transform") ?? "")?.[1];
    next.push({ kind: "paddle", ...box(svg.getBoundingClientRect()), deg: Number(deg ?? 0) });
  }

  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement!;
    const cs = getComputedStyle(el);
    const heading = !!el.closest("h3");
    let line: Extract<Op, { kind: "text" }> | null = null;
    for (const m of n.nodeValue!.matchAll(/\S+/g)) {
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const r = range.getClientRects()[0];
      if (!r) continue;
      const b = box(r);
      if (line && Math.abs(line.y - b.y) < b.h / 2) {
        line.s += ` ${m[0]}`;
        continue;
      }
      line = {
        kind: "text",
        s: m[0],
        x: b.x,
        y: b.y,
        h: b.h,
        font: `${cs.fontWeight} ${parseFloat(cs.fontSize) * ky}px ${cs.fontFamily}`,
        spacing: `${(parseFloat(cs.letterSpacing) || 0) * ky}px`,
        color: textColor(el, hot),
        glow: heading ? 12 : 0,
        page: !!el.closest(".crt-page"),
      };
      next.push(line);
    }
  }
  ops = next;
  repaint?.();
}

function paddle(ctx: CanvasRenderingContext2D, o: Extract<Op, { kind: "paddle" }>) {
  const k = Math.min(o.w / 120, o.h / 100);
  ctx.save();
  ctx.translate(o.x + (o.w - 120 * k) / 2, o.y + (o.h - 100 * k) / 2);
  ctx.scale(k, k);
  ctx.translate(60, 92);
  ctx.rotate((o.deg * Math.PI) / 180);
  ctx.translate(-60, -92);
  ctx.fillStyle = "rgba(255, 79, 0, 0.6)";
  ctx.beginPath();
  ctx.roundRect(55, 62, 10, 28, 4);
  ctx.fill();
  ctx.fillStyle = ACCENT;
  ctx.beginPath();
  ctx.roundRect(42, 14, 36, 50, 13);
  ctx.fill();
  ctx.restore();
}

export function drawCrtPage(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.fillStyle = INK;
  ctx.fillRect(PAGE_X, TOP - 4, PAD + W + 6 - PAGE_X, H + 8);
  ctx.fillRect(PAD - 2, FILES_Y, PAGE_X - PAD, TOP + H + 4 - FILES_Y);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const page of [false, true]) {
    if (page && shown < 1) {
      ctx.beginPath();
      ctx.rect(0, 0, CRT_TEX_W, TOP + H * shown);
      ctx.clip();
    }
    for (const o of ops) {
      if ((o.kind === "paddle" || o.page) !== page) continue;
      if (o.kind === "paddle") {
        paddle(ctx, o);
        continue;
      }
      ctx.fillStyle = o.color;
      if (o.kind === "rect") ctx.fillRect(o.x, o.y, o.w, o.h);
      else if (o.kind === "pill") {
        ctx.beginPath();
        g2PillPath(ctx, o.x, o.y, o.w, o.h);
        ctx.fill();
      } else {
        ctx.font = o.font;
        ctx.letterSpacing = o.spacing;
        ctx.shadowColor = "rgba(255, 79, 0, 0.6)";
        ctx.shadowBlur = o.glow;
        const m = ctx.measureText(o.s);
        const share = m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
        ctx.fillText(o.s, o.x, o.y + o.h * share);
        ctx.shadowBlur = 0;
      }
    }
  }
  ctx.restore();
}
