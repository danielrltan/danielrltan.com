import { HL } from "./hairline/kernel.js";
import { boot } from "./hairline/boot.js";

export interface BootScene {
  frame(p: number, n: number): void;
  destroy(): void;
}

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

export function createBootScene(host: HTMLElement): BootScene {
  const root = div("bscene", host);
  const fig = div("bscene__fig", root);
  HL.inject(document);
  fig.setAttribute("data-hairline", boot.name);
  const svg = HL.mk("svg", { viewBox: "0 0 400 320", "aria-hidden": "true" }, fig);
  const handle = boot.mount({ stage: fig, svg, read: { textContent: null } }, 0);
  const pct = textSlot(div("bscene__pct", root));
  let shown = -1;

  return {
    frame(p, n) {
      const v = Math.round(Math.min(1, Math.max(0, p)) * 1000) / 10;
      if (v !== shown) {
        shown = v;
        handle.set(v);
      }
      pct(String(n));
    },
    destroy() {
      handle.destroy();
      root.remove();
    },
  };
}
