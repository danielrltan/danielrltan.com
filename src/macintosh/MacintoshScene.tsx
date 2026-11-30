import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useGLTF, OrbitControls, Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import { SKILL_LOGOS, liveLinkLabel, type MacProject, type SkillLogo } from "./projects";
import { useMacNarrow } from "./useMacNarrow";
import macSpec from "./macSpec.json";
import { clamp01 } from "../math";
import { isTuneMode } from "../tuneMode";
import { DECAY, SEAM, damp, ease, isCoarsePointer } from "../motion";
import { seamBus } from "../seams/bus";
import { onScrollJump } from "../scroll";
import { markSectionCanvasCreated } from "../useSectionCanvasMount";
import { MAC_BEATS, macBeat, macLandedC, type MacCine } from "./macBeats";

const TUNE_MODE = isTuneMode("mac");

interface Props {
  cineRef: React.MutableRefObject<MacCine>;
  projects: MacProject[];
  onSelectProject: (p: MacProject) => void;
  selected: MacProject | null;
  onScreenRect?: (rect: ScreenRect | null) => void;
  hoveredControl?: "back" | "link" | "video" | null;
}

export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
  vis: number;
  linkWFrac?: number;
  videoFrac?: { x: number; y: number; w: number; h: number } | null;
}

const THRESHOLDS = {
  orbitStart: MAC_BEATS.orbitStart,
  orbitEnd: MAC_BEATS.orbitEnd,
  dissolveStart: MAC_BEATS.dissolveStart,
  dissolveEnd: MAC_BEATS.dissolveEnd,
  descentStart: MAC_BEATS.descentStart,
  descentEnd: MAC_BEATS.descentEnd,
  spinSettleStart: MAC_BEATS.spinSettleStart,
  spinSettleEnd: MAC_BEATS.spinSettleEnd,
  bootStart: MAC_BEATS.bootStart,
  bootEnd: MAC_BEATS.bootEnd,
};
const FLOAT_CLICK_END = MAC_BEATS.floatClickEnd;
const CAN_OPEN_EPS = MAC_BEATS.canOpenEps;

function orbitAngleFor(p: number): number {
  return (
    clamp01(
      (p - THRESHOLDS.orbitStart) / (THRESHOLDS.orbitEnd - THRESHOLDS.orbitStart),
    ) * ORBIT_SWEEP
  );
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}
function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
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
const MAC_SEAT = {
  cx: macSpec.screenCenterLocal[0]!,
  cy: macSpec.screenCenterLocal[1]!,
  cz: MAC_GLASS_Z + 0.004,
  w: inch(macSpec.glass.w),
  h: inch(macSpec.glass.h),
};
const MAC_SCREEN_RECT = {
  cx: MAC_SEAT.cx,
  cy: MAC_SEAT.cy,
  cz: MAC_GLASS_Z + 0.006,
  w: inch(macSpec.picture.w),
  h: inch(macSpec.picture.h),
};
const MAC_SCREEN_TILT_X = 0;
const SCREEN_LOCAL_W = MAC_SCREEN_RECT.w;
const SCREEN_LOCAL_PIC_H = MAC_SCREEN_RECT.h;
const SCREEN_LOCAL_PIC_CENTER: [number, number, number] = [
  MAC_SCREEN_RECT.cx,
  MAC_SCREEN_RECT.cy,
  MAC_SCREEN_RECT.cz,
];

const MAC_FLOAT_TILT_X = THREE.MathUtils.degToRad(-20);
const MAC_FLOAT_TILT_Y = THREE.MathUtils.degToRad(11.1);
const MAC_FLOAT_TILT_Z = THREE.MathUtils.degToRad(-9);
const TILT_UNWIND_START = THRESHOLDS.descentStart;
const TILT_UNWIND_END = THRESHOLDS.descentEnd;

const DOLLY_START = MAC_BEATS.dollyStart;
const DOLLY_END = MAC_BEATS.dollyEnd;
const ENTRY_END = MAC_BEATS.entryEnd;
const DOLLY_Z_ENTRY = 9.0;
const DOLLY_Z_WIDE = 8.5;
const DOLLY_Z_CLOSE = 2.6;
const MAC_BODY_CENTER_LOCAL_Y =
  macSpec.screenCenterLocal[1]! -
  inch(macSpec.screenCenterFromBottom) +
  inch(macSpec.body.h) / 2;
const DOLLY_Y_WIDE = MAC_HOVER_Y + MAC_BODY_CENTER_LOCAL_Y * MAC_GROUP_SCALE;
const MAC_LANDED_SCREEN_Y = MAC_REST_Y + MAC_SEAT.cy * MAC_GROUP_SCALE;
const DOLLY_Y_CLOSE = MAC_LANDED_SCREEN_Y;
const DOLLY_LOOK_Y_WIDE = DOLLY_Y_WIDE;
const DOLLY_LOOK_Y_CLOSE = DOLLY_Y_CLOSE;
const ORBIT_RING_Y = DOLLY_Y_WIDE - 0.13;
const ORBIT_BASE_RADIUS = 2.65;

const DETAIL_RATE = 7.7;
const DETAIL_FILL = 0.9;

interface ScreenInfo {
  mesh: THREE.Object3D;
  overlay: THREE.Mesh;
  localCenter: THREE.Vector3;
  localNormal: THREE.Vector3;
  aspect: number;
  faceH: number;
}

useGLTF.preload("/mac.glb");

const _scrCenter = new THREE.Vector3();
const _scrNormal = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _corner = new THREE.Vector3();
const _planeCorners: [number, number][] = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [0.5, 0.5],
  [-0.5, 0.5],
];

interface OrbitCard {
  mesh: THREE.Mesh | null;
  mat: THREE.MeshBasicMaterial | null;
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
        const radius = logo.radius ?? ORBIT_BASE_RADIUS;
        const yOffset = logo.yOffset ?? 0;
        const a = i * 1.61803;
        return {
          mesh: null,
          mat: null,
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
          register={(mesh, mat) => {
            cards[i]!.mesh = mesh;
            cards[i]!.mat = mat;
          }}
        />
      ))}
    </group>
  );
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
  register: (mesh: THREE.Mesh | null, mat: THREE.MeshBasicMaterial | null) => void;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const fontReady = usePixelFontReady();
  const texture = useMemo(
    () => makeLogoTexture(logo, index),
    [logo, index, fontReady],
  );

  useEffect(() => {
    register(meshRef.current, matRef.current);
    return () => register(null, null);
  }, [texture]);

  return (
    <mesh ref={meshRef} position={position}>
      <planeGeometry args={[0.66, 0.355]} />
      <meshBasicMaterial
        ref={matRef}
        map={texture}
        transparent
        toneMapped={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

const CARD_INK = "#0d0e10";
const CARD_INK_FAINT = "rgba(13, 14, 16, 0.34)";
const CARD_ACCENT = "#ff4f00";

const PIXEL_FONT = "'VT323', 'Courier New', monospace";
const BODY_FONT = "'Geist', 'Inter', system-ui, sans-serif";

let pixelFontLoaded = false;
function usePixelFontReady(): boolean {
  const [ready, setReady] = useState(pixelFontLoaded);
  useEffect(() => {
    if (pixelFontLoaded) return;
    let alive = true;
    document.fonts.load(`16px ${PIXEL_FONT}`).then(() => {
      pixelFontLoaded = true;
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

  const FRAME = 3;
  ctx.strokeStyle = "rgba(13, 14, 16, 0.13)";
  ctx.lineWidth = FRAME;
  ctx.strokeRect(FRAME / 2, FRAME / 2, w - FRAME, h - FRAME);

  const TICK = 6;
  const ARM_X = Math.round(w * 0.13);
  const ARM_Y = Math.round(h * 0.19);
  const TICK_INSET = 22;
  ctx.fillStyle = CARD_ACCENT;
  ctx.fillRect(TICK_INSET, TICK_INSET, ARM_X, TICK);
  ctx.fillRect(TICK_INSET, TICK_INSET, TICK, ARM_Y);

  const idx = String(index + 1).padStart(2, "0");
  ctx.fillStyle = CARD_INK_FAINT;
  ctx.font = `26px ${PIXEL_FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  drawTracked(ctx, idx, PAD, PAD + Math.round(h * 0.029), 3);

  const maxNameW = w - PAD * 2;
  let nameSize = 150;
  ctx.font = `${nameSize}px ${PIXEL_FONT}`;
  while (ctx.measureText(logo.label).width > maxNameW && nameSize > 48) {
    nameSize -= 2;
    ctx.font = `${nameSize}px ${PIXEL_FONT}`;
  }
  const nameBaseline = h / 2 + nameSize * 0.34;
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
  align: "left" | "right" = "left",
) {
  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((s, wd) => s + wd, 0) + spacing * (text.length - 1);
  let cx = align === "right" ? x - total : x;
  for (let i = 0; i < text.length; i++) {
    ctx.fillText(text[i]!, cx, y);
    cx += widths[i]! + spacing;
  }
  ctx.textAlign = prevAlign;
}

function ensureUppercase(text: string): string {
  return text.toUpperCase();
}

const CRT_GLASS_GLSL = `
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
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uGlitch: { value: 0 },
      uPowerOff: { value: 0 },
      uDotUv: { value: new THREE.Vector2(0.006, 0.006) },
      uDot: { value: 1 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec2 uTexel;
      uniform vec2 uPicInGlass;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uGlitch;
      uniform float uPowerOff;
      uniform vec2 uDotUv;
      uniform float uDot;
      varying vec2 vUv;
      ${CRT_GLASS_GLSL}
      const vec3 BASE = vec3(0.0030, 0.0024, 0.0018);
      vec3 phos(vec2 p) { return max(texture2D(uMap, p).rgb - BASE, 0.0); }
      vec3 phosB(vec2 p, float bias) { return max(texture2D(uMap, p, bias).rgb - BASE, 0.0); }
      void main() {

        vec2 cb = vUv - 0.5;
        float r2 = dot(cb, cb);
        vec2 uv = 0.5 + cb * (1.0 + 0.12 * r2);
        vec2 edgeD = abs(uv - 0.5);
        float outside = max(edgeD.x, edgeD.y) - 0.5;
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
        gl_FragColor = vec4(lit + crtGlass(g), uOpacity);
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
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      ${CRT_GLASS_GLSL}
      void main() {
        gl_FragColor = vec4(crtGlass(vUv), 1.0);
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
  const { scene } = useGLTF("/mac.glb") as unknown as { scene: THREE.Group };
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

    const overlayGeo = new THREE.PlaneGeometry(
      MAC_SCREEN_RECT.w,
      MAC_SCREEN_RECT.h,
    );
    const overlayMat = makeCrtScreenMaterial(screenTexture);
    const overlay = new THREE.Mesh(overlayGeo, overlayMat);
    overlay.position.set(MAC_SCREEN_RECT.cx, MAC_SCREEN_RECT.cy, MAC_SCREEN_RECT.cz);
    overlay.rotation.x = MAC_SCREEN_TILT_X;
    overlay.renderOrder = 999;
    clone.add(overlay);
    screenOverlayRef.current = overlay;
    overlayMatRef.current = overlayMat;

    const maskMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(MAC_SEAT.w, MAC_SEAT.h),
      makeCrtGlassMaterial(),
    );
    maskMesh.position.set(MAC_SEAT.cx, MAC_SEAT.cy, MAC_SEAT.cz);
    maskMesh.rotation.x = MAC_SCREEN_TILT_X;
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
      localNormal: new THREE.Vector3(
        0,
        -Math.sin(MAC_SCREEN_TILT_X),
        Math.cos(MAC_SCREEN_TILT_X),
      ),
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

function drawTuiFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { label?: string; rightLabel?: string; labelHot?: boolean } = {},
) {
  ctx.save();
  ctx.strokeStyle = CRT_HAIRLINE;
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1);
  const arm = Math.round(Math.min(w, h) * 0.035) + 8;
  const t = 2;
  ctx.fillStyle = CRT_ACCENT;
  const corners: [number, number, number, number][] = [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x, y + h, 1, -1],
    [x + w, y + h, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.fillRect(sx < 0 ? cx - arm : cx, sy < 0 ? cy - t : cy, arm, t);
    ctx.fillRect(sx < 0 ? cx - t : cx, sy < 0 ? cy - arm : cy, t, arm);
  }
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = `19px ${PIXEL_FONT}`;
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
): boolean {
  const img = getProjectImage(src);
  if (!imageReady(img)) return false;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const ir = iw / ih;
  const tr = dw / dh;
  let sx: number, sy: number, sw: number, sh: number;
  if (ir > tr) {
    sh = ih;
    sw = ih * tr;
    sx = (iw - sw) / 2;
    sy = 0;
  } else {
    sw = iw;
    sh = iw / tr;
    sx = 0;
    sy = (ih - sh) / 2;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.restore();
  return true;
}

function useScreenTexture(
  projects: MacProject[],
  bootProgress: number,
  hoverIndex: number | null,
  selected: MacProject | null,
  detailReveal: number,
  imageVersion: number,
  screenAspect: number,
  floatActive: boolean,
  cursorOn: boolean,
  hovered: "back" | "link" | "video" | null,
): THREE.CanvasTexture {

  const h = 640;
  const aspect =
    Number.isFinite(screenAspect) && screenAspect > 0.2 && screenAspect < 5
      ? screenAspect
      : 780 / 550;
  const w = Math.round(h * aspect);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  if (!canvasRef.current) {
    canvasRef.current = document.createElement("canvas");
    canvasRef.current.width = w;
    canvasRef.current.height = h;
    ctxRef.current = canvasRef.current.getContext("2d")!;
  }

  const texture = useMemo(() => {
    const canvas = canvasRef.current!;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }, [w, h]);

  const prevTexRef = useRef<THREE.CanvasTexture | null>(null);
  useEffect(() => {
    if (prevTexRef.current && prevTexRef.current !== texture) {
      prevTexRef.current.dispose();
    }
    prevTexRef.current = texture;
    return () => {
      texture.dispose();
    };
  }, [texture]);

  const ctx = ctxRef.current!;
  if (selected && detailReveal > 0.04) {
    drawProjectDetail(ctx, w, h, selected, detailReveal, cursorOn, hovered);
  } else if (floatActive) {
    drawAsciiSphere(ctx, w, h, performance.now() / 1000, true);
  } else {
    drawScreen(ctx, w, h, projects, bootProgress, hoverIndex, cursorOn);
  }
  if (!floatActive || (selected && detailReveal > 0.04)) sphereSig.delete(ctx);
  void imageVersion;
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
const CRT_PAPER_DIM = "rgba(244, 230, 208, 0.62)";

const CRT_LAYOUT = {
  titleBarFrac: 0.135,
  padFrac: 0.06,
  backWFrac: 0.16,
  backHFrac: 0.56,
} as const;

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
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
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
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = CRT_ACCENT;
  const tk = 14;
  ctx.fillRect(x, y, tk, 2);
  ctx.fillRect(x, y, 2, tk);
  ctx.fillRect(x + w - tk, y, tk, 2);
  ctx.fillRect(x + w - 2, y, 2, tk);
  ctx.fillRect(x, y + h - 2, tk, 2);
  ctx.fillRect(x, y + h - tk, 2, tk);
  ctx.fillRect(x + w - tk, y + h - 2, tk, 2);
  ctx.fillRect(x + w - 2, y + h - tk, 2, tk);
  ctx.font = `19px ${PIXEL_FONT}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const label = "▶ WATCH";
  const cw = Math.round(ctx.measureText(label).width + 24);
  const ch = 30;
  const cx = x + 12;
  const cy = y + h - ch - 12;
  ctx.fillStyle = hot ? CRT_HOT : CRT_ACCENT;
  ctx.fillRect(cx, cy, cw, ch);
  ctx.fillStyle = CRT_ACCENT_INK;
  ctx.fillText(label, cx + 12, cy + ch / 2 + 1);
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
    ctx.fillRect(backX, backY, backW, backH);
  }
  ctx.save();
  ctx.shadowColor = backHot ? "rgba(255, 79, 0, 0.6)" : "rgba(255, 79, 0, 0.35)";
  ctx.shadowBlur = backHot ? 9 : 5;
  ctx.strokeStyle = CRT_ACCENT;
  ctx.lineWidth = backHot ? 2 : 1.5;
  ctx.strokeRect(backX + 0.75, backY + 0.75, backW - 1.5, backH - 1.5);
  ctx.restore();
  ctx.fillStyle = backHot ? CRT_HOT : CRT_ACCENT;
  ctx.font = `17px ${PIXEL_FONT}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  drawTracked(ctx, "< BACK", backX + 15, barH / 2 + 1, 2);

  const crumbX = backX + backW + 18;
  ctx.font = `16px ${PIXEL_FONT}`;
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
  ctx.font = `15px ${PIXEL_FONT}`;
  drawTracked(ctx, ensureUppercase(project.meta), cX, y, 1.5);
  y += Math.round(h * 0.05);

  let titleSize = Math.round(h * 0.07);
  ctx.font = `${titleSize}px ${PIXEL_FONT}`;
  const maxTitleW = textMaxW;
  while (ctx.measureText(project.title).width > maxTitleW && titleSize > 22) {
    titleSize -= 2;
    ctx.font = `${titleSize}px ${PIXEL_FONT}`;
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
      ctx.strokeRect(rect.x - 3, rect.y - 3, rect.w + 6, rect.h + 6);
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
    const drew = drawProjectThumbCover(ctx, project.image!, imgX, imgTop, imgW, imgH);
    if (!drew) {
      ctx.fillStyle = CRT_BAR;
      ctx.fillRect(imgX, imgTop, imgW, imgH);
    }
    ctx.strokeStyle = CRT_HAIRLINE;
    ctx.lineWidth = 1;
    ctx.strokeRect(imgX + 0.5, imgTop + 0.5, imgW - 1, imgH - 1);
    ctx.fillStyle = CRT_ACCENT;
    const tk = 14;
    const ticks: [number, number, number, number][] = [
      [imgX, imgTop, 1, 1],
      [imgX + imgW, imgTop, -1, 1],
      [imgX, imgTop + imgH, 1, -1],
      [imgX + imgW, imgTop + imgH, -1, -1],
    ];
    for (const [px, py, sx, sy] of ticks) {
      ctx.fillRect(sx < 0 ? px - tk : px, sy < 0 ? py - 2 : py, tk, 2);
      ctx.fillRect(sx < 0 ? px - 2 : px, sy < 0 ? py - tk : py, 2, tk);
    }
    ctx.globalAlpha = 1;
  }

  const btnH = Math.round(h * 0.085);
  const btnY = h - PAD - btnH;
  const hasLink = !!(project.liveHref || project.repoHref);

  const tagFont = `15px ${PIXEL_FONT}`;
  const rowH = Math.round(h * 0.042);
  const tagGapX = 12;
  const tagGapY = 8;
  ctx.font = tagFont;
  type Tok = { label: string; openW: number; labW: number; tw: number };
  const tagRows: Tok[][] = [];
  if (project.tags.length > 0) {
    let rowArr: Tok[] = [];
    let rowW = 0;
    for (const tag of project.tags) {
      const label = ensureUppercase(tag);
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
  let lineH = Math.round(bodySize * 1.5);
  let blurbLines: string[] = [];
  for (;;) {
    ctx.font = `${bodySize}px ${BODY_FONT}`;
    blurbLines = wrapText(ctx, project.blurb, textMaxW);
    lineH = Math.round(bodySize * 1.5);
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
    ctx.fillStyle = li === blurbLines.length - 1 ? CRT_PAPER_DIM : CRT_PAPER;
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
    const label = ensureUppercase(raw);
    ctx.font = `19px ${PIXEL_FONT}`;
    ctx.textBaseline = "middle";
    const arrow = "  →";
    const btnW = Math.round(ctx.measureText(label + arrow).width + 40);
    DETAIL_CTA_WFRAC = btnW / w;
    const bx = PAD;
    const linkHot = hovered === "link";
    ctx.save();
    ctx.shadowColor = CRT_ACCENT;
    ctx.shadowBlur = linkHot ? 26 : 16;
    ctx.fillStyle = CRT_ACCENT;
    ctx.fillRect(bx, btnY, btnW, btnH);
    ctx.restore();
    ctx.fillStyle = CRT_ACCENT_INK;
    ctx.textAlign = "left";
    ctx.fillText(label + arrow, bx + 20, btnY + btnH / 2 + 1);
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
  ctx.font = `${fontPx}px ${PIXEL_FONT}`;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = code[r * cols + c]!;
      if (!v) continue;
      const ch = ASCII_SPHERE_RAMP[(v >> 16) - 1]!;
      ctx.fillStyle = `rgb(255,${(v >> 8) & 255},${v & 255})`;
      ctx.fillText(ch, c * cellW, r * cellH);
    }
  }
  return true;
}

const LIST_ROWS_TOP = 0.225;
const LIST_ROWS_BOTTOM = 0.9;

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
    ctx.font = `30px ${PIXEL_FONT}`;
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
      ctx.fillRect(caretX + 5, caretY + 3, 15, 26);
    }
    return;
  }

  const frameX = Math.round(w * 0.045);
  const frameY = Math.round(h * 0.05);
  const frameW = w - frameX * 2;
  const frameH = h - frameY * 2;
  drawTuiFrame(ctx, frameX, frameY, frameW, frameH, {
    label: "projects.dir",
    labelHot: true,
    rightLabel: `${projects.length} REC`,
  });

  const inX = frameX + Math.round(w * 0.03);
  const inRight = frameX + frameW - Math.round(w * 0.03);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `17px ${PIXEL_FONT}`;
  ctx.fillStyle = CRT_TEXT_DIM;
  const shell = "daniel@os:~$ ls projects.dir";
  const shellY = frameY + Math.round(h * 0.06);
  ctx.fillText(shell, inX, shellY);
  if (cursorOn) {
    const sw = ctx.measureText(shell).width;
    ctx.fillStyle = CRT_HOT;
    ctx.fillRect(inX + sw + 7, shellY - 14, 10, 17);
  }

  const rowsTop = Math.round(h * LIST_ROWS_TOP);
  const rowsBottom = Math.round(h * LIST_ROWS_BOTTOM);
  const n = projects.length;
  const rowGap = Math.round(h * 0.018);
  const rowH = (rowsBottom - rowsTop - rowGap * (n - 1)) / n;
  const dateColW = Math.round(w * 0.13);

  projects.forEach((p, i) => {
    const ry = rowsTop + i * (rowH + rowGap);
    const hovered = hoverIndex === i;

    if (hovered) {
      ctx.fillStyle = "rgba(255, 79, 0, 0.10)";
      ctx.fillRect(frameX + 2, ry, frameW - 4, rowH);
      ctx.fillStyle = CRT_ACCENT;
      ctx.fillRect(frameX + 2, ry, 4, rowH);
    }

    const indent = hovered ? 12 : 0;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `${Math.round(rowH * 0.32)}px ${PIXEL_FONT}`;
    ctx.fillStyle = hovered ? CRT_ACCENT : CRT_TEXT_DIM;
    const idx = String(i + 1).padStart(2, "0");
    const idxX = inX + indent;
    ctx.fillText(idx, idxX, ry + rowH / 2);
    const idxW = ctx.measureText(idx).width;

    const thumbH = Math.round(rowH * 0.74);
    const thumbW = Math.round(thumbH * 1.5);
    const thumbX = idxX + idxW + 18;
    const thumbY = ry + Math.round((rowH - thumbH) / 2);
    const drew = p.image
      ? drawProjectThumbCover(ctx, p.image, thumbX, thumbY, thumbW, thumbH)
      : false;
    if (!drew) {
      ctx.fillStyle = CRT_BAR;
      ctx.fillRect(thumbX, thumbY, thumbW, thumbH);
    }
    ctx.strokeStyle = hovered ? CRT_ACCENT : CRT_HAIRLINE;
    ctx.lineWidth = 1;
    ctx.strokeRect(thumbX + 0.5, thumbY + 0.5, thumbW - 1, thumbH - 1);

    const date = ensureUppercase(p.meta.split(" · ")[0]!);
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.font = `${Math.round(rowH * 0.2)}px ${PIXEL_FONT}`;
    ctx.fillStyle = hovered ? CRT_TEXT : CRT_TEXT_DIM;
    ctx.fillText(date, inRight, ry + rowH * 0.46);

    const tx = thumbX + thumbW + 22;
    const nameMaxW = inRight - dateColW - tx;
    let nameSize = Math.round(rowH * 0.42);
    ctx.font = `${nameSize}px ${PIXEL_FONT}`;
    while (ctx.measureText(p.title).width > nameMaxW && nameSize > 16) {
      nameSize -= 2;
      ctx.font = `${nameSize}px ${PIXEL_FONT}`;
    }
    ctx.textAlign = "left";
    ctx.fillStyle = hovered ? CRT_HOT : CRT_TEXT;
    ctx.fillText(p.title, tx, ry + rowH * 0.46);

    const stackRaw = p.meta.split(" · ")[1] ?? "";
    if (stackRaw) {
      const stackMaxW = inRight - tx - (hovered ? Math.round(w * 0.1) : 0);
      let stackSize = Math.round(rowH * 0.2);
      ctx.font = `${stackSize}px ${PIXEL_FONT}`;
      let stack = ensureUppercase(stackRaw);
      while (ctx.measureText(stack).width > stackMaxW && stackSize > 11) {
        stackSize -= 1;
        ctx.font = `${stackSize}px ${PIXEL_FONT}`;
      }
      ctx.fillStyle = hovered ? CRT_TEXT : CRT_TEXT_DIM;
      ctx.fillText(stack, tx, ry + rowH * 0.78);
    }

    if (hovered) {
      ctx.font = `${Math.round(rowH * 0.2)}px ${PIXEL_FONT}`;
      const openText = "OPEN ↵";
      const ow = ctx.measureText(openText).width + 22;
      const oh = Math.round(rowH * 0.3);
      const ox = inRight - ow;
      const oy = ry + rowH - oh - Math.round(rowH * 0.1);
      ctx.fillStyle = CRT_ACCENT;
      ctx.fillRect(ox, oy, ow, oh);
      ctx.fillStyle = CRT_ACCENT_INK;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(openText, ox + ow / 2, oy + oh / 2 + 1);
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  });

  ctx.font = `15px ${PIXEL_FONT}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const statusY = frameY + frameH;
  const status = "SELECT A RECORD   /   ↵ OPEN";
  const statusW = ctx.measureText(status).width + 16;
  ctx.fillStyle = CRT_BASE;
  ctx.fillRect(inX, statusY - 2, statusW, 4);
  ctx.fillStyle = CRT_TEXT_DIM;
  ctx.fillText(status, inX + 6, statusY + 1);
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
    const v = 1 - uv.y;
    if (v < LIST_ROWS_TOP || v > LIST_ROWS_BOTTOM) return null;
    const t = (v - LIST_ROWS_TOP) / (LIST_ROWS_BOTTOM - LIST_ROWS_TOP);
    const i = Math.floor(t * projects.length);
    return i >= 0 && i < projects.length ? i : null;
  };

  return (
    <mesh
      position={SCREEN_LOCAL_PIC_CENTER}
      rotation={[MAC_SCREEN_TILT_X, 0, 0]}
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
      <planeGeometry args={[SCREEN_LOCAL_W, SCREEN_LOCAL_PIC_H]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

interface MacDebug {
  c: number;
  beat: string;
  canOpen: boolean;
  frames: number;
  commits: number;
  powerOff: number;
  dot: number;
  crt: { x: number; y: number; w: number } | null;
}
function macDebug(): MacDebug {
  const w = window as unknown as { __mac?: MacDebug };
  return (w.__mac ??= { c: 0, beat: "", canOpen: false, frames: 0, commits: 0, powerOff: 0, dot: 1, crt: null });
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
  const narrow = useMacNarrow();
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
  const [screenAspect, setScreenAspect] = useState(780 / 550);
  const [floatActive, setFloatActive] = useState(false);
  const [cursorOn, setCursorOn] = useState(true);
  const lastTickRef = useRef(0);
  const macDbg = useMemo(() => macDebug(), []);
  useEffect(() => {
    macDbg.commits++;
  });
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
    imageVersion,
    screenAspect,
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
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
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
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
    macDbg.frames++;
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
      zoomHitRef.current.visible = !narrow && p < FLOAT_CLICK_END;

    orbitAngleRef.current = orbitAngleFor(p);

    const dissolveT = clamp01(
      (p - THRESHOLDS.dissolveStart) /
        (THRESHOLDS.dissolveEnd - THRESHOLDS.dissolveStart),
    );
    dissolveRef.current = easeOutCubic(dissolveT);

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
      (p - THRESHOLDS.descentStart) /
        (THRESHOLDS.descentEnd - THRESHOLDS.descentStart),
    );
    const descent = easeInOutCubic(descentT);
    if (macGroupRef.current) {
      macGroupRef.current.position.y =
        MAC_HOVER_Y + (MAC_REST_Y - MAC_HOVER_Y) * descent;
    }

    const tiltT = clamp01(
      (p - TILT_UNWIND_START) / (TILT_UNWIND_END - TILT_UNWIND_START),
    );
    const tiltUnwind = easeInOutCubic(tiltT);
    const tiltFactor = 1 - tiltUnwind;
    if (macTiltRef.current) {
      macTiltRef.current.rotation.x = MAC_FLOAT_TILT_X * tiltFactor;
      macTiltRef.current.rotation.y = MAC_FLOAT_TILT_Y * tiltFactor;
      macTiltRef.current.rotation.z = MAC_FLOAT_TILT_Z * tiltFactor;
    }

    const settleT = clamp01(
      (p - THRESHOLDS.spinSettleStart) /
        (THRESHOLDS.spinSettleEnd - THRESHOLDS.spinSettleStart),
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
      (p - THRESHOLDS.bootStart) /
        (THRESHOLDS.bootEnd - THRESHOLDS.bootStart),
    );
    const now = performance.now();
    if (now - lastTickRef.current >= 0) {
      lastTickRef.current = now;
      setBootProgress((prev) => (Math.abs(prev - newBoot) > 0.02 ? newBoot : prev));
      const fa = !narrow && !selected && p < THRESHOLDS.bootStart;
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
      if (info) {
        setScreenAspect((prev) =>
          Math.abs(prev - info.aspect) > 0.01 ? info.aspect : prev,
        );
      }

      if (
        !narrow &&
        info &&
        p >= THRESHOLDS.bootEnd - CAN_OPEN_EPS &&
        detailZoomRef.current < 0.001
      ) {
        const ov = info.overlay;
        ov.updateWorldMatrix(true, false);
        const hW = (info.faceH * info.aspect) / 2;
        const hH = info.faceH / 2;
        _corner.set(0, 0, 0).applyMatrix4(ov.matrixWorld).project(camera);
        const cx = (_corner.x * 0.5 + 0.5) * size.width;
        const cy = (-_corner.y * 0.5 + 0.5) * size.height;
        _corner.set(hW, 0, 0).applyMatrix4(ov.matrixWorld).project(camera);
        const fw = 2 * Math.abs((_corner.x * 0.5 + 0.5) * size.width - cx);
        _corner.set(0, hH, 0).applyMatrix4(ov.matrixWorld).project(camera);
        const fh = 2 * Math.abs((-_corner.y * 0.5 + 0.5) * size.height - cy);
        const prev = seamBus.crtLocal;
        if (
          !prev ||
          Math.abs(prev.x - cx) > 0.5 ||
          Math.abs(prev.y - cy) > 0.5 ||
          Math.abs(prev.w - fw) > 0.5
        ) {
          seamBus.crtLocal = { x: cx, y: cy, w: fw };
          macDbg.crt = seamBus.crtLocal;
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
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const [cx, cy] of _planeCorners) {
            _corner
              .set(cx * 2 * hW, cy * 2 * hH, 0)
              .applyMatrix4(ov.matrixWorld)
              .project(camera);
            const px = (_corner.x * 0.5 + 0.5) * size.width;
            const py = (-_corner.y * 0.5 + 0.5) * size.height;
            if (px < minX) minX = px;
            if (py < minY) minY = py;
            if (px > maxX) maxX = px;
            if (py > maxY) maxY = py;
          }
          onScreenRect({
            x: minX,
            y: minY,
            w: maxX - minX,
            h: maxY - minY,
            vis: easeInOutCubic(clamp01(dz)),
            linkWFrac: DETAIL_CTA_WFRAC,
            videoFrac: selected.video ? DETAIL_VIDEO_FRAC : null,
          });
        } else {
          onScreenRect(null);
        }
      }
    }

    const canOpen = narrow || p >= THRESHOLDS.bootEnd - CAN_OPEN_EPS;
    macDbg.c = p;
    macDbg.beat = macBeat(p, end);
    macDbg.canOpen = canOpen;
    macDbg.powerOff = powerOff;
    macDbg.dot = dotAlpha;
    const detailTarget = selected && canOpen ? 1 : 0;
    detailZoomRef.current +=
      (detailTarget - detailZoomRef.current) * (1 - Math.exp(-dt * DETAIL_RATE));
    if (detailZoomRef.current < 0.0005) detailZoomRef.current = 0;
    else if (detailTarget === 1 && detailZoomRef.current > 0.999)
      detailZoomRef.current = 1;
    const detail = easeInOutCubic(clamp01(detailZoomRef.current));

    if (!narrow) {
      const dollyT = clamp01(
        (p - DOLLY_START) / (DOLLY_END - DOLLY_START),
      );
      const dolly = ease.inOutSine(dollyT);
      const entry = ease.outCubic(clamp01(p / ENTRY_END));
      const wideZ = DOLLY_Z_ENTRY + (DOLLY_Z_WIDE - DOLLY_Z_ENTRY) * entry;
      const landedZ = wideZ + (DOLLY_Z_CLOSE - wideZ) * dolly;
      const landedY = DOLLY_Y_WIDE + (DOLLY_Y_CLOSE - DOLLY_Y_WIDE) * dolly;
      const landedLookY =
        DOLLY_LOOK_Y_WIDE + (DOLLY_LOOK_Y_CLOSE - DOLLY_LOOK_Y_WIDE) * dolly;

      const landedPosX = 0;
      const landedPosY = landedY;
      const landedPosZ = landedZ;
      const landedLookX = 0;
      const landedLookYv = landedLookY;
      const landedLookZ = 0;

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
        const faceWorldH = info.faceH * worldScale;
        const fov = THREE.MathUtils.degToRad(
          (camera as THREE.PerspectiveCamera).fov,
        );
        const halfTan = Math.tan(fov / 2);
        const dist = faceWorldH / (DETAIL_FILL * 2 * halfTan);
        _camTarget.copy(_scrNormal).multiplyScalar(dist).add(_scrCenter);
        detPosX = _camTarget.x;
        detPosY = _camTarget.y;
        detPosZ = _camTarget.z;
        detLookX = _scrCenter.x;
        detLookY = _scrCenter.y;
        detLookZ = _scrCenter.z;
      }

      const camPX = landedPosX + (detPosX - landedPosX) * detail;
      const camPY = landedPosY + (detPosY - landedPosY) * detail;
      const camPZ = landedPosZ + (detPosZ - landedPosZ) * detail;
      const lookPX = landedLookX + (detLookX - landedLookX) * detail;
      const lookPY = landedLookYv + (detLookY - landedLookYv) * detail;
      const lookPZ = landedLookZ + (detLookZ - landedLookZ) * detail;
      camera.position.set(camPX, camPY, camPZ);
      camera.lookAt(lookPX, lookPY, lookPZ);
    }

    const mat = overlayMatRef.current;
    if (mat) {
      const screenOn = 1;
      const targetOpacity = Math.max(screenOn, newBoot);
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
          if (narrow || cineRef.current.c >= FLOAT_CLICK_END) return;
          e.stopPropagation();
          document.body.style.cursor = "";
          window.dispatchEvent(new Event("mac-zoom-request"));
        }}
        onPointerOver={() => {
          if (narrow || cineRef.current.c >= FLOAT_CLICK_END) return;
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
          clickEnabled={showDesktop && !selected}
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
  const narrow = useMacNarrow();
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
          camera.lookAt(0, DOLLY_LOOK_Y_WIDE, 0);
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
        borderRadius: 10,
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
