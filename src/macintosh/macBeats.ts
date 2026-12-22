export const MAC_BEATS = {
  entryEnd: 0.24,
  orbitStart: 0,
  orbitEnd: 1.4,
  dissolveStart: 1.18,
  dissolveEnd: 1.37,
  headFadeStart: 1.18,
  headFadeEnd: 1.29,
  floatClickEnd: 1.2,
  spinSettleStart: 1.2,
  spinSettleEnd: 1.32,
  dollyStart: 1.2,
  dollyEnd: 1.57,
  descentStart: 1.22,
  descentEnd: 1.54,
  bootStart: 1.5,
  bootEnd: 1.65,
  canOpenEps: 0.005,
  powerOffLead: 0.18,
  powerOffTail: 0.02,
  dotFadeLead: 0.06,
} as const;

export const MAC_CINE_END_DEFAULT = 2.8;

export const CRT_LAYOUT = {
  titleBarFrac: 0.135,
  padFrac: 0.06,
  backWFrac: 0.16,
  backHFrac: 0.56,
  mediaWFrac: 0.37,
  contentTopFrac: 0.225,
  contentBottomFrac: 0.915,
} as const;

export const CRT_TEX_H = 640;
export const CRT_TEX_W = Math.round((CRT_TEX_H * 780) / 550);

export const CRT_RADII = {
  frame: 26,
  panel: 19,
  row: 13,
  thumb: 13,
} as const;

export const CRT_PIC_R = 0.1;

export const CRT_OVERSCAN = 1.04;

export const CRT_BARREL = 0.12;

export function crtQuadToTex(u: number, v: number): [number, number] {
  const cx = u - 0.5;
  const cy = v - 0.5;
  const k = 1 + CRT_BARREL * (cx * cx + cy * cy);
  return [0.5 + cx * k, 0.5 + cy * k];
}

export function crtTexToQuad(u: number, v: number): [number, number] {
  const tx = u - 0.5;
  const ty = v - 0.5;
  let cx = tx;
  let cy = ty;
  for (let i = 0; i < 6; i++) {
    const k = 1 + CRT_BARREL * (cx * cx + cy * cy);
    cx = tx / k;
    cy = ty / k;
  }
  return [0.5 + cx, 0.5 + cy];
}

export const CRT_PIC_HALF = crtTexToQuad(1, 0.5)[0] - 0.5;

export const macLandedC = (end: number) =>
  (MAC_BEATS.bootEnd + (end - MAC_BEATS.powerOffLead)) / 2;

export const macJumpProgress = (end: number) =>
  end > 1 ? (macLandedC(end) - 1) / (end - 1) : 0;

export interface MacCine {
  c: number;
  end: number;
  live: boolean;
  wake: (() => void) | null;
}
