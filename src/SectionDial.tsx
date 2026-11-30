import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { SECTION_REGISTRY } from "./sectionRegistry";
import { DUR, EASE_CSS, SPRING, reducedMotion, stepSpring, toMs } from "./motion";
import { onScrollJump } from "./scroll";
import "./crt-channel-menu.css";

const N = SECTION_REGISTRY.length;
const ANGLE = 360 / N;
const FACE_H = 36;
const RADIUS = Math.round(
  FACE_H / 2 / Math.tan((ANGLE / 2) * (Math.PI / 180)),
);

const DIAL_SPRING = SPRING.dial;
const SETTLE_DEG = 0.02;
const SETTLE_VEL = 0.5;
const LABEL_SWAP_AT = 0.5;
const LABEL_FADE_S = DUR.press;
const CUT_SNAP_WINDOW_MS = 250;

function shortestArc(from: number, to: number): number {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return from + d;
}

export type DialHudState = "hidden" | "menu" | "shown";

interface Props {
  activeIdx: number;
  menuOpen: boolean;
  onToggle: () => void;
  cardAria: string;
  isMobile: boolean;
  hud?: DialHudState;
  hudDelay?: string;
  style?: CSSProperties;
}

export function SectionDial({
  activeIdx,
  menuOpen,
  onToggle,
  cardAria,
  isMobile,
  hud = "shown",
  hudDelay = "0s",
  style,
}: Props) {
  const drumRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const ghostRef = useRef<HTMLSpanElement>(null);
  const [initialLabel] = useState(
    () => (SECTION_REGISTRY[activeIdx] ?? SECTION_REGISTRY[0]!).label,
  );
  const stateRef = useRef({
    x: 0,
    v: 0,
    target: 0,
    from: 0,
    labelIdx: activeIdx,
    pendingLabel: activeIdx,
    raf: 0,
    lastT: 0,
    mounted: false,
    cutSnapUntil: 0,
  });
  const snapPropRef = useRef(false);
  snapPropRef.current = isMobile || hud !== "shown";

  const apply = (rot: number) => {
    const drum = drumRef.current;
    if (!drum) return;
    drum.style.transform = `rotateX(${rot.toFixed(3)}deg)`;
    const active = (((Math.round(-rot / ANGLE) % N) + N) % N);
    const faces = drum.children;
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i] as HTMLElement;
      const world = (((i * ANGLE + rot) % 360) + 540) % 360 - 180;
      const c = Math.cos((world * Math.PI) / 180);
      const vis = c <= 0.72 ? 0 : Math.pow((c - 0.72) / 0.28, 1.2);
      f.style.opacity = vis.toFixed(3);
      if (i === active) f.setAttribute("data-active", "true");
      else f.removeAttribute("data-active");
    }
  };

  const showLabel = (idx: number, instant: boolean) => {
    const s = stateRef.current;
    s.labelIdx = idx;
    s.pendingLabel = idx;
    const label = labelRef.current;
    const ghost = ghostRef.current;
    if (!label) return;
    const text = (SECTION_REGISTRY[idx] ?? SECTION_REGISTRY[0]!).label;
    if (label.textContent === text) return;
    const prev = label.textContent ?? "";
    label.textContent = text;
    if (instant || reducedMotion.value || typeof label.animate !== "function") {
      if (ghost) ghost.textContent = "";
      return;
    }
    const opts: KeyframeAnimationOptions = {
      duration: toMs(LABEL_FADE_S),
      easing: EASE_CSS.out,
    };
    label.animate([{ opacity: 0 }, { opacity: 1 }], opts);
    if (ghost) {
      ghost.textContent = prev;
      const out = ghost.animate([{ opacity: 1 }, { opacity: 0 }], opts);
      out.onfinish = () => {
        if (ghost.getAnimations().length === 0) ghost.textContent = "";
      };
    }
  };

  const snapToTarget = () => {
    const s = stateRef.current;
    if (s.raf) {
      cancelAnimationFrame(s.raf);
      s.raf = 0;
    }
    s.x = s.target;
    s.v = 0;
    s.from = s.target;
    apply(s.x);
    showLabel(s.pendingLabel, true);
  };

  const tick = () => {
    const s = stateRef.current;
    const now = performance.now();
    const dt = (now - s.lastT) / 1000;
    s.lastT = now;
    [s.x, s.v] = stepSpring(s.x, s.v, s.target, dt, DIAL_SPRING.omega, DIAL_SPRING.zeta);
    const settled =
      Math.abs(s.target - s.x) < SETTLE_DEG && Math.abs(s.v) < SETTLE_VEL;
    if (settled) {
      s.x = s.target;
      s.v = 0;
    }
    apply(s.x);
    if (s.pendingLabel !== s.labelIdx) {
      const arc = s.target - s.from;
      const covered = Math.abs(arc) < 1e-6 ? 1 : (s.x - s.from) / arc;
      if (settled || covered >= LABEL_SWAP_AT) showLabel(s.pendingLabel, false);
    }
    if (settled) {
      s.raf = 0;
      return;
    }
    s.raf = requestAnimationFrame(tick);
  };

  useEffect(() => {
    const s = stateRef.current;
    const goal = -activeIdx * ANGLE;
    if (!s.mounted) {
      s.mounted = true;
      s.x = goal;
      s.target = goal;
      s.from = goal;
      s.v = 0;
      apply(s.x);
      showLabel(activeIdx, true);
      return;
    }
    s.target = shortestArc(s.x, goal);
    s.from = s.x;
    s.pendingLabel = activeIdx;
    if (
      reducedMotion.value ||
      snapPropRef.current ||
      performance.now() < s.cutSnapUntil
    ) {
      snapToTarget();
      return;
    }
    if (s.raf) return;
    s.lastT = performance.now();
    s.raf = requestAnimationFrame(tick);
  }, [activeIdx]);

  useEffect(
    () =>
      onScrollJump((e) => {
        if (e.phase !== "end" || e.mode !== "cut") return;
        stateRef.current.cutSnapUntil = performance.now() + CUT_SNAP_WINDOW_MS;
        snapToTarget();
      }),
    [],
  );

  useEffect(
    () => () => {
      if (stateRef.current.raf) cancelAnimationFrame(stateRef.current.raf);
      stateRef.current.raf = 0;
    },
    [],
  );

  return (
    <div
      className="snc-dial hud-chrome"
      role="button"
      tabIndex={0}
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      aria-label={cardAria}
      data-mobile={isMobile ? "true" : "false"}
      data-hud={hud}
      inert={hud === "hidden"}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggle();
        }
      }}
      style={{ ...style, ["--hud-delay" as string]: hudDelay }}
    >
      <div className="snc-dial-numblock" aria-hidden>
        <div className="snc-dial-window">
          <div className="snc-dial-drum" ref={drumRef}>
            {SECTION_REGISTRY.map((s, i) => (
              <div
                key={s.number}
                className="snc-dial-face"
                style={{
                  transform: `rotateX(${i * ANGLE}deg) translateZ(${RADIUS}px)`,
                }}
              >
                <span className="snc-dial-num">{s.number}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="snc-dial-body">
        <span className="snc-dial-label" ref={labelRef}>
          {initialLabel}
        </span>
        <span className="snc-dial-label-ghost" ref={ghostRef} aria-hidden />
      </div>

      <div className="snc-dial-trigger" aria-hidden>
        <span className="snc-dial-grid">
          <i />
          <i />
          <i />
          <i />
        </span>
      </div>
    </div>
  );
}
