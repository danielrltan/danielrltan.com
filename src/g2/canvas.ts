import { g2RoundRect, type G2OutlineOptions } from "./outline";

type PathLike = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "closePath">;

export function g2RoundRectPath(
  ctx: PathLike,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  opts: G2OutlineOptions = {},
): void {
  const c = g2RoundRect(x, y, w, h, r, { segs: 16, ...opts, hole: false });
  for (let i = 0; i < c.count; i++) {
    if (i === 0) ctx.moveTo(c.p[0]!, c.p[1]!);
    else ctx.lineTo(c.p[2 * i]!, c.p[2 * i + 1]!);
  }
  ctx.closePath();
}
