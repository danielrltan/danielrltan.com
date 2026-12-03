import { G2_N, capTable, cornerTable } from "./corner";
import { G2_FROM_CIRCLE } from "./tokens";

type PathLike = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "closePath">;

export interface G2PathOptions {
  n?: number;
  segs?: number;
}

export function g2RoundRectPath(
  ctx: PathLike,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  opts: G2PathOptions = {},
): void {
  if (w < 0) {
    x += w;
    w = -w;
  }
  if (h < 0) {
    y += h;
    h = -h;
  }
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!(rr > 0)) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    return;
  }
  const t = cornerTable(opts.n ?? G2_N, opts.segs ?? 16);
  const s = t.segs;
  const tx = t.x;
  const ty = t.y;
  const r0 = x + w - rr;
  const b0 = y + h - rr;
  const l0 = x + rr;
  const t0 = y + rr;
  ctx.moveTo(r0, y);
  for (let k = s - 1; k >= 0; k--) ctx.lineTo(r0 + rr * tx[k]!, t0 - rr * ty[k]!);
  for (let k = 0; k <= s; k++) ctx.lineTo(r0 + rr * tx[k]!, b0 + rr * ty[k]!);
  for (let k = s; k >= 0; k--) ctx.lineTo(l0 - rr * tx[k]!, b0 + rr * ty[k]!);
  for (let k = 0; k <= s; k++) ctx.lineTo(l0 - rr * tx[k]!, t0 - rr * ty[k]!);
  ctx.closePath();
}

export function g2PillPath(ctx: PathLike, x: number, y: number, w: number, h: number): void {
  if (w < 0) {
    x += w;
    w = -w;
  }
  if (h < 0) {
    y += h;
    h = -h;
  }
  const cap = capTable();
  const e = cap.ext * h;
  const S = cap.x.length - 1;
  if (w < 2 * e) {
    g2RoundRectPath(ctx, x, y, w, h, Math.min(w, h) / 2, { n: 2 });
    return;
  }
  const r0 = x + w - e;
  const l0 = x + e;
  ctx.moveTo(l0, y);
  for (let k = 0; k <= S; k++) ctx.lineTo(r0 + cap.x[k]! * h, y + cap.y[k]! * h);
  for (let k = 0; k <= S; k++) ctx.lineTo(l0 - cap.x[k]! * h, y + h - cap.y[k]! * h);
  ctx.closePath();
}

export function g2CornerTicks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  arm: number,
  thickness: number,
  r: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, arm, arm);
  ctx.rect(x + w - arm, y, arm, arm);
  ctx.rect(x, y + h - arm, arm, arm);
  ctx.rect(x + w - arm, y + h - arm, arm, arm);
  ctx.clip();
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = thickness;
  ctx.beginPath();
  const half = thickness / 2;
  g2RoundRectPath(ctx, x + half, y + half, w - thickness, h - thickness, Math.max(0, r - half));
  ctx.stroke();
  ctx.restore();
}

export function cssG2Radius(cs: CSSStyleDeclaration, token: string, fallback: number): number {
  const v = parseFloat(cs.getPropertyValue(token));
  if (!Number.isFinite(v)) return fallback;
  const squircle = typeof CSS !== "undefined" && CSS.supports("corner-shape", "squircle");
  return squircle ? v : v * G2_FROM_CIRCLE;
}
