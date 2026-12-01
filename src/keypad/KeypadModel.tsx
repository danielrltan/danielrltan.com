import { useEffect, useMemo, useRef } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { track } from "../analytics";
import { SOCIALS } from "../socials";
import { knobAnchor } from "./KnobSparks";
import { COPIED, copiedVisible, loadCopiedFont, makeCopiedTexture } from "./copiedScreen";
import { makeHoverScreen, type HoverScreen } from "./hoverScreen";
import { reducedMotion } from "../motion";
import keypadUrl from "./keypad.glb?url";

useLoader.preload(GLTFLoader, keypadUrl);

const SOCIAL_URLS: Record<string, string> = Object.fromEntries(
  SOCIALS.map((s) => [s.node, s.href]),
);

const SOCIAL_KEYS = Object.keys(SOCIAL_URLS);

const HOVER_DIP = 0.1045;
const PRESS_DIP = 0.19;
const PRESS_HOLD_MS = 110;
const PRESS_LERP_RATE = 18;

function emitCursorHover(hot: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("keypad-cursor-hover", { detail: { hot } }),
  );
}

const DIAL_KICK = Math.PI * 2 * 1.1;
export const DIAL_DAMP = 0.9;
const METAL_ENV_INTENSITY = 0.75;
const DIAL_LIFT = 0.6;
const DIAL_MAX_VEL = Math.PI * 2 * 12;

export interface KeypadModelApi {
  kickDial: (radPerSec: number) => void;
}

interface CapState {
  obj: THREE.Object3D;
  baseY: number;
  hitPos: THREE.Vector3;
  hitSize: THREE.Vector3;
  pressT: number;
  hovered: boolean;
  pressedAt: number | null;
}

const TARGET_FILL_RATIO = 0.8;
const TARGET_FILL_RATIO_PORTRAIT = 1.28;

interface KeypadModelProps {
  onReady?: (api: KeypadModelApi) => void;
}

export function KeypadModel({ onReady }: KeypadModelProps = {}) {
  const { scene } = useLoader(GLTFLoader, keypadUrl);
  const { camera, size, gl } = useThree();
  const metalEnv = useMemo(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const tex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    return tex;
  }, [gl]);
  useEffect(() => () => metalEnv.dispose(), [metalEnv]);

  const { cloned, recenterOffset, sphereRadius, caps, dial, dialHitPos, dialHitSize, screenMat, screenHit } = useMemo(() => {
    const cl = scene.clone(true);
    const capMap: Record<string, CapState> = {};
    let dialObj: THREE.Object3D | null = null;
    let screenMaterial: THREE.Material | null = null;
    let screenObj: THREE.Object3D | null = null;
    cl.traverse((obj) => {
      const name = obj.name;
      if (SOCIAL_KEYS.includes(name)) {
        capMap[name] = {
          obj,
          baseY: obj.position.y,
          hitPos: new THREE.Vector3(),
          hitSize: new THREE.Vector3(0.55, 0.4, 0.55),
          pressT: 0,
          hovered: false,
          pressedAt: null,
        };
      } else if (name === "knob") {
        dialObj = obj;
      } else if (name === "display") {
        screenObj = obj;
        const sm = obj as THREE.Mesh;
        if (sm.isMesh && sm.material && !Array.isArray(sm.material)) {
          sm.material = (sm.material as THREE.Material).clone();
          screenMaterial = sm.material;
        }
      }
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const maxAniso = gl.capabilities.getMaxAnisotropy();
        for (const mat of mats) {
          if (!mat) continue;
          const stdMat = mat as THREE.MeshStandardMaterial;
          stdMat.flatShading = false;
          if (mat.name === "BrushedMetal") {
            stdMat.envMap = metalEnv;
            stdMat.envMapIntensity = METAL_ENV_INTENSITY;
          }
          const TEX_KEYS = [
            "map",
            "normalMap",
            "roughnessMap",
            "metalnessMap",
            "emissiveMap",
            "aoMap",
          ] as const;
          for (const key of TEX_KEYS) {
            const tex = stdMat[key] as THREE.Texture | null;
            if (!tex) continue;
            tex.anisotropy = maxAniso;
            tex.needsUpdate = true;
          }
          mat.needsUpdate = true;
        }
      }
    });
    if (import.meta.env.DEV) {
      if (Object.keys(capMap).length < SOCIAL_KEYS.length) {
        const missing = SOCIAL_KEYS.filter((k) => !capMap[k]);
        console.warn("[keypad] expected social keycap nodes missing:", missing);
      }
      if (!dialObj) {
        const names: string[] = [];
        cl.traverse((o) => {
          if (o.name) names.push(o.name);
        });
        console.warn(
          "[keypad] dial node 'knob' not found in GLB. Available nodes:",
          names,
        );
      }
    }
    cl.updateMatrixWorld(true);

    const hb = new THREE.Box3();
    for (const key of Object.keys(capMap)) {
      const c = capMap[key]!;
      hb.setFromObject(c.obj).getCenter(c.hitPos);
      const sz = hb.getSize(new THREE.Vector3());
      c.hitSize.set(sz.x * 0.96, Math.max(0.4, sz.y), sz.z * 0.96);
    }
    const dialHitPos = dialObj
      ? hb.setFromObject(dialObj).getCenter(new THREE.Vector3())
      : null;
    const dialHitSize = dialObj
      ? (() => {
          const sz = hb.setFromObject(dialObj).getSize(new THREE.Vector3());
          return { r: (Math.max(sz.x, sz.z) / 2) * 1.12, h: sz.y * 1.6 };
        })()
      : null;
    const screenHit = screenObj
      ? (() => {
          hb.setFromObject(screenObj);
          const pos = hb.getCenter(new THREE.Vector3());
          const sz = hb.getSize(new THREE.Vector3());
          pos.y = hb.max.y;
          return { pos, size: new THREE.Vector3(sz.x, 0.12, sz.z) };
        })()
      : null;

    const box = new THREE.Box3().setFromObject(cl);
    const center = new THREE.Vector3();
    box.getCenter(center);
    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);
    return {
      cloned: cl,
      recenterOffset: center.clone().multiplyScalar(-1),
      sphereRadius: sphere.radius,
      caps: capMap,
      dial: dialObj as THREE.Object3D | null,
      dialHitPos,
      dialHitSize,
      screenMat: screenMaterial as THREE.Material | null,
      screenHit,
    };
  }, [scene, metalEnv]);

  const fitScale = useMemo(() => {
    if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return 1;
    const pc = camera as THREE.PerspectiveCamera;
    const distToTarget = pc.position.length();
    const visibleHalfHeight =
      Math.tan(THREE.MathUtils.degToRad(pc.fov / 2)) * distToTarget;
    const visibleHalfWidth = visibleHalfHeight * (size.width / size.height);
    const tighter = Math.min(visibleHalfHeight, visibleHalfWidth);
    const portrait = size.height > size.width;
    const fill = portrait ? TARGET_FILL_RATIO_PORTRAIT : TARGET_FILL_RATIO;
    return (tighter * fill) / sphereRadius;
  }, [camera, size.width, size.height, sphereRadius]);

  const capsRef = useRef(caps);
  capsRef.current = caps;
  const dialVelRef = useRef(0);
  const dialHoveredRef = useRef(false);
  const dialPressedAtRef = useRef<number | null>(null);
  const dialScaleRef = useRef(1);
  const dialBaseScaleRef = useRef<THREE.Vector3 | null>(null);
  const dialBaseYRef = useRef<number | null>(null);
  const dialHitRef = useRef<THREE.Mesh>(null);
  const anchorVecs = useMemo(() => ({ c: new THREE.Vector3(), e: new THREE.Vector3() }), []);

  useEffect(() => {
    if (!onReady) return;
    onReady({
      kickDial: (rad) => {
        const next = dialVelRef.current + rad;
        dialVelRef.current = Math.min(next, DIAL_MAX_VEL);
      },
    });
  }, [onReady]);

  const screenFlashRef = useRef(0);
  const copiedAtRef = useRef(-1);
  const copiedTexRef = useRef<THREE.CanvasTexture | null>(null);
  const screenArtRef = useRef<THREE.Texture | null>(null);
  const screenHotRef = useRef(false);
  const hoverKRef = useRef(0);
  const hoverScreenRef = useRef<HoverScreen | null>(null);
  useEffect(() => {
    const sm = screenMat as THREE.MeshStandardMaterial | null;
    if (sm) screenArtRef.current = sm.map;
    return () => {
      if (sm && screenArtRef.current) sm.map = screenArtRef.current;
      copiedTexRef.current?.dispose();
      copiedTexRef.current = null;
      hoverScreenRef.current?.dispose();
      hoverScreenRef.current = null;
    };
  }, [screenMat]);

  useFrame((_, dt) => {
    const map = capsRef.current;
    const now = performance.now();
    const k = 1 - Math.exp(-dt * PRESS_LERP_RATE);

    const sm = screenMat as THREE.MeshStandardMaterial | null;
    if (sm) {
      const hot = screenHotRef.current ? 1 : 0;
      const hk = hoverKRef.current;
      if (hk !== hot) {
        const next = reducedMotion.value ? hot : hk + (hot - hk) * (1 - Math.exp(-dt * (hot ? 22 : 12)));
        hoverKRef.current = Math.abs(hot - next) < 0.004 ? hot : next;
        if (!hoverScreenRef.current && screenArtRef.current) hoverScreenRef.current = makeHoverScreen(screenArtRef.current);
        hoverScreenRef.current?.draw(hoverKRef.current);
      }
      const plain = hoverKRef.current > 0 && hoverScreenRef.current ? hoverScreenRef.current.tex : screenArtRef.current;
      let next = plain;
      if (copiedAtRef.current >= 0 && copiedTexRef.current) {
        const show = copiedVisible((now - copiedAtRef.current) / 1000, reducedMotion.value);
        if (show == null) copiedAtRef.current = -1;
        if (show) next = copiedTexRef.current;
      }
      if (next && sm.map !== next) sm.map = next;
    }

    if (screenMat && screenFlashRef.current > 0) {
      screenFlashRef.current =
        screenFlashRef.current < 0.004
          ? 0
          : screenFlashRef.current * Math.exp(-dt * 7);
      const f = screenFlashRef.current;
      const sm = screenMat as THREE.MeshStandardMaterial;
      if (sm.emissive) sm.emissive.setScalar(f * 0.85);
      else (screenMat as THREE.MeshBasicMaterial).color.setScalar(1 + f * 0.8);
    }
    for (const name in map) {
      const c = map[name]!;
      let target = c.hovered ? 0.45 : 0;
      if (c.pressedAt != null && now - c.pressedAt < PRESS_HOLD_MS) {
        target = 1;
      }
      c.pressT += (target - c.pressT) * k;
      let dip: number;
      if (c.pressT <= 0.45) {
        dip = (c.pressT / 0.45) * HOVER_DIP;
      } else {
        const t = (c.pressT - 0.45) / 0.55;
        dip = HOVER_DIP + t * (PRESS_DIP - HOVER_DIP);
      }
      c.obj.position.y = c.baseY - dip;
    }

    if (dial && Math.abs(dialVelRef.current) > 1e-4) {
      dial.rotation.y += dialVelRef.current * dt;
      dialVelRef.current *= Math.exp(-dt * DIAL_DAMP);
    }

    if (dial) {
      if (!dialBaseScaleRef.current) dialBaseScaleRef.current = dial.scale.clone();
      if (dialBaseYRef.current == null) dialBaseYRef.current = dial.position.y;
      const base = dialBaseScaleRef.current;
      let target = dialHoveredRef.current ? 1.108 : 1.0;
      const pAt = dialPressedAtRef.current;
      if (pAt != null) {
        const since = (now - pAt) / 1000;
        if (since < 0.32) {
          target += (1 - since / 0.32) * 0.144;
        } else {
          dialPressedAtRef.current = null;
        }
      }
      dialScaleRef.current += (target - dialScaleRef.current) * (1 - Math.exp(-dt * 11));
      const s = dialScaleRef.current;
      dial.scale.set(base.x * s, base.y * s, base.z * s);
      dial.position.y = dialBaseYRef.current + (s - 1) * DIAL_LIFT;
    }

    const hit = dialHitRef.current;
    if (hit && dialHitSize) {
      const top = dialHitSize.h / 3.2;
      const rLocal = dialHitSize.r / 1.12;
      const { c, e } = anchorVecs;
      c.set(0, top, 0);
      hit.localToWorld(c).project(camera);
      let r = 0;
      for (const [dx, dz] of [[rLocal, 0], [0, rLocal]]) {
        e.set(dx, top, dz);
        hit.localToWorld(e).project(camera);
        r = Math.max(r, Math.hypot(((e.x - c.x) / 2) * size.width, ((e.y - c.y) / 2) * size.height));
      }
      knobAnchor.x = ((c.x + 1) / 2) * size.width;
      knobAnchor.y = ((1 - c.y) / 2) * size.height;
      knobAnchor.r = r * dialScaleRef.current;
    }
  });

  const handleCapEnter = (name: string) => (e: any) => {
    e.stopPropagation();
    const c = capsRef.current[name];
    if (c) c.hovered = true;
    emitCursorHover(true);
  };
  const handleCapLeave = (name: string) => (e: any) => {
    e.stopPropagation();
    const c = capsRef.current[name];
    if (c) c.hovered = false;
    emitCursorHover(false);
  };
  const emitInteract = (strength: number) => {
    window.dispatchEvent(
      new CustomEvent("keypad-interact", { detail: { strength } }),
    );
  };

  const handleScreenEnter = (e: any) => {
    e.stopPropagation();
    if (e.pointerType !== "touch") screenHotRef.current = true;
    emitCursorHover(true);
  };
  const handleScreenLeave = (e: any) => {
    e.stopPropagation();
    screenHotRef.current = false;
    emitCursorHover(false);
  };
  const handleScreenClick = (e: any) => {
    e.stopPropagation();
    screenFlashRef.current = 0.85;
    emitInteract(0.7);
    track("contact_email", { context: "keypad_copy" });
    const mailto = () => {
      window.location.href = `mailto:${COPIED.email}`;
    };
    if (!navigator.clipboard?.writeText) return mailto();
    navigator.clipboard.writeText(COPIED.email).then(async () => {
      await loadCopiedFont();
      copiedTexRef.current ??= makeCopiedTexture();
      copiedAtRef.current = performance.now();
      window.dispatchEvent(new CustomEvent("keypad-email-copied"));
    }, mailto);
  };

  const handleCapClick = (name: string) => (e: any) => {
    e.stopPropagation();
    const c = capsRef.current[name];
    if (c) c.pressedAt = performance.now();
    screenFlashRef.current = 0.85;
    emitInteract(1.0);
    const url = SOCIAL_URLS[name];
    if (!url) return;
    track("outbound_link", { url: name, context: "keypad" });
    window.open(url, "_blank", "noopener,noreferrer");
  };
  const handleDialEnter = (e: any) => {
    e.stopPropagation();
    dialHoveredRef.current = true;
    emitCursorHover(true);
  };
  const handleDialLeave = (e: any) => {
    e.stopPropagation();
    dialHoveredRef.current = false;
    emitCursorHover(false);
  };
  const handleDialClick = (e: any) => {
    e.stopPropagation();
    dialPressedAtRef.current = performance.now();
    const next = dialVelRef.current + DIAL_KICK;
    dialVelRef.current = Math.min(next, DIAL_MAX_VEL);
    screenFlashRef.current = Math.min(1, screenFlashRef.current + 0.45);
    emitInteract(0.7);
    window.dispatchEvent(new CustomEvent("keypad-knob-press"));
  };

  return (
    <group scale={fitScale}>
      <group position={recenterOffset}>
        <primitive object={cloned} />
        {SOCIAL_KEYS.map((name) => {
          const cap = caps[name];
          if (!cap) return null;
          return (
            <mesh
              key={name}
              position={[cap.hitPos.x, cap.hitPos.y, cap.hitPos.z]}
              onPointerOver={handleCapEnter(name)}
              onPointerOut={handleCapLeave(name)}
              onClick={handleCapClick(name)}
            >
              <boxGeometry args={[cap.hitSize.x, cap.hitSize.y, cap.hitSize.z]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          );
        })}
        {screenHit && (
          <mesh
            position={screenHit.pos}
            onPointerOver={handleScreenEnter}
            onPointerOut={handleScreenLeave}
            onClick={handleScreenClick}
          >
            <boxGeometry args={[screenHit.size.x, screenHit.size.y, screenHit.size.z]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
        {dial && dialHitPos && dialHitSize && (
          <mesh
            ref={dialHitRef}
            position={[dialHitPos.x, dialHitPos.y, dialHitPos.z]}
            onPointerOver={handleDialEnter}
            onPointerOut={handleDialLeave}
            onClick={handleDialClick}
          >
            <cylinderGeometry args={[dialHitSize.r, dialHitSize.r, dialHitSize.h, 32]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
      </group>
    </group>
  );
}
