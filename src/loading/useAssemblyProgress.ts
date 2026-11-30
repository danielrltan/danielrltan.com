import { useEffect, useRef, useState } from "react";
import {
  type AssemblyState,
  CLIMAX_DURATION_MS,
  HARD_CEILING_MS,
  LOADER_OUTRO_MS,
  POST_CLIMAX_HUD_FADE_MS,
  STABLE_FRAMES_REQUIRED,
  STABLE_FRAME_BUDGET_MS,
  STABLE_WAIT_TIMEOUT_MS,
  TIMELINE_FLOOR_MS,
} from "./types";

const STATE_UPDATE_INTERVAL_MS = 100;

export function useAssemblyProgress(): AssemblyState {
  const [state, setState] = useState<AssemblyState>({
    combinedPct: 0,
    climaxReady: false,
    loaderDone: false,
    climaxDone: false,
  });

  const startRef = useRef(performance.now());
  const pausedAtRef = useRef<number | null>(null);
  const pausedTotalRef = useRef(0);
  const stableFramesRef = useRef(0);
  const lastFrameRef = useRef(performance.now());
  const lastEmitRef = useRef(0);
  const lastClimaxReadyRef = useRef(false);
  const lastLoaderDoneRef = useRef(false);
  const lastClimaxDoneRef = useRef(false);
  const climaxStartRef = useRef<number | null>(null);
  const assetsReadyAtRef = useRef<number | null>(null);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        pausedAtRef.current = performance.now();
      } else if (pausedAtRef.current != null) {
        pausedTotalRef.current += performance.now() - pausedAtRef.current;
        pausedAtRef.current = null;
        lastFrameRef.current = performance.now();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const now = performance.now();
      const paused = pausedAtRef.current != null;

      const dt = now - lastFrameRef.current;
      lastFrameRef.current = now;
      if (!paused) {
        if (dt < STABLE_FRAME_BUDGET_MS) stableFramesRef.current++;
        else stableFramesRef.current = 0;
      }

      if (!paused) {
        const elapsed = now - startRef.current - pausedTotalRef.current;
        const combinedPct = Math.min(1, elapsed / TIMELINE_FLOOR_MS);

        const assetsReady = combinedPct >= 1;
        if (assetsReady && assetsReadyAtRef.current == null) {
          assetsReadyAtRef.current = now;
        }

        const smoothEnough =
          stableFramesRef.current >= STABLE_FRAMES_REQUIRED ||
          (assetsReadyAtRef.current != null &&
            now - assetsReadyAtRef.current >= STABLE_WAIT_TIMEOUT_MS);

        const hardCeiling = elapsed >= HARD_CEILING_MS;

        const climaxReady = (assetsReady && smoothEnough) || hardCeiling;

        if (climaxReady && climaxStartRef.current == null) {
          climaxStartRef.current = now;
        }
        const loaderDone =
          climaxStartRef.current != null &&
          now - climaxStartRef.current >= LOADER_OUTRO_MS;
        const climaxDone =
          climaxStartRef.current != null &&
          now - climaxStartRef.current >=
            CLIMAX_DURATION_MS + POST_CLIMAX_HUD_FADE_MS;

        const shouldEmit =
          now - lastEmitRef.current >= STATE_UPDATE_INTERVAL_MS ||
          (climaxReady && !lastClimaxReadyRef.current) ||
          (loaderDone && !lastLoaderDoneRef.current) ||
          (climaxDone && !lastClimaxDoneRef.current);

        if (shouldEmit) {
          lastEmitRef.current = now;
          lastClimaxReadyRef.current = climaxReady;
          lastLoaderDoneRef.current = loaderDone;
          lastClimaxDoneRef.current = climaxDone;
          setState({ combinedPct, climaxReady, loaderDone, climaxDone });
        }

        if (climaxDone) return;
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return state;
}
