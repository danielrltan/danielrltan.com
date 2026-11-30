import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, TransformControls } from "@react-three/drei";
import * as THREE from "three";
import { DIAL_DAMP, KeypadModel, type KeypadModelApi } from "./KeypadModel";
import { RiceBlob } from "./RiceBlob";
import {
  RipplePost,
  createPulseChannel,
  stampPulse,
  type PulseChannel,
} from "./RipplePost";
import { KnobSparks } from "./KnobSparks";
import { COPIED } from "./copiedScreen";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useIsMobile } from "../useIsMobile";
import { isLowTier } from "../capabilityTier";
import { isTuneMode } from "../tuneMode";
import { clampDt, reducedMotion } from "../motion";
import { markSectionCanvasCreated } from "../useSectionCanvasMount";
import type { KeypadDropState } from "../portfolio/Keypad";

const TUNE_MODE = isTuneMode("keypad");

const CAMERA_POS: [number, number, number] = [-0.15, 4.72, 4.73];
const BASE_TILT_X = THREE.MathUtils.degToRad(32.7);
const BASE_TILT_Y = THREE.MathUtils.degToRad(11.1);
const BASE_TILT_Z = THREE.MathUtils.degToRad(-18.2);

const PARALLAX_X = THREE.MathUtils.degToRad(15);
const PARALLAX_Y = THREE.MathUtils.degToRad(15);
const PARALLAX_LERP_RATE = 6;

const WOBBLE_DURATION = 2.2;
const WOBBLE_FREQ = 12;
const WOBBLE_DAMP = 2.8;
const WOBBLE_ROT_AMP = THREE.MathUtils.degToRad(7);
const WOBBLE_SCALE_AMP = 0.05;

const FLOAT_BOB_PERIOD = 5.0;
const FLOAT_BOB_AMP = 0.12;
const FLOAT_PITCH_PERIOD = 6.7;
const FLOAT_PITCH_AMP = THREE.MathUtils.degToRad(1.8);
const FLOAT_ROLL_PERIOD = 8.3;
const FLOAT_ROLL_AMP = THREE.MathUtils.degToRad(1.3);
const FLOAT_FADE_S = 1.0;

const PARK_BOTTOM_FRAC = -0.04;
const PARK_MIN = 0.8;
const PARK_MAX = 10;
const PARK_PROBE = 4;
const DROP_ARRIVE_S = 0.56;
const DROP_FALL_S = 0.25;
const DROP_TOTAL_S = 0.8;
const BOUNCE_AMP = 0.15;
const BOUNCE_PERIOD = 1.4;
const BOUNCE_DAMP = 1.3;
const DROP_BOUNCE_END_S = DROP_FALL_S + 3.5;
const PULL_TILT = THREE.MathUtils.degToRad(3);
const LAND_PULSE = { strength: 0.45, x: 0.5, y: 0.58 } as const;
const LAND_DIAL_KICK = Math.PI * 2 * DIAL_DAMP;

function pullLeft(t: number): number {
  const u = Math.min(1, Math.max(0, t / DROP_ARRIVE_S));
  return Math.pow(1 - u, 4);
}

function dropOffsetY(t: number, height: number): number {
  if (t >= DROP_BOUNCE_END_S) return 0;
  const tau = Math.max(0, t - DROP_FALL_S);
  const bounce =
    BOUNCE_AMP * Math.sin((tau / BOUNCE_PERIOD) * Math.PI * 2) * Math.exp(-BOUNCE_DAMP * tau);
  return height * pullLeft(t) - bounce;
}

function parkHeight(
  g: THREE.Group,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
): number {
  const pos = g.position.y;
  const rot = g.rotation.clone();
  const scl = g.scale.clone();
  g.rotation.set(BASE_TILT_X, BASE_TILT_Y, BASE_TILT_Z);
  g.scale.setScalar(1);
  g.position.y = 0;
  g.updateMatrixWorld(true);
  const rest = projectToViewport(g, camera, canvas);
  g.position.y = PARK_PROBE;
  g.updateMatrixWorld(true);
  const high = projectToViewport(g, camera, canvas);
  const fallback = (PARK_MIN + PARK_MAX) / 2;
  const r = canvas.getBoundingClientRect();
  let h = fallback;
  if (rest && high && r.height > 0) {
    const pxPerUnit = (rest.bottom - high.bottom) / PARK_PROBE;
    if (pxPerUnit > 0) {
      const target = r.top + PARK_BOTTOM_FRAC * r.height;
      h = (rest.bottom - target) / pxPerUnit;
      let h0 = 0, b0 = rest.bottom;
      for (let i = 0; i < 4; i++) {
        g.position.y = h;
        g.updateMatrixWorld(true);
        const p = projectToViewport(g, camera, canvas);
        if (!p) break;
        if (Math.abs(p.bottom - target) < 1) break;
        const slope = (p.bottom - b0) / (h - h0 || 1e-6);
        h0 = h;
        b0 = p.bottom;
        if (!(slope < 0)) break;
        h += (target - p.bottom) / slope;
      }
    }
  }
  g.position.y = pos;
  g.rotation.copy(rot);
  g.scale.copy(scl);
  g.updateMatrixWorld(true);
  return Math.min(PARK_MAX, Math.max(PARK_MIN, h));
}

interface KeypadMotionDebug {
  frame: number;
  triggerTop: number | null;
  coverWaitMs?: number | null;
  parkHeight?: number;
  rate?: number;
  approachPxS?: number | null;
  offsetY?: number;
  contact: null | {
    frame: number;
    t: number;
    scrollY: number;
    pinActive: boolean;
    pulseFrame: number;
    kickFrame: number | null;
    bbox: ViewportBox | null;
  };
  settle: null | { frame: number; scrollY: number; bbox: ViewportBox | null };
  reducedMotion: boolean;
}
interface ViewportBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
const debugMirror = (): KeypadMotionDebug => {
  const w = window as unknown as { __keypadMotion?: KeypadMotionDebug };
  return (w.__keypadMotion ??= {
    frame: 0,
    triggerTop: null,
    contact: null,
    settle: null,
    reducedMotion: false,
  });
};
const _v = new THREE.Vector3();
const BBOX_SAMPLE_VERTS = 6000;
function projectToViewport(
  obj: THREE.Object3D,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
): ViewportBox | null {
  const meshes: THREE.Mesh[] = [];
  let total = 0;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    const pos = m.isMesh ? m.geometry?.getAttribute("position") : undefined;
    if (pos && m.visible) {
      meshes.push(m);
      total += pos.count;
    }
  });
  if (!total) return null;
  const stride = Math.max(1, Math.ceil(total / BBOX_SAMPLE_VERTS));
  const r = canvas.getBoundingClientRect();
  const out = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity };
  for (const m of meshes) {
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i += stride) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).project(camera);
      const x = r.left + ((_v.x + 1) / 2) * r.width;
      const y = r.top + ((1 - _v.y) / 2) * r.height;
      if (x < out.left) out.left = x;
      if (x > out.right) out.right = x;
      if (y < out.top) out.top = y;
      if (y > out.bottom) out.bottom = y;
    }
  }
  return {
    top: Math.round(out.top),
    bottom: Math.round(out.bottom),
    left: Math.round(out.left),
    right: Math.round(out.right),
  };
}

interface CursorState {
  x: number;
  y: number;
  active: boolean;
}

interface KeypadSceneProps {
  dropRef: React.MutableRefObject<KeypadDropState>;
  glowOpacityRef?: React.MutableRefObject<number>;
}

function CopiedAnnouncer() {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let timer = 0;
    const onCopied = () => {
      const el = ref.current;
      if (!el) return;
      el.textContent = "";
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        el.textContent = "Email copied";
      }, 50);
    };
    window.addEventListener("keypad-email-copied", onCopied);
    return () => {
      window.removeEventListener("keypad-email-copied", onCopied);
      window.clearTimeout(timer);
    };
  }, []);
  return <p ref={ref} className="sr-only" aria-live="polite" />;
}

export function KeypadScene({ dropRef, glowOpacityRef }: KeypadSceneProps) {
  const isMobile = useIsMobile();
  const cursorRef = useRef<CursorState>({ x: 0.5, y: 0.5, active: false });
  const riceCursorRef = useRef<CursorState>({ x: 0.5, y: 0.5, active: false });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const visibleRef = useRef<boolean>(false);
  const canvasInvalidateRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const el = wrapperRef.current;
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
      { rootMargin: "25% 0px 25% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (isMobile) return;
    let lastX = -1;
    let lastY = -1;
    const onPaper = (el: Element | null) => !!el?.closest(".portfolio-footer");
    const rest = () => {
      if (!cursorRef.current.active && !riceCursorRef.current.active) return;
      cursorRef.current = { ...cursorRef.current, active: false };
      riceCursorRef.current = { ...riceCursorRef.current, active: false };
    };
    const onScroll = () => {
      if (lastX < 0 || !visibleRef.current) return;
      if (!cursorRef.current.active && !riceCursorRef.current.active) return;
      if (onPaper(document.elementFromPoint(lastX, lastY))) rest();
    };
    const onMove = (e: PointerEvent) => {
      lastX = e.clientX;
      lastY = e.clientY;
      if (onPaper(e.target as Element | null)) {
        rest();
        return;
      }
      cursorRef.current = {
        x: e.clientX / Math.max(1, window.innerWidth),
        y: e.clientY / Math.max(1, window.innerHeight),
        active: true,
      };
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        riceCursorRef.current = {
          x: (e.clientX - rect.left) / rect.width,
          y: (e.clientY - rect.top) / rect.height,
          active: true,
        };
      }
    };
    const onLeave = () => {
      cursorRef.current = { ...cursorRef.current, active: false };
      riceCursorRef.current = { ...riceCursorRef.current, active: false };
    };
    document.addEventListener("pointermove", onMove);
    window.addEventListener("pointerleave", onLeave);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("scroll", onScroll);
    };
  }, [isMobile]);

  const pulsesRef = useRef<PulseChannel>(createPulseChannel());
  useEffect(() => {
    const onInteract = (e: Event) => {
      if (reducedMotion.value) return;
      const ev = e as CustomEvent<{ strength?: number }>;
      stampPulse(
        pulsesRef.current,
        ev.detail?.strength ?? 1,
        cursorRef.current.x,
        cursorRef.current.y,
      );
      canvasInvalidateRef.current?.();
    };
    const onHover = () => {
      canvasInvalidateRef.current?.();
    };
    window.addEventListener("keypad-interact", onInteract);
    window.addEventListener("keypad-cursor-hover", onHover);
    return () => {
      window.removeEventListener("keypad-interact", onInteract);
      window.removeEventListener("keypad-cursor-hover", onHover);
    };
  }, []);

  const tuneStateRef = useRef<TuneState>({
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    spherical: new THREE.Spherical(),
    modelRot: new THREE.Euler(),
  });
  const [transformMode, setTransformMode] = useState<TuneTransformMode>(
    "rotate",
  );

  useEffect(() => {
    if (!TUNE_MODE) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "r") setTransformMode("rotate");
      else if (e.key === "g" || e.key === "t") setTransformMode("translate");
      else if (e.key === "s") setTransformMode("scale");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div ref={wrapperRef} className="keypad-canvas-wrapper">
      <Canvas
        data-section-canvas=""
        camera={{ position: CAMERA_POS, fov: 32, near: 0.1, far: 50 }}
        resize={{ scroll: false }}
        dpr={isMobile || isLowTier() ? 1 : [1, 1.5]}
        frameloop="demand"
        gl={{
          antialias: true,
          alpha: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
          powerPreference: "high-performance",
        }}
        onCreated={({ gl, invalidate }) => {
          markSectionCanvasCreated(gl.domElement);
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.setClearColor(0x000000, 0);
          canvasInvalidateRef.current = invalidate;
          if (visibleRef.current) invalidate();
        }}
      >
        <SceneContents
          cursorRef={cursorRef}
          riceCursorRef={riceCursorRef}
          isMobile={isMobile}
          dropRef={dropRef}
          glowOpacityRef={glowOpacityRef}
          tuneStateRef={tuneStateRef}
          transformMode={transformMode}
          visibleRef={visibleRef}
          pulsesRef={pulsesRef}
        />
      </Canvas>
      <KnobSparks />
      <CopiedAnnouncer />
      {TUNE_MODE && (
        <TuneHud tuneStateRef={tuneStateRef} transformMode={transformMode} />
      )}
    </div>
  );
}

interface TuneState {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  spherical: THREE.Spherical;
  modelRot: THREE.Euler;
}

type TuneTransformMode = "rotate" | "translate" | "scale";

function TuneHud({
  tuneStateRef,
  transformMode,
}: {
  tuneStateRef: React.MutableRefObject<TuneState>;
  transformMode: TuneTransformMode;
}) {
  const [, force] = useState(0);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      force((n) => (n + 1) % 1_000_000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const s = tuneStateRef.current;
  const fmt = (n: number) => n.toFixed(2);
  const deg = (rad: number) => ((rad * 180) / Math.PI).toFixed(1);
  return (
    <div
      style={{
        position: "absolute",
        top: 16,
        left: 16,
        zIndex: 50,
        background: "rgba(20, 20, 20, 0.86)",
        color: "#f3f3f3",
        padding: "14px 18px",
        fontFamily: "var(--font-mono)",
        fontSize: 12,
        lineHeight: 1.55,
        borderRadius: 6,
        pointerEvents: "none",
        boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
        minWidth: 320,
      }}
    >
      <div style={{ marginBottom: 6, color: "#ff4f00", letterSpacing: 1 }}>
        KEYPAD ORIENTATION TUNER
      </div>
      <div style={{ marginBottom: 8, opacity: 0.9 }}>
        mode = <b style={{ color: "#ffcc66" }}>{transformMode}</b>
      </div>
      <div style={{ color: "#a4d2ff" }}>camera</div>
      <div>
        &nbsp;pos&nbsp;&nbsp;&nbsp;= [{fmt(s.pos.x)}, {fmt(s.pos.y)},{" "}
        {fmt(s.pos.z)}]
      </div>
      <div>
        &nbsp;spher = r={fmt(s.spherical.radius)} θ={deg(s.spherical.theta)}° φ=
        {deg(s.spherical.phi)}°
      </div>
      <div style={{ marginTop: 8, color: "#a4d2ff" }}>model rotation (deg)</div>
      <div>
        &nbsp;X = {deg(s.modelRot.x)}° &nbsp;Y = {deg(s.modelRot.y)}° &nbsp;Z ={" "}
        {deg(s.modelRot.z)}°
      </div>
      <div style={{ marginTop: 10, fontSize: 11, opacity: 0.7 }}>
        keys: <b>R</b>=rotate &nbsp;<b>T</b>/<b>G</b>=translate &nbsp;
        <b>S</b>=scale
        <br />
        drag gizmo rings to rotate &middot; drag empty = orbit cam &middot;
        right-drag = pan &middot; wheel = zoom
        <br />
        tell Claude the values when happy.
      </div>
    </div>
  );
}

function SceneContents({
  cursorRef,
  riceCursorRef,
  isMobile,
  dropRef,
  glowOpacityRef,
  tuneStateRef,
  transformMode,
  visibleRef,
  pulsesRef,
}: {
  cursorRef: React.MutableRefObject<CursorState>;
  riceCursorRef: React.MutableRefObject<CursorState>;
  isMobile: boolean;
  dropRef: React.MutableRefObject<KeypadDropState>;
  glowOpacityRef?: React.MutableRefObject<number>;
  tuneStateRef: React.MutableRefObject<TuneState>;
  transformMode: TuneTransformMode;
  visibleRef: React.MutableRefObject<boolean>;
  pulsesRef: React.MutableRefObject<PulseChannel>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const [groupNode, setGroupNode] = useState<THREE.Group | null>(null);
  const tiltState = useRef({ x: BASE_TILT_X, y: BASE_TILT_Y });
  const startHRef = useRef({ h: (PARK_MIN + PARK_MAX) / 2, w: 0, hgt: 0 });
  const floatTimeRef = useRef(0);
  const kickDialRef = useRef<((v: number) => void) | null>(null);
  const firstFrameRef = useRef(true);
  const startedRef = useRef(false);
  const wobbleStartRef = useRef(-1);
  const wobbleAmpRef = useRef(1);
  const { camera, invalidate, gl, size } = useThree();

  useEffect(() => {
    const wobble = (amp: number) => () => {
      if (reducedMotion.value) return;
      wobbleStartRef.current = performance.now();
      wobbleAmpRef.current = amp;
      invalidate();
    };
    const onKnob = wobble(1);
    const onCopied = wobble(COPIED.bump);
    window.addEventListener("keypad-knob-press", onKnob);
    window.addEventListener("keypad-email-copied", onCopied);
    return () => {
      window.removeEventListener("keypad-knob-press", onKnob);
      window.removeEventListener("keypad-email-copied", onCopied);
    };
  }, [invalidate]);

  useEffect(() => {
    invalidate();
    const onArmed = () => invalidate();
    window.addEventListener("keypad-drop-armed", onArmed);
    return () => window.removeEventListener("keypad-drop-armed", onArmed);
  }, [invalidate]);

  const lightsKey = useMemo(() => new THREE.Vector3(4, 5, 3), []);
  const lightsFill = useMemo(() => new THREE.Vector3(-3.5, -1, -1), []);

  useEffect(() => {
    camera.lookAt(0, 0, 0);
  }, [camera]);

  useFrame((_, dt) => {
    const g = groupRef.current;
    if (!g) return;
    if (!TUNE_MODE && visibleRef.current === false) return;
    invalidate();

    if (TUNE_MODE) {
      const s = tuneStateRef.current;
      s.pos.copy(camera.position);
      s.target.set(0, 0, 0);
      s.spherical.setFromVector3(camera.position);
      s.modelRot.copy(g.rotation);
      return;
    }

    const dbg = debugMirror();
    dbg.frame++;
    const d = dropRef.current;
    const rm = reducedMotion.value;
    dbg.reducedMotion = rm;
    if (rm) {
      d.t = Math.max(d.t, DROP_BOUNCE_END_S);
      d.contactFired = true;
    } else if (d.armed && d.t < DROP_BOUNCE_END_S) {
      if (!firstFrameRef.current && startedRef.current) d.t += clampDt(dt) * d.rate;
      startedRef.current = true;
      if (dbg.triggerTop == null) {
        dbg.triggerTop = d.triggerTop;
        dbg.coverWaitMs = d.coverWaitMs;
        dbg.rate = d.rate;
        dbg.approachPxS = d.approachPxS;
      }
    }
    firstFrameRef.current = false;
    const dropT = d.t;
    const sh = startHRef.current;
    if (dropT === 0 && (sh.w !== size.width || sh.hgt !== size.height)) {
      sh.h = parkHeight(g, camera, gl.domElement);
      sh.w = size.width;
      sh.hgt = size.height;
      dbg.parkHeight = Math.round(sh.h * 100) / 100;
    }
    g.position.y = dropOffsetY(dropT, sh.h);

    const hoverPitch = rm || dropT >= DROP_TOTAL_S ? 0 : PULL_TILT * pullLeft(dropT);
    const hoverRoll = 0;

    if (!d.contactFired && dropT >= DROP_FALL_S) {
      d.contactFired = true;
      stampPulse(pulsesRef.current, LAND_PULSE.strength, LAND_PULSE.x, LAND_PULSE.y);
      const kick = kickDialRef.current;
      if (kick) kick(LAND_DIAL_KICK);
      const st = ScrollTrigger.getById("keypad-pin");
      dbg.contact = {
        frame: dbg.frame,
        t: Math.round(dropT * 1000) / 1000,
        scrollY: Math.round(window.scrollY),
        pinActive: !!st?.isActive,
        pulseFrame: dbg.frame,
        kickFrame: kick ? dbg.frame : null,
        bbox: null,
      };
      g.updateMatrixWorld(true);
      dbg.contact.bbox = projectToViewport(g, camera, gl.domElement);
    }

    const landed = dropT >= DROP_TOTAL_S;
    if (landed && !rm) floatTimeRef.current += clampDt(dt);
    const ft = floatTimeRef.current;
    const fadeIn = Math.min(1, ft / FLOAT_FADE_S);
    const floatGate = rm || !landed ? 0 : fadeIn * fadeIn * (3 - 2 * fadeIn);
    const floatPitch =
      Math.sin((ft / FLOAT_PITCH_PERIOD) * Math.PI * 2) *
        FLOAT_PITCH_AMP *
        floatGate +
      hoverPitch;
    const floatRoll =
      Math.sin((ft / FLOAT_ROLL_PERIOD) * Math.PI * 2) *
        FLOAT_ROLL_AMP *
        floatGate +
      hoverRoll;
    g.position.y +=
      Math.sin((ft / FLOAT_BOB_PERIOD) * Math.PI * 2) * FLOAT_BOB_AMP * floatGate;
    dbg.offsetY = g.position.y;

    let wobX = 0;
    let wobZ = 0;
    let sq = 0;
    const wStart = wobbleStartRef.current;
    if (wStart > 0) {
      const age = (performance.now() - wStart) / 1000;
      if (age < WOBBLE_DURATION) {
        const decay = Math.exp(-age * WOBBLE_DAMP) * wobbleAmpRef.current;
        wobX = Math.sin(age * WOBBLE_FREQ) * WOBBLE_ROT_AMP * decay;
        wobZ =
          Math.sin(age * WOBBLE_FREQ * 1.27 + 1.1) *
          WOBBLE_ROT_AMP *
          0.85 *
          decay;
        sq += Math.sin(age * WOBBLE_FREQ) * WOBBLE_SCALE_AMP * decay;
      } else {
        wobbleStartRef.current = -1;
      }
    }
    g.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);

    if (landed && dbg.contact && !dbg.settle) {
      g.updateMatrixWorld(true);
      dbg.settle = {
        frame: dbg.frame,
        scrollY: Math.round(window.scrollY),
        bbox: projectToViewport(g, camera, gl.domElement),
      };
    }

    if (isMobile) {
      g.rotation.x = BASE_TILT_X + floatPitch + wobX;
      g.rotation.y = BASE_TILT_Y;
      g.rotation.z = BASE_TILT_Z + floatRoll + wobZ;
      return;
    }

    const c = cursorRef.current;
    const x = c.active ? (c.x - 0.5) * 2 : 0;
    const y = c.active ? (c.y - 0.5) * 2 : 0;
    const targetX = BASE_TILT_X + y * PARALLAX_X;
    const targetY = BASE_TILT_Y + -x * PARALLAX_Y;
    const k = 1 - Math.exp(-clampDt(dt) * PARALLAX_LERP_RATE);
    tiltState.current.x += (targetX - tiltState.current.x) * k;
    tiltState.current.y += (targetY - tiltState.current.y) * k;
    g.rotation.x = tiltState.current.x + floatPitch + wobX;
    g.rotation.y = tiltState.current.y;
    g.rotation.z = BASE_TILT_Z + floatRoll + wobZ;
  });

  return (
    <>
      <RiceBlob
        cursorRef={riceCursorRef}
        glowOpacityRef={glowOpacityRef}
        isMobile={isMobile}
      />
      {!TUNE_MODE && !isMobile && !isLowTier() && (
        <RipplePost pulsesRef={pulsesRef} samples={4} />
      )}
      <ambientLight intensity={0.6} color="#f4f5f7" />
      <directionalLight
        position={[lightsKey.x, lightsKey.y, lightsKey.z]}
        intensity={1.9}
        color="#ffffff"
        castShadow
      />
      <directionalLight
        position={[lightsFill.x, lightsFill.y, lightsFill.z]}
        intensity={0.55}
        color="#f6f6f6"
      />
      <pointLight
        position={[1.5, 1.0, -1.5]}
        intensity={1.5}
        color="#ffb98c"
        distance={2.4}
        decay={2}
      />
      <group
        ref={(g) => {
          groupRef.current = g;
          setGroupNode(g);
        }}
        rotation={[BASE_TILT_X, BASE_TILT_Y, BASE_TILT_Z]}
      >
        <KeypadModel
          onReady={(api: KeypadModelApi) => {
            kickDialRef.current = api.kickDial;
          }}
        />
      </group>
      {TUNE_MODE && (
        <>
          <OrbitControls
            makeDefault
            target={[0, 0, 0]}
            enableDamping
            dampingFactor={0.08}
            rotateSpeed={0.8}
            panSpeed={0.8}
            zoomSpeed={0.8}
            minDistance={2}
            maxDistance={20}
          />
          {groupNode && (
            <TransformControls
              object={groupNode}
              mode={transformMode}
              size={1.1}
            />
          )}
        </>
      )}
    </>
  );
}
