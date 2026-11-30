export const SIG_CENTER_Y = 0.035;

export interface SigBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  height: number;
  narrow: boolean;
}

export function isNarrow(w: number): boolean {
  return w < 700;
}

export function sigHeightFrac(w: number, h: number, aspect: number): number {
  const narrow = isNarrow(w);
  const widthFrac = narrow ? 0.9 : 0.5;
  return Math.min(((w / h) * widthFrac) / aspect, narrow ? 0.34 : 0.5);
}

export function signatureBox(w: number, h: number, aspect: number): SigBox {
  const hf = sigHeightFrac(w, h, aspect);
  const wf = (hf * aspect * h) / w;
  const cy = 0.5 - SIG_CENTER_Y;
  const pad = hf * h * 0.1;
  return {
    left: (0.5 - wf * 0.5) * w,
    right: (0.5 + wf * 0.5) * w,
    top: (cy - hf * 0.5) * h - pad,
    bottom: (cy + hf * 0.5) * h + pad,
    height: hf * h,
    narrow: isNarrow(w),
  };
}
