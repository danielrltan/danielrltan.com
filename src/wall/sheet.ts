export type Slot = { i: number; x: number; y: number; w: number; h: number };
type Block = { bx: number; by: number; from: number };

const COLS = 3;
const ROWS = 2;
const SINGLES = [0, 1, 2, 3, 4, 5].map((k) => [k % COLS, Math.floor(k / COLS), 1] as const);
const BIG_LEFT = [[0, 0, 2], [2, 0, 1], [2, 1, 1]] as const;
const BIG_RIGHT = [[1, 0, 2], [0, 0, 1], [0, 1, 1]] as const;

function hash(a: number, b: number, c: number) {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const cellsOf = (bx: number, by: number) => {
  const r = hash(bx, by, 0);
  return r < 0.34 ? SINGLES : r < 0.67 ? BIG_LEFT : BIG_RIGHT;
};

const blocks = new Map<string, Block>();
let ring = -1;
let filled = 0;

function growTo(radius: number) {
  while (ring < radius) {
    ring++;
    const around: [number, number][] = [];
    for (let y = -ring; y <= ring; y++)
      for (let x = -ring; x <= ring; x++) if (Math.max(Math.abs(x), Math.abs(y)) === ring) around.push([x, y]);
    around.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    for (const [bx, by] of around) {
      blocks.set(`${bx},${by}`, { bx, by, from: filled });
      filled += cellsOf(bx, by).length;
    }
  }
}

export function reach(count: number) {
  let r = 0;
  let n = 0;
  for (; n < count; r++) {
    growTo(r);
    n = 0;
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) n += cellsOf(x, y).length;
  }
  return Math.max(0, r - 1);
}

export function slotsIn(left: number, top: number, right: number, bottom: number): Slot[] {
  const y0 = Math.floor(top / ROWS + 0.5);
  const y1 = Math.floor(bottom / ROWS + 0.5);
  const x0 = Math.floor(left / COLS) - 1;
  const x1 = Math.ceil(right / COLS) + 1;
  growTo(Math.max(Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1)));
  const out: Slot[] = [];
  for (let by = y0; by <= y1; by++)
    for (let bx = x0; bx <= x1; bx++) {
      const b = blocks.get(`${bx},${by}`)!;
      const ox = (bx - 0.5) * COLS + (by & 1 ? COLS / 2 : 0);
      const oy = (by - 0.5) * ROWS;
      cellsOf(bx, by).forEach(([cx, cy, span], k) => {
        const size = span * (0.76 + 0.22 * hash(bx, by, k * 3 + 1));
        const x = ox + cx + (span - size) * hash(bx, by, k * 3 + 2);
        const y = oy + cy + (span - size) * hash(bx, by, k * 3 + 3);
        if (x < right && x + size > left && y < bottom && y + size > top) out.push({ i: b.from + k, x, y, w: size, h: size });
      });
    }
  return out;
}
