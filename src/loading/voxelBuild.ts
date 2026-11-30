import { fmtSec, type LoadStats } from "./loadStats";

export interface VoxelBuild {
  frame(now: number, p: number, n: number, s: LoadStats): void;
  destroy(): void;
}

const N = 3;
const RING: [number, number][] = [
  [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [0, 0],
];
const FACES = ["t", "f", "b", "l", "r", "u"];

function div(cls: string, parent: HTMLElement) {
  const e = document.createElement("div");
  e.className = cls;
  parent.appendChild(e);
  return e;
}
function textSlot(el: HTMLElement) {
  let last = "";
  return (s: string) => {
    if (s !== last) el.textContent = last = s;
  };
}

export function createVoxelBuild(host: HTMLElement, reduced: boolean): VoxelBuild {
  const root = div(`vbuild${reduced ? " is-reduced" : ""}`, host);
  const scene = div("vbuild__scene", root);
  const world = div("vbuild__world", scene);
  div("vbuild__floor", world);
  const cubes: HTMLElement[] = [];
  for (let y = 0; y < N; y++)
    for (const [x, z] of RING) {
      const c = div("vbuild__cube", world);
      c.style.setProperty("--x", String(x));
      c.style.setProperty("--y", String(y));
      c.style.setProperty("--z", String(z));
      for (const f of FACES) div(`vbuild__f vbuild__f--${f}`, c);
      cubes.push(c);
    }
  const pct = textSlot(div("vbuild__pct", root));
  const meta = div("vbuild__meta", root);
  const placed = textSlot(div("", meta));
  const time = textSlot(div("", meta));
  let on = 0;
  let t0 = -1;

  return {
    frame(now, p, n, s) {
      if (t0 < 0) t0 = now;
      const want = n >= 100 ? cubes.length : Math.min(cubes.length - 1, Math.floor(p * cubes.length));
      while (on < want) cubes[on++].classList.add("is-on");
      const yaw = reduced ? 38 : 38 + ((now - t0) / 1000) * 34;
      world.style.transform = `rotateX(-28deg) rotateY(${yaw.toFixed(2)}deg)`;
      pct(String(n));
      placed(`${on}/${cubes.length}`);
      time(fmtSec(s.elapsedMs));
    },
    destroy() {
      root.remove();
    },
  };
}
