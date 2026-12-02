import { NEUTRAL } from "./maps";

const SVG_NS = "http://www.w3.org/2000/svg";
const SG = "SourceGraphic";

const KEEP_R = "1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0";
const KEEP_G = "0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0";
const KEEP_B = "0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0";
const ORANGE_KEY = "0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 2.2 -3.2 -2.2 0 0";

export const LEVEL = { full: 0, noBloom: 1, noLens: 2, grain: 3 } as const;

export interface GraphSpec {
  level: number;
  W: number;
  H: number;
  T: number;
  cols: number;
  rows: number;
  S: number;
  fishURL: string;
  aberURL: string;
  snapURL: string;
  wakeURL: string;
  bloomSigma: number;
  bloomWide: number;
  bloomSuppress: number;
  bloomColor: readonly [number, number, number];
  bloomTable: string;
}

export interface Graph {
  aberR: SVGElement | null;
  aberB: SVGElement | null;
  bloomAlpha: SVGElement | null;
  lit: SVGElement | null;
  wake: SVGElement | null;
  sum: SVGElement | null;
  geo: SVGElement | null;
  out: SVGElement | null;
}

type Attrs = Record<string, string | number>;

function fe(parent: Element, tag: string, attrs: Attrs): SVGElement {
  const el = document.createElementNS(SVG_NS, tag) as SVGElement;
  for (const k in attrs) el.setAttribute(k, String(attrs[k]));
  parent.appendChild(el);
  return el;
}

export const EMPTY_GRAPH: Graph = {
  aberR: null,
  aberB: null,
  bloomAlpha: null,
  lit: null,
  wake: null,
  sum: null,
  geo: null,
  out: null,
};

export function buildGraph(filter: SVGElement, g: GraphSpec): Graph {
  while (filter.firstChild) filter.removeChild(filter.firstChild);
  if (g.level >= LEVEL.grain) return EMPTY_GRAPH;

  const full = { x: 0, y: 0, width: g.W, height: g.H, preserveAspectRatio: "none" };
  const disp = { xChannelSelector: "R", yChannelSelector: "G" };

  fe(filter, "feImage", { ...full, href: g.aberURL, result: "amr" });
  const aberR = fe(filter, "feDisplacementMap", { ...disp, in: SG, in2: "amr", scale: 0, result: "rs" });
  fe(filter, "feImage", { ...full, href: g.aberURL, result: "amb" });
  const aberB = fe(filter, "feDisplacementMap", { ...disp, in: SG, in2: "amb", scale: 0, result: "bs" });
  fe(filter, "feColorMatrix", { in: "rs", type: "matrix", values: KEEP_R, result: "r" });
  fe(filter, "feColorMatrix", { in: SG, type: "matrix", values: KEEP_G, result: "g" });
  fe(filter, "feColorMatrix", { in: "bs", type: "matrix", values: KEEP_B, result: "b" });
  fe(filter, "feComposite", { in: "r", in2: "g", operator: "arithmetic", k1: 0, k2: 1, k3: 1, k4: 0, result: "rg" });
  fe(filter, "feComposite", { in: "rg", in2: "b", operator: "arithmetic", k1: 0, k2: 1, k3: 1, k4: 0, result: "ab" });

  let bloomAlpha: SVGElement | null = null;
  let lit: SVGElement | null = null;
  if (g.level === LEVEL.full) {
    fe(filter, "feColorMatrix", { in: SG, type: "matrix", values: ORANGE_KEY, result: "key" });
    fe(filter, "feGaussianBlur", { in: "key", stdDeviation: g.bloomSigma, result: "spread" });
    const ct = fe(filter, "feComponentTransfer", { in: "spread", result: "glow" });
    const [r, gr, b] = g.bloomColor;
    fe(ct, "feFuncR", { type: "table", tableValues: `${r} ${r}` });
    fe(ct, "feFuncG", { type: "table", tableValues: `${gr} ${gr}` });
    fe(ct, "feFuncB", { type: "table", tableValues: `${b} ${b}` });
    bloomAlpha = fe(ct, "feFuncA", { type: "table", tableValues: g.bloomTable });
    fe(filter, "feColorMatrix", { in: SG, type: "matrix", values: ORANGE_KEY, result: "key2" });
    fe(filter, "feGaussianBlur", { in: "key2", stdDeviation: g.bloomWide, result: "wide" });
    fe(filter, "feComposite", {
      in: "glow",
      in2: "wide",
      operator: "arithmetic",
      k1: -g.bloomSuppress,
      k2: 1,
      k3: 0,
      k4: 0,
      result: "halo",
    });
    lit = fe(filter, "feComposite", { in: "halo", in2: SG, operator: "over", result: "lit" });
  }

  const lens = g.level < LEVEL.noLens;
  if (lens) fe(filter, "feImage", { ...full, href: g.fishURL, result: "fmap" });
  fe(filter, "feImage", { x: 0, y: 0, width: g.T, height: g.T, href: g.snapURL, result: "snapt" });
  fe(filter, "feTile", { in: "snapt", result: "snap" });
  const wake = fe(filter, "feImage", {
    x: 0,
    y: 0,
    width: g.cols * g.T,
    height: g.rows * g.T,
    preserveAspectRatio: "none",
    href: g.wakeURL,
    result: "smear",
  });
  fe(filter, "feDisplacementMap", { ...disp, in: "smear", in2: "snap", scale: g.T, result: "wmap" });

  let sum: SVGElement | null = null;
  if (lens) {
    sum = fe(filter, "feComposite", {
      in: "wmap",
      in2: "fmap",
      operator: "arithmetic",
      k1: 0,
      k2: 1,
      k3: 1,
      k4: -NEUTRAL,
      result: "map",
    });
  }
  const geo = fe(filter, "feDisplacementMap", {
    ...disp,
    in: lit ? "lit" : SG,
    in2: lens ? "fmap" : "wmap",
    scale: lens ? 0 : g.S,
    result: "geo",
  });
  let out: SVGElement | null = null;
  if (!lens) {
    const merge = fe(filter, "feMerge", { result: "out" });
    out = fe(merge, "feMergeNode", { in: "geo" });
  }
  return { aberR, aberB, bloomAlpha, lit, wake, sum, geo, out };
}
