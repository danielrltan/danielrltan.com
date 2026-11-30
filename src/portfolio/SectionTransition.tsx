import { useEffect, useRef, useSyncExternalStore } from "react";
import { EASE_CSS, reducedMotion } from "../motion";
import { SEAM_MQ, mountSeam, oneShot, seg, ease } from "../seams";
import "./section-transition.css";

const DRUM_FACES = 3 as 3 | 1;

const CLICK_1: [number, number] = [0.3, 0.48];
const CLICK_2: [number, number] = [0.58, 0.76];

const drumAngle =(p: number) =>
  90 * (ease.inOutCubic(seg(p, CLICK_1[0], CLICK_1[1])) + ease.inOutCubic(seg(p, CLICK_2[0], CLICK_2[1])));

const FLIP = { squash: 180, hold: 500 } as const;

const subscribeRm = (f: () => void) => reducedMotion.subscribe(f);
const readRm = () => reducedMotion.value;

export function SectionTransition() {
  const ref = useRef<HTMLElement>(null);
  const reduced = useSyncExternalStore(subscribeRm, readRm, () => false);
  const faces = DRUM_FACES === 3 && !reduced ? 3 : 1;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      el.classList.remove("is-paused");
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        el.classList.toggle("is-paused", !entry.isIntersecting);
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const el = ref.current;
    const drum = el?.querySelector<HTMLElement>(".st-drum");
    if (!el || !drum || DRUM_FACES !== 3) return;

    const setMode = (m: "3d" | "flip" | null) => {
      if (m === null) delete el.dataset.drum;
      else if (el.dataset.drum !== m) el.dataset.drum = m;
    };
    let lastPsi = NaN;
    const clearDrum = () => {
      drum.style.transform = "";
      drum.style.willChange = "";
      lastPsi = NaN;
    };

    let anims: Animation[] = [];
    const cancelFlip = () => {
      anims.forEach((a) => a.cancel());
      anims = [];
    };
    const playFlip = (): Animation | undefined => {
      cancelFlip();
      const hot = el.querySelector<HTMLElement>(".st-face--hot");
      if (!hot || typeof drum.animate !== "function") return;
      const s = FLIP.squash;
      const total = 4 * s + FLIP.hold;
      const at = (ms: number) => ms / total;
      const squash = drum.animate(
        [
          { transform: "scaleY(1)", offset: 0, easing: EASE_CSS.in },
          { transform: "scaleY(0)", offset: at(s), easing: EASE_CSS.out },
          { transform: "scaleY(1)", offset: at(2 * s) },
          { transform: "scaleY(1)", offset: at(2 * s + FLIP.hold), easing: EASE_CSS.in },
          { transform: "scaleY(0)", offset: at(3 * s + FLIP.hold), easing: EASE_CSS.out },
          { transform: "scaleY(1)", offset: 1 },
        ],
        { duration: total, fill: "none" },
      );
      const swap = hot.animate(
        [
          { opacity: 0, offset: 0 },
          { opacity: 0, offset: at(s) },
          { opacity: 1, offset: at(s) },
          { opacity: 1, offset: at(3 * s + FLIP.hold) },
          { opacity: 0, offset: at(3 * s + FLIP.hold) },
          { opacity: 0, offset: 1 },
        ],
        { duration: total, fill: "none" },
      );
      anims = [squash, swap];
      return squash;
    };

    return mountSeam({
      id: "recents-contact",
      trigger: () => el,
      start: "top bottom",
      end: "bottom top",
      when: SEAM_MQ.fine,
      measure: () => {
        el.style.setProperty("--st-h", `${el.offsetHeight}px`);
        setMode("3d");
      },
      render: (p) => {
        setMode("3d");
        const psi = Math.round(drumAngle(p) * 1000) / 1000;
        if (psi === lastPsi) return;
        lastPsi = psi;
        drum.style.transform = psi === 0 ? "" : `rotateX(${psi}deg)`;
      },
      activate: (on) => {
        drum.style.willChange = on ? "transform" : "";
      },
      final: () => {
        setMode(null);
        clearDrum();
      },
      reset: () => {
        setMode(null);
        clearDrum();
        el.style.removeProperty("--st-h");
      },
      fallback: () => {
        setMode("flip");
        const off = oneShot({ el, line: 0.5, edge: "center", play: () => playFlip(), snap: cancelFlip });
        return () => {
          off();
          cancelFlip();
          setMode(null);
        };
      },
    });
  }, []);

  const phrase = (
    <>
      <span className="st-text">Let&rsquo;s connect</span>
      <span className="st-bullet">•</span>
      <span className="st-text">Say hi</span>
      <span className="st-bullet">•</span>
      <span className="st-text">Drop a line</span>
      <span className="st-bullet">•</span>
      <span className="st-text">Socials below</span>
      <span className="st-bullet">•</span>
      <span className="st-text">hello@danielrltan.com</span>
      <span className="st-bullet">•</span>
    </>
  );
  const face = (k: number) => (
    <div
      key={k}
      className={`st-face st-face--${k}${k === 1 ? " st-face--hot" : ""}`}
      aria-hidden={k > 0 ? "true" : undefined}
      inert={k > 0 || undefined}
    >
      <div className="st-marquee">
        <div className="st-track">
          {phrase}
          {phrase}
        </div>
      </div>
    </div>
  );

  return (
    <section ref={ref} className="section-transition is-paused" aria-hidden="true" data-seam-stack={DRUM_FACES === 3 ? "" : undefined}>
      <div className="st-drum">{Array.from({ length: faces }, (_, k) => face(k))}</div>
    </section>
  );
}
