import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  blobRiceColor,
  blobBgColor,
  BLOB_COMPOSITE_GLSL,
  advanceCursorTrail,
} from "../cursorBlob";

const GLOW_RADIUS = 1.05;
const GLOW_STRENGTH = 2.5;

const GRID_COUNT = 96;
const DOT_RADIUS = 0.14;
const POOL_RADIUS = 0.07;
const TRAIL_N_DESKTOP = 10;
const TRAIL_N_MOBILE = 5;

const PLANE_DISTANCE_BEHIND_TARGET = 12;

const _camDir = new THREE.Vector3();
const _planePos = new THREE.Vector3();

const VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

function buildFragment(trailN: number, mobile: boolean): string {
  const driftExpr = mobile
    ? "1.0"
    : "0.78 + 0.22 * noise2(g * 5.0 + vec2(uTime * 0.6, 0.0))";
  const glowCentreExpr = mobile
    ? "vec2(0.5, 0.5)"
    : `vec2(0.5, 0.5) + 0.09 * (vec2(
        noise2(vec2(uTime * 0.045, 11.3)),
        noise2(vec2(uTime * 0.045, 27.7))
      ) * 2.0 - 1.0)`;
  const breathExpr = mobile ? "1.0" : "0.9 + 0.1 * noise2(vec2(uTime * 0.07, 5.0))";
  const wobExpr = mobile
    ? "0.0"
    : "(noise2(dir * 1.7 + vec2(uTime * 0.45, fi * 4.0)) - 0.5) * 0.02";
  return `
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uTrail[${trailN}];
  uniform float uActive;
  uniform float uTime;
  uniform vec2 uAspect;
  uniform vec3 uBg;
  uniform vec3 uRice;
  uniform vec3 uRiceHot;
  uniform float uGrid;
  uniform float uDot;
  uniform float uPoolR;
  uniform float uReveal;
  uniform float uGlowRadius;
  uniform float uGlowStrength;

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
  ${BLOB_COMPOSITE_GLSL}
  void main() {
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);

    vec2 g = vec2(uv.x * uAspect.x, uv.y * uAspect.y);
    vec2 cell = fract(g * uGrid) - 0.5;
    float grain = 1.0 - smoothstep(uDot - 0.02, uDot + 0.02, length(cell));

    float k = 0.065;
    float sd = 1e9;
    for (int i = 0; i < ${trailN}; i++) {
      float fi = float(i) / float(${trailN});
      vec2 d = (uv - uTrail[i]) * uAspect;
      vec2 dir = normalize(d + vec2(1e-4));
      float wob = ${wobExpr};
      float r = uPoolR * (1.0 - fi * 0.45) + wob;
      sd = sunion(sd, length(d) - r, k);
    }

    float inside = smoothstep(0.006, -0.006, sd);
    float ring = (1.0 - smoothstep(0.0, 0.009, abs(sd))) * uActive;

    float drift = ${driftExpr};
    float lit = grain * inside * uActive * drift;

    vec3 rice = mix(uRice, uRiceHot, inside);

    vec2 gc = ${glowCentreExpr};
    float gbreath = ${breathExpr};
    float gd = length((uv - gc) * uAspect);
    float glow = pow(max(0.0, 1.0 - gd / uGlowRadius), 2.4) * uGlowStrength * gbreath;
    float glowLit = grain * glow * drift;

    float a = clamp((lit + glowLit) * 0.95 + ring * 0.9, 0.0, 1.0) * uReveal;
    gl_FragColor = vec4(blobComposite(uBg, rice, a), 1.0);
    #include <colorspace_fragment>
  }
`;
}

interface CursorState {
  x: number;
  y: number;
  active: boolean;
}

interface Props {
  cursorRef: React.MutableRefObject<CursorState>;
  glowOpacityRef?: React.MutableRefObject<number>;
  isMobile?: boolean;
}

export function RiceBlob({ cursorRef, glowOpacityRef, isMobile = false }: Props) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const { size, camera } = useThree();
  const startMs = useMemo(() => performance.now(), []);

  const trailN = isMobile ? TRAIL_N_MOBILE : TRAIL_N_DESKTOP;
  const fragment = useMemo(
    () => buildFragment(trailN, isMobile),
    [trailN, isMobile],
  );

  const uniforms = useMemo(
    () => ({
      uTrail: {
        value: Array.from({ length: trailN }, () => new THREE.Vector2(0.5, 0.5)),
      },
      uActive: { value: 0 },
      uTime: { value: 0 },
      uAspect: { value: new THREE.Vector2(1, 1) },
      uBg: { value: blobBgColor() },
      uRice: { value: blobRiceColor() },
      uRiceHot: { value: blobRiceColor() },
      uGrid: { value: GRID_COUNT },
      uDot: { value: DOT_RADIUS },
      uPoolR: { value: POOL_RADIUS },
      uReveal: { value: 0 },
      uGlowRadius: { value: GLOW_RADIUS },
      uGlowStrength: { value: GLOW_STRENGTH },
    }),
    [trailN],
  );

  const punchRef = useRef(0);
  useEffect(() => {
    const onInteract = (e: Event) => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      const s = (e as CustomEvent<{ strength?: number }>).detail?.strength ?? 1;
      punchRef.current = Math.min(1.5, punchRef.current + s);
    };
    window.addEventListener("keypad-interact", onInteract);
    return () => window.removeEventListener("keypad-interact", onInteract);
  }, []);

  useFrame((_, dt) => {
    const mat = matRef.current;
    const mesh = meshRef.current;
    if (!mat || !mesh) return;
    const dtc = Math.min(dt, 0.05);

    const aspect = mat.uniforms.uAspect.value as THREE.Vector2;
    if (size.width >= size.height) aspect.set(size.width / size.height, 1);
    else aspect.set(1, size.height / size.width);

    const pc = camera as THREE.PerspectiveCamera;
    if (pc.isPerspectiveCamera) {
      pc.getWorldDirection(_camDir);
      _planePos.copy(_camDir).multiplyScalar(PLANE_DISTANCE_BEHIND_TARGET);
      mesh.position.copy(_planePos);
      mesh.lookAt(pc.position);
      const distFromCam = pc.position.distanceTo(_planePos);
      const h =
        2 * Math.tan(THREE.MathUtils.degToRad(pc.fov / 2)) * distFromCam;
      const w = h * (size.width / size.height);
      mesh.scale.set(w / 24, h / 16, 1);
    }

    mat.uniforms.uTime.value = (performance.now() - startMs) / 1000;

    const tgt = cursorRef.current;
    const trail = mat.uniforms.uTrail.value as THREE.Vector2[];
    const active = mat.uniforms.uActive.value as number;
    advanceCursorTrail(trail, tgt, active, dtc);
    const ak = 1 - Math.exp(-dtc * 8);
    mat.uniforms.uActive.value += ((tgt.active ? 1 : 0) - active) * ak;

    const targetReveal = glowOpacityRef?.current ?? 1;
    const rk = 1 - Math.exp(-dtc * 2.2);
    mat.uniforms.uReveal.value +=
      (targetReveal - (mat.uniforms.uReveal.value as number)) * rk;

    const punch = punchRef.current;
    punchRef.current = punch > 0.001 ? punch * Math.exp(-dtc * 4.5) : 0;
    mat.uniforms.uGlowStrength.value = GLOW_STRENGTH * (1 + punch * 0.85);
    mat.uniforms.uGlowRadius.value = GLOW_RADIUS * (1 + punch * 0.4);
  });

  return (
    <mesh key={trailN} ref={meshRef} renderOrder={-1}>
      <planeGeometry args={[24, 16]} />
      <shaderMaterial
        ref={matRef}
        uniforms={uniforms}
        vertexShader={VERTEX}
        fragmentShader={fragment}
        depthTest={false}
        depthWrite={false}
      />
    </mesh>
  );
}
