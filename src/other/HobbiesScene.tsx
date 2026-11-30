import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { isLowTier } from "../capabilityTier";
import {
  HOBBIES,
  type Hobby,
  hobbiesMotion,
  arrivalOf,
  labelOf,
  liftOf,
  refreshHobbiesMirror,
  setHobbiesWake,
} from "./hobbies";
import { markSectionCanvasCreated } from "../useSectionCanvasMount";
import { MQ, reducedMotion } from "../motion";
import { useMedia } from "../useMedia";

type PlaceholderKind =
  | "icosahedron"
  | "box"
  | "torus"
  | "cone"
  | "octahedron"
  | "dodecahedron"
  | "cylinder"
  | "sphere"
  | "tetrahedron"
  | "ring";

type Tone = "ink" | "steel" | "orange";

const TONE_COLOR: Record<Tone, string> = {
  ink: "#2b2f36",
  steel: "#aeb4bc",
  orange: "#ff4f00",
};

interface HobbyLayoutEntry {
  pos: [number, number, number];
  scale: number;
  rot: [number, number, number];
  radius: number;
  placeholder: PlaceholderKind;
  tone: Tone;
}
const LAYOUT: Record<string, HobbyLayoutEntry> = {
  belt:     { pos: [-2.94,  0.31, -0.02], scale: 1.50, rot: [-0.85, -0.65, -3.10], radius: 0.64, placeholder: "dodecahedron", tone: "orange" },
  piano:    { pos: [-2.49,  1.42,  0.04], scale: 1.31, rot: [ 0.57, -0.03, -0.04], radius: 0.66, placeholder: "box",          tone: "ink"    },
  pc:       { pos: [-0.17,  1.18,  0.11], scale: 2.03, rot: [-0.32, -0.27, -0.14], radius: 0.74, placeholder: "icosahedron",  tone: "orange" },
  shoe:     { pos: [ 1.43,  0.42,  0.04], scale: 1.90, rot: [ 0.48, -0.79,  0.07], radius: 0.58, placeholder: "cone",         tone: "steel"  },
  keyboard: { pos: [ 0.07, -0.88,  0.00], scale: 1.80, rot: [ 0.61,  0.07, -0.29], radius: 0.62, placeholder: "torus",        tone: "ink"    },
  cursor:   { pos: [-2.43, -0.56,  0.02], scale: 1.57, rot: [-0.53,  0.10, -0.61], radius: 0.56, placeholder: "octahedron",   tone: "orange" },
  car:      { pos: [ 2.74, -0.78, -0.02], scale: 2.42, rot: [ 0.33,  0.24,  0.07], radius: 0.62, placeholder: "cylinder",     tone: "steel"  },
  yarn:     { pos: [-0.24,  0.52, -0.04], scale: 1.71, rot: [ 0.80, -0.09,  0.04], radius: 0.54, placeholder: "sphere",       tone: "steel"  },
  luggage:  { pos: [ 3.00,  0.92,  0.02], scale: 1.98, rot: [ 0.04,  0.40,  0.19], radius: 0.62, placeholder: "tetrahedron",  tone: "ink"    },
  ski:      { pos: [-1.44, -0.06,  0.04], scale: 2.76, rot: [-0.31, -0.35,  0.13], radius: 0.62, placeholder: "ring",         tone: "steel"  },
};

const SWAY_YAW = 0.12;
const SWAY_PITCH = 0.05;
const SWAY_ROLL = 0.025;
const SWAY_YAW_PERIOD = 7.5;
const SWAY_PITCH_PERIOD = 6.1;
const SWAY_ROLL_PERIOD = 8.3;

const HOVER_SCALE = 1.1;
const HOVER_FORWARD = 0.18;
const PARALLAX = THREE.MathUtils.degToRad(15);
const PARALLAX_LERP_RATE = 6;

function PlaceholderMesh({ kind, size }: { kind: PlaceholderKind; size: number }) {
  const r = size * 0.55;
  switch (kind) {
    case "icosahedron":
      return <icosahedronGeometry args={[r, 0]} />;
    case "box":
      return <boxGeometry args={[size, size * 0.8, size * 0.9]} />;
    case "torus":
      return <torusGeometry args={[r * 0.85, r * 0.32, 16, 40]} />;
    case "cone":
      return <coneGeometry args={[r, size * 1.2, 20]} />;
    case "octahedron":
      return <octahedronGeometry args={[r, 0]} />;
    case "dodecahedron":
      return <dodecahedronGeometry args={[r, 0]} />;
    case "cylinder":
      return <cylinderGeometry args={[r * 0.7, r * 0.85, size * 0.9, 24]} />;
    case "sphere":
      return <sphereGeometry args={[r, 32, 24]} />;
    case "tetrahedron":
      return <tetrahedronGeometry args={[r * 1.05, 0]} />;
    case "ring":
      return <torusGeometry args={[r * 0.95, r * 0.20, 12, 36]} />;
  }
}

function normalizeHobbyScene(scene: THREE.Group): THREE.Group {
  const cloned = scene.clone(true);
  const box = new THREE.Box3().setFromObject(cloned);
  const sphere = new THREE.Sphere();
  box.getBoundingSphere(sphere);
  const targetRadius = 0.62;
  const k = sphere.radius > 0 ? targetRadius / sphere.radius : 1;
  cloned.scale.setScalar(k);
  const center = box.getCenter(new THREE.Vector3()).multiplyScalar(k);
  cloned.position.sub(center);
  cloned.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    const boost = (m: THREE.Material) => {
      const sm = m as THREE.MeshStandardMaterial;
      if (sm.isMeshStandardMaterial) {
        sm.roughness = Math.min(sm.roughness ?? 0.5, 0.34);
        sm.envMapIntensity = Math.max(sm.envMapIntensity ?? 1, 1.1);
        sm.needsUpdate = true;
      }
    };
    if (Array.isArray(mat)) mat.forEach(boost);
    else boost(mat);
  });
  return cloned;
}

type LoadEntry = {
  scene: THREE.Group | null;
  loaded: boolean;
  listeners: Set<(scene: THREE.Group | null) => void>;
};
const PRELOADED: Record<string, LoadEntry> = {};
let preloadStarted = false;
function startPreload() {
  if (preloadStarted) return;
  preloadStarted = true;
  if (typeof window === "undefined") return;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const queue: Array<(typeof HOBBIES)[number]> = [];
  HOBBIES.forEach((h) => {
    PRELOADED[h.id] = { scene: null, loaded: false, listeners: new Set() };
    queue.push(h);
  });
  const MAX_CONCURRENT = 3;
  let active = 0;
  const pump = () => {
    while (active < MAX_CONCURRENT && queue.length > 0) {
      const h = queue.shift()!;
      const entry = PRELOADED[h.id]!;
      active += 1;
      const finish = (scene: THREE.Group | null) => {
        entry.scene = scene;
        entry.loaded = true;
        entry.listeners.forEach((cb) => cb(scene));
        active -= 1;
        pump();
      };
      loader.load(
        `/hobbies/${h.file}`,
        (gltf) => finish(gltf.scene),
        undefined,
        () => finish(null),
      );
    }
  };
  pump();
}
startPreload();

interface BodyAnim {
  restRot: [number, number, number];
  swayPhaseY: number;
  swayPhaseX: number;
  swayPhaseZ: number;
  wanderPhase: [number, number, number];
  wanderPhase2: [number, number, number];
}
const REST_TILT = 0.5;
const REST_SPIN = 0.9;
function makeAnim(id: string): BodyAnim {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const rand = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 100000) / 100000;
  };
  const tau = Math.PI * 2;
  const signed = (a: number) => (rand() - 0.5) * 2 * a;
  return {
    restRot: [signed(REST_TILT), signed(REST_SPIN), signed(REST_TILT)],
    swayPhaseY: rand() * tau,
    swayPhaseX: rand() * tau,
    swayPhaseZ: rand() * tau,
    wanderPhase: [rand() * tau, rand() * tau, rand() * tau],
    wanderPhase2: [rand() * tau, rand() * tau, rand() * tau],
  };
}

const WANDER_AMP = 0.13;
const WANDER_W1 = 0.085;
const WANDER_W2 = 0.137;
const SPRING_K = 4.2;
const LINEAR_DAMP = 2.4;
const COLLISION_PUSH = 0.5;
const COLLISION_RESTITUTION = 0.16;
const HOVER_DAMP_BONUS = 9;
const EDGE_MARGIN = 0.18;

const FRAME_SHIFT_X = 0.2;

const _eSway = new THREE.Euler(0, 0, 0, "XYZ");
const _vTmp = new THREE.Vector3();

type Body = {
  id: string;
  index: number;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  scale: number;
  anim: BodyAnim;
};

interface HobbyMeshProps {
  hobby: Hobby;
  scene: THREE.Group | null;
  index: number;
  isTouch: boolean;
  mobile: boolean;
  staticLabels: boolean;
  labelDistance: number;
  hoveredIndexRef: React.RefObject<number>;
  cursorRef: React.RefObject<{ x: number; y: number; active: boolean }>;
  visibleRef: React.RefObject<boolean>;
}

function HobbyMesh({
  hobby,
  scene,
  index,
  isTouch,
  mobile,
  staticLabels,
  labelDistance,
  hoveredIndexRef,
  cursorRef,
  visibleRef,
}: HobbyMeshProps) {
  const invalidate = useThree((st) => st.invalidate);
  const rotRef = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const hoverLerpRef = useRef(0);
  const labelWRef = useRef(-1);
  const tiltRef = useRef({ x: 0, y: 0 });

  const layout = LAYOUT[hobby.id]!;
  const tr = useMemo(() => resolveTransform(hobby.id, mobile), [hobby.id, mobile]);
  const anim = useMemo(() => makeAnim(hobby.id), [hobby.id]);
  const toneColor = useMemo(() => TONE_COLOR[layout.tone], [layout.tone]);

  const normalizedScene = useMemo(
    () => (scene ? normalizeHobbyScene(scene) : null),
    [scene],
  );

  useFrame((state, dt) => {
    const g = rotRef.current;
    if (!g) return;
    if (visibleRef && visibleRef.current === false) return;
    const t = state.clock.elapsedTime;
    const hovered = hoveredIndexRef.current === index;

    const rm = reducedMotion.value;
    const targetHover = hovered ? 1 : 0;
    hoverLerpRef.current = rm
      ? targetHover
      : hoverLerpRef.current + (targetHover - hoverLerpRef.current) * (1 - Math.exp(-dt * 9));
    const hw = hoverLerpRef.current;

    const rr = tr.rot;
    if (rm) {
      g.rotation.set(rr[0], rr[1], rr[2]);
    } else {
      const swayDamp = 1 - 0.75 * hw;
      const yaw =
        Math.sin((t / SWAY_YAW_PERIOD) * Math.PI * 2 + anim.swayPhaseY) * SWAY_YAW * swayDamp;
      const pitch =
        Math.sin((t / SWAY_PITCH_PERIOD) * Math.PI * 2 + anim.swayPhaseX) * SWAY_PITCH * swayDamp;
      const roll =
        Math.sin((t / SWAY_ROLL_PERIOD) * Math.PI * 2 + anim.swayPhaseZ) * SWAY_ROLL * swayDamp;
      const c = cursorRef.current;
      const track = hovered && !isTouch && c && c.active;
      const cx = track ? (c.x - 0.5) * 2 : 0;
      const cy = track ? (c.y - 0.5) * 2 : 0;
      const k = 1 - Math.exp(-dt * PARALLAX_LERP_RATE);
      tiltRef.current.x += (-cy * PARALLAX - tiltRef.current.x) * k;
      tiltRef.current.y += (cx * PARALLAX - tiltRef.current.y) * k;
      _eSway.set(
        rr[0] + pitch + tiltRef.current.x,
        rr[1] + yaw + tiltRef.current.y,
        rr[2] + roll,
      );
      g.rotation.copy(_eSway);
    }

    const s = tr.scale * (1 + (HOVER_SCALE - 1) * hw);
    g.scale.setScalar(s);

    if (matRef.current) {
      matRef.current.emissiveIntensity = 0.06 + 0.22 * hw;
    }

    const label = labelRef.current;
    if (label) {
      const shown = labelOf(hobbiesMotion.ranks[index] ?? 0, hobbiesMotion.labels);
      const lw = Math.max(hw, shown);
      const w = staticLabels ? 1 : lw < 0.001 ? 0 : lw;
      const last = labelWRef.current;
      if (Math.abs(w - last) > 0.001 || (w === 0) !== (last === 0)) {
        labelWRef.current = w;
        if (w === 0) {
          label.style.opacity = "0";
          label.style.visibility = "hidden";
        } else {
          label.style.visibility = "";
          label.style.opacity = w.toFixed(3);
          label.style.transform = staticLabels
            ? "translateY(0) scale(1)"
            : `translateY(${(-6 - 10 * w).toFixed(1)}px) scale(${(0.92 + 0.08 * w).toFixed(3)})`;
        }
      }
    }
  });

  const onPointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    hoveredIndexRef.current = index;
    invalidate();
  };
  const onPointerOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (isTouch) return;
    if (hoveredIndexRef.current === index) hoveredIndexRef.current = -1;
    invalidate();
  };

  return (
    <group ref={rotRef} onPointerOver={onPointerOver} onPointerOut={onPointerOut}>
      {normalizedScene ? (
        <primitive object={normalizedScene} />
      ) : (
        <mesh castShadow={false} receiveShadow={false}>
          <PlaceholderMesh kind={layout.placeholder} size={0.78} />
          {isTouch ? (
            <meshStandardMaterial
              ref={matRef}
              color={toneColor}
              emissive={toneColor}
              emissiveIntensity={0.06}
              roughness={0.3}
              metalness={0.0}
              envMapIntensity={1.1}
            />
          ) : (
            <meshPhysicalMaterial
              ref={matRef as React.RefObject<THREE.MeshPhysicalMaterial>}
              color={toneColor}
              emissive={toneColor}
              emissiveIntensity={0.06}
              roughness={0.26}
              metalness={0.0}
              clearcoat={1}
              clearcoatRoughness={0.18}
              envMapIntensity={1.1}
            />
          )}
        </mesh>
      )}
      <Html
        center
        position={[0, 0, 0]}
        distanceFactor={labelDistance}
        zIndexRange={[30, 0]}
        style={{ pointerEvents: "none" }}
      >
        <span
          ref={labelRef}
          className={`hobbies-label${staticLabels ? " hobbies-label--static" : ""}`}
          style={{ opacity: staticLabels ? 1 : 0 }}
        >
          {hobby.label}
        </span>
      </Html>
    </group>
  );
}

interface HobbyPortraitEntry {
  pos: [number, number, number];
  scale?: number;
  rot?: [number, number, number];
}
const POS_PORTRAIT: Record<string, HobbyPortraitEntry> = {
  belt:     { pos: [ 0.78, -2.52,  0.04], scale: 1.29, rot: [-0.69, -1.01, -2.06] },
  piano:    { pos: [ 0.94,  1.67, -0.02], scale: 1.24, rot: [ 0.61, -0.31,  0.07] },
  pc:       { pos: [ 0.33,  0.81,  0.05], scale: 1.67, rot: [-0.29, -0.27, -0.07] },
  shoe:     { pos: [ 0.66, -1.20,  0.03], scale: 1.48, rot: [-0.35,  0.82,  0.38] },
  keyboard: { pos: [-0.71, -0.28,  0.00], scale: 1.32, rot: [ 0.68, -0.07,  0.28] },
  cursor:   { pos: [ 1.06,  0.11, -0.02], scale: 1.16, rot: [-0.17,  0.09, -0.65] },
  car:      { pos: [-0.75, -2.61, -0.02], scale: 1.45, rot: [ 3.01,  0.45, -3.00] },
  yarn:     { pos: [-0.41,  1.71,  0.03], scale: 1.11, rot: [ 0.69,  0.27, -0.08] },
  luggage:  { pos: [-0.81, -1.47,  0.00], scale: 1.41, rot: [-0.38,  0.51,  0.25] },
  ski:      { pos: [-1.08,  0.81,  0.03], scale: 1.57, rot: [-0.21,  0.28,  0.37] },
};

interface ResolvedTransform {
  pos: [number, number, number];
  scale: number;
  rot: [number, number, number];
}
function resolveTransform(id: string, mobile: boolean): ResolvedTransform {
  const L = LAYOUT[id]!;
  if (mobile) {
    const P = POS_PORTRAIT[id];
    return {
      pos: P?.pos ?? L.pos,
      scale: P?.scale ?? L.scale,
      rot: P?.rot ?? L.rot,
    };
  }
  return { pos: L.pos, scale: L.scale, rot: L.rot };
}
const CLUSTER_HALF_W_PORTRAIT = 1.4;
const CLUSTER_HALF_H_PORTRAIT = 3.1;
const CAM_LOOK_Y_PORTRAIT = 0.5;
const VFOV_DEG = 36;
const VFOV_RAD = (VFOV_DEG * Math.PI) / 180;
const HALF_VFOV_TAN = Math.tan(VFOV_RAD / 2);
const FILL_FRACTION = 0.86;
function camDistanceForAspect(
  aspect: number,
  halfW: number,
  halfH: number,
): number {
  const a = Math.max(0.0001, aspect);
  const distForHeight = halfH / (FILL_FRACTION * HALF_VFOV_TAN);
  const distForWidth = halfW / (FILL_FRACTION * HALF_VFOV_TAN * a);
  return Math.max(distForHeight, distForWidth);
}

const _LAYOUT_XABS = Object.values(LAYOUT).map((l) => Math.abs(l.pos[0]));
const _LAYOUT_Y = Object.values(LAYOUT).map((l) => l.pos[1]);
const CLUSTER_PAD = 0.55;
const DESK_TOP_Y = Math.max(..._LAYOUT_Y) + CLUSTER_PAD;
const DESK_BOT_Y = Math.min(..._LAYOUT_Y) - CLUSTER_PAD;
const DESK_HALF_W = Math.max(..._LAYOUT_XABS) + CLUSTER_PAD;
const TOP_RESERVE_BASE = 0.3;
const BOTTOM_MARGIN_BASE = 0.04;
const WIDTH_FILL = 0.99;
const DESK_EXTRA_BOTTOM_PX = 100;
interface Framing {
  dist: number;
  lookY: number;
}
function desktopFraming(aspect: number, extraBottomFrac = 0, topReserveFrac = 0): Framing {
  const a = Math.max(0.0001, aspect);
  const halfHc = (DESK_TOP_Y - DESK_BOT_Y) / 2;
  const centerY = (DESK_TOP_Y + DESK_BOT_Y) / 2;
  const e = Math.min(0.4, Math.max(0, extraBottomFrac));
  const TOP_RESERVE = Math.max(TOP_RESERVE_BASE * (1 - e), Math.min(0.5, topReserveFrac));
  const BOTTOM_MARGIN = BOTTOM_MARGIN_BASE * (1 - e) + e;
  const visibleFracV = 1 - TOP_RESERVE - BOTTOM_MARGIN;
  const distForHeight = halfHc / (visibleFracV * HALF_VFOV_TAN);
  const distForWidth = DESK_HALF_W / (WIDTH_FILL * a * HALF_VFOV_TAN);
  const dist = Math.max(distForHeight, distForWidth);
  const visHalfH = dist * HALF_VFOV_TAN;
  const bandCenterFrac = (TOP_RESERVE + (1 - BOTTOM_MARGIN)) / 2;
  const lookY = centerY + (bandCenterFrac - 0.5) * 2 * visHalfH;
  return { dist, lookY };
}

const STATIC_LABEL_FRAC_PORTRAIT = 25 / 844;
const STATIC_LABEL_FRAC_LANDSCAPE = 0.034;
const STATIC_LABEL_MIN_PX = 13;
const STATIC_LABEL_MAX_PX = 25;
const STATIC_LABEL_CSS_PX = 15;
const HOVER_LABEL_DISTANCE = 9;

function frameFor(
  width: number,
  height: number,
  mobile: boolean,
  extraBottomPx: number,
  topReservePx: number,
): Framing {
  const aspect = height > 0 ? width / height : 1;
  if (mobile) {
    return {
      lookY: CAM_LOOK_Y_PORTRAIT,
      dist: camDistanceForAspect(aspect, CLUSTER_HALF_W_PORTRAIT, CLUSTER_HALF_H_PORTRAIT),
    };
  }
  return desktopFraming(
    aspect,
    height > 0 ? extraBottomPx / height : 0,
    height > 0 ? topReservePx / height : 0,
  );
}

function SceneInner({
  loaded,
  isTouch,
  visibleRef,
  liveRef,
  cursorRef,
  hoveredIndexRef,
}: {
  loaded: Record<string, THREE.Group | null>;
  isTouch: boolean;
  visibleRef: React.RefObject<boolean>;
  liveRef: React.RefObject<boolean>;
  cursorRef: React.RefObject<{ x: number; y: number; active: boolean }>;
  hoveredIndexRef: React.RefObject<number>;
}) {
  const { camera, invalidate, gl } = useThree();
  const size = useThree((st) => st.size);
  const posRefs = useRef<(THREE.Group | null)[]>([]);

  const mobile = useMedia(MQ.phone);
  const compact = useMedia(MQ.compact);
  const extraBottomPx = compact ? 0 : DESK_EXTRA_BOTTOM_PX;

  const [topReservePx, setTopReservePx] = useState(0);
  const sideways = compact && !mobile;
  useEffect(() => {
    if (!sideways) {
      setTopReservePx(0);
      return;
    }
    const header = gl.domElement
      .closest(".portfolio-other")
      ?.querySelector<HTMLElement>(".other-header");
    if (!header) return;
    const measure = () => setTopReservePx(header.offsetTop + header.offsetHeight + 8);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(header);
    return () => ro.disconnect();
  }, [sideways, gl]);

  const labelDistance = useMemo(() => {
    if (!compact) return HOVER_LABEL_DISTANCE;
    const { dist } = frameFor(size.width, size.height, mobile, extraBottomPx, topReservePx);
    const frac = mobile ? STATIC_LABEL_FRAC_PORTRAIT : STATIC_LABEL_FRAC_LANDSCAPE;
    const px = Math.min(STATIC_LABEL_MAX_PX, Math.max(STATIC_LABEL_MIN_PX, frac * size.height));
    return (px / STATIC_LABEL_CSS_PX) * 2 * HALF_VFOV_TAN * dist;
  }, [compact, mobile, size.width, size.height, extraBottomPx, topReservePx]);

  useEffect(() => reducedMotion.subscribe(() => invalidate()), [invalidate]);
  useEffect(() => {
    invalidate();
  }, [invalidate, mobile, compact, topReservePx, labelDistance]);

  const bodies = useMemo<Body[]>(
    () =>
      HOBBIES.map((h, i) => {
        const L = LAYOUT[h.id]!;
        const tr = resolveTransform(h.id, mobile);
        const home = new THREE.Vector3(tr.pos[0], tr.pos[1], tr.pos[2]);
        return {
          id: h.id,
          index: i,
          home,
          pos: home.clone(),
          vel: new THREE.Vector3(),
          radius: L.radius,
          scale: tr.scale,
          anim: makeAnim(h.id),
        };
      }),
    [mobile],
  );

  const ranks = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    for (const b of bodies) {
      minX = Math.min(minX, b.home.x);
      maxX = Math.max(maxX, b.home.x);
    }
    const span = maxX - minX;
    return bodies.map((b) => (span > 0 ? (b.home.x - minX) / span : 0));
  }, [bodies]);
  useEffect(() => {
    hobbiesMotion.ranks = ranks;
    refreshHobbiesMirror();
    invalidate();
  }, [ranks, invalidate]);

  useFrame((state, dtRaw) => {
    if (visibleRef.current === false || liveRef.current === false) return;
    const rm = reducedMotion.value;
    if (!rm) invalidate();
    const dt = Math.min(dtRaw, 0.05);
    const t = state.clock.elapsedTime;

    const aspect = state.size.height > 0 ? state.size.width / state.size.height : 1;
    const { lookY, dist } = frameFor(
      state.size.width,
      state.size.height,
      mobile,
      extraBottomPx,
      topReservePx,
    );
    const frameX = mobile ? 0 : FRAME_SHIFT_X;
    camera.position.set(frameX, lookY, dist);
    camera.lookAt(frameX, lookY, 0);

    const visHalfH = dist * HALF_VFOV_TAN;
    const visHalfW = visHalfH * aspect;

    const motion = hobbiesMotion;
    const D = motion.depthK * visHalfH;
    if (Math.abs(D - motion.D) > 1e-6) {
      motion.D = D;
      refreshHobbiesMirror();
    }
    const arrival = motion.arrival;
    const doors = motion.doors;

    const hoveredIdx = hoveredIndexRef.current;

    if (rm) {
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i]!;
        b.pos.copy(b.home);
        const g = posRefs.current[i];
        if (g) {
          g.position.copy(b.pos);
          g.rotation.set(0, 0, 0);
        }
      }
      return;
    }

    const wAmp = mobile ? 0 : WANDER_AMP;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      const wp = b.anim.wanderPhase;
      const wp2 = b.anim.wanderPhase2;
      const ox =
        (Math.sin(t * WANDER_W1 + wp[0]) + 0.5 * Math.sin(t * WANDER_W2 + wp2[0])) * wAmp;
      const oy =
        (Math.sin(t * WANDER_W1 + wp[1]) + 0.5 * Math.sin(t * WANDER_W2 + wp2[1])) * wAmp;
      const oz =
        (Math.sin(t * WANDER_W1 + wp[2]) + 0.5 * Math.sin(t * WANDER_W2 + wp2[2])) * wAmp * 0.5;
      const fwd = b.index === hoveredIdx ? HOVER_FORWARD : 0;
      _vTmp.set(b.home.x + ox, b.home.y + oy, b.home.z + oz + fwd).sub(b.pos);
      const damp = LINEAR_DAMP + (b.index === hoveredIdx ? HOVER_DAMP_BONUS : 0);
      b.vel.addScaledVector(_vTmp, SPRING_K * dt);
      b.vel.addScaledVector(b.vel, -Math.min(1, damp * dt));
      b.pos.addScaledVector(b.vel, dt);
    }

    if (!isTouch) {
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i]!;
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j]!;
          _vTmp.subVectors(b.pos, a.pos);
          const distSq = _vTmp.lengthSq();
          const minDist = a.radius + b.radius;
          if (distSq > 0 && distSq < minDist * minDist) {
            const d = Math.sqrt(distSq);
            const pen = minDist - d;
            _vTmp.multiplyScalar(1 / d);
            a.pos.addScaledVector(_vTmp, -pen * COLLISION_PUSH);
            b.pos.addScaledVector(_vTmp, pen * COLLISION_PUSH);
            const rvn = b.vel.dot(_vTmp) - a.vel.dot(_vTmp);
            if (rvn < 0) {
              const imp = (1 + COLLISION_RESTITUTION) * rvn * 0.5;
              a.vel.addScaledVector(_vTmp, imp);
              b.vel.addScaledVector(_vTmp, -imp);
            }
          }
        }
      }
    }

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      const er = b.radius;
      const sideLim = Math.max(visHalfW - er - EDGE_MARGIN, Math.abs(b.home.x));
      const topLim = Math.max(lookY + visHalfH - er - EDGE_MARGIN, b.home.y);
      const botLim = Math.min(lookY - visHalfH + er + EDGE_MARGIN, b.home.y);
      if (b.pos.x > sideLim) { b.pos.x = sideLim; if (b.vel.x > 0) b.vel.x *= -0.3; }
      else if (b.pos.x < -sideLim) { b.pos.x = -sideLim; if (b.vel.x < 0) b.vel.x *= -0.3; }
      if (b.pos.y > topLim) { b.pos.y = topLim; if (b.vel.y > 0) b.vel.y *= -0.3; }
      else if (b.pos.y < botLim) { b.pos.y = botLim; if (b.vel.y < 0) b.vel.y *= -0.3; }
    }

    const cx = frameX;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      const g = posRefs.current[i];
      if (!g) continue;
      const rank = ranks[i] ?? 0;
      const lift = arrival < 1 ? D * liftOf(rank, arrival) : 0;
      const roll = arrival < 1 ? 0.25 * (1 - arrivalOf(rank, arrival)) : 0;
      let slide = 0;
      let yaw = 0;
      if (doors > 0) {
        const dx = b.home.x - cx;
        const side = Math.sign(dx);
        slide = side * visHalfW * 1.1 * doors * (1.2 - Math.abs(dx) / visHalfW);
        yaw = side * 0.35 * doors;
      }
      g.position.set(b.pos.x + slide, b.pos.y - lift, b.pos.z);
      g.rotation.set(0, yaw, roll);
    }
  });

  return (
    <>
      <ambientLight intensity={0.5} color="#eef1f4" />
      <directionalLight position={[4, 6, 4]} intensity={2.7} color="#ffffff" />
      <directionalLight position={[-5, 3, 2]} intensity={0.8} color="#d7dde3" />
      <directionalLight position={[-2, -1, -5]} intensity={1.1} color="#ff4f00" />
      <directionalLight position={[3, -4, 2]} intensity={0.35} color="#ff6a2a" />
      {HOBBIES.map((h, i) => (
        <group key={h.id} ref={(el) => { posRefs.current[i] = el; }}>
          <HobbyMesh
            hobby={h}
            index={i}
            isTouch={isTouch}
            mobile={mobile}
            staticLabels={compact}
            labelDistance={labelDistance}
            scene={loaded[h.id] ?? null}
            hoveredIndexRef={hoveredIndexRef}
            cursorRef={cursorRef}
            visibleRef={visibleRef}
          />
        </group>
      ))}
    </>
  );
}

interface HobbiesSceneProps {
  live?: boolean;
}

export const HobbiesScene = memo(function HobbiesScene({
  live = true,
}: HobbiesSceneProps) {
  const [loaded, setLoaded] = useState<Record<string, THREE.Group | null>>(() => {
    const init: Record<string, THREE.Group | null> = {};
    for (const h of HOBBIES) {
      const entry = PRELOADED[h.id];
      if (entry && entry.loaded) init[h.id] = entry.scene;
    }
    return init;
  });
  const visibleRef = useRef<boolean>(false);
  const liveRef = useRef<boolean>(live);
  const hoveredIndexRef = useRef<number>(-1);
  const parallaxCursorRef = useRef({ x: 0.5, y: 0.5, active: false });
  const containerRef = useRef<HTMLDivElement>(null);
  const isTouch = useMedia(MQ.touchPrimary);
  const narrow = useMedia(MQ.compact);
  const dprCap = useMemo<[number, number]>(() => {
    if (isLowTier() || (isTouch && narrow)) return [1, 1];
    return isTouch || narrow ? [1, 1.25] : [1, 1.5];
  }, [isTouch, narrow]);

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    HOBBIES.forEach((h) => {
      const entry = PRELOADED[h.id];
      if (!entry) return;
      if (entry.loaded) {
        setLoaded((p) => (h.id in p ? p : { ...p, [h.id]: entry.scene }));
        return;
      }
      const cb = (scene: THREE.Group | null) => {
        setLoaded((p) => ({ ...p, [h.id]: scene }));
      };
      entry.listeners.add(cb);
      unsubs.push(() => entry.listeners.delete(cb));
    });
    return () => unsubs.forEach((u) => u());
  }, []);

  useEffect(() => () => setHobbiesWake(null), []);

  const canvasInvalidateRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const was = liveRef.current;
    liveRef.current = live;
    if (live && !was && visibleRef.current) {
      canvasInvalidateRef.current?.();
    }
  }, [live]);

  useEffect(() => {
    if (isTouch) return;
    const onMove = (e: PointerEvent) => {
      parallaxCursorRef.current.x = e.clientX / Math.max(1, window.innerWidth);
      parallaxCursorRef.current.y = e.clientY / Math.max(1, window.innerHeight);
      parallaxCursorRef.current.active = true;
    };
    const onLeave = () => {
      parallaxCursorRef.current.active = false;
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave);
    return () => {
      document.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
    };
  }, [isTouch]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const next = entry.isIntersecting;
          const was = visibleRef.current;
          visibleRef.current = next;
          if (next && !was && canvasInvalidateRef.current) {
            canvasInvalidateRef.current();
          }
        }
      },
      { rootMargin: "20% 0px 20% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const handleMissed = () => {
    hoveredIndexRef.current = -1;
    document.body.style.cursor = "";
    canvasInvalidateRef.current?.();
  };

  return (
    <div ref={containerRef} className="hobbies-canvas-wrap">
      <Canvas
        data-section-canvas=""
        camera={{ position: [0, -0.06, 6], fov: VFOV_DEG, near: 0.1, far: 50 }}
        dpr={dprCap}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
        }}
        frameloop="demand"
        resize={{ scroll: false }}
        onCreated={({ gl, invalidate }) => {
          markSectionCanvasCreated(gl.domElement);
          canvasInvalidateRef.current = invalidate;
          setHobbiesWake(invalidate);
        }}
        onPointerMissed={handleMissed}
      >
        <SceneInner
          loaded={loaded}
          isTouch={isTouch}
          visibleRef={visibleRef}
          liveRef={liveRef}
          cursorRef={parallaxCursorRef}
          hoveredIndexRef={hoveredIndexRef}
        />
      </Canvas>
    </div>
  );
});
