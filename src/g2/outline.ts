import { G2_N, capTable, cornerTable, turnCorner } from "./corner";

export type P2 = readonly [number, number];

export interface G2Contour {
  readonly p: Float64Array;
  readonly n: Float64Array;
  readonly count: number;
  readonly hole: boolean;
}

export interface G2OutlineOptions {
  n?: number;
  segs?: number;
  hole?: boolean;
}

export function signedArea(pts: ReadonlyArray<P2>): number {
  let a = 0;
  for (let i = 0, m = pts.length; i < m; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % m]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

class Builder {
  readonly p: number[] = [];
  readonly n: number[] = [];
  push(x: number, y: number, nx: number, ny: number): void {
    const k = this.p.length;
    if (k >= 2) {
      const dx = x - this.p[k - 2]!;
      const dy = y - this.p[k - 1]!;
      const dn = Math.abs(nx - this.n[k - 2]!) + Math.abs(ny - this.n[k - 1]!);
      if (dx * dx + dy * dy < 1e-18 && dn < 1e-9) return;
    }
    this.p.push(x, y);
    this.n.push(nx, ny);
  }
  done(hole: boolean): G2Contour {
    const k = this.p.length;
    if (k >= 4) {
      const dx = this.p[0]! - this.p[k - 2]!;
      const dy = this.p[1]! - this.p[k - 1]!;
      const dn = Math.abs(this.n[0]! - this.n[k - 2]!) + Math.abs(this.n[1]! - this.n[k - 1]!);
      if (dx * dx + dy * dy < 1e-18 && dn < 1e-9) {
        this.p.length = k - 2;
        this.n.length = k - 2;
      }
    }
    return { p: Float64Array.from(this.p), n: Float64Array.from(this.n), count: this.p.length / 2, hole };
  }
}

export function g2Outline(
  points: ReadonlyArray<P2>,
  radius: number | ReadonlyArray<number>,
  opts: G2OutlineOptions = {},
): G2Contour {
  const hole = !!opts.hole;
  const pts = points.slice();
  const rad = typeof radius === "number" ? pts.map(() => radius) : radius.slice();
  if (signedArea(pts) > 0 === hole) {
    pts.reverse();
    rad.reverse();
  }
  const m = pts.length;
  const len = pts.map((p, i) => {
    const q = pts[(i + 1) % m]!;
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  });
  const scale = pts.map(() => 1);
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    const s = rad[i]! + rad[j]!;
    if (s > len[i]!) {
      const f = len[i]! / s;
      scale[i] = Math.min(scale[i]!, f);
      scale[j] = Math.min(scale[j]!, f);
    }
  }
  const n = opts.n ?? G2_N;
  const segs = opts.segs ?? 8;
  const b = new Builder();
  for (let i = 0; i < m; i++) {
    const v = pts[i]!;
    const pv = pts[(i + m - 1) % m]!;
    const nv = pts[(i + 1) % m]!;
    const la = Math.hypot(pv[0] - v[0], pv[1] - v[1]);
    const lb = Math.hypot(nv[0] - v[0], nv[1] - v[1]);
    const xx = (v[0] - pv[0]) / la;
    const xy = (v[1] - pv[1]) / la;
    const bx = (nv[0] - v[0]) / lb;
    const by = (nv[1] - v[1]) / lb;
    const turn = Math.atan2(xx * by - xy * bx, xx * bx + xy * by);
    const r = rad[i]! * scale[i]!;
    if (r <= 1e-9 || Math.abs(turn) < 1e-9 || Math.abs(turn) > Math.PI - 1e-3) {
      b.push(v[0], v[1], xy, -xx);
      b.push(v[0], v[1], by, -bx);
      continue;
    }
    const k = Math.max(2, Math.round((segs * Math.abs(turn)) / (Math.PI / 2)));
    const c = turnCorner(turn, n, k);
    const sx = v[0] - r * xx;
    const sy = v[1] - r * xy;
    for (let j = 0; j <= k; j++) {
      const X = c[3 * j]!;
      const Y = c[3 * j + 1]!;
      const th = c[3 * j + 2]!;
      const tx = Math.cos(th) * xx - Math.sin(th) * xy;
      const ty = Math.cos(th) * xy + Math.sin(th) * xx;
      b.push(sx + r * (X * xx - Y * xy), sy + r * (X * xy + Y * xx), ty, -tx);
    }
  }
  return b.done(hole);
}

export function g2RoundRect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | readonly [number, number, number, number],
  opts: G2OutlineOptions = {},
): G2Contour {
  const pts: P2[] = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  return g2Outline(pts, typeof r === "number" ? r : [...r], opts);
}

export function g2Superellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  opts: G2OutlineOptions = {},
): G2Contour {
  const t = cornerTable(opts.n ?? G2_N, opts.segs ?? 8);
  const b = new Builder();
  const quads: Array<[number, number, boolean]> = [
    [1, 1, false],
    [-1, 1, true],
    [-1, -1, false],
    [1, -1, true],
  ];
  for (const [sx, sy, rev] of quads) {
    for (let j = 0; j <= t.segs; j++) {
      const k = rev ? t.segs - j : j;
      const nx = (sx * t.nx[k]!) / rx;
      const ny = (sy * t.ny[k]!) / ry;
      const nl = Math.hypot(nx, ny);
      b.push(cx + sx * rx * t.x[k]!, cy + sy * ry * t.y[k]!, nx / nl, ny / nl);
    }
  }
  const c = b.done(false);
  return opts.hole ? reverseContour(c) : c;
}

export function reverseContour(c: G2Contour): G2Contour {
  const p = new Float64Array(c.p.length);
  const n = new Float64Array(c.n.length);
  for (let i = 0; i < c.count; i++) {
    const j = c.count - 1 - i;
    p[2 * i] = c.p[2 * j]!;
    p[2 * i + 1] = c.p[2 * j + 1]!;
    n[2 * i] = -c.n[2 * j]!;
    n[2 * i + 1] = -c.n[2 * j + 1]!;
  }
  return { p, n, count: c.count, hole: !c.hole };
}

export function minConvexRadius(c: G2Contour): number {
  let best = Infinity;
  const m = c.count;
  for (let i = 0; i < m; i++) {
    const a = (i + m - 1) % m;
    const d = (i + 1) % m;
    const x0 = c.p[2 * a]!, y0 = c.p[2 * a + 1]!;
    const x1 = c.p[2 * i]!, y1 = c.p[2 * i + 1]!;
    const x2 = c.p[2 * d]!, y2 = c.p[2 * d + 1]!;
    const cr = (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1);
    if (cr <= 1e-14) continue;
    const l01 = Math.hypot(x1 - x0, y1 - y0);
    const l12 = Math.hypot(x2 - x1, y2 - y1);
    const l02 = Math.hypot(x2 - x0, y2 - y0);
    if (l01 < 1e-12 || l12 < 1e-12) continue;
    const rho = (l01 * l12 * l02) / (2 * cr);
    if (rho < best) best = rho;
  }
  return best;
}

export interface CurvatureSegment {
  readonly L: number;
  readonly k0: number;
  readonly k1: number;
}

export interface G2Path {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly phi: Float64Array;
}

export function g2CurvaturePath(
  x0: number,
  y0: number,
  heading: number,
  segments: ReadonlyArray<CurvatureSegment>,
  steps = 2048,
): G2Path {
  const total = segments.reduce((a, g) => a + g.L, 0);
  const ds = total / steps;
  const kAt = (s: number) => {
    let a = 0;
    for (const g of segments) {
      if (s <= a + g.L) return g.L > 0 ? g.k0 + ((g.k1 - g.k0) * (s - a)) / g.L : g.k1;
      a += g.L;
    }
    return segments.length ? segments[segments.length - 1]!.k1 : 0;
  };
  const x = new Float64Array(steps + 1);
  const y = new Float64Array(steps + 1);
  const phi = new Float64Array(steps + 1);
  x[0] = x0;
  y[0] = y0;
  phi[0] = heading;
  for (let i = 1; i <= steps; i++) {
    const s0 = (i - 1) * ds;
    const mid = phi[i - 1]! + 0.25 * ds * (kAt(s0) + kAt(s0 + 0.5 * ds));
    x[i] = x[i - 1]! + ds * Math.cos(mid);
    y[i] = y[i - 1]! + ds * Math.sin(mid);
    phi[i] = phi[i - 1]! + 0.5 * ds * (kAt(s0) + kAt(s0 + ds));
  }
  return { x, y, phi };
}

export function g2StrokeOutline(
  path: G2Path,
  halfWidth: number,
  opts: { maxTurn?: number; maxLen?: number; capSamples?: number } = {},
): G2Contour {
  const maxTurn = opts.maxTurn ?? 0.07;
  const maxLen = opts.maxLen ?? 4 * halfWidth;
  const last = path.x.length - 1;
  const keep: number[] = [0];
  let turn = 0;
  let len = 0;
  for (let i = 1; i < last; i++) {
    turn += Math.abs(path.phi[i]! - path.phi[i - 1]!);
    len += Math.hypot(path.x[i]! - path.x[i - 1]!, path.y[i]! - path.y[i - 1]!);
    if (turn >= maxTurn || len >= maxLen) {
      keep.push(i);
      turn = 0;
      len = 0;
    }
  }
  keep.push(last);
  const w = 2 * halfWidth;
  const cap = capTable(opts.capSamples ?? 24);
  const S = cap.x.length - 1;
  const b = new Builder();
  const side = (i: number, sgn: number) => {
    const c = Math.cos(path.phi[i]!);
    const sn = Math.sin(path.phi[i]!);
    b.push(path.x[i]! - sgn * halfWidth * sn, path.y[i]! + sgn * halfWidth * c, -sgn * sn, sgn * c);
  };
  const capAt = (i: number, dir: number) => {
    const fx = dir * Math.cos(path.phi[i]!);
    const fy = dir * Math.sin(path.phi[i]!);
    const lx = -fy;
    const ly = fx;
    for (let k = 1; k < S; k++) {
      const u = cap.x[k]! * w;
      const v = -halfWidth + cap.y[k]! * w;
      const ca = Math.cos(cap.a[k]!);
      const sa = Math.sin(cap.a[k]!);
      const tx = fx * ca + lx * sa;
      const ty = fy * ca + ly * sa;
      b.push(path.x[i]! + fx * u + lx * v, path.y[i]! + fy * u + ly * v, ty, -tx);
    }
  };
  for (const i of keep) side(i, -1);
  capAt(last, 1);
  for (let j = keep.length - 1; j >= 0; j--) side(keep[j]!, 1);
  capAt(0, -1);
  return b.done(false);
}
