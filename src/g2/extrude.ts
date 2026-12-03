import * as THREE from "three";
import { G2_N, cornerTable } from "./corner";
import { minConvexRadius, type G2Contour } from "./outline";

export interface G2Solid {
  outer: G2Contour;
  holes?: G2Contour[];
}

export interface G2ExtrudeOptions {
  depth: number;
  edge: number;
  n?: number;
  segs?: number;
}

export function g2Extrude(solids: G2Solid | G2Solid[], o: G2ExtrudeOptions): THREE.BufferGeometry {
  const list = Array.isArray(solids) ? solids : [solids];
  const contours = list.flatMap((s) => [s.outer, ...(s.holes ?? [])]);
  let rho = Infinity;
  for (const c of contours) rho = Math.min(rho, minConvexRadius(c));
  const e = Math.max(0, Math.min(o.edge, 0.85 * rho, o.depth / 2));
  const h0 = o.depth / 2 - e;
  const t = cornerTable(o.n ?? G2_N, o.segs ?? 6);
  const rings: Array<[number, number, number, number]> = [];
  for (let k = t.segs; k >= 0; k--) rings.push([e * (1 - t.x[k]!), -(h0 + e * t.y[k]!), t.nx[k]!, -t.ny[k]!]);
  for (let k = h0 > 1e-9 ? 0 : 1; k <= t.segs; k++) rings.push([e * (1 - t.x[k]!), h0 + e * t.y[k]!, t.nx[k]!, t.ny[k]!]);
  const R = rings.length;

  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of contours)
    for (let i = 0; i < c.count; i++) {
      minX = Math.min(minX, c.p[2 * i]!);
      maxX = Math.max(maxX, c.p[2 * i]!);
      minY = Math.min(minY, c.p[2 * i + 1]!);
      maxY = Math.max(maxY, c.p[2 * i + 1]!);
    }
  const span = Math.max(maxX - minX, maxY - minY) || 1;

  const capStart = new Map<G2Contour, [number, number]>();
  for (const c of contours) {
    const m = c.count;
    const arc = new Float64Array(m + 1);
    for (let i = 1; i <= m; i++) {
      const a = (i - 1) % m;
      const b = i % m;
      arc[i] = arc[i - 1]! + Math.hypot(c.p[2 * b]! - c.p[2 * a]!, c.p[2 * b + 1]! - c.p[2 * a + 1]!);
    }
    const per = arc[m]! || 1;
    const base = pos.length / 3;
    const cols = m + 1;
    for (let j = 0; j < R; j++) {
      const [off, z, nh, nz] = rings[j]!;
      for (let i = 0; i <= m; i++) {
        const s = i % m;
        const px = c.p[2 * s]!, py = c.p[2 * s + 1]!;
        const qx = c.n[2 * s]!, qy = c.n[2 * s + 1]!;
        pos.push(px - off * qx, py - off * qy, z);
        nor.push(nh * qx, nh * qy, nz);
        uv.push(arc[i]! / per, j / (R - 1));
      }
    }
    for (let j = 0; j < R - 1; j++)
      for (let i = 0; i < m; i++) {
        const a = base + j * cols + i;
        const b = a + 1;
        const d = a + cols;
        const cc = d + 1;
        idx.push(a, b, d, b, cc, d);
      }
    const caps: [number, number] = [0, 0];
    for (const side of [0, 1] as const) {
      const [off, z, , nz] = rings[side === 0 ? 0 : R - 1]!;
      caps[side] = pos.length / 3;
      for (let i = 0; i < m; i++) {
        const x = c.p[2 * i]! - off * c.n[2 * i]!;
        const y = c.p[2 * i + 1]! - off * c.n[2 * i + 1]!;
        pos.push(x, y, z);
        nor.push(0, 0, Math.sign(nz));
        uv.push((x - minX) / span, (y - minY) / span);
      }
    }
    capStart.set(c, caps);
  }

  for (const s of list) {
    const group = [s.outer, ...(s.holes ?? [])];
    for (const side of [0, 1] as const) {
      const verts: THREE.Vector2[][] = group.map((c) => {
        const st = capStart.get(c)![side];
        const out: THREE.Vector2[] = [];
        for (let i = 0; i < c.count; i++) out.push(new THREE.Vector2(pos[3 * (st + i)]!, pos[3 * (st + i) + 1]!));
        return out;
      });
      const map: number[] = [];
      group.forEach((c) => {
        const st = capStart.get(c)![side];
        for (let i = 0; i < c.count; i++) map.push(st + i);
      });
      const faces = THREE.ShapeUtils.triangulateShape(verts[0]!, verts.slice(1));
      for (const f of faces) {
        let [i0, i1, i2] = [map[f[0]!]!, map[f[1]!]!, map[f[2]!]!];
        const ax = pos[3 * i1]! - pos[3 * i0]!, ay = pos[3 * i1 + 1]! - pos[3 * i0 + 1]!;
        const bx = pos[3 * i2]! - pos[3 * i0]!, by = pos[3 * i2 + 1]! - pos[3 * i0 + 1]!;
        const ccw = ax * by - ay * bx > 0;
        if (ccw !== (side === 1)) [i1, i2] = [i2, i1];
        idx.push(i0, i1, i2);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.userData.edge = e;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
