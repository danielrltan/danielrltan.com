export const NEUTRAL = 128 / 255;

type Texel = (i: number, j: number, px: Uint8ClampedArray, o: number) => void;

function paint(w: number, h: number, texel: Texel): string {
  const c = document.createElement("canvas");
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const im = ctx.createImageData(c.width, c.height);
  const px = im.data;
  for (let j = 0; j < c.height; j++) {
    for (let i = 0; i < c.width; i++) {
      const o = (j * c.width + i) * 4;
      texel(i, j, px, o);
      px[o + 3] = 255;
    }
  }
  ctx.putImageData(im, 0, 0);
  return c.toDataURL("image/png");
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function fisheyeMap(W: number, H: number, k: number, S: number): string {
  const mw = Math.ceil(W / 8);
  const mh = Math.ceil(H / 8);
  const aspect = W / H;
  const len = Math.hypot(aspect, 1);
  const sx = aspect / len;
  const sy = 1 / len;
  const norm = 1 + k;
  return paint(mw, mh, (i, j, px, o) => {
    const u = (i + 0.5) / mw;
    const v = (j + 0.5) / mh;
    const x = (u - 0.5) * 2 * sx;
    const y = (v - 0.5) * 2 * sy;
    const g = (1 + k * (x * x + y * y)) / norm;
    const dx = ((x * g) / sx / 2 + 0.5 - u) * W;
    const dy = ((y * g) / sy / 2 + 0.5 - v) * H;
    px[o] = Math.round((NEUTRAL + dx / S) * 255);
    px[o + 1] = Math.round((NEUTRAL + dy / S) * 255);
    px[o + 2] = 0;
  });
}

export function aberrationMap(W: number, H: number): string {
  const mw = Math.ceil(W / 8);
  const mh = Math.ceil(H / 8);
  return paint(mw, mh, (i, j, px, o) => {
    const u = (i + 0.5) / mw;
    const v = (j + 0.5) / mh;
    const w = 1 + (smoothstep(0.15, 0.75, Math.hypot(u - 0.5, v - 0.5)) - 1) * 0.7;
    const y = v * H;
    const e = Math.min(1, Math.max(0, (Math.min(y, H - y) - 8) / 10));
    px[o] = 128;
    px[o + 1] = Math.round((0.5 + 0.5 * w * e) * 255);
    px[o + 2] = 0;
  });
}

export function snapTileMap(T: number, dpr: number): string {
  const n = Math.max(1, Math.round(T * dpr));
  return paint(n, n, (i, j, px, o) => {
    px[o] = Math.round(255 * (0.5 + (T / 2 - (i + 0.5) / dpr) / T));
    px[o + 1] = Math.round(255 * (0.5 + (T / 2 - (j + 0.5) / dpr) / T));
    px[o + 2] = 0;
  });
}

export function noiseTile(size: number, chroma: number): string {
  return paint(size, size, (_i, _j, px, o) => {
    const mono = Math.random();
    px[o] = Math.round((mono * (1 - chroma) + Math.random() * chroma) * 255);
    px[o + 1] = Math.round((mono * (1 - chroma) + Math.random() * chroma) * 255);
    px[o + 2] = Math.round((mono * (1 - chroma) + Math.random() * chroma) * 255);
  });
}
