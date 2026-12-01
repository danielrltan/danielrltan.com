import * as THREE from "three";

function readTokenColor(name: string, fallback: string): THREE.Color {
  let hex = fallback;
  if (typeof document !== "undefined") {
    const v = getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) hex = v;
  }
  return new THREE.Color(hex);
}

export function blobRiceColor(): THREE.Color {
  return readTokenColor("--accent", "#ff4f00");
}

export function blobBgColor(): THREE.Color {
  return readTokenColor("--bg-page", "#eef0f3");
}

export const BLOB_COMPOSITE_GLSL = `
float hash21(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float sunion(float sd, float di, float k) {
  float h = clamp(0.5 + 0.5 * (di - sd) / k, 0.0, 1.0);
  return mix(di, sd, h) - k * h * (1.0 - h);
}
vec3 blobComposite(vec3 bg, vec3 rice, float a) {
  return mix(bg, rice, clamp(a, 0.0, 1.0));
}
`;

export const BLOB_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export interface CursorState {
  x: number;
  y: number;
  active: boolean;
}

export function advanceCursorTrail(
  trail: THREE.Vector2[],
  target: { x: number; y: number },
  active: number,
  dtc: number,
): void {
  if (active < 0.02) {
    for (const p of trail) p.set(target.x, target.y);
    return;
  }
  const head = trail[0]!;
  const kHead = 1 - Math.exp(-dtc * 32);
  head.x += (target.x - head.x) * kHead;
  head.y += (target.y - head.y) * kHead;
  const kChain = 1 - Math.exp(-dtc * 26);
  const MAX_GAP = 0.03;
  for (let i = 1; i < trail.length; i++) {
    const p = trail[i]!;
    const a = trail[i - 1]!;
    p.x += (a.x - p.x) * kChain;
    p.y += (a.y - p.y) * kChain;
    const dx = a.x - p.x;
    const dy = a.y - p.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist > MAX_GAP) {
      p.x = a.x - (dx / dist) * MAX_GAP;
      p.y = a.y - (dy / dist) * MAX_GAP;
    }
  }
}
