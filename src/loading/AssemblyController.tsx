import { createContext, useContext, useEffect } from "react";
import { useAssemblyProgress } from "./useAssemblyProgress";
import {
  type AssemblyState,
  POST_REVEAL_HOLD_MS,
  UNLOCK_FAILSAFE_MS,
} from "./types";

const AssemblyCtx = createContext<AssemblyState | null>(null);

export function useAssembly(): AssemblyState {
  const v = useContext(AssemblyCtx);
  if (!v) throw new Error("AssemblyContext missing: wrap with <AssemblyProvider>");
  return v;
}

export function AssemblyProvider({ children }: { children: React.ReactNode }) {
  const state = useAssemblyProgress();

  useEffect(() => {
    let t = 0;
    const unlock = () => {
      t = window.setTimeout(() => {
        document.documentElement.classList.remove("loading-active");
      }, POST_REVEAL_HOLD_MS);
    };
    window.addEventListener("loader-revealed", unlock);
    return () => {
      window.removeEventListener("loader-revealed", unlock);
      if (t) window.clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    if (!state.climaxReady) return;
    const t = window.setTimeout(() => {
      document.documentElement.classList.remove("loading-active");
    }, UNLOCK_FAILSAFE_MS);
    return () => window.clearTimeout(t);
  }, [state.climaxReady]);

  useEffect(() => {
    const bs = document.getElementById("boot-screen");
    if (bs && bs.parentNode) bs.parentNode.removeChild(bs);
  }, []);

  return <AssemblyCtx.Provider value={state}>{children}</AssemblyCtx.Provider>;
}
