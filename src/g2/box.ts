import * as THREE from "three";
import { G2_N, cornerTable } from "./corner";

export interface G2BoxOptions {
  n?: number;
  segs?: number;
}

function axisCoords(H: number, r: number, ratios: number[]): number[] {
  const inner = H - r;
  const out: number[] = [];
  for (let k = ratios.length - 1; k >= 0; k--) out.push(-(inner + r * ratios[k]!));
  for (let k = 0; k < ratios.length; k++) {
    const v = inner + r * ratios[k]!;
    if (v - out[out.length - 1]! > 1e-9) out.push(v);
  }
  return out;
}

export function g2RoundedBox(w: number, h: number, d: number, radius: number, o: G2BoxOptions = {}): THREE.BufferGeometry {
  const n = o.n ?? G2_N;
  const segs = Math.max(2, Math.round((o.segs ?? 6) / 2) * 2);
  const t = cornerTable(n, segs);
  const half = [w / 2, h / 2, d / 2];
  const r = Math.max(1e-6, Math.min(radius, ...half));
  const ratios: number[] = [];
  for (let k = 0; k <= segs / 2; k++) ratios.push(t.y[k]! / t.x[k]!);
  const coords = half.map((H) => axisCoords(H, r, ratios));
  const inner = half.map((H) => H - r);

  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = [0, 0, 0];
  const dlt = [0, 0, 0];
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [1, -1]) {
      const ua = (axis + 1) % 3;
      const va = (axis + 2) % 3;
      const cu = coords[ua]!;
      const cv = coords[va]!;
      const base = pos.length / 3;
      for (let j = 0; j < cv.length; j++)
        for (let i = 0; i < cu.length; i++) {
          p[axis] = sign * half[axis]!;
          p[ua] = cu[i]!;
          p[va] = cv[j]!;
          let sum = 0;
          for (let c = 0; c < 3; c++) {
            const q = Math.max(-inner[c]!, Math.min(inner[c]!, p[c]!));
            dlt[c] = p[c]! - q;
            p[c] = q;
            sum += Math.pow(Math.abs(dlt[c]!), n);
          }
          const len = Math.pow(sum, 1 / n);
          const g = dlt.map((v) => Math.sign(v) * Math.pow(Math.abs(v / len), n - 1));
          const gl = Math.hypot(g[0]!, g[1]!, g[2]!);
          pos.push(p[0]! + (r * dlt[0]!) / len, p[1]! + (r * dlt[1]!) / len, p[2]! + (r * dlt[2]!) / len);
          nor.push(g[0]! / gl, g[1]! / gl, g[2]! / gl);
          uv.push((cu[i]! + half[ua]!) / (2 * half[ua]!), (cv[j]! + half[va]!) / (2 * half[va]!));
        }
      const nu = cu.length;
      for (let j = 0; j < cv.length - 1; j++)
        for (let i = 0; i < nu - 1; i++) {
          const a = base + j * nu + i;
          const b = a + 1;
          const c = a + nu;
          const dd = c + 1;
          if (sign > 0) idx.push(a, b, c, b, dd, c);
          else idx.push(a, c, b, b, c, dd);
        }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
