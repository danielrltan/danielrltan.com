import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  blobRiceColor,
  blobBgColor,
  BLOB_COMPOSITE_GLSL,
  advanceCursorTrail,
} from "./cursorBlob";

const GRID_COUNT = 96;
const DOT_RADIUS = 0.14;
const POOL_RADIUS = 0.07;
const TRAIL_N = 10;
const MASK_DOWN = 6;
const HUG_SIGMA = 0.026;
const HUG_T = 0.2;
const BLUR_TAPS = 8;

const VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = `
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uTrail[${TRAIL_N}];
  uniform float uActive;
  uniform float uTime;
  uniform vec2 uAspect;
  uniform vec3 uRice;
  uniform vec3 uRiceHot;
  uniform vec3 uBg;
  uniform float uGrid;
  uniform float uDot;
  uniform float uPoolR;
  uniform sampler2D uHugMap;
  uniform float uHugOn;
  uniform float uHugScale;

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
    for (int i = 0; i < ${TRAIL_N}; i++) {
      float fi = float(i) / float(${TRAIL_N});
      vec2 d = (uv - uTrail[i]) * uAspect;
      vec2 dir = normalize(d + vec2(1e-4));
      float wob = (noise2(dir * 1.7 + vec2(uTime * 0.45, fi * 4.0)) - 0.5) * 0.02;
      float r = uPoolR * (1.0 - fi * 0.45) + wob;
      sd = sunion(sd, length(d) - r, k);
    }

    if (uHugOn > 0.5) {
      float field = texture2D(uHugMap, vUv).r;
      float hwob = (noise2(g * 7.0 + vec2(uTime * 0.5, 7.0)) - 0.5) * 0.012;
      float sh = (${HUG_T.toFixed(3)} - field) * uHugScale + hwob;
      sd = sunion(sd, sh, 0.05);
    }

    float inside = smoothstep(0.006, -0.006, sd);
    float ring = (1.0 - smoothstep(0.0, 0.009, abs(sd))) * uActive;

    float drift = 0.78 + 0.22 * noise2(g * 5.0 + vec2(uTime * 0.6, 0.0));

    vec2 vc = vec2(0.5, 0.5) + 0.06 * (vec2(
      noise2(vec2(uTime * 0.04, 5.3)),
      noise2(vec2(uTime * 0.04, 19.1))
    ) * 2.0 - 1.0);
    float vd = length((uv - vc) * uAspect);
    float vbreath = 0.85 + 0.15 * noise2(vec2(uTime * 0.05, 41.0));
    float vig = smoothstep(0.22, 0.95, vd) * vbreath;
    float fieldA = grain * mix(0.10, 0.62, vig) * (0.7 + 0.3 * drift);
    float lit = grain * inside * uActive * drift;

    vec3 col = mix(uRice, uRiceHot, inside);
    float a = clamp(fieldA + lit * 0.95 + ring * 0.9, 0.0, 1.0);
    gl_FragColor = vec4(blobComposite(uBg, col, a), 1.0);
    #include <colorspace_fragment>
  }
`;

export interface CursorState {
  x: number;
  y: number;
  active: boolean;
}

export interface AuraTarget {
  pos: THREE.Vector3;
  r: number;
  mesh?: THREE.Mesh | null;
}

interface Props {
  cursorRef: React.MutableRefObject<CursorState>;
  positionsRef: React.MutableRefObject<AuraTarget[]>;
  reduced: boolean;
}

const PLANE_Z = -3;
const _c = new THREE.Vector3();
const _up = new THREE.Vector3();
const _clear = new THREE.Color();
const _buf = new THREE.Vector2();

const BLUR_FRAG = `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uSrc;
  uniform vec2 uStep;
  uniform float uSigma;
  void main() {
    float acc = 0.0;
    float wsum = 0.0;
    for (int i = -${BLUR_TAPS}; i <= ${BLUR_TAPS}; i++) {
      float fi = float(i);
      float w = exp(-fi * fi / (2.0 * uSigma * uSigma));
      acc += texture2D(uSrc, vUv + uStep * fi).r * w;
      wsum += w;
    }
    gl_FragColor = vec4(acc / wsum, 0.0, 0.0, 1.0);
  }
`;

function makeMaskMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    toneMapped: false,
  });
}

interface HugRig {
  maskScene: THREE.Scene;
  proxies: THREE.Mesh[];
  rtA: THREE.WebGLRenderTarget;
  rtB: THREE.WebGLRenderTarget;
  blurScene: THREE.Scene;
  blurCam: THREE.OrthographicCamera;
  blurMat: THREE.ShaderMaterial;
  weights: number[];
}

function makeHugRig(): HugRig {
  const rtOpts = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  } as const;
  const blurMat = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: BLUR_FRAG,
    uniforms: {
      uSrc: { value: null },
      uStep: { value: new THREE.Vector2() },
      uSigma: { value: 4 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const blurScene = new THREE.Scene();
  blurScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blurMat));
  return {
    maskScene: new THREE.Scene(),
    proxies: [],
    rtA: new THREE.WebGLRenderTarget(4, 4, rtOpts),
    rtB: new THREE.WebGLRenderTarget(4, 4, rtOpts),
    blurScene,
    blurCam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    blurMat,
    weights: [],
  };
}

export function MercuryAura({ cursorRef, positionsRef, reduced }: Props) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const { size, camera, gl } = useThree();
  const startMs = useMemo(() => performance.now(), []);
  const rig = useMemo(makeHugRig, []);
  useEffect(
    () => () => {
      rig.rtA.dispose();
      rig.rtB.dispose();
      rig.blurMat.dispose();
      for (const p of rig.proxies) (p.material as THREE.Material).dispose();
    },
    [rig],
  );

  const uniforms = useMemo(
    () => ({
      uTrail: {
        value: Array.from({ length: TRAIL_N }, () => new THREE.Vector2(0.5, 0.5)),
      },
      uActive: { value: 0 },
      uTime: { value: 0 },
      uAspect: { value: new THREE.Vector2(1, 1) },
      uRice: { value: blobRiceColor() },
      uRiceHot: { value: blobRiceColor() },
      uBg: { value: blobBgColor() },
      uGrid: { value: GRID_COUNT },
      uDot: { value: DOT_RADIUS },
      uPoolR: { value: POOL_RADIUS },
      uHugMap: { value: rig.rtA.texture },
      uHugOn: { value: 0 },
      uHugScale: { value: HUG_SIGMA * 3.6 },
    }),
    [rig],
  );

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
      const distFromCam = pc.position.z - PLANE_Z;
      const h = 2 * Math.tan(THREE.MathUtils.degToRad(pc.fov / 2)) * distFromCam;
      const w = h * (size.width / size.height);
      mesh.position.set(0, 0, PLANE_Z);
      mesh.rotation.set(0, 0, 0);
      mesh.scale.set(w, h, 1);
    }

    if (!reduced) mat.uniforms.uTime.value = (performance.now() - startMs) / 1000;

    const tgt = cursorRef.current;
    const trail = mat.uniforms.uTrail.value as THREE.Vector2[];
    const active = mat.uniforms.uActive.value as number;
    advanceCursorTrail(trail, tgt, active, dtc);

    const ak = 1 - Math.exp(-dtc * 8);
    mat.uniforms.uActive.value += ((tgt.active ? 1 : 0) - active) * ak;

    const ax = aspect.x;
    const ay = aspect.y;
    let best = -1;
    let bestDist = 1e9;
    const arr = positionsRef.current;
    if (tgt.active) {
      for (let i = 0; i < arr.length; i++) {
        const e = arr[i];
        if (!e || e.r < 0.0001) continue;
        _c.copy(e.pos).project(camera);
        const cx = _c.x * 0.5 + 0.5;
        const cy = (1 - _c.y) * 0.5;
        _up.copy(e.pos);
        _up.y += e.r;
        _up.project(camera);
        const rad = Math.abs((1 - _up.y) * 0.5 - cy);
        const dist = Math.hypot((cx - tgt.x) * ax, (cy - tgt.y) * ay);
        if (dist < rad * 1.3 && dist < bestDist) {
          best = i;
          bestDist = dist;
        }
      }
    }

    const w = rig.weights;
    let any = false;
    for (let i = 0; i < arr.length; i++) {
      const want = i === best ? 1 : 0;
      const cur = w[i] ?? 0;
      const k = 1 - Math.exp(-dtc * (want > cur ? 12 : 18));
      let next = cur + (want - cur) * k;
      if (next < 0.002 && want === 0) next = 0;
      w[i] = next;
      if (next > 0) any = true;
    }
    mat.uniforms.uHugOn.value = any ? 1 : 0;
    if (!any) return;

    const buf = gl.getDrawingBufferSize(_buf);
    const mw = Math.max(8, Math.round(buf.x / MASK_DOWN));
    const mh = Math.max(8, Math.round(buf.y / MASK_DOWN));
    if (rig.rtA.width !== mw || rig.rtA.height !== mh) {
      rig.rtA.setSize(mw, mh);
      rig.rtB.setSize(mw, mh);
    }
    for (let i = 0; i < arr.length; i++) {
      let proxy = rig.proxies[i];
      if (!proxy) {
        proxy = new THREE.Mesh(undefined, makeMaskMaterial());
        proxy.matrixAutoUpdate = false;
        proxy.frustumCulled = false;
        rig.proxies[i] = proxy;
        rig.maskScene.add(proxy);
      }
      const src = arr[i]?.mesh;
      const wi = w[i] ?? 0;
      proxy.visible = !!src && wi > 0;
      if (!src || wi <= 0) continue;
      src.updateWorldMatrix(true, false);
      proxy.geometry = src.geometry;
      proxy.matrix.copy(src.matrixWorld);
      proxy.matrixWorld.copy(src.matrixWorld);
      const ew = wi * wi * (3 - 2 * wi);
      (proxy.material as THREE.MeshBasicMaterial).color.setScalar(ew);
    }

    const prevTarget = gl.getRenderTarget();
    const prevAlpha = gl.getClearAlpha();
    gl.getClearColor(_clear);
    gl.setClearColor(0x000000, 0);
    rig.maskScene.matrixWorldAutoUpdate = false;
    gl.setRenderTarget(rig.rtA);
    gl.clear(true, false, false);
    gl.render(rig.maskScene, camera);
    const sigmaTaps = BLUR_TAPS / 2.5;
    rig.blurMat.uniforms.uSigma!.value = sigmaTaps;
    const spread = Math.max(1, (HUG_SIGMA * mh) / sigmaTaps);
    rig.blurMat.uniforms.uSrc!.value = rig.rtA.texture;
    (rig.blurMat.uniforms.uStep!.value as THREE.Vector2).set(spread / mw, 0);
    gl.setRenderTarget(rig.rtB);
    gl.render(rig.blurScene, rig.blurCam);
    rig.blurMat.uniforms.uSrc!.value = rig.rtB.texture;
    (rig.blurMat.uniforms.uStep!.value as THREE.Vector2).set(0, spread / mh);
    gl.setRenderTarget(rig.rtA);
    gl.render(rig.blurScene, rig.blurCam);
    gl.setRenderTarget(prevTarget);
    gl.setClearColor(_clear, prevAlpha);
  });

  return (
    <mesh ref={meshRef} renderOrder={-1}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial
        ref={matRef}
        uniforms={uniforms}
        vertexShader={VERTEX}
        fragmentShader={FRAGMENT}
        transparent
        depthTest={false}
        depthWrite={false}
      />
    </mesh>
  );
}
