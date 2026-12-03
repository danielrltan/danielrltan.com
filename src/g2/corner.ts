export const G2_N = 4;
export const G2_CSS_K = Math.log2(G2_N);
export const blenderProfile = (n = G2_N): number => Math.pow(2, -2 / n);

export interface CornerTable {
  readonly n: number;
  readonly segs: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly nx: Float64Array;
  readonly ny: Float64Array;
}

export function sePoint(psi: number, n: number): [number, number] {
  const c = Math.cos(psi);
  const s = Math.sin(psi);
  if (s <= 1e-12) return [1, 0];
  if (c <= 1e-12) return [0, 1];
  const q = Math.pow(s / c, 1 / (n - 1));
  const x = Math.pow(1 + Math.pow(q, n), -1 / n);
  return [x, q * x];
}

const DENSE = 2048;
const tables = new Map<string, CornerTable>();

export function cornerTable(n = G2_N, segs = 8, alpha = 0.5): CornerTable {
  const key = `${n}|${segs}|${alpha}`;
  const hit = tables.get(key);
  if (hit) return hit;
  const half = Math.PI / 4;
  const w = new Float64Array(DENSE + 1);
  const psiAt = (j: number) => (half * j) / DENSE;
  let sA = 0;
  let sB = 0;
  const a = new Float64Array(DENSE + 1);
  const b = new Float64Array(DENSE + 1);
  let prev = sePoint(0, n);
  for (let j = 1; j <= DENSE; j++) {
    const p = sePoint(psiAt(j), n);
    const ds = Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    const dpsi = half / DENSE;
    sA += Math.sqrt(ds * dpsi);
    sB += dpsi;
    a[j] = sA;
    b[j] = sB;
    prev = p;
  }
  for (let j = 0; j <= DENSE; j++) w[j] = alpha * (a[j]! / sA) + (1 - alpha) * (b[j]! / sB);
  const psi = new Float64Array(segs + 1);
  const halfSegs = segs / 2;
  const lo = Math.ceil(halfSegs);
  for (let k = 0; k < lo; k++) {
    const t = k / halfSegs;
    let j = 0;
    while (j < DENSE && w[j + 1]! < t) j++;
    const w0 = w[j]!;
    const w1 = w[Math.min(DENSE, j + 1)]!;
    const f = w1 > w0 ? (t - w0) / (w1 - w0) : 0;
    psi[k] = psiAt(j) + f * (half / DENSE);
    psi[segs - k] = Math.PI / 2 - psi[k]!;
  }
  if (segs % 2 === 0) psi[halfSegs] = half;
  const x = new Float64Array(segs + 1);
  const y = new Float64Array(segs + 1);
  const nx = new Float64Array(segs + 1);
  const ny = new Float64Array(segs + 1);
  for (let k = 0; k <= segs; k++) {
    const p = sePoint(psi[k]!, n);
    x[k] = p[0];
    y[k] = p[1];
    nx[k] = Math.cos(psi[k]!);
    ny[k] = Math.sin(psi[k]!);
  }
  x[0] = 1;
  y[0] = 0;
  nx[0] = 1;
  ny[0] = 0;
  x[segs] = 0;
  y[segs] = 1;
  nx[segs] = 0;
  ny[segs] = 1;
  const t: CornerTable = { n, segs, x, y, nx, ny };
  tables.set(key, t);
  return t;
}

interface TurnBase {
  u: Float64Array;
  s: Float64Array;
}

const GRID = 1024;
const turnBases = new Map<number, TurnBase>();
const turnTables = new Map<string, Float64Array>();

function turnBase(n: number): TurnBase {
  const hit = turnBases.get(n);
  if (hit) return hit;
  const J = 4096;
  const psi = new Float64Array(J + 1);
  const arc = new Float64Array(J + 1);
  let prev = sePoint(0, n);
  for (let j = 1; j <= J; j++) {
    psi[j] = ((Math.PI / 2) * j) / J;
    const p = sePoint(psi[j]!, n);
    arc[j] = arc[j - 1]! + Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  const total = arc[J]!;
  const u = new Float64Array(GRID + 1);
  const s = new Float64Array(GRID + 1);
  let j = 0;
  for (let g = 0; g <= GRID; g++) {
    const target = (g / GRID) * total;
    while (j < J - 1 && arc[j + 1]! < target) j++;
    const f = (target - arc[j]!) / (arc[j + 1]! - arc[j]! || 1);
    u[g] = g / GRID;
    s[g] = (psi[j]! + f * (psi[j + 1]! - psi[j]!)) / (Math.PI / 2);
  }
  s[0] = 0;
  s[GRID] = 1;
  const base = { u, s };
  turnBases.set(n, base);
  return base;
}

function arcAtPsi(n: number, psi: number): number {
  const b = turnBase(n);
  const t = psi / (Math.PI / 2);
  let lo = 0;
  let hi = GRID;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (b.s[mid]! < t) lo = mid;
    else hi = mid;
  }
  const f = (t - b.s[lo]!) / (b.s[hi]! - b.s[lo]! || 1);
  return b.u[lo]! + f * (b.u[hi]! - b.u[lo]!);
}

export function turnCorner(turn: number, n = G2_N, segs = 8): Float64Array {
  const key = `${n}|${segs}|${turn.toFixed(9)}`;
  const hit = turnTables.get(key);
  if (hit) return hit;
  const b = turnBase(n);
  const X = new Float64Array(GRID + 1);
  const Y = new Float64Array(GRID + 1);
  const du = 1 / GRID;
  for (let g = 1; g <= GRID; g++) {
    const a0 = turn * b.s[g - 1]!;
    const a1 = turn * b.s[g]!;
    X[g] = X[g - 1]! + 0.5 * du * (Math.cos(a0) + Math.cos(a1));
    Y[g] = Y[g - 1]! + 0.5 * du * (Math.sin(a0) + Math.sin(a1));
  }
  const d = X[GRID]! - Y[GRID]! / Math.tan(turn);
  const t = cornerTable(n, segs);
  const out = new Float64Array((segs + 1) * 3);
  for (let k = 0; k <= segs; k++) {
    const uk = arcAtPsi(n, Math.atan2(t.ny[k]!, t.nx[k]!)) * GRID;
    const g = Math.min(GRID - 1, Math.floor(uk));
    const f = uk - g;
    const sAt = b.s[g]! + f * (b.s[g + 1]! - b.s[g]!);
    out[3 * k] = (X[g]! + f * (X[g + 1]! - X[g]!)) / d;
    out[3 * k + 1] = (Y[g]! + f * (Y[g + 1]! - Y[g]!)) / d;
    out[3 * k + 2] = turn * sAt;
  }
  out[3 * segs] = 1 + Math.cos(turn);
  out[3 * segs + 1] = Math.sin(turn);
  out[3 * segs + 2] = turn;
  turnTables.set(key, out);
  return out;
}

export const G2_CAP_TURN = 0.42;

export interface CapTable {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly a: Float64Array;
  readonly ext: number;
}

const caps = new Map<number, CapTable>();

export function capTable(samples = 40): CapTable {
  const hit = caps.get(samples);
  if (hit) return hit;
  const steps = 2048;
  const ramp = 2 * G2_CAP_TURN;
  const arc = Math.PI - 2 * G2_CAP_TURN;
  const len = 2 * ramp + arc;
  const ds = len / steps;
  const kappa = (s: number) => (s < ramp ? s / ramp : s > ramp + arc ? (len - s) / ramp : 1);
  const X = new Float64Array(steps + 1);
  const Y = new Float64Array(steps + 1);
  const A = new Float64Array(steps + 1);
  for (let i = 1; i <= steps; i++) {
    const s0 = (i - 1) * ds;
    const mid = A[i - 1]! + 0.25 * ds * (kappa(s0) + kappa(s0 + 0.5 * ds));
    X[i] = X[i - 1]! + ds * Math.cos(mid);
    Y[i] = Y[i - 1]! + ds * Math.sin(mid);
    A[i] = A[i - 1]! + 0.5 * ds * (kappa(s0) + kappa(s0 + ds));
  }
  const H = Y[steps]!;
  let ext = 0;
  for (let i = 0; i <= steps; i++) ext = Math.max(ext, X[i]! / H);
  const x = new Float64Array(samples + 1);
  const y = new Float64Array(samples + 1);
  const a = new Float64Array(samples + 1);
  for (let k = 0; k <= samples; k++) {
    const u = 0.5 - 0.5 * Math.cos((Math.PI * k) / samples);
    const i = Math.round(u * steps);
    x[k] = X[i]! / H;
    y[k] = Y[i]! / H;
    a[k] = A[i]!;
  }
  x[0] = 0;
  y[0] = 0;
  a[0] = 0;
  x[samples] = 0;
  y[samples] = 1;
  a[samples] = Math.PI;
  const t: CapTable = { x, y, a, ext };
  caps.set(samples, t);
  return t;
}
