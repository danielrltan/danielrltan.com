import * as THREE from "three";
import { g2RoundRectPath } from "../g2";
import keypadSpec from "./keypadSpec.json";

export const COPIED = {
  email: "hello@danielrltan.com",
  text: "copied!",
  size: 32,
  hold: 1.4,
  bump: 0.375,
};

const REF_W = 179;
const REF_H = 110;
const TEX_W = 1000;
const TEX_H = 616;
const INSET = 5;
const PANEL_W = keypadSpec.display.w - 2 * keypadSpec.display.inset;
const CLIP_R = keypadSpec.display.panelCorner * (REF_W / PANEL_W) - INSET;
const FLICKER_IN = 0.14;
const FLICKER_OUT = 0.16;

const ENVELOPE: [number, number][] = (() => {
  const out: [number, number][] = [];
  for (let y = 0; y < 9; y++)
    for (let x = 0; x < 13; x++) {
      const v = Math.round(Math.abs(x - 6) * (5 / 6));
      if (y > 0 && y < 8 && x > 0 && x < 12 && y === 5 - v) continue;
      out.push([x - 6.5, y - 4.5]);
    }
  return out;
})();

let fontReady: Promise<unknown> | null = null;
export function loadCopiedFont() {
  fontReady ??= document.fonts.load(`700 ${COPIED.size}px "Offbit"`).catch(() => {});
  return fontReady;
}

export function makeCopiedTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = TEX_W;
  cv.height = TEX_H;
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  drawCopied(cv.getContext("2d")!);
  tex.needsUpdate = true;
  return tex;
}

function drawCopied(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#060607";
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  ctx.save();
  ctx.scale(TEX_W / REF_W, TEX_H / REF_H);
  ctx.beginPath();
  g2RoundRectPath(ctx, INSET, INSET, REF_W - 2 * INSET, REF_H - 2 * INSET, CLIP_R);
  ctx.clip();

  const f = COPIED.size;
  ctx.font = `700 ${f}px Offbit, monospace`;
  const tw = ctx.measureText(COPIED.text).width;
  const cell = (f * 0.56) / 9;
  const iw = 13 * cell;
  const gap = f * 0.32;
  const x0 = REF_W / 2 - (iw + gap + tw) / 2;
  const cy = REF_H / 2;
  ctx.shadowColor = "rgba(255,255,255,.75)";
  ctx.shadowBlur = 17;
  ctx.fillStyle = "#f2f2f2";
  for (const [x, y] of ENVELOPE) ctx.fillRect(x0 + iw / 2 + x * cell, cy + y * cell, cell * 0.86, cell * 0.86);
  ctx.textBaseline = "middle";
  ctx.fillText(COPIED.text, x0 + iw + gap, cy + f * 0.04);
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = "#000";
  for (let y = 6; y < REF_H - 6; y += 2.6) ctx.fillRect(5, y, REF_W - 10, 0.9);
  ctx.restore();
}

export function copiedVisible(t: number, reduced: boolean): boolean | null {
  const end = COPIED.hold;
  if (t > end + FLICKER_OUT) return null;
  if (reduced) return t <= end;
  const strobe = (k: number) => Math.floor(k * 7) % 2 === 0;
  if (t < FLICKER_IN) return strobe(t / FLICKER_IN);
  if (t > end) return strobe((t - end) / FLICKER_OUT) && (t - end) / FLICKER_OUT < 0.85;
  return true;
}
