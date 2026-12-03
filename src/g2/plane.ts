import * as THREE from "three";
import { g2RoundRect, type G2OutlineOptions } from "./outline";

export function g2PlaneGeometry(w: number, h: number, r: number, opts: G2OutlineOptions = {}): THREE.BufferGeometry {
  const c = g2RoundRect(-w / 2, -h / 2, w, h, r, { segs: 10, ...opts, hole: false });
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < c.count; i++) {
    const x = c.p[2 * i]!;
    const y = c.p[2 * i + 1]!;
    pts.push(new THREE.Vector2(x, y));
    pos.push(x, y, 0);
    nor.push(0, 0, 1);
    uv.push(x / w + 0.5, y / h + 0.5);
  }
  const idx: number[] = [];
  for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
    const [a, b, d] = [f[0]!, f[1]!, f[2]!];
    const cr = (pts[b]!.x - pts[a]!.x) * (pts[d]!.y - pts[a]!.y) - (pts[b]!.y - pts[a]!.y) * (pts[d]!.x - pts[a]!.x);
    if (cr > 0) idx.push(a, b, d);
    else idx.push(a, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
