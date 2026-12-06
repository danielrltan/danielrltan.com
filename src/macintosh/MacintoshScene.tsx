import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { OrbitControls, Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SKILL_LOGOS, liveLinkLabel, type MacProject, type SkillLogo } from "./projects";
import macSpec from "./macSpec.json";
import macGlbUrl from "./mac.glb?url";
import { clamp01 } from "../math";
import { isTuneMode } from "../tuneMode";
import { DECAY, MQ, SEAM, damp, ease, isCoarsePointer, reducedMotion } from "../motion";
import { useMedia } from "../useMedia";
import { seamBus } from "../seams/bus";
import { onScrollJump } from "../scroll";
import { markSectionCanvasCreated } from "../useSectionCanvasMount";
import {
  CRT_BARREL,
  CRT_LAYOUT,
  CRT_OVERSCAN,
  CRT_PIC_R,
  CRT_PIC_HALF,
  CRT_RADII,
  CRT_TEX_H,
  CRT_TEX_W,
  MAC_BEATS,
  crtQuadToTex,
  crtTexToQuad,
  macLandedC,
  type MacCine,
} from "./macBeats";
import { G2_GLSL, G2_LOGO_CARD_R, g2CornerTicks, g2PillPath, g2PlaneGeometry, g2RoundRect, g2RoundRectPath } from "../g2";

const TUNE_MODE = isTuneMode("mac");

interface Props {
  cineRef: React.MutableRefObject<MacCine>;
  projects: MacProject[];
  onSelectProject: (p: MacProject) => void;
  selected: MacProject | null;
  onScreenRect?: (rect: ScreenRect | null) => void;
  hoveredControl?: "back" | "link" | "video" | null;
}

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScreenRect {
  vis: number;
  back: PxRect;
  link: PxRect;
  video: (PxRect & { r: number }) | null;
}

function orbitAngleFor(p: number): number {
  return (
    clamp01(
      (p - MAC_BEATS.orbitStart) / (MAC_BEATS.orbitEnd - MAC_BEATS.orbitStart),
    ) * ORBIT_SWEEP
  );
}

const MAC_HOVER_Y = 0.15;
const MAC_REST_Y = -0.2;
const MAC_SPIN_RATE = 0.5;
const MAC_SPIN_AMP = 0.42;
const ORBIT_SWEEP = Math.PI * 0.6;

const PARALLAX_YAW = THREE.MathUtils.degToRad(10.8);
const PARALLAX_PITCH = THREE.MathUtils.degToRad(6);
const PARALLAX_RATE = 4.0;

const MAC_GROUP_SCALE = 1.07;

const inch = (v: number) => v * macSpec.scale;
const MAC_FRONT_Z = inch(macSpec.body.d) / 2;
const MAC_GLASS_Z =
  MAC_FRONT_Z - inch(macSpec.bezel.depth) - inch(macSpec.glass.recess);
const MAC_GLASS_R = inch(macSpec.glass.sphereR);
const glassSag = (x: number, y: number) =>
  MAC_GLASS_R - Math.sqrt(Math.max(0, MAC_GLASS_R * MAC_GLASS_R - x * x - y * y));
const MASK_TUCK = inch(0.06);
const MAC_SEAT = {
  cx: macSpec.screenCenterLocal[0]!,
  cy: macSpec.screenCenterLocal[1]!,
  cz: MAC_GLASS_Z + 0.004,
  w: inch(macSpec.glass.w),
  h: inch(macSpec.glass.h),
};
const MAC_PICTURE_H = inch(macSpec.picture.h);
const MAC_SCREEN_RECT = {
  cx: MAC_SEAT.cx,
  cy: MAC_SEAT.cy,
  cz: MAC_GLASS_Z + 0.006,
  w: inch(macSpec.picture.w) * CRT_OVERSCAN,
  h: MAC_PICTURE_H * CRT_OVERSCAN,
};
const SCREEN_LOCAL_PIC_CENTER: [number, number, number] = [
  MAC_SCREEN_RECT.cx,
  MAC_SCREEN_RECT.cy,
  MAC_SCREEN_RECT.cz,
];

const MAC_FLOAT_TILT_X = THREE.MathUtils.degToRad(-20);
const MAC_FLOAT_TILT_Y = THREE.MathUtils.degToRad(11.1);
const MAC_FLOAT_TILT_Z = THREE.MathUtils.degToRad(-9);

const DOLLY_Z_ENTRY = 9.0;
const DOLLY_Z_WIDE = 8.5;
const DOLLY_Z_CLOSE = 2.6;
const MAC_BODY_CENTER_LOCAL_Y =
  macSpec.screenCenterLocal[1]! -
  inch(macSpec.screenCenterFromBottom) +
  inch(macSpec.body.h) / 2;
const DOLLY_Y_WIDE = MAC_HOVER_Y + MAC_BODY_CENTER_LOCAL_Y * MAC_GROUP_SCALE;
const MAC_LANDED_SCREEN_Y = MAC_REST_Y + MAC_SEAT.cy * MAC_GROUP_SCALE;
const ORBIT_RING_Y = DOLLY_Y_WIDE - 0.13;

const DETAIL_RATE = 7.7;
const DETAIL_FILL = 0.9;
const DETAIL_FILL_W = 0.92;
const LANDED_FILL_W = 0.86;
const MAC_LANDED_SCREEN_Z = MAC_SCREEN_RECT.cz * MAC_GROUP_SCALE;
const MAC_LANDED_FACE_W = MAC_SCREEN_RECT.w * MAC_GROUP_SCALE;

interface ScreenInfo {
  mesh: THREE.Object3D;
  overlay: THREE.Mesh;
  localCenter: THREE.Vector3;
  localNormal: THREE.Vector3;
  aspect: number;
  faceH: number;
}

useLoader.preload(GLTFLoader, macGlbUrl);

const _scrCenter = new THREE.Vector3();
const _scrNormal = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _corner = new THREE.Vector3();

function domedPlaneGeometry(w: number, h: number, sx = 48, sy = 34): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, sx, sy);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setZ(i, -glassSag(p.getX(i), p.getY(i)));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function domedGlassGeometry(w: number, h: number, r: number): THREE.BufferGeometry {
  const c = g2RoundRect(-w / 2, -h / 2, w, h, r, { n: macSpec.glass.n, segs: 16 });
  const op: number[] = [];
  for (let i = 0; i < c.count; i++) {
    const j = (i + 1) % c.count;
    const x0 = c.p[2 * i]!;
    const y0 = c.p[2 * i + 1]!;
    const x1 = c.p[2 * j]!;
    const y1 = c.p[2 * j + 1]!;
    const k = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.02));
    for (let t = 0; t < k; t++) op.push(x0 + ((x1 - x0) * t) / k, y0 + ((y1 - y0) * t) / k);
  }
  const rings = [1, 0.93, 0.83, 0.7, 0.54, 0.36, 0.18];
  const m = op.length / 2;
  const pos: number[] = [];
  const uv: number[] = [];
  for (const s of rings) {
    for (let i = 0; i < m; i++) {
      const x = op[2 * i]! * s;
      const y = op[2 * i + 1]! * s;
      pos.push(x, y, -glassSag(x, y));
      uv.push(x / MAC_SEAT.w + 0.5, y / MAC_SEAT.h + 0.5);
    }
  }
  pos.push(0, 0, 0);
  uv.push(0.5, 0.5);
  const idx: number[] = [];
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const a = k * m + i;
      const b = k * m + j;
      idx.push(a, b, b + m, a, b + m, a + m);
    }
  }
  const centre = rings.length * m;
  const last = (rings.length - 1) * m;
  for (let i = 0; i < m; i++) idx.push(last + i, last + ((i + 1) % m), centre);
  let area = 0;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    area += op[2 * i]! * op[2 * j + 1]! - op[2 * j]! * op[2 * i + 1]!;
  }
  if (area < 0) {
    for (let t = 0; t < idx.length; t += 3) {
      const b = idx[t + 1]!;
      idx[t + 1] = idx[t + 2]!;
      idx[t + 2] = b;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function projectTexRect(
  ov: THREE.Object3D,
  camera: THREE.Camera,
  size: { width: number; height: number },
  hW: number,
  hH: number,
  x: number,
  y: number,
  w: number,
  h: number,
): PxRect {
  const at = (tu: number, tv: number) => {
    const [qu, qv] = crtTexToQuad(tu, tv);
    const lx = (qu - 0.5) * 2 * hW;
    const ly = (0.5 - qv) * 2 * hH;
    _corner.set(lx, ly, -glassSag(lx, ly)).applyMatrix4(ov.matrixWorld).project(camera);
    return [(_corner.x * 0.5 + 0.5) * size.width, (-_corner.y * 0.5 + 0.5) * size.height] as const;
  };
  const left = at(x, y + h / 2)[0];
  const right = at(x + w, y + h / 2)[0];
  const top = at(x + w / 2, y)[1];
  const bottom = at(x + w / 2, y + h)[1];
  return { x: left, y: top, w: right - left, h: bottom - top };
}

interface OrbitCard {
  mesh: THREE.Mesh | null;
  mat: THREE.MeshBasicMaterial | null;
  shade: THREE.MeshBasicMaterial | null;
  basePos: THREE.Vector3;
  driftDir: THREE.Vector3;
}

function LogoOrbit({
  logos,
  orbitAngleRef,
  orbitSnapRef,
  dissolveRef,
}: {
  logos: SkillLogo[];
  orbitAngleRef: React.MutableRefObject<number>;
  orbitSnapRef: React.MutableRefObject<boolean>;
  dissolveRef: React.MutableRefObject<number>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const { camera } = useThree();

  const cards = useMemo<OrbitCard[]>(
    () =>
      logos.map((logo, i) => {
        const baseAngle =
          (i / logos.length) * Math.PI * 2 + Math.PI / logos.length;
        const radius = logo.radius;
        const yOffset = logo.yOffset;
        const a = i * 1.61803;
        return {
          mesh: null,
          mat: null,
          shade: null,
          basePos: new THREE.Vector3(
            Math.sin(baseAngle) * radius,
            yOffset,
            Math.cos(baseAngle) * radius,
          ),
          driftDir: new THREE.Vector3(
            Math.cos(a) * 0.8,
            Math.sin(a * 1.7) * 0.5,
            Math.sin(a * 0.9) * 0.7,
          ),
        };
      }),
    [logos],
  );

  useFrame((_, dt) => {
    if (groupRef.current) {
      const target = orbitAngleRef.current;
      const g = groupRef.current;
      if (orbitSnapRef.current) {
        orbitSnapRef.current = false;
        g.rotation.y = target;
      } else {
        g.rotation.y = damp(g.rotation.y, target, DECAY.soft, dt);
      }
    }
    const d = dissolveRef.current;
    const drift = 0.5 * d;
    const scale = 1 - d * 0.6;
    const opacity = Math.max(0, 1 - d * 1.1);
    const camPos = camera.position;
    const allHidden = opacity <= 0;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i]!;
      const m = c.mesh;
      if (!m) continue;
      if (allHidden) {
        if (m.visible) m.visible = false;
        continue;
      }
      if (!m.visible) m.visible = true;
      m.position.set(
        c.basePos.x + c.driftDir.x * drift,
        c.basePos.y + c.driftDir.y * drift,
        c.basePos.z + c.driftDir.z * drift,
      );
      m.scale.setScalar(scale);
      if (c.mat) c.mat.opacity = opacity;
      if (c.shade) c.shade.opacity = opacity;
      m.lookAt(camPos);
    }
  });

  return (
    <group ref={groupRef}>
      {logos.map((logo, i) => (
        <LogoSprite
          key={logo.label}
          logo={logo}
          index={i}
          position={cards[i]!.basePos}
          register={(mesh, mat, shade) => {
            cards[i]!.mesh = mesh;
            cards[i]!.mat = mat;
            cards[i]!.shade = shade;
          }}
        />
      ))}
    </group>
  );
}

const LOGO_CARD_W = 0.66;
const LOGO_CARD_H = 0.355;
const LOGO_CARD_GEO = g2PlaneGeometry(LOGO_CARD_W, LOGO_CARD_H, G2_LOGO_CARD_R);
const SHADE_SCALE_X = 1.2;
const SHADE_SCALE_Y = 1.32;
const LOGO_SHADE_GEO = new THREE.PlaneGeometry(LOGO_CARD_W * SHADE_SCALE_X, LOGO_CARD_H * SHADE_SCALE_Y);
let logoShadeTex: THREE.CanvasTexture | null = null;
function logoShadeTexture(): THREE.CanvasTexture {
  if (logoShadeTex) return logoShadeTex;
  const w = 512;
  const h = Math.round((w * LOGO_CARD_H * SHADE_SCALE_Y) / (LOGO_CARD_W * SHADE_SCALE_X));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const rw = w / SHADE_SCALE_X;
  const rh = h / SHADE_SCALE_Y;
  const off = 4000;
  ctx.shadowColor = "rgba(13, 14, 16, 0.26)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = off;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  g2RoundRectPath(ctx, (w - rw) / 2, (h - rh) / 2 - off, rw, rh, G2_LOGO_CARD_R * (rw / LOGO_CARD_W));
  ctx.fill();
  logoShadeTex = new THREE.CanvasTexture(canvas);
  logoShadeTex.colorSpace = THREE.SRGBColorSpace;
  return logoShadeTex;
}

function LogoSprite({
  logo,
  index,
  position,
  register,
}: {
  logo: SkillLogo;
  index: number;
  position: THREE.Vector3;
  register: (mesh: THREE.Mesh | null, mat: THREE.MeshBasicMaterial | null, shade: THREE.MeshBasicMaterial | null) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const shadeRef = useRef<THREE.MeshBasicMaterial>(null);
  const fontReady = useScreenFontReady();
  const texture = useMemo(
    () => makeLogoTexture(logo, index),
    [logo, index, fontReady],
  );

  useEffect(() => {
    register(meshRef.current, matRef.current, shadeRef.current);
    return () => {
      register(null, null, null);
      texture.dispose();
    };
  }, [texture]);

  return (
    <mesh ref={meshRef} position={position}>
      <primitive object={LOGO_CARD_GEO} attach="geometry" />
      <meshBasicMaterial
        ref={matRef}
        map={texture}
        transparent
        toneMapped={false}
        side={THREE.DoubleSide}
      />
      <mesh position={[0.014, -0.028, -0.014]} geometry={LOGO_SHADE_GEO}>
        <meshBasicMaterial
          ref={shadeRef}
          map={logoShadeTexture()}
          transparent
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </mesh>
  );
}

const CARD_INK = "#0d0e10";
const CARD_ACCENT = "#ff4f00";
const CARD_BAR = "#f2f3f5";
const CARD_RULE = "rgba(13, 14, 16, 0.1)";
const CARD_STRIPE = "rgba(13, 14, 16, 0.14)";
const CARD_BOX = "rgba(13, 14, 16, 0.5)";

const SCREEN_FONT =
  "'Zalando Sans SemiExpanded', 'Inter', system-ui, sans-serif";
const SCREEN_FONT_WEIGHTS = [400, 500, 600] as const;
const screenFont = (px: number, weight: (typeof SCREEN_FONT_WEIGHTS)[number] = 400) =>
  `${weight} ${px}px ${SCREEN_FONT}`;

let screenFontLoaded = false;
function useScreenFontReady(): boolean {
  const [ready, setReady] = useState(screenFontLoaded);
  useEffect(() => {
    if (screenFontLoaded) return;
    let alive = true;
    Promise.all([
      ...SCREEN_FONT_WEIGHTS.map((wt) => document.fonts.load(screenFont(16, wt))),
      document.fonts.load("700 32px Offbit"),
    ]).then(() => {
      screenFontLoaded = true;
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}

function makeLogoTexture(logo: SkillLogo, index: number): THREE.CanvasTexture {
  const w = 768;
  const h = 412;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const PAD = 56;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  const BAR = 84;
  ctx.fillStyle = CARD_BAR;
  ctx.fillRect(0, 0, w, BAR);
  ctx.fillStyle = CARD_RULE;
  ctx.fillRect(0, BAR - 3, w, 3);

  const idx = String(index + 1).padStart(2, "0");
  ctx.font = "700 34px Offbit, monospace";
  const idxW = ctx.measureText(idx).width;
  const BOX = 30;
  const boxX = PAD - 10;
  const boxY = (BAR - 3 - BOX) / 2;
  const right = w - PAD + 26;
  const gaps: Array<[number, number]> = [
    [boxX + BOX + 14, w / 2 - idxW / 2 - 20],
    [w / 2 + idxW / 2 + 20, right],
  ];
  ctx.fillStyle = CARD_STRIPE;
  for (let y = 24; y <= BAR - 28; y += 8) {
    for (const [a, b] of gaps) if (b > a) ctx.fillRect(a, y, b - a, 3);
  }
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = CARD_BOX;
  ctx.lineWidth = 3;
  ctx.beginPath();
  g2RoundRectPath(ctx, boxX, boxY, BOX, BOX, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = CARD_ACCENT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(idx, w / 2, (BAR - 3) / 2 + 2);

  const FRAME = 3;
  const CARD_R = G2_LOGO_CARD_R * (w / LOGO_CARD_W);
  ctx.strokeStyle = "rgba(13, 14, 16, 0.13)";
  ctx.lineWidth = FRAME;
  ctx.beginPath();
  g2RoundRectPath(ctx, FRAME / 2, FRAME / 2, w - FRAME, h - FRAME, CARD_R - FRAME / 2);
  ctx.stroke();

  const maxNameW = w - PAD * 2;
  let nameSize = 104;
  ctx.font = screenFont(nameSize, 600);
  while (ctx.measureText(logo.label).width > maxNameW && nameSize > 40) {
    nameSize -= 2;
    ctx.font = screenFont(nameSize, 600);
  }
  const nameBaseline = BAR + (h - BAR) / 2 + nameSize * 0.36;
  ctx.fillStyle = CARD_INK;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(logo.label, PAD, nameBaseline);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

function drawTracked(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
) {
  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  let cx = x;
  for (let i = 0; i < text.length; i++) {
    ctx.fillText(text[i]!, cx, y);
    cx += widths[i]! + spacing;
  }
  ctx.textAlign = prevAlign;
}

const CRT_GLASS_GLSL = `
  varying vec3 vGlassN;
  varying vec3 vGlassV;
  vec3 crtSheen() {
    vec3 n = normalize(vGlassN);
    vec3 v = normalize(vGlassV);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 3.0);
    vec3 r = reflect(-v, n);
    vec2 d = (r.xy - vec2(-0.24, 0.30)) * vec2(4.0, 5.5);
    float lobe = exp(-dot(d, d));
    return vec3(0.86, 0.90, 1.0) * (0.03 * fres + 0.010 * lobe);
  }
  vec3 crtGlass(vec2 g) {
    vec2 c = g - 0.5;
    vec3 floorCol = vec3(0.0032, 0.0029, 0.0025);
    vec2 rp = c - vec2(-0.18, 0.26);
    float sheen = exp(-dot(rp * vec2(1.6, 2.4), rp * vec2(1.6, 2.4)) * 3.0);
    float rim = smoothstep(0.30, 0.50, c.y) * (1.0 - smoothstep(0.30, 0.52, abs(c.x)));
    float edge = 1.0 - 0.55 * smoothstep(0.25, 0.62, length(c * vec2(1.0, 1.15)));
    vec3 refl = vec3(0.86, 0.90, 1.0) * (0.0055 * sheen + 0.0022 * rim);
    return (floorCol + refl) * edge;
  }
`;

function makeCrtScreenMaterial(map: THREE.Texture): THREE.ShaderMaterial {
  const img = map.image as { width?: number; height?: number } | undefined;
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uTexel: {
        value: new THREE.Vector2(1 / (img?.width || 900), 1 / (img?.height || 640)),
      },
      uPicInGlass: {
        value: new THREE.Vector2(
          MAC_SCREEN_RECT.w / MAC_SEAT.w,
          MAC_SCREEN_RECT.h / MAC_SEAT.h,
        ),
      },
      uPicAspect: { value: MAC_SCREEN_RECT.w / MAC_SCREEN_RECT.h },
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uGlitch: { value: 0 },
      uPowerOff: { value: 0 },
      uDotUv: { value: new THREE.Vector2(0.006, 0.006) },
      uDot: { value: 1 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vGlassN;
      varying vec3 vGlassV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vGlassN = normalMatrix * normal;
        vGlassV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec2 uTexel;
      uniform vec2 uPicInGlass;
      uniform float uPicAspect;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uGlitch;
      uniform float uPowerOff;
      uniform vec2 uDotUv;
      uniform float uDot;
      varying vec2 vUv;
      ${CRT_GLASS_GLSL}
      ${G2_GLSL}
      const vec3 BASE = vec3(0.0030, 0.0024, 0.0018);
      vec3 phos(vec2 p) { return max(texture2D(uMap, p).rgb - BASE, 0.0); }
      vec3 phosB(vec2 p, float bias) { return max(texture2D(uMap, p, bias).rgb - BASE, 0.0); }
      void main() {

        vec2 cb = vUv - 0.5;
        float r2 = dot(cb, cb);
        vec2 uv = 0.5 + cb * (1.0 + ${CRT_BARREL.toFixed(4)} * r2);
        vec2 asp = vec2(uPicAspect, 1.0);
        float outside = g2RoundRect(cb * asp, ${CRT_PIC_HALF.toFixed(4)} * asp, ${CRT_PIC_R.toFixed(4)});
        float bezel = 1.0 - smoothstep(-0.012, 0.004, outside);

        if (uGlitch > 0.001) {
          float row = floor(uv.y * 36.0);
          float h = fract(sin(row * 91.7 + floor(uTime * 24.0) * 7.3) * 43758.5453);
          float tear = (h - 0.5) * 0.20 * uGlitch * step(0.62, h);
          uv.x = fract(uv.x + tear);
          uv.y = fract(uv.y + 0.012 * uGlitch * sin(uTime * 60.0));
        }

        float poWin = 1.0;
        if (uPowerOff > 0.0001) {
          float poV = smoothstep(0.0, 0.45, uPowerOff);
          float poH = smoothstep(0.45, 0.75, uPowerOff);
          float bH = mix(0.5, uDotUv.y, poV);
          float bW = mix(0.5, uDotUv.x, poH);
          vec2 c2 = vUv - 0.5;
          poWin = step(abs(c2.y), bH) * step(abs(c2.x), bW);
          uv = 0.5 + vec2(c2.x * (0.5 / bW), c2.y * (0.5 / bH));
        }

        vec2 dx = vec2(uTexel.x * 0.85, 0.0);
        vec2 conv = cb * uTexel * 0.6 + vec2(0.006 * uGlitch, 0.0);
        vec3 col;
        col.r = phos(uv + conv).r;
        col.g = phos(uv).g;
        col.b = phos(uv - conv).b;
        col = col * 0.5 + (phos(uv - dx) + phos(uv + dx)) * 0.25;
        if (uGlitch > 0.001) {
          float n = fract(sin(dot(uv + uTime, vec2(12.9898, 78.233))) * 43758.5453);
          col = max(col + (n - 0.5) * 0.35 * uGlitch, 0.0);
        }

        vec3 glowN = vec3(0.0);
        vec3 glowW = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float a = float(i) * 1.0472 + 0.5;
          vec2 o = vec2(cos(a), sin(a));
          glowN += phosB(uv + o * uTexel * 3.5, 1.5);
          glowW += phosB(uv + o.yx * uTexel * 11.0, 3.0);
        }
        vec3 halo = glowN * (0.20 / 6.0) + glowW * (0.07 / 6.0);

        float lines = 220.0;
        float line = uv.y * lines;
        float d = fract(line) - 0.5;
        float lum = max(col.r, max(col.g, col.b));
        float sigma = mix(0.22, 0.50, sqrt(clamp(lum, 0.0, 1.0)));
        float beam = exp(-d * d / (2.0 * sigma * sigma));
        float ex = 0.5 / (sigma * 1.41421);
        float mean = sigma * 2.5066 * sqrt(1.0 - exp(-1.2732 * ex * ex));
        float scan = beam / mean;
        float fw = fwidth(line);
        scan = mix(scan, 1.0, smoothstep(0.22, 0.45, fw));

        float vig = 1.0 - 0.30 * smoothstep(0.18, 0.62, length(cb * vec2(1.0, 0.9)));

        float flick = 1.0 + 0.007 * sin(uTime * 47.0) * sin(uTime * 13.7);

        vec3 lit = (col * scan + halo) * vig * flick;
        float over = max(lit.r - 0.85, 0.0);
        lit.gb += over * vec2(0.40, 0.22);
        lit *= 1.0 + 3.5 * smoothstep(0.0, 0.45, uPowerOff);
        lit = mix(lit, vec3(1.0, 0.078, 0.0), smoothstep(0.45, 0.75, uPowerOff));
        lit *= bezel * poWin * uDot;

        vec2 g = 0.5 + (vUv - 0.5) * uPicInGlass;
        gl_FragColor = vec4(lit + crtGlass(g) + crtSheen(), uOpacity);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function makeCrtGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vGlassN;
      varying vec3 vGlassV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vGlassN = normalMatrix * normal;
        vGlassV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      ${CRT_GLASS_GLSL}
      void main() {
        gl_FragColor = vec4(crtGlass(vUv) + crtSheen(), 1.0);
        #include <colorspace_fragment>
      }
    `,
    depthWrite: false,
  });
}

function MacBody({
  screenTexture,
  overlayMatRef,
  screenInfoRef,
}: {
  screenTexture: THREE.Texture;
  overlayMatRef: React.MutableRefObject<THREE.ShaderMaterial | null>;
  screenInfoRef: React.MutableRefObject<ScreenInfo | null>;
}) {
  const { scene } = useLoader(GLTFLoader, macGlbUrl) as unknown as { scene: THREE.Group };
  const screenOverlayRef = useRef<THREE.Mesh | null>(null);
  const screenMaskRef = useRef<THREE.Mesh | null>(null);

  const clone = useMemo(() => scene?.clone(true), [scene]);

  useEffect(() => {
    if (!clone) return;
    clone.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const matSources: THREE.Material[] = Array.isArray(obj.material)
        ? obj.material
        : [obj.material];
      for (const m of matSources) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.envMapIntensity = m.name === "MacScreen" ? 1.2 : 0.5;
          m.needsUpdate = true;
        }
      }
      if (import.meta.env.DEV && obj.name === "screen") {
        obj.geometry.computeBoundingBox();
        obj.updateMatrix();
        const bb = obj.geometry.boundingBox!.clone().applyMatrix4(obj.matrix);
        const w = bb.max.x - bb.min.x;
        const h = bb.max.y - bb.min.y;
        const cy = (bb.max.y + bb.min.y) / 2;
        if (
          Math.abs(w - MAC_SEAT.w) > 0.02 ||
          Math.abs(h - MAC_SEAT.h) > 0.02 ||
          Math.abs(cy - MAC_SEAT.cy) > 0.02 ||
          Math.abs(bb.max.z - MAC_GLASS_Z) > 0.02
        ) {
          console.warn(
            "[MacintoshScene] mac.glb screen mesh drifted from macSpec " +
              JSON.stringify({
                mesh: { w, h, cy, frontZ: bb.max.z },
                spec: { w: MAC_SEAT.w, h: MAC_SEAT.h, cy: MAC_SEAT.cy, frontZ: MAC_GLASS_Z },
              }),
          );
        }
      }
    });

    const overlayGeo = domedPlaneGeometry(MAC_SCREEN_RECT.w, MAC_SCREEN_RECT.h);
    const overlayMat = makeCrtScreenMaterial(screenTexture);
    const overlay = new THREE.Mesh(overlayGeo, overlayMat);
    overlay.position.set(MAC_SCREEN_RECT.cx, MAC_SCREEN_RECT.cy, MAC_SCREEN_RECT.cz);
    overlay.renderOrder = 999;
    clone.add(overlay);
    screenOverlayRef.current = overlay;
    overlayMatRef.current = overlayMat;

    const maskMesh = new THREE.Mesh(
      domedGlassGeometry(
        MAC_SEAT.w + 2 * MASK_TUCK,
        MAC_SEAT.h + 2 * MASK_TUCK,
        inch(macSpec.glass.r) + MASK_TUCK,
      ),
      makeCrtGlassMaterial(),
    );
    maskMesh.position.set(MAC_SEAT.cx, MAC_SEAT.cy, MAC_SEAT.cz);
    maskMesh.renderOrder = 998;
    clone.add(maskMesh);
    screenMaskRef.current = maskMesh;

    screenInfoRef.current = {
      mesh: clone,
      overlay,
      localCenter: new THREE.Vector3(
        MAC_SCREEN_RECT.cx,
        MAC_SCREEN_RECT.cy,
        MAC_SCREEN_RECT.cz,
      ),
      localNormal: new THREE.Vector3(0, 0, 1),
      aspect: MAC_SCREEN_RECT.w / MAC_SCREEN_RECT.h,
      faceH: MAC_SCREEN_RECT.h,
    };

    return () => {
      const o = screenOverlayRef.current;
      if (o && o.parent) {
        o.parent.remove(o);
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
      const mk = screenMaskRef.current;
      if (mk && mk.parent) {
        mk.parent.remove(mk);
        mk.geometry.dispose();
        (mk.material as THREE.Material).dispose();
      }
      screenMaskRef.current = null;
      screenOverlayRef.current = null;
      overlayMatRef.current = null;
      screenInfoRef.current = null;
    };
  }, [clone]);

  useEffect(() => {
    const overlay = screenOverlayRef.current;
    if (!overlay) return;
    const mat = overlay.material as THREE.ShaderMaterial;
    mat.uniforms.uMap!.value = screenTexture;
    const img = screenTexture.image as { width?: number; height?: number } | undefined;
    if (img?.width && img.height) {
      (mat.uniforms.uTexel!.value as THREE.Vector2).set(1 / img.width, 1 / img.height);
    }
  }, [screenTexture]);

  if (!clone) return null;
  return <MacRig clone={clone} />;
}

function MacRig({ clone }: { clone: THREE.Group }) {
  const groupRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!TUNE_MODE) return;
    const g = groupRef.current;
    if (!g) return;
    const t = (window as unknown as { __macTune?: { scale: number; y: number } })
      .__macTune;
    if (!t) return;
    g.scale.setScalar(t.scale);
    g.position.y = t.y;
  });
  return (
    <group ref={groupRef}>
      <primitive object={clone} />
    </group>
  );
}

const projectImageCache = new Map<string, HTMLImageElement>();

function getProjectImage(src: string): HTMLImageElement {
  let img = projectImageCache.get(src);
  if (!img) {
    img = new Image();
    img.decoding = "async";
    img.src = src;
    projectImageCache.set(src, img);
  }
  return img;
}

function imageReady(img: HTMLImageElement | undefined): img is HTMLImageElement {
  return !!img && img.complete && img.naturalWidth > 0;
}

function useProjectImages(projects: MacProject[]): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    for (const p of projects) {
      if (!p.image) continue;
      const img = getProjectImage(p.image);
      if (img.complete && img.naturalWidth > 0) continue;
      img.addEventListener(
        "load",
        () => {
          if (active) setVersion((v) => v + 1);
        },
        { once: true },
      );
    }
    return () => {
      active = false;
    };
  }, [projects]);
  return version;
}

function fillG2(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  g2RoundRectPath(ctx, x, y, w, h, r);
  ctx.fill();
}

function strokeG2(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  g2RoundRectPath(ctx, x, y, w, h, r);
  ctx.stroke();
}

function fillPill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  g2PillPath(ctx, x, y, w, h);
  ctx.fill();
}

function strokePill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  g2PillPath(ctx, x, y, w, h);
  ctx.stroke();
}

function drawTuiFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { label?: string; rightLabel?: string; labelHot?: boolean; labelSize?: number } = {},
) {
  ctx.save();
  const r = CRT_RADII.frame;
  ctx.strokeStyle = CRT_HAIRLINE;
  ctx.lineWidth = 1;
  strokeG2(ctx, Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1, r - 0.5);
  const arm = Math.max(Math.round(Math.min(w, h) * 0.035) + 8, r + 14);
  const t = 2;
  ctx.fillStyle = CRT_ACCENT;
  g2CornerTicks(ctx, x, y, w, h, arm, t, r);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = screenFont(opts.labelSize ?? 14, 500);
  if (opts.label) {
    const text = ` ${opts.label} `;
    const lw = ctx.measureText(text).width + 14;
    const lx = x + arm + 12;
    ctx.fillStyle = CRT_BASE;
    ctx.fillRect(lx, y - 1, lw, 3);
    ctx.fillStyle = opts.labelHot ? CRT_ACCENT : CRT_TEXT;
    ctx.fillText(text, lx + 6, y + 1);
  }
  if (opts.rightLabel) {
    ctx.textAlign = "right";
    const text = ` ${opts.rightLabel} `;
    const lw = ctx.measureText(text).width + 14;
    const rx = x + w - arm - 12;
    ctx.fillStyle = CRT_BASE;
    ctx.fillRect(rx - lw, y - 1, lw, 3);
    ctx.fillStyle = CRT_TEXT_DIM;
    ctx.fillText(text, rx - 6, y + 1);
  }
  ctx.restore();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

function drawProjectThumbCover(
  ctx: CanvasRenderingContext2D,
  src: string,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  r: number,
): boolean {
  const img = getProjectImage(src);
  if (!imageReady(img)) return false;
  ctx.save();
  ctx.beginPath();
  g2RoundRectPath(ctx, dx, dy, dw, dh, r);
  ctx.clip();
  drawCover(ctx, img, img.naturalWidth, img.naturalHeight, dx, dy, dw, dh);
  ctx.restore();
  return true;
}

function useScreenTexture(
  projects: MacProject[],
  bootProgress: number,
  hoverIndex: number | null,
  selected: MacProject | null,
  detailReveal: number,
  floatActive: boolean,
  cursorOn: boolean,
  hovered: "back" | "link" | "video" | null,
): THREE.CanvasTexture {

  const h = CRT_TEX_H;
  const w = CRT_TEX_W;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  if (!canvasRef.current) {
    canvasRef.current = document.createElement("canvas");
    canvasRef.current.width = w;
    canvasRef.current.height = h;
    ctxRef.current = canvasRef.current.getContext("2d")!;
  }

  const texture = useMemo(() => {
    const tex = new THREE.CanvasTexture(canvasRef.current!);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);

  const ctx = ctxRef.current!;
  if (selected && detailReveal > 0.04) {
    drawProjectDetail(ctx, w, h, selected, detailReveal, cursorOn, hovered);
  } else if (floatActive) {
    drawAsciiSphere(ctx, w, h, performance.now() / 1000, true);
  } else {
    drawScreen(ctx, w, h, projects, bootProgress, hoverIndex, cursorOn);
  }
  if (!floatActive || (selected && detailReveal > 0.04)) sphereSig.delete(ctx);
  texture.needsUpdate = true;
  return texture;
}

const CRT_BASE = "#0a0806";
const CRT_BAR = "#15100a";
const CRT_TEXT = "#ff8f44";
const CRT_TEXT_DIM = "#b8631f";
const CRT_HAIRLINE = "rgba(255, 96, 30, 0.20)";
const CRT_HOT = "#ffd6a0";
const CRT_ACCENT = "#ff4f00";
const CRT_ACCENT_INK = "#0a0806";
const CRT_PAPER = "#f4e6d0";

let DETAIL_CTA_WFRAC = 0;

let DETAIL_VIDEO_RECT: { x: number; y: number; w: number; h: number } | null = null;
let DETAIL_VIDEO_FRAC: { x: number; y: number; w: number; h: number } | null = null;
let DETAIL_VIDEO_ALPHA = 1;
let DETAIL_VIDEO_HOT = false;

let crtVideoEl: HTMLVideoElement | null = null;

function crtVideoFor(src: string): HTMLVideoElement {
  if (crtVideoEl && crtVideoEl.dataset.src === src) return crtVideoEl;
  releaseCrtVideo();
  const v = document.createElement("video");
  v.muted = true;
  v.defaultMuted = true;
  v.loop = true;
  v.playsInline = true;
  v.setAttribute("playsinline", "");
  v.setAttribute("muted", "");
  v.preload = "auto";
  v.dataset.src = src;
  v.src = src;
  crtVideoEl = v;
  return v;
}

function releaseCrtVideo() {
  if (!crtVideoEl) return;
  crtVideoEl.pause();
  crtVideoEl.removeAttribute("src");
  crtVideoEl.load();
  crtVideoEl = null;
}

function crtVideoReady(project: MacProject): HTMLVideoElement | null {
  const v = crtVideoEl;
  if (!v || !project.video || v.dataset.src !== project.video.loop) return null;
  return v.readyState >= 2 && v.videoWidth > 0 ? v : null;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  src: CanvasImageSource,
  iw: number,
  ih: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const ir = iw / ih;
  const tr = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (ir > tr) {
    sw = ih * tr;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / tr;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawVideoPanel(
  ctx: CanvasRenderingContext2D,
  project: MacProject,
  rect: { x: number; y: number; w: number; h: number },
  alpha: number,
  hot: boolean,
) {
  const { x, y, w, h } = rect;
  const r = CRT_RADII.panel;
  ctx.save();
  ctx.beginPath();
  g2RoundRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.globalAlpha = 1;
  ctx.fillStyle = CRT_BASE;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = alpha;
  const v = crtVideoReady(project);
  if (v) {
    drawCover(ctx, v, v.videoWidth, v.videoHeight, x, y, w, h);
  } else if (project.image) {
    const img = getProjectImage(project.image);
    if (imageReady(img)) drawCover(ctx, img, img.naturalWidth, img.naturalHeight, x, y, w, h);
    else {
      ctx.fillStyle = CRT_BAR;
      ctx.fillRect(x, y, w, h);
    }
  }
  ctx.strokeStyle = hot ? CRT_ACCENT : CRT_HAIRLINE;
  ctx.lineWidth = hot ? 2 : 1;
  strokeG2(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r - 0.5);
  ctx.fillStyle = CRT_ACCENT;
  g2CornerTicks(ctx, x, y, w, h, r + 10, 2, r);
  ctx.font = screenFont(14, 600);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const label = "▶ WATCH";
  const ch = 30;
  const cw = Math.round(ctx.measureText(label).width + ch);
  const cx = x + 12;
  const cy = y + h - ch - 12;
  ctx.fillStyle = hot ? CRT_HOT : CRT_ACCENT;
  fillPill(ctx, cx, cy, cw, ch);
  ctx.fillStyle = CRT_ACCENT_INK;
  ctx.textAlign = "center";
  ctx.fillText(label, cx + cw / 2, cy + ch / 2 + 1);
  ctx.textAlign = "left";
  ctx.restore();
  ctx.textBaseline = "alphabetic";
}

function paintCrtVideoFrame(ctx: CanvasRenderingContext2D, project: MacProject): boolean {
  if (!DETAIL_VIDEO_RECT || !crtVideoReady(project)) return false;
  drawVideoPanel(ctx, project, DETAIL_VIDEO_RECT, DETAIL_VIDEO_ALPHA, DETAIL_VIDEO_HOT);
  return true;
}

function drawProjectDetail(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  project: MacProject,
  reveal: number,
  cursorOn: boolean,
  hovered: "back" | "link" | "video" | null,
) {
  const r = clamp01(reveal);
  const PAD = Math.round(w * CRT_LAYOUT.padFrac);
  const barH = Math.round(h * CRT_LAYOUT.titleBarFrac);

  ctx.fillStyle = CRT_BASE;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = CRT_BAR;
  ctx.fillRect(0, 0, w, barH);
  ctx.strokeStyle = CRT_HAIRLINE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, barH + 0.5);
  ctx.lineTo(w, barH + 0.5);
  ctx.stroke();

  const backW = Math.round(w * CRT_LAYOUT.backWFrac);
  const backH = Math.round(barH * CRT_LAYOUT.backHFrac);
  const backX = PAD;
  const backY = Math.round((barH - backH) / 2);
  const backHot = hovered === "back";
  if (backHot) {
    ctx.fillStyle = "rgba(255, 79, 0, 0.22)";
    fillPill(ctx, backX, backY, backW, backH);
  }
  ctx.save();
  ctx.shadowColor = backHot ? "rgba(255, 79, 0, 0.6)" : "rgba(255, 79, 0, 0.35)";
  ctx.shadowBlur = backHot ? 9 : 5;
  ctx.strokeStyle = CRT_ACCENT;
  ctx.lineWidth = backHot ? 2 : 1.5;
  strokePill(ctx, backX + 0.75, backY + 0.75, backW - 1.5, backH - 1.5);
  ctx.restore();
  ctx.fillStyle = backHot ? CRT_HOT : CRT_ACCENT;
  ctx.font = screenFont(13, 600);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const backLabel = "< BACK";
  const backTrack = 1.5;
  const backLabelW = ctx.measureText(backLabel).width + backTrack * (backLabel.length - 1);
  drawTracked(ctx, backLabel, backX + (backW - backLabelW) / 2, barH / 2 + 1, backTrack);

  const crumbX = backX + backW + 18;
  ctx.font = screenFont(13);
  ctx.fillStyle = CRT_TEXT_DIM;
  const crumbBase = "~/projects/";
  ctx.fillText(crumbBase, crumbX, barH / 2 + 1);
  const crumbBaseW = ctx.measureText(crumbBase).width;
  ctx.save();
  ctx.shadowColor = "rgba(255, 79, 0, 0.6)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = CRT_ACCENT;
  ctx.fillText(project.id, crumbX + crumbBaseW, barH / 2 + 1);
  ctx.restore();
  if (cursorOn) {
    const idW = ctx.measureText(project.id).width;
    ctx.fillStyle = CRT_HOT;
    ctx.fillRect(crumbX + crumbBaseW + idW + 5, barH / 2 - 8, 9, 16);
  }
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  const frameX = Math.round(w * 0.035);
  const frameTop = barH + Math.round(h * 0.03);
  const frameW = w - frameX * 2;
  const frameH = h - frameTop - Math.round(h * 0.04);
  drawTuiFrame(ctx, frameX, frameTop, frameW, frameH, {
    label: `${project.id}.rec`,
  });

  const headReveal = clamp01(r / 0.35);
  const bodyReveal = clamp01((r - 0.3) / 0.55);

  const cX = PAD;
  const hasVideo = !!project.video;
  const hasImage =
    hasVideo || (!!project.image && imageReady(getProjectImage(project.image)));
  const colGap = Math.round(w * 0.04);
  const imgW = hasImage ? Math.round(w * (hasVideo ? 0.37 : 0.27)) : 0;
  const imgRight = frameX + frameW - Math.round(w * 0.025);
  const imgX = imgRight - imgW;
  const textRight = hasImage ? imgX - colGap : imgRight;
  const textMaxW = textRight - cX;

  let y = frameTop + Math.round(h * 0.06);

  ctx.globalAlpha = headReveal;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = CRT_TEXT_DIM;
  const meta = project.meta.toUpperCase();
  const metaTrack = 0.8;
  let metaSize = 12;
  ctx.font = screenFont(metaSize, 500);
  while (
    ctx.measureText(meta).width + meta.length * metaTrack > textMaxW &&
    metaSize > 9
  ) {
    metaSize -= 1;
    ctx.font = screenFont(metaSize, 500);
  }
  drawTracked(ctx, meta, cX, y, metaTrack);
  y += Math.round(h * 0.05);

  let titleSize = Math.round(h * 0.053);
  ctx.font = screenFont(titleSize, 600);
  const maxTitleW = textMaxW;
  while (ctx.measureText(project.title).width > maxTitleW && titleSize > 18) {
    titleSize -= 2;
    ctx.font = screenFont(titleSize, 600);
  }
  ctx.save();
  ctx.fillStyle = "#ff8a3d";
  ctx.shadowColor = "rgba(255, 79, 0, 0.5)";
  ctx.shadowBlur = Math.round(titleSize * 0.7);
  ctx.fillText(project.title, cX, y);
  ctx.shadowColor = "rgba(255, 210, 170, 0.5)";
  ctx.shadowBlur = Math.round(titleSize * 0.32);
  ctx.fillText(project.title, cX, y);
  ctx.restore();
  const titleW = Math.min(ctx.measureText(project.title).width, maxTitleW);
  y += Math.round(titleSize * 0.5);

  ctx.save();
  ctx.shadowColor = CRT_ACCENT;
  ctx.shadowBlur = 14;
  ctx.fillStyle = CRT_ACCENT;
  ctx.fillRect(cX, y, Math.round(titleW), 4);
  ctx.restore();
  y += 4;
  ctx.globalAlpha = 1;

  if (hasVideo) {
    const vidH = Math.round(imgW * (9 / 16));
    const panelTop = frameTop + Math.round(h * 0.06);
    const panelBottom = frameTop + frameH - Math.round(h * 0.05);
    const vidTop = Math.round(panelTop + (panelBottom - panelTop - vidH) / 2);
    const rect = { x: imgX, y: vidTop, w: imgW, h: vidH };
    DETAIL_VIDEO_RECT = rect;
    DETAIL_VIDEO_FRAC = { x: rect.x / w, y: rect.y / h, w: rect.w / w, h: rect.h / h };
    DETAIL_VIDEO_ALPHA = headReveal;
    DETAIL_VIDEO_HOT = hovered === "video";
    if (DETAIL_VIDEO_HOT && headReveal > 0.5) {
      ctx.save();
      ctx.shadowColor = "rgba(255, 79, 0, 0.75)";
      ctx.shadowBlur = 18;
      ctx.strokeStyle = CRT_ACCENT;
      ctx.lineWidth = 2;
      strokeG2(ctx, rect.x - 3, rect.y - 3, rect.w + 6, rect.h + 6, CRT_RADII.panel + 3);
      ctx.restore();
    }
    drawVideoPanel(ctx, project, rect, headReveal, DETAIL_VIDEO_HOT);
  } else {
    DETAIL_VIDEO_RECT = null;
    DETAIL_VIDEO_FRAC = null;
  }
  if (hasImage && !hasVideo) {
    const imgH = Math.round(imgW * (537 / 806));
    const panelTop = frameTop + Math.round(h * 0.06);
    const panelBottom = frameTop + frameH - Math.round(h * 0.05);
    const imgTop = Math.round(panelTop + (panelBottom - panelTop - imgH) / 2);
    ctx.globalAlpha = headReveal;
    const pr = CRT_RADII.panel;
    const drew = drawProjectThumbCover(ctx, project.image!, imgX, imgTop, imgW, imgH, pr);
    if (!drew) {
      ctx.fillStyle = CRT_BAR;
      fillG2(ctx, imgX, imgTop, imgW, imgH, pr);
    }
    ctx.strokeStyle = CRT_HAIRLINE;
    ctx.lineWidth = 1;
    strokeG2(ctx, imgX + 0.5, imgTop + 0.5, imgW - 1, imgH - 1, pr - 0.5);
    ctx.fillStyle = CRT_ACCENT;
    g2CornerTicks(ctx, imgX, imgTop, imgW, imgH, pr + 10, 2, pr);
    ctx.globalAlpha = 1;
  }

  const btnH = Math.round(h * CRT_LAYOUT.btnHFrac);
  const btnY = h - PAD - btnH;
  const hasLink = !!(project.liveHref || project.repoHref);

  const tagFont = screenFont(12, 500);
  const rowH = Math.round(h * 0.042);
  const tagGapX = 10;
  const tagGapY = 8;
  ctx.font = tagFont;
  type Tok = { label: string; openW: number; labW: number; tw: number };
  const tagRows: Tok[][] = [];
  if (project.tags.length > 0) {
    let rowArr: Tok[] = [];
    let rowW = 0;
    for (const tag of project.tags) {
      const label = tag.toUpperCase();
      const openW = ctx.measureText("[ ").width;
      const labW = ctx.measureText(label).width;
      const tw = Math.round(openW + labW + ctx.measureText(" ]").width);
      if (rowArr.length && rowW + tw > textMaxW) {
        tagRows.push(rowArr);
        rowArr = [];
        rowW = 0;
        if (tagRows.length >= 2) break;
      }
      rowArr.push({ label, openW, labW, tw });
      rowW += tw + tagGapX;
    }
    if (rowArr.length && tagRows.length < 2) tagRows.push(rowArr);
  }
  const numTagRows = tagRows.length;
  const tagBlockBottom = btnY - Math.round(h * 0.035);
  const tagBlockH =
    numTagRows > 0 ? numTagRows * rowH + (numTagRows - 1) * tagGapY : 0;
  const tagBlockTop = tagBlockBottom - tagBlockH;

  ctx.globalAlpha = bodyReveal;
  ctx.fillStyle = CRT_PAPER;
  ctx.textBaseline = "top";
  const by0 = y + Math.round(h * 0.022);
  const blurbBottom = (numTagRows > 0 ? tagBlockTop : btnY) - 12;
  const availH = Math.max(0, blurbBottom - by0);

  let bodySize = Math.round(h * 0.027);
  const minBodySize = Math.max(13, Math.round(h * 0.0185));
  let lineH = Math.round(bodySize * 1.45);
  let blurbLines: string[] = [];
  for (;;) {
    ctx.font = screenFont(bodySize);
    blurbLines = wrapText(ctx, project.blurb, textMaxW);
    lineH = Math.round(bodySize * 1.45);
    if (blurbLines.length * lineH <= availH || bodySize <= minBodySize) break;
    bodySize -= 1;
  }

  const charsToShow = Math.floor(bodyReveal * project.blurb.length);
  let shown = 0;
  const blockH = Math.min(availH, blurbLines.length * lineH);
  let by = by0 + Math.max(0, Math.round((availH - blockH) / 2));
  const blockBottom = by + blockH;
  if (bodyReveal > 0.02 && blockH > 0) {
    ctx.fillStyle = CRT_HAIRLINE;
    ctx.fillRect(cX - 14, by, 2, blockH);
    ctx.fillStyle = CRT_PAPER;
  }
  for (let li = 0; li < blurbLines.length; li++) {
    const line = blurbLines[li]!;
    if (by + lineH > blockBottom + 1) break;
    const remain = charsToShow - shown;
    if (remain <= 0) break;
    ctx.fillText(line.slice(0, Math.max(0, remain)), cX, by);
    shown += line.length + 1;
    by += lineH;
  }
  ctx.globalAlpha = 1;

  if (r > 0.55 && numTagRows > 0) {
    ctx.globalAlpha = clamp01((r - 0.55) / 0.35);
    ctx.font = tagFont;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    for (let ri = 0; ri < numTagRows; ri++) {
      const rowArr = tagRows[ri]!;
      const cy = tagBlockTop + ri * (rowH + tagGapY) + rowH / 2;
      let tx = cX;
      for (const tok of rowArr) {
        ctx.fillStyle = CRT_ACCENT;
        ctx.fillText("[ ", tx, cy);
        ctx.fillStyle = CRT_TEXT_DIM;
        ctx.fillText(tok.label, tx + tok.openW, cy);
        ctx.fillStyle = CRT_ACCENT;
        ctx.fillText(" ]", tx + tok.openW + tok.labW, cy);
        tx += tok.tw + tagGapX;
      }
    }
    ctx.globalAlpha = 1;
    ctx.textBaseline = "alphabetic";
  }

  if (hasLink) {
    const raw = project.liveHref ? liveLinkLabel(project.liveHref) : "Source";
    const label = raw.toUpperCase();
    ctx.font = screenFont(14, 600);
    ctx.textBaseline = "middle";
    const arrow = "  →";
    const btnW = Math.round(ctx.measureText(label + arrow).width + btnH);
    DETAIL_CTA_WFRAC = btnW / w;
    const bx = PAD;
    const linkHot = hovered === "link";
    ctx.save();
    ctx.shadowColor = CRT_ACCENT;
    ctx.shadowBlur = linkHot ? 26 : 16;
    ctx.fillStyle = CRT_ACCENT;
    fillPill(ctx, bx, btnY, btnW, btnH);
    ctx.restore();
    ctx.fillStyle = CRT_ACCENT_INK;
    ctx.textAlign = "center";
    ctx.fillText(label + arrow, bx + btnW / 2, btnY + btnH / 2 + 1);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const ASCII_SPHERE_RAMP = ".,-~:;=!*$#@";
const _ICO_PHI = (1 + Math.sqrt(5)) / 2;
const ICO_VERTS: [number, number, number][] = (
  [
    [-1, _ICO_PHI, 0], [1, _ICO_PHI, 0], [-1, -_ICO_PHI, 0], [1, -_ICO_PHI, 0],
    [0, -1, _ICO_PHI], [0, 1, _ICO_PHI], [0, -1, -_ICO_PHI], [0, 1, -_ICO_PHI],
    [_ICO_PHI, 0, -1], [_ICO_PHI, 0, 1], [-_ICO_PHI, 0, -1], [-_ICO_PHI, 0, 1],
  ] as [number, number, number][]
).map(([x, y, z]) => {
  const inv = 1 / Math.hypot(x, y, z);
  return [x * inv, y * inv, z * inv] as [number, number, number];
});
const ICO_FACES: [number, number, number][] = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];
const sphereSig = new WeakMap<CanvasRenderingContext2D, Int32Array>();
function drawAsciiSphere(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  force = false,
): boolean {
  const fontPx = Math.max(20, Math.round(h * 0.05));
  const cellW = fontPx * 0.46;
  const cellH = fontPx * 0.92;
  const cols = Math.max(1, Math.floor(w / cellW));
  const rows = Math.max(1, Math.floor(h / cellH));
  const N = cols * rows;
  const lum = new Float32Array(N).fill(-2);
  const zb = new Float32Array(N).fill(-1e9);

  const A = t * 0.55;
  const B = t * 0.34;
  const cA = Math.cos(A);
  const sA = Math.sin(A);
  const cB = Math.cos(B);
  const sB = Math.sin(B);

  const lx = -0.35;
  const ly = 0.62;
  const lz = 0.7;
  const linv = 1 / Math.hypot(lx, ly, lz);
  const Lx = lx * linv;
  const Ly = ly * linv;
  const Lz = lz * linv;

  const Rpx = Math.min(w, h) * 0.3;
  const cxPx = w / 2;
  const cyPx = h / 2;

  const rv: [number, number, number][] = ICO_VERTS.map(([x, y, z]) => {
    const x1 = x * cB + z * sB;
    const z1 = -x * sB + z * cB;
    const y2 = y * cA - z1 * sA;
    const z2 = y * sA + z1 * cA;
    return [x1, y2, z2];
  });
  const pj: [number, number, number][] = rv.map(([x, y, z]) => [
    (cxPx + x * Rpx) / cellW,
    (cyPx - y * Rpx) / cellH,
    z,
  ]);

  for (const [ia, ib, ic] of ICO_FACES) {
    const a = rv[ia]!;
    const b = rv[ib]!;
    const c = rv[ic]!;
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    if (nz <= 0) continue;
    const L = Math.max(0.32, nx * Lx + ny * Ly + nz * Lz);

    const pa = pj[ia]!, pb = pj[ib]!, pc = pj[ic]!;
    const minX = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0])));
    const maxX = Math.min(cols - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
    const minY = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1])));
    const maxY = Math.min(rows - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
    const denom =
      (pb[1] - pc[1]) * (pa[0] - pc[0]) + (pc[0] - pb[0]) * (pa[1] - pc[1]);
    if (Math.abs(denom) < 1e-6) continue;
    for (let yy = minY; yy <= maxY; yy++) {
      for (let xx = minX; xx <= maxX; xx++) {
        const fx = xx + 0.5;
        const fy = yy + 0.5;
        const w0 =
          ((pb[1] - pc[1]) * (fx - pc[0]) + (pc[0] - pb[0]) * (fy - pc[1])) /
          denom;
        const w1 =
          ((pc[1] - pa[1]) * (fx - pc[0]) + (pa[0] - pc[0]) * (fy - pc[1])) /
          denom;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.001 || w1 < -0.001 || w2 < -0.001) continue;
        const depth = w0 * pa[2] + w1 * pb[2] + w2 * pc[2];
        const idx = yy * cols + xx;
        if (depth > zb[idx]!) {
          zb[idx] = depth;
          lum[idx] = L;
        }
      }
    }
  }

  const last = ASCII_SPHERE_RAMP.length - 1;
  const code = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const L = lum[i]!;
    if (L < -1) continue;
    const g = Math.pow(Math.min(1, L), 0.8);
    const k = Math.min(last, Math.round(g * last));
    const gg = Math.round(79 + (240 - 79) * g);
    const bb = Math.round(0 + (220 - 0) * g);
    code[i] = ((k + 1) << 16) | (gg << 8) | bb;
  }
  const prev = sphereSig.get(ctx);
  if (!force && prev && prev.length === N) {
    let same = true;
    for (let i = 0; i < N; i++) {
      if (prev[i] !== code[i]) {
        same = false;
        break;
      }
    }
    if (same) return false;
  }
  sphereSig.set(ctx, code);

  ctx.fillStyle = CRT_BASE;
  ctx.fillRect(0, 0, w, h);
  ctx.font = screenFont(Math.round(fontPx * 0.53), 600);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = code[r * cols + c]!;
      if (!v) continue;
      const ch = ASCII_SPHERE_RAMP[(v >> 16) - 1]!;
      ctx.fillStyle = `rgb(255,${(v >> 8) & 255},${v & 255})`;
      ctx.fillText(ch, (c + 0.5) * cellW, (r + 0.5) * cellH);
    }
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  return true;
}

interface CrtListLayout {
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  inX: number;
  inRight: number;
  shellY: number;
  rowsTop: number;
  rowH: number;
  rowGap: number;
}

function crtListLayout(w: number, h: number, n: number): CrtListLayout {
  const frameX = Math.round(w * 0.024);
  const frameY = Math.round(h * 0.035);
  const frameW = w - frameX * 2;
  const frameH = h - frameY * 2;
  const inX = frameX + Math.round(w * 0.03);
  const inRight = frameX + frameW - Math.round(w * 0.03);
  const shellY = frameY + Math.round(h * 0.068);
  const rowsTop = shellY + Math.round(h * 0.03);
  const rowsBottom = frameY + frameH - Math.round(h * 0.042);
  const rowGap = Math.round(h * 0.012);
  const count = Math.max(1, n);
  const rowH = (rowsBottom - rowsTop - rowGap * (count - 1)) / count;
  return { frameX, frameY, frameW, frameH, inX, inRight, shellY, rowsTop, rowH, rowGap };
}

function crtListRowAt(L: CrtListLayout, n: number, tx: number, ty: number): number | null {
  if (tx < L.frameX || tx > L.frameX + L.frameW) return null;
  const pitch = L.rowH + L.rowGap;
  const t = ty - L.rowsTop + L.rowGap / 2;
  if (t < 0 || t >= pitch * n) return null;
  const i = Math.floor(t / pitch);
  return i >= 0 && i < n ? i : null;
}

function drawScreen(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  projects: MacProject[],
  bootProgress: number,
  hoverIndex: number | null,
  cursorOn: boolean,
) {
  ctx.fillStyle = CRT_BASE;
  ctx.fillRect(0, 0, w, h);

  const showDesktop = bootProgress >= 0.95;
  if (!showDesktop) {
    const lines = [
      "DANIEL_OS v2.6",
      "MEM 640K OK",
      "MOUNT /projects.dir ... OK",
      `${projects.length} RECORDS LINKED`,
      "READY.",
    ];
    const totalChars = lines.reduce((s, l) => s + l.length, 0);
    const charsToShow = Math.floor(bootProgress * totalChars * 1.25);
    let remaining = charsToShow;
    ctx.font = screenFont(23, 500);
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    const x = Math.round(w * 0.07);
    let y = Math.round(h * 0.11);
    let caretX = x;
    let caretY = y;
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li]!;
      if (remaining <= 0) break;
      const take = Math.min(line.length, remaining);
      remaining -= take;
      const shown = line.slice(0, take);
      ctx.fillStyle = li === lines.length - 1 ? CRT_HOT : CRT_ACCENT;
      ctx.fillText(shown, x, y);
      caretX = x + ctx.measureText(shown).width;
      caretY = y;
      y += 42;
    }
    if (cursorOn) {
      ctx.fillStyle = CRT_HOT;
      ctx.fillRect(caretX + 5, caretY - 2, 13, 24);
    }
    return;
  }

  const n = projects.length;
  const L = crtListLayout(w, h, n);
  const { frameX, frameY, frameW, frameH, inX, inRight, rowH, rowGap } = L;
  drawTuiFrame(ctx, frameX, frameY, frameW, frameH, {
    label: "projects.dir",
    labelHot: true,
    rightLabel: `${n} REC`,
    labelSize: 17,
  });

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = screenFont(17);
  ctx.fillStyle = CRT_TEXT_DIM;
  const shell = "daniel@os:~$ ls projects.dir";
  ctx.fillText(shell, inX, L.shellY);
  if (cursorOn) {
    const sw = ctx.measureText(shell).width;
    ctx.fillStyle = CRT_HOT;
    ctx.fillRect(inX + sw + 7, L.shellY - 15, 10, 19);
  }

  const dateSize = Math.round(rowH * 0.195);
  ctx.font = screenFont(dateSize, 500);
  let dateColW = 0;
  for (const p of projects) {
    const d = p.meta.split(" · ")[0]!.toUpperCase();
    dateColW = Math.max(dateColW, ctx.measureText(d).width);
  }
  dateColW = Math.round(dateColW + w * 0.03);

  projects.forEach((p, i) => {
    const ry = L.rowsTop + i * (rowH + rowGap);
    const hovered = hoverIndex === i;

    if (hovered) {
      ctx.save();
      ctx.fillStyle = "rgba(255, 79, 0, 0.10)";
      ctx.beginPath();
      g2RoundRectPath(ctx, frameX + 8, ry, frameW - 16, rowH, CRT_RADII.row);
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = CRT_ACCENT;
      ctx.fillRect(frameX + 8, ry, 5, rowH);
      ctx.restore();
    }

    const indent = hovered ? 12 : 0;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = screenFont(Math.round(rowH * 0.27), 500);
    ctx.fillStyle = hovered ? CRT_ACCENT : CRT_TEXT_DIM;
    const idx = String(i + 1).padStart(2, "0");
    const idxX = inX + indent;
    ctx.fillText(idx, idxX, ry + rowH / 2);
    const idxW = ctx.measureText("00").width;

    const thumbH = Math.round(rowH * 0.8);
    const thumbW = Math.round(thumbH * 1.5);
    const thumbX = idxX + idxW + 20;
    const thumbY = ry + Math.round((rowH - thumbH) / 2);
    const tr = CRT_RADII.thumb;
    const drew = p.image
      ? drawProjectThumbCover(ctx, p.image, thumbX, thumbY, thumbW, thumbH, tr)
      : false;
    if (!drew) {
      ctx.fillStyle = CRT_BAR;
      fillG2(ctx, thumbX, thumbY, thumbW, thumbH, tr);
    }
    ctx.strokeStyle = hovered ? CRT_ACCENT : CRT_HAIRLINE;
    ctx.lineWidth = 1;
    strokeG2(ctx, thumbX + 0.5, thumbY + 0.5, thumbW - 1, thumbH - 1, tr - 0.5);

    const titleY = ry + rowH * 0.47;
    const date = p.meta.split(" · ")[0]!.toUpperCase();
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.font = screenFont(dateSize, 500);
    ctx.fillStyle = hovered ? CRT_TEXT : CRT_TEXT_DIM;
    ctx.fillText(date, inRight, titleY);

    const tx = thumbX + thumbW + 24;
    const nameMaxW = inRight - dateColW - tx;
    let nameSize = Math.round(rowH * 0.4);
    ctx.font = screenFont(nameSize, 600);
    while (ctx.measureText(p.title).width > nameMaxW && nameSize > 16) {
      nameSize -= 2;
      ctx.font = screenFont(nameSize, 600);
    }
    ctx.textAlign = "left";
    ctx.fillStyle = hovered ? CRT_HOT : CRT_TEXT;
    ctx.fillText(p.title, tx, titleY);

    const openH = Math.round(rowH * 0.32);
    const openText = "OPEN ↵";
    ctx.font = screenFont(Math.round(rowH * 0.17), 600);
    const openW = Math.round(ctx.measureText(openText).width + openH * 1.1);

    const stackRaw = p.meta.split(" · ")[1] ?? "";
    if (stackRaw) {
      const stackMaxW = inRight - tx - (hovered ? openW + Math.round(w * 0.02) : 0);
      let stackSize = Math.round(rowH * 0.19);
      ctx.font = screenFont(stackSize, 500);
      const stack = stackRaw.toUpperCase();
      while (ctx.measureText(stack).width > stackMaxW && stackSize > 10) {
        stackSize -= 1;
        ctx.font = screenFont(stackSize, 500);
      }
      ctx.fillStyle = hovered ? CRT_TEXT : CRT_TEXT_DIM;
      ctx.fillText(stack, tx, ry + rowH * 0.8);
    }

    if (hovered) {
      ctx.font = screenFont(Math.round(rowH * 0.17), 600);
      const ox = inRight - openW;
      const oy = ry + rowH - openH - Math.round(rowH * 0.1);
      ctx.fillStyle = CRT_ACCENT;
      fillPill(ctx, ox, oy, openW, openH);
      ctx.fillStyle = CRT_ACCENT_INK;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(openText, ox + openW / 2, oy + openH / 2 + 1);
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  });

  ctx.font = screenFont(15, 500);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const statusY = frameY + frameH;
  const status = "SELECT A RECORD   /   ↵ OPEN";
  const statusW = ctx.measureText(status).width + 16;
  const statusX = frameX + Math.max(CRT_RADII.frame + 14, Math.round(Math.min(frameW, frameH) * 0.035) + 8) + 12;
  ctx.fillStyle = CRT_BASE;
  ctx.fillRect(statusX, statusY - 2, statusW, 4);
  ctx.fillStyle = CRT_TEXT_DIM;
  ctx.fillText(status, statusX + 6, statusY + 1);
  ctx.textBaseline = "alphabetic";
}

function ScreenInteractionPlane({
  projects,
  onSelect,
  clickEnabled,
  onHoverChange,
}: {
  projects: MacProject[];
  onSelect: (p: MacProject) => void;
  clickEnabled: boolean;
  onHoverChange: (i: number | null) => void;
}) {
  useEffect(() => {
    if (!clickEnabled) {
      document.body.style.cursor = "";
      onHoverChange(null);
    }
    return () => {
      document.body.style.cursor = "";
    };
  }, [clickEnabled, onHoverChange]);

  const hitTile = (uv: THREE.Vector2 | undefined): number | null => {
    if (!uv) return null;
    const [tu, tv] = crtQuadToTex(uv.x, 1 - uv.y);
    const n = projects.length;
    const L = crtListLayout(CRT_TEX_W, CRT_TEX_H, n);
    return crtListRowAt(L, n, tu * CRT_TEX_W, tv * CRT_TEX_H);
  };

  const hitGeometry = useMemo(
    () => domedPlaneGeometry(MAC_SCREEN_RECT.w, MAC_SCREEN_RECT.h, 32, 24),
    [],
  );
  useEffect(() => () => hitGeometry.dispose(), [hitGeometry]);

  return (
    <mesh
      position={SCREEN_LOCAL_PIC_CENTER}
      geometry={hitGeometry}
      onPointerMove={(e) => {
        if (!clickEnabled) return;
        const i = hitTile(e.uv);
        onHoverChange(i);
        document.body.style.cursor = i != null ? "pointer" : "";
      }}
      onPointerOut={() => {
        onHoverChange(null);
        document.body.style.cursor = "";
      }}
      onClick={(e) => {
        if (!clickEnabled) return;
        const i = hitTile(e.uv);
        if (i != null) onSelect(projects[i]!);
      }}
    >
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

function Scene({
  cineRef,
  projects,
  onSelectProject,
  selected,
  onScreenRect,
  hoveredControl,
  visibleRef,
}: Props & { visibleRef: React.RefObject<boolean> }) {
  const narrow = useMedia(MQ.narrow);
  const macGroupRef = useRef<THREE.Group>(null);
  const zoomHitRef = useRef<THREE.Mesh>(null);
  const followPRef = useRef(-1);
  const coarseRef = useRef(isCoarsePointer());
  useEffect(() => {
    const mq = window.matchMedia?.("(pointer: coarse)");
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => {
      coarseRef.current = e.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const orbitSnapRef = useRef(false);
  const macTiltRef = useRef<THREE.Group>(null);
  const macSpinRef = useRef<THREE.Group>(null);
  const overlayMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const screenInfoRef = useRef<ScreenInfo | null>(null);
  const orbitAngleRef = useRef(0);
  const dissolveRef = useRef(0);
  useEffect(
    () =>
      onScrollJump((e) => {
        if (e.phase !== "end" || e.mode !== "cut") return;
        const raw = narrow ? macLandedC(cineRef.current.end) : cineRef.current.c;
        followPRef.current = raw;
        orbitAngleRef.current = orbitAngleFor(raw);
        orbitSnapRef.current = true;
      }),
    [narrow, cineRef],
  );
  const macSelfSpinRef = useRef(0);
  const yawPitchRef = useRef<[number, number]>([0, 0]);
  const detailZoomRef = useRef(0);

  const [bootProgress, setBootProgress] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [detailReveal, setDetailReveal] = useState(0);
  const [floatActive, setFloatActive] = useState(false);
  const [cursorOn, setCursorOn] = useState(true);
  const pointerRef = useRef({ x: 0, y: 0 });
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMove = (e: PointerEvent) => {
      pointerRef.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointerRef.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const imageVersion = useProjectImages(projects);

  const screenTexture = useScreenTexture(
    projects,
    bootProgress,
    hoverIndex,
    selected,
    detailReveal,
    floatActive,
    cursorOn,
    selected ? hoveredControl ?? null : null,
  );
  const invalidate = useThree((s) => s.invalidate);
  const camera = useThree((s) => s.camera);
  const sizeW = useThree((s) => s.size.width);
  const sizeH = useThree((s) => s.size.height);
  const size = { width: sizeW, height: sizeH };

  useEffect(() => {
    invalidate();
  }, [imageVersion, invalidate]);

  const videoSrc = !narrow && selected?.video ? selected.video.loop : null;
  useEffect(() => {
    if (!videoSrc || !selected) return;
    if (reducedMotion.value) return;
    const project = selected;
    const v = crtVideoFor(videoSrc);
    let alive = true;
    let handle = 0;
    const hasRvfc = "requestVideoFrameCallback" in HTMLVideoElement.prototype;
    const onFrame = () => {
      if (!alive) return;
      const cv = screenTexture.image as HTMLCanvasElement;
      const c = cv.getContext("2d");
      if (c && paintCrtVideoFrame(c, project)) {
        screenTexture.needsUpdate = true;
        invalidate();
      }
      schedule();
    };
    const schedule = () => {
      if (!alive) return;
      handle = hasRvfc ? v.requestVideoFrameCallback(onFrame) : requestAnimationFrame(onFrame);
    };
    const play = () => {
      if (document.hidden) return;
      v.play().catch(() => {});
    };
    const onVis = () => (document.hidden ? v.pause() : play());
    document.addEventListener("visibilitychange", onVis);
    play();
    schedule();
    return () => {
      alive = false;
      if (hasRvfc) v.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
      document.removeEventListener("visibilitychange", onVis);
      releaseCrtVideo();
    };
  }, [videoSrc, screenTexture, invalidate]);

  const glitchStartRef = useRef(0);
  const prevSelectedRef = useRef<MacProject | null | undefined>(undefined);
  useEffect(() => {
    const reduced = reducedMotion.value;
    if (
      !reduced &&
      prevSelectedRef.current !== undefined &&
      prevSelectedRef.current !== selected
    ) {
      glitchStartRef.current = performance.now();
      invalidate();
    }
    prevSelectedRef.current = selected;
  }, [selected, invalidate]);

  useFrame((_, dt) => {
    const cine = cineRef.current;
    if (visibleRef.current === false || !cine.live) return;
    invalidate();
    const end = cine.end;
    const raw = narrow ? macLandedC(end) : cine.c;
    if (followPRef.current < 0 || narrow || !coarseRef.current) {
      followPRef.current = raw;
    } else {
      followPRef.current = damp(followPRef.current, raw, DECAY.follow, dt);
      if (Math.abs(raw - followPRef.current) < 1e-4) followPRef.current = raw;
    }
    const p = followPRef.current;
    if (zoomHitRef.current)
      zoomHitRef.current.visible = !narrow && p < MAC_BEATS.floatClickEnd;

    orbitAngleRef.current = orbitAngleFor(p);

    const dissolveT = clamp01(
      (p - MAC_BEATS.dissolveStart) /
        (MAC_BEATS.dissolveEnd - MAC_BEATS.dissolveStart),
    );
    dissolveRef.current = ease.outCubic(dissolveT);

    const powerOff =
      narrow || selected
        ? 0
        : clamp01(
            (p - (end - MAC_BEATS.powerOffLead)) /
              (MAC_BEATS.powerOffLead - MAC_BEATS.powerOffTail),
          );
    const dotAlpha =
      narrow || selected
        ? 1
        : 1 - clamp01((p - (end - MAC_BEATS.dotFadeLead)) / MAC_BEATS.dotFadeLead);

    const descentT = clamp01(
      (p - MAC_BEATS.descentStart) /
        (MAC_BEATS.descentEnd - MAC_BEATS.descentStart),
    );
    const descent = ease.inOutCubic(descentT);
    if (macGroupRef.current) {
      macGroupRef.current.position.y =
        MAC_HOVER_Y + (MAC_REST_Y - MAC_HOVER_Y) * descent;
    }

    const tiltT = clamp01(
      (p - MAC_BEATS.descentStart) / (MAC_BEATS.descentEnd - MAC_BEATS.descentStart),
    );
    const tiltUnwind = ease.inOutCubic(tiltT);
    const tiltFactor = 1 - tiltUnwind;
    if (macTiltRef.current) {
      macTiltRef.current.rotation.x = MAC_FLOAT_TILT_X * tiltFactor;
      macTiltRef.current.rotation.y = MAC_FLOAT_TILT_Y * tiltFactor;
      macTiltRef.current.rotation.z = MAC_FLOAT_TILT_Z * tiltFactor;
    }

    const settleT = clamp01(
      (p - MAC_BEATS.spinSettleStart) /
        (MAC_BEATS.spinSettleEnd - MAC_BEATS.spinSettleStart),
    );
    const spinFactor = 1 - settleT;
    macSelfSpinRef.current += dt * MAC_SPIN_RATE;
    if (macSpinRef.current) {
      const g = macSpinRef.current;
      const idle = Math.sin(macSelfSpinRef.current) * MAC_SPIN_AMP * 0.12;
      const targetYaw =
        (pointerRef.current.x * PARALLAX_YAW + idle) * spinFactor;
      const targetPitch = pointerRef.current.y * PARALLAX_PITCH * spinFactor;
      const k = 1 - Math.exp(-PARALLAX_RATE * Math.min(dt, 0.05));
      const yp = yawPitchRef.current;
      yp[0] += (targetYaw - yp[0]) * k;
      yp[1] += (targetPitch - yp[1]) * k;
      g.rotation.y = yp[0] * spinFactor;
      g.rotation.x = yp[1] * spinFactor;
    }

    const newBoot = clamp01(
      (p - MAC_BEATS.bootStart) /
        (MAC_BEATS.bootEnd - MAC_BEATS.bootStart),
    );
    const now = performance.now();
    setBootProgress((prev) => (Math.abs(prev - newBoot) > 0.02 ? newBoot : prev));
    const fa = !narrow && !selected && p < MAC_BEATS.bootStart;
    setFloatActive((prev) => (prev === fa ? prev : fa));
    if (!fa) {
      const blink = Math.floor(now / 530) % 2 === 0;
      setCursorOn((prev) => (prev === blink ? prev : blink));
    }
    if (fa && floatActive) {
      const cv = screenTexture.image as HTMLCanvasElement;
      const sctx = cv.getContext("2d");
      if (sctx && drawAsciiSphere(sctx, cv.width, cv.height, now / 1000)) {
        screenTexture.needsUpdate = true;
      }
    }
    const dz = detailZoomRef.current;
    setDetailReveal((prev) =>
      dz === 0
        ? prev === 0
          ? prev
          : 0
        : dz === 1
          ? prev === 1
            ? prev
            : 1
          : Math.abs(prev - dz) > 0.02
            ? dz
            : prev,
    );
    const info = screenInfoRef.current;
    if (
      !narrow &&
      info &&
      p >= MAC_BEATS.bootEnd - MAC_BEATS.canOpenEps &&
      detailZoomRef.current < 0.001
    ) {
      const ov = info.overlay;
      ov.updateWorldMatrix(true, false);
      const hW = (info.faceH * info.aspect) / 2;
      const hH = info.faceH / 2;
      _corner.set(0, 0, 0).applyMatrix4(ov.matrixWorld).project(camera);
      const cx = (_corner.x * 0.5 + 0.5) * size.width;
      const cy = (-_corner.y * 0.5 + 0.5) * size.height;
      _corner.set(hW, 0, -glassSag(hW, 0)).applyMatrix4(ov.matrixWorld).project(camera);
      const fw = 2 * Math.abs((_corner.x * 0.5 + 0.5) * size.width - cx);
      _corner.set(0, hH, -glassSag(0, hH)).applyMatrix4(ov.matrixWorld).project(camera);
      const fh = 2 * Math.abs((-_corner.y * 0.5 + 0.5) * size.height - cy);
      const prev = seamBus.crtLocal;
      if (
        !prev ||
        Math.abs(prev.x - cx) > 0.5 ||
        Math.abs(prev.y - cy) > 0.5 ||
        Math.abs(prev.w - fw) > 0.5
      ) {
        seamBus.crtLocal = { x: cx, y: cy, w: fw };
        const m = overlayMatRef.current;
        if (m && fw > 1 && fh > 1) {
          (m.uniforms.uDotUv!.value as THREE.Vector2).set(
            SEAM.relayPx / (2 * fw),
            SEAM.relayPx / (2 * fh),
          );
        }
      }
    }

    if (onScreenRect && !narrow) {
      const dz = detailZoomRef.current;
      if (selected && info && dz > 0.001) {
        const ov = info.overlay;
        ov.updateWorldMatrix(true, false);
        const hW = (info.faceH * info.aspect) / 2;
        const hH = info.faceH / 2;
        const TW = CRT_TEX_W;
        const TH = CRT_TEX_H;
        const pad = Math.round(TW * CRT_LAYOUT.padFrac);
        const bar = Math.round(TH * CRT_LAYOUT.titleBarFrac);
        const backH = Math.round(bar * CRT_LAYOUT.backHFrac);
        const btnH = Math.round(TH * CRT_LAYOUT.btnHFrac);
        const rectOf = (x: number, y: number, w: number, h: number) =>
          projectTexRect(ov, camera, size, hW, hH, x, y, w, h);
        const vf = selected.video ? DETAIL_VIDEO_FRAC : null;
        const video = vf ? rectOf(vf.x, vf.y, vf.w, vf.h) : null;
        onScreenRect({
          vis: ease.inOutCubic(clamp01(dz)),
          back: rectOf(
            pad / TW,
            Math.round((bar - backH) / 2) / TH,
            Math.round(TW * CRT_LAYOUT.backWFrac) / TW,
            backH / TH,
          ),
          link: rectOf(
            pad / TW,
            (TH - pad - btnH) / TH,
            DETAIL_CTA_WFRAC > 0 ? DETAIL_CTA_WFRAC : 0.26,
            btnH / TH,
          ),
          video:
            video && vf ? { ...video, r: (CRT_RADII.panel * video.w) / (vf.w * TW) } : null,
        });
      } else {
        onScreenRect(null);
      }
    }

    const canOpen = narrow || p >= MAC_BEATS.bootEnd - MAC_BEATS.canOpenEps;
    const detailTarget = selected && canOpen ? 1 : 0;
    detailZoomRef.current +=
      (detailTarget - detailZoomRef.current) * (1 - Math.exp(-dt * DETAIL_RATE));
    if (detailZoomRef.current < 0.0005) detailZoomRef.current = 0;
    else if (detailTarget === 1 && detailZoomRef.current > 0.999)
      detailZoomRef.current = 1;
    const detail = ease.inOutCubic(clamp01(detailZoomRef.current));

    if (!narrow) {
      const dollyT = clamp01(
        (p - MAC_BEATS.dollyStart) / (MAC_BEATS.dollyEnd - MAC_BEATS.dollyStart),
      );
      const dolly = ease.inOutSine(dollyT);
      const entry = ease.outCubic(clamp01(p / MAC_BEATS.entryEnd));
      const wideZ = DOLLY_Z_ENTRY + (DOLLY_Z_WIDE - DOLLY_Z_ENTRY) * entry;
      const viewAspect = size.width / Math.max(size.height, 1);
      const viewHalfTan = Math.tan(
        THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov) / 2,
      );
      const closeZ = Math.max(
        DOLLY_Z_CLOSE,
        MAC_LANDED_SCREEN_Z +
          MAC_LANDED_FACE_W / (LANDED_FILL_W * 2 * viewHalfTan * viewAspect),
      );
      const landedZ = wideZ + (closeZ - wideZ) * dolly;
      const landedY = DOLLY_Y_WIDE + (MAC_LANDED_SCREEN_Y - DOLLY_Y_WIDE) * dolly;

      let detPosX = 0;
      let detPosY = MAC_LANDED_SCREEN_Y;
      let detPosZ = 1.55;
      let detLookX = 0;
      let detLookY = MAC_LANDED_SCREEN_Y;
      let detLookZ = 0;
      const info = detail > 0.0001 ? screenInfoRef.current : null;
      if (info) {
        const mesh = info.mesh;
        mesh.updateWorldMatrix(true, false);
        _scrCenter.copy(info.localCenter).applyMatrix4(mesh.matrixWorld);
        _normalMat.getNormalMatrix(mesh.matrixWorld);
        _scrNormal.copy(info.localNormal).applyMatrix3(_normalMat).normalize();
        if (_scrNormal.z < 0) _scrNormal.negate();
        const worldScale = mesh.getWorldScale(_camTarget).y;
        const faceWorldH = MAC_PICTURE_H * worldScale;
        const faceWorldW = info.faceH * info.aspect * worldScale;
        const dist = Math.max(
          faceWorldH / (DETAIL_FILL * 2 * viewHalfTan),
          faceWorldW / (DETAIL_FILL_W * 2 * viewHalfTan * viewAspect),
        );
        _camTarget.copy(_scrNormal).multiplyScalar(dist).add(_scrCenter);
        detPosX = _camTarget.x;
        detPosY = _camTarget.y;
        detPosZ = _camTarget.z;
        detLookX = _scrCenter.x;
        detLookY = _scrCenter.y;
        detLookZ = _scrCenter.z;
      }

      const camPX = detPosX * detail;
      const camPY = landedY + (detPosY - landedY) * detail;
      const camPZ = landedZ + (detPosZ - landedZ) * detail;
      const lookPX = detLookX * detail;
      const lookPY = landedY + (detLookY - landedY) * detail;
      const lookPZ = detLookZ * detail;
      camera.position.set(camPX, camPY, camPZ);
      camera.lookAt(lookPX, lookPY, lookPZ);
    }

    const mat = overlayMatRef.current;
    if (mat) {
      const targetOpacity = 1;
      if (
        Math.abs((mat.uniforms.uOpacity!.value as number) - targetOpacity) >
        0.001
      ) {
        mat.uniforms.uOpacity!.value = targetOpacity;
      }
      if (
        Math.abs((mat.uniforms.uPowerOff!.value as number) - powerOff) > 0.001
      ) {
        mat.uniforms.uPowerOff!.value = powerOff;
      }
      if (Math.abs((mat.uniforms.uDot!.value as number) - dotAlpha) > 0.001) {
        mat.uniforms.uDot!.value = dotAlpha;
      }
      mat.uniforms.uTime!.value = performance.now() / 1000;
      const since = (performance.now() - glitchStartRef.current) / 1000;
      const g = since < 0.4 ? Math.exp(-since * 9) : 0;
      if (Math.abs((mat.uniforms.uGlitch!.value as number) - g) > 0.002) {
        mat.uniforms.uGlitch!.value = g;
      }
    }
  });

  const showDesktop = bootProgress >= 0.95;

  return (
    <>
      <Environment resolution={256} frames={1} environmentIntensity={0.5}>
        <Lightformer
          form="rect"
          intensity={2.4}
          position={[1.5, 3, 3]}
          scale={[8, 5, 1]}
          rotation={[-0.3, 0, 0]}
          color="#ffffff"
        />
        <Lightformer
          form="rect"
          intensity={1.0}
          position={[-5, 1.5, 2]}
          scale={[3, 6, 1]}
          color="#eaf1ff"
        />
        <Lightformer
          form="rect"
          intensity={0.9}
          position={[4, 1.5, -3]}
          scale={[3, 6, 1]}
          color="#ffae86"
        />
        <Lightformer
          form="rect"
          intensity={0.5}
          position={[0, -3, 1]}
          scale={[10, 4, 1]}
          rotation={[Math.PI / 2, 0, 0]}
          color="#ffffff"
        />
      </Environment>

      <ambientLight intensity={0.18} color="#ffffff" />
      <directionalLight position={[3, 5, 3]} intensity={1.0} color="#ffffff" />
      <directionalLight position={[-3, 2, 2]} intensity={0.25} color="#eef4ff" />
      <directionalLight position={[-2, 2.5, -4]} intensity={0.32} color="#ff4f00" />

      <mesh
        ref={zoomHitRef}
        position={[0, MAC_HOVER_Y, 0]}
        visible={false}
        onClick={(e) => {
          if (narrow || cineRef.current.c >= MAC_BEATS.floatClickEnd) return;
          e.stopPropagation();
          document.body.style.cursor = "";
          window.dispatchEvent(new Event("mac-zoom-request"));
        }}
        onPointerOver={() => {
          if (narrow || cineRef.current.c >= MAC_BEATS.floatClickEnd) return;
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          document.body.style.cursor = "";
        }}
      >
        <boxGeometry args={[2.8, 2.8, 2.8]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <group
        ref={macGroupRef}
        position={[0, MAC_HOVER_Y, 0]}
        scale={[MAC_GROUP_SCALE, MAC_GROUP_SCALE, MAC_GROUP_SCALE]}
      >
        <group ref={macTiltRef}>
          <group ref={macSpinRef}>
            <MacBody
              screenTexture={screenTexture}
              overlayMatRef={overlayMatRef}
              screenInfoRef={screenInfoRef}
            />
          </group>
        </group>
        <ScreenInteractionPlane
          projects={projects}
          onSelect={onSelectProject}
          clickEnabled={showDesktop && !selected && !narrow}
          onHoverChange={setHoverIndex}
        />
      </group>

      {!narrow && (
        <group position={[0, ORBIT_RING_Y, 0]}>
          <LogoOrbit
            logos={SKILL_LOGOS}
            orbitAngleRef={orbitAngleRef}
            orbitSnapRef={orbitSnapRef}
            dissolveRef={dissolveRef}
          />
        </group>
      )}

    </>
  );
}

function CameraFramer({ narrow }: { narrow: boolean }) {
  const { camera, size, invalidate } = useThree();
  useEffect(() => {
    if (!narrow) return;
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(size.height, 1);
    const fov = THREE.MathUtils.degToRad(cam.fov);
    const halfTan = Math.tan(fov / 2);
    const SCREEN_W = 1.02;
    const TARGET_W_FILL = 0.82;
    const zForWidth = SCREEN_W / TARGET_W_FILL / (2 * halfTan * aspect);
    const z = THREE.MathUtils.clamp(zForWidth, 3.4, 7.0);
    cam.position.set(0, MAC_LANDED_SCREEN_Y, z);
    cam.lookAt(0, MAC_LANDED_SCREEN_Y, 0);
    cam.updateProjectionMatrix();
    invalidate();
  }, [camera, narrow, size.width, size.height, invalidate]);
  return null;
}

export function MacintoshScene(props: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const visibleRef = useRef<boolean>(false);
  const invalidateRef = useRef<(() => void) | null>(null);
  const narrow = useMedia(MQ.narrow);
  useEffect(() => {
    if (invalidateRef.current) invalidateRef.current();
  }, [narrow]);
  const { cineRef } = props;
  useEffect(() => {
    const cine = cineRef.current;
    cine.wake = () => {
      if (visibleRef.current) invalidateRef.current?.();
    };
    return () => {
      if (cineRef.current === cine) cine.wake = null;
    };
  }, [cineRef]);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const next = entry.isIntersecting;
          const was = visibleRef.current;
          visibleRef.current = next;
          if (next && !was && invalidateRef.current) invalidateRef.current();
        }
      },
      { rootMargin: "10% 0px 10% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={wrapRef} style={{ position: "absolute", inset: 0 }}>
      <Canvas
        data-section-canvas=""
        camera={{ position: [0, DOLLY_Y_WIDE, DOLLY_Z_WIDE], fov: 28, near: 0.1, far: 40 }}
        dpr={narrow ? 1 : [1, 1.5]}
        frameloop="demand"
        gl={{
          antialias: true,
          alpha: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.95,
          powerPreference: "high-performance",
        }}
        onCreated={({ camera, gl, invalidate }) => {
          markSectionCanvasCreated(gl.domElement);
          camera.lookAt(0, DOLLY_Y_WIDE, 0);
          gl.setClearColor(0x000000, 0);
          invalidateRef.current = invalidate;
        }}
      >
        <Suspense fallback={null}>
          <Scene {...props} visibleRef={visibleRef} />
        </Suspense>
        {!TUNE_MODE && <CameraFramer narrow={narrow} />}
        {TUNE_MODE && <TuneCameraReader />}
        {TUNE_MODE && (
          <OrbitControls
            enableDamping
            dampingFactor={0.08}
            target={[0, MAC_LANDED_SCREEN_Y, 0]}
            minDistance={2}
            maxDistance={20}
          />
        )}
      </Canvas>
      {TUNE_MODE && <MacTuneHUD />}
    </div>
  );
}

function TuneCameraReader() {
  const { camera } = useThree();
  useFrame(() => {
    const c = camera as THREE.PerspectiveCamera;
    (window as unknown as {
      __macCamTune?: { pos: [number, number, number]; fov: number };
    }).__macCamTune = {
      pos: [
        Math.round(c.position.x * 100) / 100,
        Math.round(c.position.y * 100) / 100,
        Math.round(c.position.z * 100) / 100,
      ],
      fov: Math.round(c.fov * 10) / 10,
    };
  });
  return null;
}

function MacTuneHUD() {
  const [scale, setScale] = useState(0.21);
  const [y, setY] = useState(0);
  const [camInfo, setCamInfo] = useState({ pos: [0, 1.6, 7] as number[], fov: 28 });

  useEffect(() => {
    (window as unknown as { __macTune: { scale: number; y: number } })
      .__macTune = { scale, y };
  }, [scale, y]);

  useEffect(() => {
    const id = setInterval(() => {
      const c = (window as unknown as {
        __macCamTune?: { pos: [number, number, number]; fov: number };
      }).__macCamTune;
      if (c) setCamInfo(c);
    }, 100);
    return () => clearInterval(id);
  }, []);

  return (
    <div
      style={{
        position: "fixed",
        top: 16,
        left: 16,
        zIndex: 9999,
        background: "rgba(20, 17, 14, 0.92)",
        color: "#fff",
        padding: "16px 18px",
        borderRadius: "var(--radius-md)",
        fontFamily: "var(--font-mono)",
        fontSize: 11,
        letterSpacing: "0.06em",
        lineHeight: 1.5,
        boxShadow: "0 12px 32px -8px rgba(0,0,0,0.55)",
        width: 260,
      }}
    >
      <div style={{ fontWeight: 700, marginBottom: 10, color: "#ffae6a" }}>
        MAC TUNE
      </div>
      <label style={{ display: "block", marginBottom: 8 }}>
        scale: {scale.toFixed(3)}
        <input
          type="range"
          min={0.05}
          max={1.5}
          step={0.005}
          value={scale}
          onChange={(e) => setScale(parseFloat(e.target.value))}
          style={{ width: "100%", marginTop: 4 }}
        />
      </label>
      <label style={{ display: "block", marginBottom: 12 }}>
        y offset: {y.toFixed(3)}
        <input
          type="range"
          min={-3}
          max={3}
          step={0.01}
          value={y}
          onChange={(e) => setY(parseFloat(e.target.value))}
          style={{ width: "100%", marginTop: 4 }}
        />
      </label>
      <div style={{ borderTop: "1px solid rgba(255,255,255,0.18)", paddingTop: 10, marginBottom: 10 }}>
        <div style={{ opacity: 0.65, marginBottom: 4 }}>CAMERA</div>
        <div>
          pos: [{camInfo.pos[0]}, {camInfo.pos[1]}, {camInfo.pos[2]}]
        </div>
        <div>fov: {camInfo.fov}</div>
      </div>
      <div style={{ opacity: 0.7, fontSize: 10 }}>
        Drag the canvas to rotate camera. Adjust sliders for Mac scale + Y.
        Paste values back to MacintoshScene.tsx when done.
      </div>
    </div>
  );
}
