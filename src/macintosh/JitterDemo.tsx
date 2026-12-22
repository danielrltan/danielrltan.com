import { useEffect, useRef } from "react";
import { reducedMotion } from "../motion";

const STEP = 20;
const BEHIND = 65;
const angleAt = (ms: number) => Math.sin((ms / 1000) * Math.PI * 1.7) * 62;
const lateBy = (pair: number) => [4, 11, 2, 38, 7, 16, 3, 29][pair % 8]!;
const arrival = (k: number) => {
  const pair = Math.floor(k / 2);
  return (pair * 2 + 1) * STEP + lateBy(pair);
};

function newestAt(now: number) {
  let k = Math.floor(now / STEP);
  while (k > 0 && arrival(k) > now) k--;
  return Math.max(0, k);
}

export function JitterDemo() {
  const rawRef = useRef<SVGGElement>(null);
  const smoothRef = useRef<SVGGElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || reducedMotion.value) return;
    let raf = 0;
    let t0 = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      t0 ||= now;
      const t = now - t0;
      const raw = angleAt(newestAt(t) * STEP);
      const past = Math.max(0, t - BEHIND);
      const k = Math.floor(past / STEP);
      const f = past / STEP - k;
      const smooth = angleAt(k * STEP) * (1 - f) + angleAt((k + 1) * STEP) * f;
      rawRef.current?.setAttribute("transform", `rotate(${raw.toFixed(2)} 60 92)`);
      smoothRef.current?.setAttribute("transform", `rotate(${smooth.toFixed(2)} 60 92)`);
    };
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf);
      if (e?.isIntersecting) raf = requestAnimationFrame(frame);
    });
    io.observe(root);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  const paddle = (ref: React.RefObject<SVGGElement | null>, label: string) => (
    <figure>
      <svg viewBox="0 0 120 100" aria-hidden="true">
        <g ref={ref}>
          <rect x="42" y="14" width="36" height="50" rx="13" fill="currentColor" />
          <rect x="55" y="62" width="10" height="28" rx="4" fill="currentColor" opacity=".6" />
        </g>
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );

  return (
    <div className="pf-jitter" ref={rootRef}>
      {paddle(rawRef, "newest reading")}
      {paddle(smoothRef, "65 ms behind")}
    </div>
  );
}
