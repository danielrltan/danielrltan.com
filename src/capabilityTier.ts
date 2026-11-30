import { useState } from "react";
import { MQ, matches } from "./motion";

export type Tier = "low" | "standard" | "high";

const ORDER: Tier[] = ["low", "standard", "high"];
const rank = (t: Tier) => ORDER.indexOf(t);
const lowerOf = (a: Tier, b: Tier): Tier => (rank(a) <= rank(b) ? a : b);

const STORE_KEY = "perfTier";

function readPersistedDemote(): Tier | null {
  try {
    const s = sessionStorage.getItem(STORE_KEY);
    return s === "low" || s === "standard" || s === "high" ? (s as Tier) : null;
  } catch {
    return null;
  }
}

function rendererString(): string | null {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl") ||
      c.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return null;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const raw = dbg
      ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return typeof raw === "string" ? raw : null;
  } catch {
    return null;
  }
}

function isWeakRenderer(r: string): boolean {
  const s = r.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|microsoft basic render|software/.test(s))
    return true;
  if (/intel/.test(s)) {
    if (/iris/.test(s)) return false;
    if (/uhd graphics 6[2-5]0/.test(s)) return false;
    const afterHd = s.split("hd graphics")[1] ?? "";
    if (/\bhd graphics\b/.test(s) && !/\d/.test(afterHd.slice(0, 6))) return true;
    if (/hd graphics [3-5]\d{3}/.test(s)) return true;
    if (/(hd|uhd) graphics 5\d{2}/.test(s)) return true;
    if (/uhd graphics 60[05]/.test(s)) return true;
  }
  if (/adreno \(tm\) [2-5]\d{2}/.test(s)) return true;
  if (/mali-t\d{3}/.test(s)) return true;
  if (/mali-4\d{2}/.test(s)) return true;
  if (/powervr (sgx|rogue)/.test(s)) return true;
  return false;
}

let touchPrimaryCache: boolean | null = null;

export function isTouchPrimary(): boolean {
  if (touchPrimaryCache !== null) return touchPrimaryCache;
  touchPrimaryCache = matches(MQ.touchPrimary);
  return touchPrimaryCache;
}

function probe(): Tier {
  if (typeof navigator === "undefined" || typeof window === "undefined")
    return "standard";

  try {
    const o = new URLSearchParams(window.location.search).get("tier");
    if (o === "low" || o === "standard" || o === "high") return o as Tier;
  } catch {
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency || 0;
  const mem = nav.deviceMemory;
  const dpr = window.devicePixelRatio || 1;

  const touchPrimary = isTouchPrimary();

  let tier: Tier = "standard";

  if (cores >= 8 && (mem === undefined || mem >= 8) && dpr <= 2) tier = "high";

  if (!touchPrimary && cores > 0 && cores <= 4) tier = "low";
  if (mem !== undefined && mem <= (touchPrimary ? 2 : 4)) tier = "low";

  if (tier !== "low") {
    const r = rendererString();
    if (r && isWeakRenderer(r)) tier = "low";
  }

  const persisted = readPersistedDemote();
  if (persisted) tier = lowerOf(tier, persisted);

  return tier;
}

let cached: Tier | null = null;

export function initTier(): Tier {
  if (cached) return cached;
  cached = probe();
  try {
    document.documentElement.setAttribute("data-tier", cached);
  } catch {
  }
  return cached;
}

export function getTier(): Tier {
  return cached ?? initTier();
}

export function isLowTier(): boolean {
  return getTier() === "low";
}

export function demoteTier(): Tier {
  const cur = getTier();
  const next = ORDER[Math.max(0, rank(cur) - 1)]!;
  if (next !== cur) {
    cached = next;
    try {
      document.documentElement.setAttribute("data-tier", next);
    } catch {
    }
  }
  try {
    sessionStorage.setItem(STORE_KEY, next);
  } catch {
  }
  return next;
}

export function useTier(): Tier {
  const [t] = useState(getTier);
  return t;
}
