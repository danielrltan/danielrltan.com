export const LEVEL = { full: 0, noBloom: 1, noLens: 2, grain: 3 } as const;

export type Level = (typeof LEVEL)[keyof typeof LEVEL];

const LEVELS: readonly Level[] = [LEVEL.full, LEVEL.noBloom, LEVEL.noLens, LEVEL.grain];

export function toLevel(n: number): Level {
  if (!Number.isFinite(n)) return LEVEL.full;
  return LEVELS[Math.min(LEVEL.grain, Math.max(LEVEL.full, Math.round(n)))];
}
