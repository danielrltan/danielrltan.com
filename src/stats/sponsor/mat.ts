// King of the Court's logo on the end mat, ported from Poddle's web/billboard-mat.js (drawMat; poddle NOTES 358, 388, 510). Here
// always `flat` (the mat seen from straight above, as the old sponsor admin showed it): transparent but for the logo, always in its
// own colours as uploaded (NOTES 1061), and the "sponsored" tag in the word's cream. 1024 px wide at the mat's 3.75 x 1.08 m shape.
import { FLOOR_WORD } from "./boards";
import { clipOuter, place, type Fit } from "./logoFit";

const TW = 1024, TH = Math.round((TW * FLOOR_WORD.d) / FLOOR_WORD.w);

export function drawMat(c: HTMLCanvasElement, img: CanvasImageSource & { width: number; height: number }, fit: Fit = null, col = FLOOR_WORD.col) {
  c.width = TW;
  c.height = TH;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, TW, TH);
  const outer = { x: -TW * 0.49, y: -TH * 0.47, w: TW * 0.98, h: TH * 0.94 };
  const P = place({ x: -TW * 0.47, y: -TH * 0.41, w: TW * 0.94, h: TH * 0.82 }, img.width, img.height, fit, outer);
  g.save();
  g.translate(TW / 2, TH / 2);
  clipOuter(g, outer);
  g.drawImage(img, P.x, P.y, P.w, P.h); // as uploaded
  g.restore();
  g.globalAlpha = 0.8;
  g.fillStyle = col;
  g.font = `600 ${Math.round(TH * 0.13)}px Arial, sans-serif`;
  g.textAlign = "right";
  g.textBaseline = "alphabetic";
  g.fillText("sponsored", TW - 18, TH - 14);
  return c;
}
