import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { SECTION_REGISTRY } from "./sectionRegistry";
import { useIsMobile } from "./useIsMobile";
import { jumpToSection, lockScroll, unlockScroll } from "./scroll";
import { DUR, MQ, ease, matches, reducedMotion, toMs } from "./motion";
import { clamp01 } from "./math";
import { MercuryAura, type CursorState, type AuraTarget } from "./MercuryAura";
import { getMenuGeometry, warmMenuGeometries } from "./menuGeometries";
import "./crt-channel-menu.css";

const ACCENT = "#ff4f00";

const REST_YAW = 0.26;
const REST_PITCH = 0.16;

const ASCII_VERT = `
  varying vec3 vNormalW;
  void main() {
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const ASCII_FRAG = `
  precision highp float;
  varying vec3 vNormalW;
  uniform vec3 uGlow;
  uniform float uCell;
  uniform vec3 uLightDir;
  uniform float uActive;

  float bayer2(vec2 p) {
    float x2 = mod(p.x, 2.0);
    float y2 = mod(p.y, 2.0);
    return 3.0 * y2 + x2 * (2.0 - 4.0 * y2);
  }
  float bayer4(vec2 p) {
    p = floor(p);
    return (4.0 * bayer2(floor(p / 2.0)) + bayer2(p) + 0.5) / 16.0;
  }
  float tileMask(float idx, vec2 p) {
    vec2 a = abs(p - 0.5);
    float box = max(a.x, a.y);
    float d1 = abs(p.x + p.y - 1.0);
    float d2 = abs(p.x - p.y);
    float inT = step(box, 0.42);
    if (idx < 0.5) return 0.0;
    else if (idx < 1.5) return step(box, 0.13);
    else if (idx < 2.5) return step(d1, 0.11) * inT;
    else if (idx < 3.5) return max(step(d1, 0.10), step(d2, 0.10)) * inT;
    else if (idx < 4.5) return step(box, 0.40) - step(box, 0.26);
    else if (idx < 5.5) {
      float f = step(box, 0.40) - step(box, 0.26);
      float s = step(d1, 0.10) * step(box, 0.26);
      return clamp(f + s, 0.0, 1.0);
    } else if (idx < 6.5) return step(box, 0.30);
    return step(box, 0.44);
  }
  void main() {
    float lum = dot(normalize(vNormalW), normalize(uLightDir)) * 0.5 + 0.5;
    lum = clamp(lum * 0.9 + 0.12 + uActive * 0.3, 0.0, 1.0);
    vec2 cell = gl_FragCoord.xy / uCell;
    float dith = bayer4(floor(cell));
    float idx = clamp(floor(lum * 7.0 + dith), 0.0, 7.0);
    float mask = tileMask(idx, fract(cell));
    if (mask < 0.5) discard;
    gl_FragColor = vec4(uGlow, 1.0);
    #include <colorspace_fragment>
  }
`;

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}
function easeOutBack(t: number, s = 1.1): number {
  const c1 = s;
  const c3 = s + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
function hashF(n: number): number {
  const s = Math.sin(n * 53.13) * 7891.23;
  return s - Math.floor(s);
}

interface Spec {
  size: number;
  spin: [number, number, number];
}
const CLUSTER_CENTER = new THREE.Vector3(0, 0, 0);
const _c = new THREE.Vector3();
const _up = new THREE.Vector3();
const SPECS: Spec[] = SECTION_REGISTRY.map(() => ({ size: 0.95, spin: [0, 0, 0] }));
const RING_RADIUS = 2.25;
function ringTarget(i: number, n: number): THREE.Vector3 {
  const ang = Math.PI / 2 - (i / n) * Math.PI * 2;
  const z = (hashF(i * 3.7) - 0.5) * 0.7;
  return new THREE.Vector3(
    Math.cos(ang) * RING_RADIUS,
    Math.sin(ang) * RING_RADIUS,
    z,
  );
}
const SPILL_ORIGIN = new THREE.Vector3(0, 0, 0.6);

const SPILL_LEAD_MS = 160;
const SPILL_S = 0.45;
const RETRACT_S = 0.38;
const RETRACT_MS = toMs(RETRACT_S);
const SCRIM_FADE_MS = toMs(DUR.fast);
const CLOSE_FADE_AT_MS = 280;
const UNMOUNT_PAD_MS = 20;
const MENU_DPR: [number, number] = [1, 1.5];
const menuDpr = (): number | [number, number] => (matches(MQ.touchPrimary) ? 1 : MENU_DPR);

const DRIFT_KICK = -1.1;
const DRIFT_DECAY = 9;

const MENU_LABELS: Record<string, string> = {};

function SpillObject({
  index,
  label,
  active,
  armed,
  startMsRef,
  reduced,
  onSelect,
  posEntry,
  closing,
  closeMsRef,
  pointer,
  labelDistance,
  ringScaleX,
  ringScaleY,
  objScale,
}: {
  index: number;
  label: string;
  active: boolean;
  armed: boolean;
  startMsRef: React.MutableRefObject<number>;
  reduced: boolean;
  onSelect: () => void;
  posEntry: AuraTarget;
  closing: boolean;
  closeMsRef: React.MutableRefObject<number>;
  pointer: React.MutableRefObject<{ x: number; y: number }>;
  labelDistance: number;
  ringScaleX: number;
  ringScaleY: number;
  objScale: number;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const labelRef = useRef<HTMLButtonElement>(null);
  const armRef = useRef(armed);
  armRef.current = armed;
  const scaleRef = useRef(0);
  const stretchRef = useRef<THREE.Group>(null);
  const smearRef = useRef(0);
  const prevSpRef = useRef({ x: 0, y: 0, init: false });
  const tiltRef = useRef(0);

  const spec = SPECS[index]!;
  const geometry = getMenuGeometry(index);
  const hitRadius = useMemo(() => {
    geometry.computeBoundingSphere();
    return (geometry.boundingSphere?.radius ?? 1) * 1.5;
  }, [geometry]);
  const target = useMemo(() => {
    const t = ringTarget(index, SECTION_REGISTRY.length);
    t.x *= ringScaleX;
    t.y *= ringScaleY;
    return t;
  }, [index, ringScaleX, ringScaleY]);
  const start = useMemo(() => SPILL_ORIGIN.clone(), []);
  const arcAmt = useMemo(() => (hashF(index * 4.7 + 3) - 0.5) * 0.7, [index]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: ASCII_VERT,
        fragmentShader: ASCII_FRAG,
        uniforms: {
          uGlow: { value: new THREE.Color(ACCENT) },
          uCell: { value: 9.0 },
          uLightDir: { value: new THREE.Vector3(0.5, 0.8, 0.6).normalize() },
          uActive: { value: 0 },
        },
        side: THREE.DoubleSide,
        transparent: true,
      }),
    [],
  );

  useFrame((_, dt) => {
    const g = groupRef.current;
    const m = meshRef.current;
    const sgrp = stretchRef.current;
    if (!g || !m || !sgrp) return;
    const now = performance.now();
    const dtc = Math.min(dt, 0.05);
    let p: number;
    let radFrac: number;
    if (reduced) {
      p = closing ? 0 : 1;
      radFrac = clamp01(p);
    } else if (closing) {
      const openT = (closeMsRef.current - startMsRef.current) / 1000 / SPILL_S;
      const pAtClose = Number.isFinite(openT) ? easeOutQuart(clamp01(openT)) : 0;
      const ce = (now - closeMsRef.current) / 1000;
      p = pAtClose * (1 - ease.inCubic(clamp01(ce / RETRACT_S)));
      radFrac = clamp01(p);
    } else {
      const tRaw = clamp01((now - startMsRef.current) / 1000 / SPILL_S);
      p = easeOutQuart(tRaw);
      radFrac = easeOutBack(tRaw);
    }

    const sz = start.z + (target.z - start.z) * p;
    const dxT = target.x - start.x;
    const dyT = target.y - start.y;
    const slotAngle = Math.atan2(dyT, dxT);
    const R = Math.hypot(dxT, dyT);
    const cp = clamp01(p);
    const swirl = Math.PI * (0.7 + arcAmt) * (1 - cp);
    const rad = R * radFrac;
    const curSx = start.x + rad * Math.cos(slotAngle + swirl);
    const curSy = start.y + rad * Math.sin(slotAngle + swirl);

    const prev = prevSpRef.current;
    let vx = 0;
    let vy = 0;
    if (prev.init) {
      vx = (curSx - prev.x) / dtc;
      vy = (curSy - prev.y) / dtc;
    }
    prev.x = curSx;
    prev.y = curSy;
    prev.init = true;

    const idle = reduced ? 0 : clamp01((cp - 0.8) / 0.2);
    const tNow = now / 1000;
    const floatY = Math.sin(tNow * 0.85 + index * 2.1) * 0.06 * idle;
    const floatX = Math.cos(tNow * 0.7 + index * 1.3) * 0.045 * idle;
    g.position.set(curSx + floatX, curSy + floatY, sz);

    const wantTilt = armRef.current ? 1 : 0;
    tiltRef.current += (wantTilt - tiltRef.current) * (1 - Math.exp(-dtc * 9));
    const tiltX = pointer.current.y * 0.42 * tiltRef.current;
    const tiltY = -pointer.current.x * 0.42 * tiltRef.current;
    const swayX = Math.sin(tNow * 0.6 + index * 1.7) * 0.05 * idle;
    const swayY = Math.cos(tNow * 0.5 + index * 2.3) * 0.05 * idle;
    m.rotation.set(REST_PITCH + tiltX + swayX, REST_YAW + tiltY + swayY, 0);
    const hoverMul = armRef.current ? 1.54 : 1.0;
    const breath = 1 + Math.sin(tNow * 1.15 + index * 1.7) * 0.035 * idle;
    const targetScale = spec.size * objScale * clamp01(p) * hoverMul * breath;
    scaleRef.current += (targetScale - scaleRef.current) * (1 - Math.exp(-dtc * 14));
    m.scale.setScalar(scaleRef.current);

    g.getWorldPosition(posEntry.pos);
    posEntry.r = scaleRef.current;
    posEntry.mesh = m;

    const speed = Math.hypot(vx, vy);
    const smearTarget = reduced ? 0 : Math.min(0.85, speed * 0.1);
    smearRef.current += (smearTarget - smearRef.current) * (1 - Math.exp(-dtc * 18));
    const s = smearRef.current;
    const travelAngle = Math.atan2(dyT, dxT);
    const rt = clamp01((p - 0.35) / 0.65);
    const rightWeight = rt * rt * (3 - 2 * rt);
    sgrp.rotation.z = travelAngle * (1 - rightWeight);
    sgrp.scale.set(1 + s * 1.7, 1 / (1 + s * 0.95), 1);

    const ua = material.uniforms.uActive!;
    const tgt = active ? 1 : armRef.current ? 0.22 : 0;
    ua.value += (tgt - (ua.value as number)) * (1 - Math.exp(-dtc * 10));

    const lab = labelRef.current;
    if (lab) {
      const lo = clamp01((p - 0.55) / 0.35);
      lab.style.opacity = lo.toFixed(3);
      lab.style.pointerEvents = lo > 0.5 && !closing ? "auto" : "none";
    }
  });

  return (
    <group ref={groupRef}>
      <group ref={stretchRef}>
        <mesh ref={meshRef} geometry={geometry} material={material}>
          <mesh
            onClick={(e) => {
              e.stopPropagation();
              onSelect();
            }}
          >
            <sphereGeometry args={[hitRadius, 12, 12]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </mesh>
      </group>
      <Html center position={[0, 0, 0]} distanceFactor={labelDistance} zIndexRange={[40, 0]}>
        <button
          ref={labelRef}
          className="navx-spill-label"
          data-active={active ? "true" : "false"}
          data-armed={armed ? "true" : "false"}
          onClick={onSelect}
          tabIndex={0}
        >
          {label}
        </button>
      </Html>
    </group>
  );
}

function SpillField({
  activeIdx,
  armed,
  setArmed,
  startMsRef,
  spillClockRef,
  reduced,
  pointer,
  cursor,
  select,
  positionsRef,
  closing,
  closeMsRef,
  labelDistance,
  ringScaleX,
  ringScaleY,
  objScale,
}: {
  activeIdx: number;
  armed: number;
  setArmed: (i: number) => void;
  startMsRef: React.MutableRefObject<number>;
  spillClockRef: React.MutableRefObject<{ openedAt: number; pending: boolean }>;
  reduced: boolean;
  pointer: React.MutableRefObject<{ x: number; y: number }>;
  cursor: React.MutableRefObject<CursorState>;
  select: (i: number) => void;
  positionsRef: React.MutableRefObject<AuraTarget[]>;
  closing: boolean;
  closeMsRef: React.MutableRefObject<number>;
  labelDistance: number;
  ringScaleX: number;
  ringScaleY: number;
  objScale: number;
}) {
  const fieldRef = useRef<THREE.Group>(null);
  const { camera, size } = useThree();
  const armedRef = useRef(-1);
  const rotYRef = useRef(0);
  const rotXRef = useRef(0);
  const driftRef = useRef({ z: 0, v: 0, kicked: false });
  useFrame((_, dt) => {
    const g = fieldRef.current;
    if (!g) return;
    const dtc = Math.min(dt, 0.05);
    const now = performance.now();
    const ty = reduced ? 0 : -pointer.current.x * 0.1;
    const tx = reduced ? 0 : pointer.current.y * 0.08;
    const k = 1 - Math.exp(-dtc * 5);
    rotYRef.current += (ty - rotYRef.current) * k;
    rotXRef.current += (tx - rotXRef.current) * k;
    g.position.copy(CLUSTER_CENTER);
    g.scale.setScalar(1);
    g.rotation.y = rotYRef.current;
    g.rotation.x = rotXRef.current;

    const clock = spillClockRef.current;
    if (clock.pending) {
      clock.pending = false;
      startMsRef.current = Math.max(clock.openedAt + SPILL_LEAD_MS, now);
      driftRef.current.kicked = false;
    }

    const dr = driftRef.current;
    if (reduced) {
      dr.z = 0;
      dr.v = 0;
    } else {
      if (!dr.kicked && now >= startMsRef.current) {
        dr.v = DRIFT_KICK;
        dr.kicked = true;
      }
      if (dr.kicked) {
        dr.v *= Math.exp(-DRIFT_DECAY * dtc);
        dr.z += dr.v * dtc;
      }
    }
    g.rotation.z = dr.z;

    const cur = cursor.current;
    let best = -1;
    let bestDist = 1e9;
    if (cur.active && !closing) {
      const ax = size.width >= size.height ? size.width / size.height : 1;
      const ay = size.width >= size.height ? 1 : size.height / size.width;
      const arr = positionsRef.current;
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
        const dist = Math.hypot((cx - cur.x) * ax, (cy - cur.y) * ay);
        if (dist < rad * 1.3 && dist < bestDist) {
          best = i;
          bestDist = dist;
        }
      }
    }
    if (best !== armedRef.current) {
      armedRef.current = best;
      setArmed(best);
      document.body.style.cursor = best >= 0 ? "pointer" : "";
    }
  });
  return (
    <group ref={fieldRef} position={CLUSTER_CENTER}>
      {SECTION_REGISTRY.map((s, i) => (
        <SpillObject
          key={s.number}
          index={i}
          label={MENU_LABELS[s.number] ?? s.label}
          active={i === activeIdx}
          armed={i === armed}
          startMsRef={startMsRef}
          reduced={reduced}
          onSelect={() => select(i)}
          posEntry={positionsRef.current[i]!}
          closing={closing}
          closeMsRef={closeMsRef}
          pointer={pointer}
          labelDistance={labelDistance}
          ringScaleX={ringScaleX}
          ringScaleY={ringScaleY}
          objScale={objScale}
        />
      ))}
    </group>
  );
}

interface Props {
  open: boolean;
  activeIdx: number;
  onClose: () => void;
  onJump?: (label: string) => void;
}

export function NavSpillMenu({ open, activeIdx, onClose, onJump }: Props) {
  const isMobile = useIsMobile();
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const canvasCreatedRef = useRef(false);
  const unmountPendingRef = useRef(false);
  const onCanvasCreated = () => {
    canvasCreatedRef.current = true;
    if (unmountPendingRef.current) {
      unmountPendingRef.current = false;
      setMounted(false);
    }
  };
  const [armed, setArmed] = useState(-1);
  const startMsRef = useRef(Number.POSITIVE_INFINITY);
  const spillClockRef = useRef({ openedAt: 0, pending: false });
  const closeMsRef = useRef(0);
  const pendingJumpRef = useRef(-1);
  const openRef = useRef(open);
  openRef.current = open;
  const openerRef = useRef<HTMLElement | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const cursor = useRef<CursorState>({ x: 0.5, y: 0.5, active: false });
  const positionsRef = useRef<AuraTarget[]>(
    SECTION_REGISTRY.map(() => ({
      pos: new THREE.Vector3(9999, 9999, 9999),
      r: 0,
    })),
  );
  const reduced = reducedMotion.value;

  useEffect(() => {
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(warmMenuGeometries);
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(warmMenuGeometries, 200);
    return () => window.clearTimeout(t);
  }, []);

  const prevOpenRef = useRef(open);
  if (prevOpenRef.current !== open) {
    if (!open && mounted) closeMsRef.current = performance.now();
    prevOpenRef.current = open;
  }

  useEffect(() => {
    if (open) {
      const ae = document.activeElement as HTMLElement | null;
      if (ae && ae !== document.body && !rootRef.current?.contains(ae)) {
        openerRef.current = ae;
      }
      spillClockRef.current = { openedAt: performance.now(), pending: true };
      startMsRef.current = Number.POSITIVE_INFINITY;
      pendingJumpRef.current = -1;
      setArmed(-1);
      cursor.current.active = false;
      unmountPendingRef.current = false;
      if (!mounted) canvasCreatedRef.current = false;
      setMounted(true);
      lockScroll("menu");
      return;
    }
    if (!mounted) return;

    const rm = reducedMotion.value;
    const jumpIdx = pendingJumpRef.current;
    pendingJumpRef.current = -1;
    restoreFocus(jumpIdx >= 0);
    let cancelled = false;
    const timers: number[] = [];
    const rafs: number[] = [];
    const later = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };
    const unmount = () => {
      if (canvasCreatedRef.current) setMounted(false);
      else unmountPendingRef.current = true;
    };
    const release = () => {
      unlockScroll("menu");
      setShown(false);
      later(unmount, (rm ? 0 : SCRIM_FADE_MS) + UNMOUNT_PAD_MS);
    };

    if (jumpIdx >= 0) {
      const doJump = () => {
        if (cancelled) return;
        void jumpToSection(jumpIdx, { mode: "cut", cover: false }).then(() => {
          if (cancelled) return;
          rafs.push(
            requestAnimationFrame(() => {
              rafs.push(
                requestAnimationFrame(() => {
                  if (!cancelled) release();
                }),
              );
            }),
          );
        });
      };
      if (rm) doJump();
      else later(doJump, RETRACT_MS);
    } else {
      later(release, rm ? 0 : CLOSE_FADE_AT_MS);
    }
    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      rafs.forEach((r) => cancelAnimationFrame(r));
      unmountPendingRef.current = false;
    };
  }, [open]);

  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || !mounted || shown) return;
    const root = rootRef.current;
    if (root) void getComputedStyle(root).opacity;
    setShown(true);
  }, [open, mounted, shown]);

  useEffect(() => {
    if (!open || !mounted) return;
    const close = rootRef.current?.querySelector<HTMLElement>(".navx-close");
    close?.focus({ preventScroll: true });
  }, [open, mounted]);

  useEffect(() => () => unlockScroll("menu"), []);

  useEffect(() => {
    if (!mounted) return;
    const onMove = (e: PointerEvent) => {
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
      cursor.current.x = e.clientX / window.innerWidth;
      cursor.current.y = e.clientY / window.innerHeight;
      cursor.current.active = true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "Tab" && openRef.current) trapTab(e);
    };
    if (!isMobile) {
      window.addEventListener("pointermove", onMove, { passive: true });
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey);
      document.body.style.cursor = "";
    };
  }, [mounted, onClose, isMobile]);

  const trapTab = (e: KeyboardEvent) => {
    const root = rootRef.current;
    if (!root) return;
    const items = Array.from(
      root.querySelectorAll<HTMLElement>("button:not([disabled])"),
    );
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | null = null;
    if (e.shiftKey) {
      if (idx <= 0) next = last;
    } else if (idx === -1 || idx === items.length - 1) {
      next = first;
    }
    if (next) {
      e.preventDefault();
      next.focus({ preventScroll: true });
    }
  };

  function restoreFocus(toDial: boolean) {
    const ae = document.activeElement;
    const root = rootRef.current;
    if (ae && ae !== document.body && !(root && root.contains(ae))) return;
    const dial = document.querySelector<HTMLElement>(".snc-dial");
    const opener = openerRef.current;
    openerRef.current = null;
    const target =
      !toDial && opener && opener.isConnected ? opener : dial;
    target?.focus({ preventScroll: true });
  }

  const select = (i: number) => {
    if (!openRef.current) return;
    onJump?.(SECTION_REGISTRY[i]?.label ?? "");
    pendingJumpRef.current = i;
    onClose();
  };

  if (!mounted) return null;

  const vw = typeof window !== "undefined" ? window.innerWidth || 390 : 390;
  const narrow = isMobile ? clamp01((400 - vw) / 80) : 0;
  const camZ = isMobile ? 13 : 10;
  const camFov = isMobile ? 46 : 40;
  const labelDistance = isMobile ? 8 - narrow * 1.6 : 6;
  const ringScaleX = isMobile ? 0.72 : 1;
  const ringScaleY = isMobile ? 1.5 + narrow * 0.18 : 1;
  const objScale = isMobile ? 0.78 - narrow * 0.22 : 1;

  return (
    <div className="navx-spill-root" ref={rootRef} data-open={shown ? "true" : "false"}>
      <div className="navx-spill-scrim" onClick={onClose} aria-hidden />
      <button
        className="navx-close"
        onClick={onClose}
        aria-label="Close section menu"
      />
      <div className="navx-spill-stage">
        <Canvas
          className="navx-spill-canvas"
          camera={{ position: [0, 0, camZ], fov: camFov }}
          dpr={menuDpr()}
          resize={{ scroll: false }}
          gl={{ alpha: true, antialias: true }}
          onPointerMissed={onClose}
          onCreated={onCanvasCreated}
        >
          {!isMobile && (
            <MercuryAura
              cursorRef={cursor}
              positionsRef={positionsRef}
              reduced={reduced}
            />
          )}
          <SpillField
            activeIdx={activeIdx}
            armed={armed}
            setArmed={setArmed}
            startMsRef={startMsRef}
            spillClockRef={spillClockRef}
            reduced={reduced}
            pointer={pointer}
            cursor={cursor}
            select={select}
            positionsRef={positionsRef}
            closing={!open}
            closeMsRef={closeMsRef}
            labelDistance={labelDistance}
            ringScaleX={ringScaleX}
            ringScaleY={ringScaleY}
            objScale={objScale}
          />
        </Canvas>
      </div>
    </div>
  );
}
