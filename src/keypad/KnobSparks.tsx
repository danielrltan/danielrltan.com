import { useEffect, useRef } from "react";
import { drawVoxels, sparkBar, VOXEL, type Pose } from "../voxelArt";
import { reducedMotion } from "../motion";

export const knobAnchor = { x: 0, y: 0, r: 0 };
(window as unknown as { __knobAnchor?: typeof knobAnchor }).__knobAnchor = knobAnchor;

const REF_R = 58;
const VOXEL_SCALE = 1.6;
const R0 = 77;
const FAN_TURN = 19;
const SPREAD = 43;
const LEN_MID = 62;
const LEN_SIDE = 46;
const WEDGES = [
  { a: FAN_TURN + SPREAD, len: LEN_SIDE },
  { a: FAN_TURN, len: LEN_MID },
  { a: FAN_TURN - SPREAD, len: LEN_SIDE },
].map((w) => ({ ...w, a: (-w.a * Math.PI) / 180 }));
const W0 = 24;
const W1 = 42;
const STAGGER_S = 0.07;
const HOLD_S = 0.5;
const STIFF = 420;
const ZETA_OUT = 0.28;
const RETRACT = { k: 380, zeta: 1 };
const POSE = { rx: 0.3, ry: -0.4, depth: 1.5 };
const LIFT = 5;
const FACE = "#ff4f00";
const WALLS = ["#e04800", "#c23d00", "#a83300", "#8f2a00"];

interface Spring { x: number; v: number }

function step(s: Spring, target: number, dt: number, k: number, zeta: number) {
  const c = 2 * zeta * Math.sqrt(k);
  const n = Math.max(1, Math.ceil(dt * 240));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (-k * (s.x - target) - c * s.v) * h;
    s.x += s.v * h;
  }
}

export function KnobSparks() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const bars = WEDGES.map(() => ({ s: { x: 0, v: 0 } as Spring, t: Infinity }));
    let frame = 0;
    let last = 0;
    let dpr = 1;

    const fit = () => {
      const r = cv.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const rm = reducedMotion.value;
      let live = false;
      for (const b of bars) {
        b.t += dt;
        const on = b.t >= 0 && b.t < HOLD_S;
        if (rm) {
          b.s.x = on ? 1 : 0;
          b.s.v = 0;
        } else if (on) step(b.s, 1, dt, STIFF, ZETA_OUT);
        else {
          step(b.s, 0, dt, RETRACT.k, RETRACT.zeta);
          if (b.s.x < 0) b.s.x = b.s.v = 0;
        }
        if (b.t < HOLD_S || b.s.x > 0.002) live = true;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      const k = knobAnchor.r > 0 ? knobAnchor.r / REF_R : 1;
      const pose: Pose = { ...POSE, scale: VOXEL_SCALE * k };
      const amt = Math.max(...bars.map((b) => b.s.x));
      const lift = LIFT * k * Math.min(1.3, amt);
      const cells: [number, number][] = [];
      bars.forEach((b, i) => {
        const x = b.s.x;
        if (x < 0.03) return;
        const w = WEDGES[i];
        cells.push(...sparkBar(w.a, R0 * k, Math.max(VOXEL, w.len * k * x), W0 * k, W1 * k, pose, lift));
      });
      if (cells.length) {
        ctx.globalAlpha = Math.min(1, amt * 1.6);
        drawVoxels(ctx, cells, knobAnchor.x, knobAnchor.y, pose, dpr, {
          face: FACE,
          walls: WALLS,
          shadow: false,
          lift,
        });
        ctx.globalAlpha = 1;
      }
      frame = live ? requestAnimationFrame(tick) : 0;
    };

    const onPress = () => {
      fit();
      bars.forEach((b, i) => {
        b.t = -i * STAGGER_S;
        if (b.s.x > 0.6) b.s.v += 6;
      });
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    window.addEventListener("keypad-knob-press", onPress);
    return () => {
      window.removeEventListener("keypad-knob-press", onPress);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={ref} className="knob-sparks" aria-hidden />;
}
