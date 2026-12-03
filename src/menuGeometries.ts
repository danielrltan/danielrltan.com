import * as THREE from "three";
import { G2_ICON, g2Extrude, g2Outline, g2RoundRect, g2Superellipse, type G2Solid } from "./g2";

const { r: R, rDetail: RS, rInner: RI, segs: SEGS } = G2_ICON;
const O = { segs: SEGS };
const H = { segs: SEGS, hole: true };

const ICON_SOLIDS: ReadonlyArray<() => G2Solid[]> = [
  () => [
    {
      outer: g2Outline(
        [[-0.5, -0.45], [-0.13, -0.45], [-0.13, -0.05], [0.13, -0.05], [0.13, -0.45], [0.5, -0.45], [0.5, 0.12], [0, 0.58], [-0.5, 0.12]],
        [R, RS, RI, RI, RS, R, RS, R, RS],
        O,
      ),
    },
  ],
  () => [
    {
      outer: g2Outline(
        [[0, -0.1], [0.4, -0.1], [0.4, 0.7], [-0.4, 0.7], [-0.4, 0.3], [-0.17, 0.3], [-0.17, 0.47], [0.17, 0.47], [0.17, 0.13], [0, 0.13]],
        [RS, 0.31, 0.4, 0.31, RS, RS, 0.08, 0.17, 0.08, RS],
        O,
      ),
    },
    { outer: g2RoundRect(-0.13, -0.52, 0.26, 0.26, 0.13, O) },
  ],
  () => [
    {
      outer: g2Outline(
        [[-0.32, -0.48], [0.32, -0.48], [0.32, -0.3], [0.09, -0.3], [0.09, -0.08], [0.5, -0.08], [0.5, 0.64], [-0.5, 0.64], [-0.5, -0.08], [-0.09, -0.08], [-0.09, -0.3], [-0.32, -0.3]],
        [RS, RS, RS, RI, RI, R, R, R, R, RI, RI, RS],
        O,
      ),
    },
  ],
  () => [
    {
      outer: g2Outline(
        [[-0.55, -0.42], [0.55, -0.42], [0.55, 0.32], [0.22, 0.32], [0.22, 0.52], [-0.22, 0.52], [-0.22, 0.32], [-0.55, 0.32]],
        [R, R, R, RI, RS, RS, RI, R],
        O,
      ),
      holes: [g2RoundRect(-0.11, 0.32, 0.22, 0.1, 0.05, H)],
    },
  ],
  () => [{ outer: g2Outline([[-0.4, 0.5], [0.56, 0], [-0.4, -0.5]], 0.2, O) }],
  () => [
    {
      outer: g2Outline(
        [
          [-0.26, -0.52], [0.26, -0.52], [0.26, -0.35], [0.08, -0.24], [0.08, -0.04], [0.29, -0.04], [0.36, 0.2], [0.55, 0.2], [0.55, 0.56],
          [-0.55, 0.56], [-0.55, 0.2], [-0.36, 0.2], [-0.29, -0.04], [-0.08, -0.04], [-0.08, -0.24], [-0.26, -0.35],
        ],
        [RS, RS, 0.08, 0.07, 0.05, 0.16, 0.03, 0.14, 0.17, 0.17, 0.14, 0.03, 0.16, 0.05, 0.07, 0.08],
        O,
      ),
      holes: [g2RoundRect(0.35, 0.28, 0.12, 0.16, [0.02, 0.06, 0.06, 0.02], H), g2RoundRect(-0.47, 0.28, 0.12, 0.16, [0.06, 0.02, 0.02, 0.06], H)],
    },
  ],
  () => [
    {
      outer: g2Outline(
        [[-0.62, -0.34], [0.62, -0.34], [0.62, 0.3], [0.5, 0.3], [0.5, 0.43], [0.32, 0.43], [0.32, 0.3], [0.2, 0.3], [0.2, 0.46], [-0.2, 0.46], [-0.2, 0.3], [-0.62, 0.3]],
        [R, R, 0.1, 0.02, RS, RS, 0.02, RI, RS, RS, RI, R],
        O,
      ),
      holes: [g2Superellipse(0, 0, 0.24, 0.24, { n: 2, segs: 8, hole: true }), g2RoundRect(-0.53, 0.12, 0.18, 0.09, 0.045, H)],
    },
  ],
  () => [{ outer: g2Outline([[0.58, 0], [-0.52, 0.46], [-0.18, 0], [-0.52, -0.46]], [0.2, 0.26, 0.08, 0.26], O) }],
];

const PLANE = 7;

function icon(i: number): THREE.BufferGeometry {
  const g = g2Extrude(ICON_SOLIDS[i]!(), { depth: G2_ICON.depth, edge: G2_ICON.edge, segs: G2_ICON.profileSegs });
  g.center();
  g.computeBoundingSphere();
  const r = g.boundingSphere?.radius || 1;
  g.scale(1 / r, 1 / r, 1 / r);
  if (i === PLANE) g.rotateZ(Math.PI / 4);
  return g;
}

const menuGeomCache: Array<THREE.BufferGeometry | undefined> = [];

export function getMenuGeometry(i: number): THREE.BufferGeometry {
  const k = i >= 0 && i < ICON_SOLIDS.length ? i : 0;
  let g = menuGeomCache[k];
  if (!g) {
    g = icon(k);
    menuGeomCache[k] = g;
  }
  return g;
}

export function warmMenuGeometries(deadline?: IdleDeadline): void {
  for (let i = 0; i < ICON_SOLIDS.length; i++) {
    if (menuGeomCache[i]) continue;
    if (deadline && deadline.timeRemaining() < 6 && typeof requestIdleCallback === "function") {
      requestIdleCallback(warmMenuGeometries);
      return;
    }
    getMenuGeometry(i);
  }
}
