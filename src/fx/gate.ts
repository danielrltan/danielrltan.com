import { isLowTier } from "../capabilityTier";
import { LEVEL } from "./graph";

export type FxMode = "off" | "force" | "auto";

const STORE_KEY = "ccfxLevel";

export function readFxMode(): FxMode {
  if (typeof window === "undefined") return "off";
  try {
    const v = new URLSearchParams(window.location.search).get("fx");
    if (v === "0") return "off";
    if (v === "1") return "force";
  } catch {
    return "auto";
  }
  return "auto";
}

type BrandNavigator = Navigator & { userAgentData?: { brands?: { brand: string }[] } };

export function isChromium(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as BrandNavigator;
  const ua = nav.userAgent || "";
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1);
  if (ios || /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)) return false;
  const brands = nav.userAgentData?.brands;
  if (brands && brands.length > 0) return brands.some((b) => /chromium/i.test(b.brand));
  if (/Firefox\//.test(ua)) return false;
  return /Chrome\/|Chromium\/|Edg\//.test(ua);
}

function supportsBackdropUrl(): boolean {
  try {
    return typeof CSS !== "undefined" && CSS.supports("backdrop-filter", "url(#a)");
  } catch {
    return false;
  }
}

export function readStoredLevel(): number {
  try {
    const n = Number(sessionStorage.getItem(STORE_KEY));
    return Number.isInteger(n) && n >= LEVEL.full && n <= LEVEL.grain ? n : LEVEL.full;
  } catch {
    return LEVEL.full;
  }
}

export function storeLevel(level: number): void {
  try {
    sessionStorage.setItem(STORE_KEY, String(level));
  } catch {
    return;
  }
}

export function initialLevel(mode: FxMode): number {
  if (mode === "force") return LEVEL.full;
  if (!isChromium() || !supportsBackdropUrl()) return LEVEL.grain;
  if (isLowTier()) return LEVEL.grain;
  return readStoredLevel();
}
