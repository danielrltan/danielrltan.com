import { G2_N } from "./corner";

export const G2_FROM_CIRCLE = (Math.SQRT2 - 1) / (Math.SQRT2 * (1 - Math.pow(2, -1 / G2_N)));

export const G2_ICON = { r: 0.14, rDetail: 0.09, rInner: 0.06, edge: 0.03, depth: 0.42, segs: 6, profileSegs: 4 } as const;

export const G2_PODIUM_R = 0.165;
export const G2_BLOCK_R = 0.11;
export const G2_VOXEL_R = 0.14;
export const G2_LOGO_CARD_R = 0.04;
