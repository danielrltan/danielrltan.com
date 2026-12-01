export const BAYER4: readonly number[] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const mod = (a: number, n: number) => ((a % n) + n) % n;

export const bayer4 = (i: number, j: number) => BAYER4[mod(j, 4) * 4 + mod(i, 4)]!;

type RGB = readonly [number, number, number];
export interface CellMaskOpts {
  w: number;
  h: number;
  cell: number;
  color: RGB;
  white?: RGB;
  state: (i: number, j: number) => 0 | 1 | 2;
}

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x0a0b0c0d]).buffer)[0] === 0x0d;
const pack = ([r, g, b]: RGB) =>
  LITTLE_ENDIAN ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;

interface MaskBuf {
  img: ImageData;
  u32: Uint32Array;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}
const bufs = new Map<string, MaskBuf>();
function maskBuf(cols: number, rows: number): MaskBuf | null {
  const key = `${cols}x${rows}`;
  let b = bufs.get(key);
  if (b) return b;
  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const img = ctx.createImageData(cols, rows);
  b = { img, u32: new Uint32Array(img.data.buffer), canvas, ctx };
  if (bufs.size >= 4) bufs.delete(bufs.keys().next().value!);
  bufs.set(key, b);
  return b;
}

export function cellMask(ctx: CanvasRenderingContext2D, opts: CellMaskOpts): void {
  const { w, h, cell, state } = opts;
  if (!(cell > 0) || !(w > 0) || !(h > 0)) return;
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  const b = maskBuf(cols, rows);
  if (!b) return;
  const cover = pack(opts.color);
  const white = pack(opts.white ?? [255, 255, 255]);
  const u32 = b.u32;
  let k = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++, k++) {
      const s = state(i, j);
      u32[k] = s === 1 ? cover : s === 2 ? white : 0;
    }
  }
  b.ctx.putImageData(b.img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(b.canvas, 0, 0, cols * cell, rows * cell);
  ctx.restore();
}
