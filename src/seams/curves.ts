import { clamp01 } from "../math";

export { ease } from "../motion";
export { clamp01 };

export const seg = (p: number, a: number, b: number) =>
  b === a ? (p >= b ? 1 : 0) : clamp01((p - a) / (b - a));

export const smooth = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const BACK_SOFT = 1.25;
export const outBackSoft = (t: number) => {
  const x = clamp01(t) - 1;
  return 1 + (BACK_SOFT + 1) * x * x * x + BACK_SOFT * x * x;
};
