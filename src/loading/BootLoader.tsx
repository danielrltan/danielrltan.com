import { useEffect, useRef, useState } from "react";
import { useAssembly } from "./AssemblyController";
import {
  HERO_HOLD_MS,
  LOADER_FADE_MS,
  REVEAL_FAILSAFE_MS,
  TIMELINE_FLOOR_MS,
} from "./types";
import { reducedMotion } from "../motion";
import { clamp01 } from "../math";
import { readLoadStats, startLoadStats } from "./loadStats";
import { createVoxelBuild } from "./voxelBuild";
import "./boot-loader.css";

const COUNT_CAP_SLACK = 100 / TIMELINE_FLOOR_MS;
const COUNT_PRE_CLIMAX_MAX = 0.99;
const outQuad = (t: number) => 1 - (1 - t) * (1 - t);

export function BootLoader() {
  const { combinedPct, climaxReady } = useAssembly();
  const [reveal, setReveal] = useState(false);
  const [gone, setGone] = useState(false);

  const liveRef = useRef({ combinedPct, climaxReady });
  liveRef.current = { combinedPct, climaxReady };
  const shownRef = useRef({ p: 0, n: 0 });
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      const { combinedPct: pct, climaxReady: done } = liveRef.current;
      let p: number;
      if (done) p = 1;
      else if (reducedMotion.value) p = Math.min(pct, COUNT_PRE_CLIMAX_MAX);
      else {
        const lin = Math.min(
          clamp01((performance.now() - t0) / TIMELINE_FLOOR_MS),
          pct + COUNT_CAP_SLACK,
        );
        p = COUNT_PRE_CLIMAX_MAX * outQuad(lin);
      }
      const n = done ? 100 : Math.floor(p * 100 + 1e-6);
      shownRef.current = { p, n };
      if (n >= 100) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    startLoadStats();
    const g = createVoxelBuild(stage, reducedMotion.value);
    let final: ReturnType<typeof readLoadStats> | null = null;
    let raf = 0;
    const loop = (now: number) => {
      const { p, n } = shownRef.current;
      if (n >= 100 && !final) final = readLoadStats();
      g.frame(now, p, n, final ?? readLoadStats());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      g.destroy();
    };
  }, []);

  useEffect(() => {
    if (!climaxReady) return;
    let heroReady = false;
    let holdDone = false;
    const maybe = () => {
      if (heroReady && holdDone) setReveal(true);
    };
    const onHero = () => {
      heroReady = true;
      maybe();
    };
    window.addEventListener("hero-composed", onHero);
    const holdT = window.setTimeout(() => {
      holdDone = true;
      maybe();
    }, HERO_HOLD_MS);
    const failsafe = window.setTimeout(() => setReveal(true), REVEAL_FAILSAFE_MS);
    return () => {
      window.removeEventListener("hero-composed", onHero);
      window.clearTimeout(holdT);
      window.clearTimeout(failsafe);
    };
  }, [climaxReady]);

  const revealStartSentRef = useRef(false);
  useEffect(() => {
    if (!reveal) return;
    if (!revealStartSentRef.current) {
      revealStartSentRef.current = true;
      window.dispatchEvent(new Event("loader-reveal-start"));
    }
    const t = window.setTimeout(() => {
      window.dispatchEvent(new Event("loader-revealed"));
      setGone(true);
    }, LOADER_FADE_MS);
    return () => window.clearTimeout(t);
  }, [reveal]);

  if (gone) return null;

  return (
    <div
      className={`boot-loader${reveal ? " is-complete" : ""}`}
      aria-hidden="true"
    >
      <div className="vbuild-stage" ref={stageRef} />
    </div>
  );
}
