import * as THREE from "three";

const DEPTH = 0.42;

function icon(shapes: THREE.Shape | THREE.Shape[]): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(
    Array.isArray(shapes) ? shapes : [shapes],
    { depth: DEPTH, bevelEnabled: false, steps: 1, curveSegments: 10 },
  );
  g.center();
  g.computeBoundingSphere();
  const r = g.boundingSphere?.radius || 1;
  g.scale(1 / r, 1 / r, 1 / r);
  return g;
}

function rect(x: number, y: number, w: number, h: number): THREE.Path {
  const p = new THREE.Path();
  p.moveTo(x, y);
  p.lineTo(x + w, y);
  p.lineTo(x + w, y + h);
  p.lineTo(x, y + h);
  p.closePath();
  return p;
}
function rectShape(x: number, y: number, w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(x, y);
  s.lineTo(x + w, y);
  s.lineTo(x + w, y + h);
  s.lineTo(x, y + h);
  s.closePath();
  return s;
}

export function houseGeom(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.45);
  s.lineTo(-0.5, 0.12);
  s.lineTo(0, 0.58);
  s.lineTo(0.5, 0.12);
  s.lineTo(0.5, -0.45);
  s.closePath();
  s.holes.push(rect(-0.13, -0.45, 0.26, 0.4));
  return icon(s);
}

export function questionGeom(): THREE.BufferGeometry {
  const cx = 0;
  const cy = 0.3;
  const ro = 0.4;
  const ri = 0.17;
  const hook = new THREE.Shape();
  hook.absarc(cx, cy, ro, Math.PI * 1.2, -Math.PI * 0.5, true);
  hook.lineTo(ri, -0.06);
  hook.absarc(cx, cy, ri, -Math.PI * 0.5, Math.PI * 1.2, false);
  hook.closePath();
  const dot = rectShape(-0.13, -0.52, 0.26, 0.26);
  return icon([hook, dot]);
}

export function macGeom(): THREE.BufferGeometry {
  const screen = rectShape(-0.5, -0.08, 1.0, 0.72);
  const neck = rectShape(-0.09, -0.32, 0.18, 0.28);
  const base = rectShape(-0.32, -0.46, 0.64, 0.16);
  return icon([screen, neck, base]);
}

export function briefcaseGeom(): THREE.BufferGeometry {
  const body = rectShape(-0.55, -0.42, 1.1, 0.74);
  const handle = rectShape(-0.2, 0.32, 0.4, 0.18);
  handle.holes.push(rect(-0.12, 0.32, 0.24, 0.1));
  return icon([body, handle]);
}

export function playGeom(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.4, 0.5);
  s.lineTo(0.56, 0);
  s.lineTo(-0.4, -0.5);
  s.closePath();
  return icon(s);
}

export function trophyGeom(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.32, 0.56);
  s.lineTo(0.32, 0.56);
  s.quadraticCurveTo(0.3, 0.14, 0.08, 0.05);
  s.lineTo(0.08, -0.16);
  s.lineTo(0.26, -0.34);
  s.lineTo(0.26, -0.5);
  s.lineTo(-0.26, -0.5);
  s.lineTo(-0.26, -0.34);
  s.lineTo(-0.08, -0.16);
  s.lineTo(-0.08, 0.05);
  s.quadraticCurveTo(-0.3, 0.14, -0.32, 0.56);
  s.closePath();
  const lh = new THREE.Shape();
  lh.absarc(-0.32, 0.36, 0.18, Math.PI * 0.5, Math.PI * 1.5, false);
  lh.absarc(-0.32, 0.36, 0.1, Math.PI * 1.5, Math.PI * 0.5, true);
  lh.closePath();
  const rh = new THREE.Shape();
  rh.absarc(0.32, 0.36, 0.18, Math.PI * 0.5, Math.PI * 1.5, true);
  rh.absarc(0.32, 0.36, 0.1, Math.PI * 1.5, Math.PI * 0.5, false);
  rh.closePath();
  return icon([s, lh, rh]);
}

export function cameraGeom(): THREE.BufferGeometry {
  const body = rectShape(-0.62, -0.34, 1.24, 0.64);
  const lensHole = new THREE.Path();
  lensHole.absarc(0, -0.02, 0.26, 0, Math.PI * 2, true);
  body.holes.push(lensHole);
  const hump = rectShape(-0.2, 0.3, 0.4, 0.16);
  const flash = rectShape(-0.54, 0.3, 0.2, 0.1);
  const shutter = rectShape(0.36, 0.3, 0.14, 0.11);
  return icon([body, hump, flash, shutter]);
}

export function planeGeom(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.58, 0);
  s.lineTo(-0.52, 0.46);
  s.lineTo(-0.18, 0);
  s.lineTo(-0.52, -0.46);
  s.closePath();
  const g = icon(s);
  g.rotateZ(Math.PI / 4);
  return g;
}

const MENU_GEOM_BUILDERS: ReadonlyArray<() => THREE.BufferGeometry> = [
  houseGeom,
  questionGeom,
  macGeom,
  briefcaseGeom,
  playGeom,
  trophyGeom,
  cameraGeom,
  planeGeom,
];
const menuGeomCache: Array<THREE.BufferGeometry | undefined> = [];

export function getMenuGeometry(i: number): THREE.BufferGeometry {
  let g = menuGeomCache[i];
  if (!g) {
    const build = MENU_GEOM_BUILDERS[i] ?? houseGeom;
    g = build();
    g.computeBoundingSphere();
    menuGeomCache[i] = g;
  }
  return g;
}

export function warmMenuGeometries(): void {
  for (let i = 0; i < MENU_GEOM_BUILDERS.length; i++) getMenuGeometry(i);
}
