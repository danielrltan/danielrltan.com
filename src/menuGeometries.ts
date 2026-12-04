import * as THREE from "three";
import {
  G2_ICON,
  capTable,
  g2CurvaturePath,
  g2Extrude,
  g2Outline,
  g2RoundRect,
  g2StrokeOutline,
  g2Superellipse,
  type G2Solid,
} from "./g2";

const { r: R, rDetail: RS, rInner: RI, segs: SEGS } = G2_ICON;
const O = { segs: SEGS };
const H = { segs: SEGS, hole: true };

const Q = {
  scale: 0.247,
  heading: 2.0,
  rampIn: 0.3,
  rampOut: 0.45,
  diagonal: 0.3405,
  back: 1.5,
  backRamp: 0.5,
  stem: 0.22,
  stroke: 0.74,
  dot: 0.43,
  gap: 0.3,
  height: 1.44,
  lift: 0.08,
};

function questionMark(): G2Solid[] {
  const s = Q.scale;
  const k = 1 / s;
  const arc = Q.heading + Math.PI / 2 + Q.back * Q.backRamp - Q.rampIn / 2 - Q.rampOut / 2;
  const path = g2CurvaturePath(0, 0, Q.heading, [
    { L: Q.rampIn * s, k0: 0, k1: -k },
    { L: arc * s, k0: -k, k1: -k },
    { L: Q.rampOut * s, k0: -k, k1: 0 },
    { L: Q.diagonal * s, k0: 0, k1: 0 },
    { L: Q.backRamp * s, k0: 0, k1: Q.back * k },
    { L: Q.backRamp * s, k0: Q.back * k, k1: 0 },
    { L: Q.stem * s, k0: 0, k1: 0 },
  ]);
  const end = path.x.length - 1;
  const half = (Q.stroke * s) / 2;
  const dotR = Q.dot * s;
  const dotY = path.y[end]! - capTable().ext * 2 * half - Q.gap * s - dotR;
  return [
    { outer: g2StrokeOutline(path, half) },
    { outer: g2Superellipse(path.x[end]!, dotY, dotR, dotR, { n: 2, segs: 10 }) },
  ];
}

type Vertex = [number, number, number];

function arcVertices(cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps: number): Vertex[] {
  const step = ((to - from) * Math.PI) / 180 / steps;
  const r = 0.5 * Math.min(rx, ry) * Math.abs(step);
  return Array.from({ length: steps + 1 }, (_, i): Vertex => {
    const a = (from * Math.PI) / 180 + step * i;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a), r];
  });
}

const T = {
  ear: { x: 0.5, y: 0.33, r: 0.155, hole: 0.075, holeY: 0.101, from: 132, to: -122, steps: 18, join: 0.045 },
  bowl: { y: 0.28, rx: 0.4, ry: 0.42, from: -28, to: -78, steps: 8 },
};

function trophy(): G2Solid[] {
  const { ear, bowl } = T;
  const loop = arcVertices(ear.x, ear.y, ear.r, ear.r, ear.from, ear.to, ear.steps);
  loop[0]![2] = ear.join;
  loop[loop.length - 1]![2] = ear.join;
  const right: Vertex[] = [
    [0.4, 0.58, 0.12],
    ...loop,
    ...arcVertices(0, bowl.y, bowl.rx, bowl.ry, bowl.from, bowl.to, bowl.steps),
    [0.07, -0.16, 0.05],
    [0.07, -0.3, 0.05],
    [0.22, -0.38, 0.1],
    [0.28, -0.58, 0.13],
  ];
  const ring = [...right.slice().reverse(), ...right.map(([x, y, r]): Vertex => [-x, y, r])];
  const hole = (x: number) => g2Superellipse(x, ear.y, ear.hole, ear.holeY, { n: 2, segs: 8, hole: true });
  return [
    {
      outer: g2Outline(ring.map(([x, y]): [number, number] => [x, y]), ring.map(([, , r]) => r), O),
      holes: [hole(ear.x), hole(-ear.x)],
    },
  ];
}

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
  questionMark,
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
  trophy,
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

const QUESTION = 1;
const PLANE = 7;

function icon(i: number): THREE.BufferGeometry {
  const g = g2Extrude(ICON_SOLIDS[i]!(), { depth: G2_ICON.depth, edge: G2_ICON.edge, segs: G2_ICON.profileSegs });
  g.center();
  g.computeBoundingSphere();
  const r = g.boundingSphere?.radius || 1;
  g.scale(1 / r, 1 / r, 1 / r);
  if (i === QUESTION) {
    g.computeBoundingBox();
    const b = g.boundingBox!;
    const f = Q.height / (b.max.y - b.min.y);
    g.scale(f, f, 1);
    g.translate(0, Q.lift, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  }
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
