export const MAC_BEATS = {
  entryEnd: 0.24,
  orbitStart: 0,
  orbitEnd: 1.765,
  dissolveStart: 1.35,
  dissolveEnd: 1.7,
  headFadeStart: 1.35,
  headFadeEnd: 1.55,
  floatClickEnd: 1.4,
  spinSettleStart: 1.4,
  spinSettleEnd: 1.62,
  dollyStart: 1.4,
  dollyEnd: 2.1,
  descentStart: 1.44,
  descentEnd: 2.04,
  bootStart: 1.98,
  bootEnd: 2.25,
  canOpenEps: 0.005,
  powerOffLead: 0.18,
  powerOffTail: 0.02,
  dotFadeLead: 0.06,
} as const;

export const MAC_CINE_END_DEFAULT = 3.4;

export const macLandedC = (end: number) =>
  (MAC_BEATS.bootEnd + (end - MAC_BEATS.powerOffLead)) / 2;

export const macJumpProgress = (end: number) =>
  end > 1 ? (macLandedC(end) - 1) / (end - 1) : 0;

export type MacBeat = "orbit" | "land" | "landed" | "poweroff";
export function macBeat(c: number, end: number): MacBeat {
  if (c < MAC_BEATS.floatClickEnd) return "orbit";
  if (c < MAC_BEATS.bootEnd) return "land";
  if (c < end - MAC_BEATS.powerOffLead) return "landed";
  return "poweroff";
}

export interface MacCine {
  c: number;
  end: number;
  live: boolean;
  wake: (() => void) | null;
}
