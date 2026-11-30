import { DUR, toMs } from "../motion";

export interface AssemblyState {
  combinedPct: number;
  climaxReady: boolean;
  loaderDone: boolean;
  climaxDone: boolean;
}

export const TIMELINE_FLOOR_MS = 1200;
export const STABLE_FRAMES_REQUIRED = 18;
export const STABLE_FRAME_BUDGET_MS = 22;
export const LOADER_OUTRO_MS = 440;
export const UNLOCK_FAILSAFE_MS = 5000;
export const HERO_HOLD_MS = 500;
export const LOADER_FADE_MS = toMs(DUR.slow);
export const REVEAL_FAILSAFE_MS = 2600;
export const POST_REVEAL_HOLD_MS = 400;
export const STABLE_WAIT_TIMEOUT_MS = 600;
export const HARD_CEILING_MS = 15000;
export const CLIMAX_DURATION_MS = 400;
export const POST_CLIMAX_HUD_FADE_MS = 320;
