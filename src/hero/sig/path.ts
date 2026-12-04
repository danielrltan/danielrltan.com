import * as THREE from "three";

export interface StrokePiece {
  points: THREE.Vector3[];
  times: number[];
}

interface Pt {
  x: number;
  y: number;
  t: number;
}

const MIN_GAP = 0.004;
const STEP = 0.005;
const CORNER_SPAN = 0.025;
const CORNER_COS = Math.cos((100 * Math.PI) / 180);
const HOOK = 0.04;
const SMOOTH_PASSES = 8;
const MIN_BEND = 0.05;
const MAX_SHIFT = 0.025;
const BEND_PASSES = 300;
const BEND_RATE = 0.4;
const BEND_SPAN = 3;
const STROKE_LIFT = 0.012;
const PIECE_LIFT = 0.00075;

const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function cumulative(p: Pt[]): number[] {
  const c = [0];
  for (let i = 1; i < p.length; i++) c.push(c[i - 1]! + gap(p[i]!, p[i - 1]!));
  return c;
}

function pointAt(p: Pt[], c: number[], s: number, from: number): { x: number; y: number } {
  let j = Math.max(1, from);
  while (j < p.length - 1 && c[j]! < s) j++;
  while (j > 1 && c[j - 1]! > s) j--;
  const a = p[j - 1]!;
  const b = p[j]!;
  const k = Math.min(1, Math.max(0, (s - c[j - 1]!) / Math.max(1e-9, c[j]! - c[j - 1]!)));
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

function corners(p: Pt[]): { at: number[]; c: number[] } {
  const c = cumulative(p);
  const total = c[c.length - 1]!;
  const turn = p.map((q, i) => {
    if (c[i]! < CORNER_SPAN * 0.5 || c[i]! > total - CORNER_SPAN * 0.5) return 1;
    const a = pointAt(p, c, Math.max(0, c[i]! - CORNER_SPAN), i);
    const b = pointAt(p, c, Math.min(total, c[i]! + CORNER_SPAN), i);
    const ux = q.x - a.x;
    const uy = q.y - a.y;
    const vx = b.x - q.x;
    const vy = b.y - q.y;
    const n = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    return n < 1e-12 ? 1 : (ux * vx + uy * vy) / n;
  });
  const at: number[] = [];
  for (let i = 1; i < p.length - 1; i++) {
    if (turn[i]! > CORNER_COS) continue;
    let peak = true;
    for (let j = i - 1; j >= 0 && c[i]! - c[j]! < CORNER_SPAN; j--) if (turn[j]! < turn[i]!) peak = false;
    for (let j = i + 1; j < p.length && c[j]! - c[i]! < CORNER_SPAN; j++) if (turn[j]! <= turn[i]!) peak = false;
    if (peak) at.push(i);
  }
  return { at, c };
}

function bendRadius(q: Pt[], i: number, h: number): number {
  const a = q[Math.max(0, i - h)]!;
  const m = q[i]!;
  const b = q[Math.min(q.length - 1, i + h)]!;
  const area = Math.abs((m.x - a.x) * (b.y - a.y) - (m.y - a.y) * (b.x - a.x));
  return area < 1e-12 ? Infinity : (gap(m, a) * gap(b, m) * gap(b, a)) / (2 * area);
}

function relax(q: Pt[], weight: (i: number) => number): Pt[] {
  const out = q.map((p) => ({ ...p }));
  for (let i = 1; i < q.length - 1; i++) {
    const w = weight(i);
    if (!w) continue;
    const a = q[i - 1]!;
    const b = q[i + 1]!;
    out[i]!.x += w * ((a.x + b.x) / 2 - q[i]!.x);
    out[i]!.y += w * ((a.y + b.y) / 2 - q[i]!.y);
  }
  return out;
}

function smoothPiece(raw: Pt[]): Pt[] {
  const curve = new THREE.CatmullRomCurve3(
    raw.map((p) => new THREE.Vector3(p.x, p.y, 0)),
    false,
    "centripetal",
  );
  const n0 = raw.length;
  const count = Math.max(2, Math.ceil(curve.getLength() / STEP));
  const v = new THREE.Vector3();
  let q: Pt[] = [];
  for (let k = 0; k <= count; k++) {
    const u = curve.getUtoTmapping(k / count, 0);
    curve.getPoint(u, v);
    const f = u * (n0 - 1);
    const j = Math.min(n0 - 2, Math.floor(f));
    const a = raw[j]!;
    const b = raw[j + 1]!;
    q.push({ x: v.x, y: v.y, t: a.t + (b.t - a.t) * (f - j) });
  }
  for (let pass = 0; pass < SMOOTH_PASSES; pass++) q = relax(q, () => 0.5);
  const home = q.map((p) => ({ ...p }));
  for (let pass = 0; pass < BEND_PASSES; pass++) {
    const w = new Float64Array(q.length);
    for (let i = 1; i < q.length - 1; i++) {
      if (bendRadius(q, i, BEND_SPAN) >= MIN_BEND) continue;
      for (let k = -BEND_SPAN; k <= BEND_SPAN; k++) {
        const j = i + k;
        if (j > 0 && j < q.length - 1) w[j] = Math.max(w[j]!, 1 - Math.abs(k) / (BEND_SPAN + 1));
      }
    }
    let moved = false;
    const next = relax(q, (i) => w[i]! * BEND_RATE);
    for (let i = 1; i < q.length - 1; i++) {
      if (!w[i]) continue;
      if (gap(next[i]!, home[i]!) > MAX_SHIFT) next[i] = q[i]!;
      else moved = true;
    }
    q = next;
    if (!moved) break;
  }
  return q;
}

export function strokePieces(raw: Array<[number, number, number]>, aspect: number, index: number): StrokePiece[] {
  const pts: Pt[] = raw.map(([nx, ny, t]) => ({ x: (nx - 0.5) * aspect, y: 0.5 - ny, t }));
  let kept: Pt[] = [pts[0]!];
  for (const p of pts.slice(1)) if (gap(p, kept[kept.length - 1]!) > MIN_GAP) kept.push(p);
  if (kept.length < 2) kept = [pts[0]!, pts[pts.length - 1]!];
  const { at, c } = corners(kept);
  const total = c[c.length - 1]!;
  let first = 0;
  let last = kept.length - 1;
  if (at.length && c[at[0]!]! < HOOK) first = at.shift()!;
  if (at.length && total - c[at[at.length - 1]!]! < HOOK) last = at.pop()!;
  const cuts = [first, ...at, last];
  const pieces: StrokePiece[] = [];
  for (let k = 0; k < cuts.length - 1; k++) {
    const part = kept.slice(cuts[k]!, cuts[k + 1]! + 1);
    if (part.length < 2) continue;
    const z = STROKE_LIFT * index + PIECE_LIFT * k;
    const q = smoothPiece(part);
    pieces.push({ points: q.map((p) => new THREE.Vector3(p.x, p.y, z)), times: q.map((p) => p.t) });
  }
  return pieces;
}
