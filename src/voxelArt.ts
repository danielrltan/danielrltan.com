export const SVG_PX = 32 / 151;
export const VOXEL = 1.9;

type Pt = [number, number];
export type Cells = Pt[];

function inPoly(x: number, y: number, poly: Pt[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function rasterise(polys: Pt[][], anchor: Pt): Cells {
  const c = VOXEL / SVG_PX;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const out: Cells = [];
  const gx0 = Math.floor((x0 - anchor[0]) / c), gx1 = Math.ceil((x1 - anchor[0]) / c);
  const gy0 = Math.floor((y0 - anchor[1]) / c), gy1 = Math.ceil((y1 - anchor[1]) / c);
  for (let gy = gy0; gy <= gy1; gy++)
    for (let gx = gx0; gx <= gx1; gx++) {
      let hit = 0;
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          const x = anchor[0] + (gx + (sx + 0.5) / 4) * c;
          const y = anchor[1] + (gy + (sy + 0.5) / 4) * c;
          if (polys.some((p) => inPoly(x, y, p))) hit++;
        }
      if (hit >= 7) out.push([gx, gy]);
    }
  return out;
}

const rect = (x: number, y: number, w: number, h: number, m?: number[]): Pt[] => {
  const pts: Pt[] = [[0, 0], [w, 0], [w, h], [0, h]];
  if (!m) return pts.map(([u, v]) => [x + u, y + v]);
  return pts.map(([u, v]) => [m[0] * (x + u) + m[2] * (y + v) + m[4], m[1] * (x + u) + m[3] * (y + v) + m[5]]);
};
const rotAbout = (deg: number, cx: number, cy: number) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
};

const DART: Pt[] = [[43.1366, 132.529], [19.9652, 14.4321], [126.356, 72.724], [73.9493, 87.9276]];
export const ARROW = rasterise([DART], [19.9652, 14.4321]);

const HOVER_TIP: Pt = [78.0951, 68.2525];
export const SPARKS = rasterise(
  [
    [[66.4832, 46.5306], [60.5311, 50.9283], [36.8994, 18.9407], [42.8522, 14.5436]],
    [[90.6293, 46.2166], [83.5551, 44.0433], [92.8942, 13.6485], [99.9684, 15.8227]],
    [[52.1206, 65.387], [51.7862, 72.7799], [20.0215, 71.3417], [20.3569, 63.9485]],
  ],
  HOVER_TIP,
);

export const PAN_NEUTRAL = rasterise(
  [
    [[23.1133, 125.549], [73.2164, 16.1247], [125.593, 125.549], [74.1637, 107.311]],
    [[124.456, 176.125], [74.3531, 285.549], [21.9765, 176.125], [73.4058, 194.362]],
  ],
  [74, 150.8],
);

export const PAN_DOWN = rasterise(
  [
    [[124.456, 71.4], [74.3531, 180.824], [21.9765, 71.4], [73.4058, 89.6373]],
    rect(69.9768, 12.4, 8, 49),
    rect(31.2779, 22.7819, 8, 32.637, rotAbout(-10.1731, 31.2779, 22.7819)),
    rect(0, 0, 8, 32.637, [-0.984278, -0.176624, -0.176624, 0.984278, 116.615, 22.813]),
  ],
  [73.5, 46],
);
export const PAN_UP: Cells = PAN_DOWN.map(([x, y]) => [x, -1 - y]);

export interface Pose {
  rx: number;
  ry: number;
  depth: number;
  scale: number;
}

const WALLS = ["#ff7a2e", "#e04800", "#c23d00", "#8f2a00"];
export const CHAR = "#1b1b1f";
const LAYERS = 5;
const F = 220;

export function drawVoxels(
  ctx: CanvasRenderingContext2D,
  cells: Cells,
  ox: number,
  oy: number,
  pose: Pose,
  dpr: number,
  opts: { face?: string; walls?: string[]; shadow?: boolean; lift?: number } = {},
) {
  if (!cells.length) return;
  const cxr = Math.cos(pose.rx), sxr = Math.sin(pose.rx), cyr = Math.cos(pose.ry), syr = Math.sin(pose.ry);
  const U = VOXEL * pose.scale;
  const lift = opts.lift ?? 0;
  const P = (x: number, y: number, z: number): Pt => {
    const x1 = x * cyr + z * syr;
    const z1 = -x * syr + z * cyr;
    const y2 = y * cxr - z1 * sxr;
    const z2 = y * sxr + z1 * cxr;
    const k = F / (F - z2);
    return [ox + x1 * k, oy + y2 * k];
  };
  const setLayer = (z: number) => {
    const o = P(0, 0, z), ex = P(U, 0, z), ey = P(0, U, z);
    ctx.setTransform(dpr * (ex[0] - o[0]), dpr * (ex[1] - o[1]), dpr * (ey[0] - o[0]), dpr * (ey[1] - o[1]), dpr * o[0], dpr * o[1]);
  };
  const path = new Path2D();
  for (const [x, y] of cells) path.rect(x, y, 1.04, 1.04);
  const step = U * 0.95 * pose.depth;
  const zs: number[] = [];
  for (let l = LAYERS; l >= 0; l--) zs.push(lift - l * step);

  if (opts.shadow !== false) {
    ctx.save();
    setLayer(zs[0]);
    ctx.translate(0.7, 1.6);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = "#000";
    ctx.fill(path);
    ctx.restore();
  }
  const kw = 2.4 / U;
  ctx.strokeStyle = "#ffffff";
  ctx.lineJoin = "miter";
  for (const z of zs) {
    setLayer(z);
    ctx.lineWidth = kw;
    ctx.stroke(path);
  }
  const walls = opts.walls ?? WALLS;
  zs.forEach((z, i) => {
    setLayer(z);
    const isFace = i === zs.length - 1;
    ctx.fillStyle = isFace ? (opts.face ?? CHAR) : walls[Math.min(walls.length - 1, Math.floor(((zs.length - 2 - i) / (zs.length - 1)) * walls.length))];
    ctx.fill(path);
  });
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const BURST_ANGLES = [105, 145, 185, 225, 265, 305, 345].map((d) => (d * Math.PI) / 180);
export function sparkBurst(radius: number, len: number): Cells {
  const out: Cells = [];
  const seen = new Set<string>();
  const r0 = radius / VOXEL;
  for (const a of BURST_ANGLES) {
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let d = r0; d <= r0 + Math.max(1, len); d += 0.5) {
      const x = Math.round(ca * d), y = Math.round(sa * d);
      const key = x + "," + y;
      if (!seen.has(key)) {
        seen.add(key);
        out.push([x, y]);
      }
    }
  }
  return out;
}

function rasterPoly(poly: Pt[]): Cells {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const out: Cells = [];
  for (let gy = Math.floor(Math.min(...ys)) - 1; gy <= Math.ceil(Math.max(...ys)); gy++)
    for (let gx = Math.floor(Math.min(...xs)) - 1; gx <= Math.ceil(Math.max(...xs)); gx++) {
      let hit = 0;
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) if (inPoly(gx + (sx + 0.5) / 4, gy + (sy + 0.5) / 4, poly)) hit++;
      if (hit >= 7) out.push([gx, gy]);
    }
  return out;
}

export function sparkBar(a: number, r0: number, len: number, w0: number, w1: number, pose: Pose, lift = 0): Cells {
  const cxr = Math.cos(pose.rx), sxr = Math.sin(pose.rx), cyr = Math.cos(pose.ry), syr = Math.sin(pose.ry);
  const U = VOXEL * pose.scale;
  const P = (x: number, y: number, z: number): Pt => {
    const x1 = x * cyr + z * syr;
    const z1 = -x * syr + z * cyr;
    const y2 = y * cxr - z1 * sxr;
    const z2 = y * sxr + z1 * cxr;
    const k = F / (F - z2);
    return [x1 * k, y2 * k];
  };
  const o = P(0, 0, lift), ex = P(U, 0, lift), ey = P(0, U, lift);
  const m00 = ex[0] - o[0], m10 = ex[1] - o[1], m01 = ey[0] - o[0], m11 = ey[1] - o[1];
  const det = m00 * m11 - m01 * m10;
  const toCell = ([x, y]: Pt): Pt => [(m11 * (x - o[0]) - m01 * (y - o[1])) / det, (-m10 * (x - o[0]) + m00 * (y - o[1])) / det];
  const ca = Math.cos(a), sa = Math.sin(a);
  const S = (d: number, w: number): Pt => [ca * d - sa * w, sa * d + ca * w];
  return rasterPoly([S(r0, -w0 / 2), S(r0 + len, -w1 / 2), S(r0 + len, w1 / 2), S(r0, w0 / 2)].map(toCell));
}
