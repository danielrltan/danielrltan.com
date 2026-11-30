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
vec3 blobComposite(vec3 bg, vec3 rice, float a) {
  return mix(bg, rice, clamp(a, 0.0, 1.0));
}
`;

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
