import { useEffect } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SEAM_MQ, reducedMotion } from "../motion";
import { onScrollJump } from "../scroll";
import { refreshScrollOnLoaderLift, requestScrollRefresh } from "../portfolio/scrollRefresh";
import { clamp01 } from "./curves";

gsap.registerPlugin(ScrollTrigger);

export type SeamId =
  | "hero-about"
  | "about-projects"
  | "projects-work"
  | "work-play"
  | "play-honours"
  | "honours-recents"
  | "recents-contact"
  | "contact-footer"
  | (string & {});

export interface SeamCtx {
  vw: number;
  vh: number;
  dir: 1 | -1;
  len: number;
  jumping: boolean;
}

export interface SeamDef {
  id: SeamId;
  trigger: () => Element | null;
  start: string | ((st: ScrollTrigger) => number);
  end: string | ((st: ScrollTrigger) => number);
  when?: () => boolean;
  measure?: (ctx: SeamCtx) => void;
  render: (p: number, ctx: SeamCtx) => void;
  cross?: { at: number; down?: () => void; up?: () => void }[];
  activate?: (on: boolean) => void;
  final: () => void;
  reset?: () => void;
  fallback?: () => () => void;
}

type SeamMode = "scroll" | "fallback" | "final";
interface SeamMirror {
  p: number;
  active: boolean;
  mode: SeamMode;
}

declare global {
  interface Window {
    __seams?: Record<string, SeamMirror>;
  }
}

export function mountSeam(def: SeamDef): () => void {
  if (typeof window === "undefined") return () => {};
  const when = def.when ?? SEAM_MQ.desk;
  const ctx: SeamCtx = { vw: window.innerWidth, vh: window.innerHeight, dir: 1, len: 0, jumping: false };
  const mirror: SeamMirror = { p: 0, active: false, mode: "final" };
  (window.__seams ??= {})[def.id] = mirror;

  const crosses = (def.cross ?? []).slice().sort((a, b) => a.at - b.at);
  let latched: boolean[] = crosses.map(() => false);
  let primed = false;
  let pending: Array<() => void> = [];
  let flushQueued = false;
  const flush = () => {
    flushQueued = false;
    const run = pending;
    pending = [];
    run.forEach((f) => f());
  };

  let st: ScrollTrigger | null = null;
  let undoFallback: (() => void) | null = null;
  let lastKey = NaN;
  let lastP = NaN;

  const runCrosses = (p: number) => {
    if (!crosses.length) return;
    if (!primed || ctx.jumping) {
      latched = crosses.map((c) => p >= c.at);
      primed = true;
      return;
    }
    const forward = !(p < lastP);
    const order = forward ? crosses.map((_, i) => i) : crosses.map((_, i) => crosses.length - 1 - i);
    for (const i of order) {
      const c = crosses[i]!;
      const now = p >= c.at;
      if (now === latched[i]) continue;
      latched[i] = now;
      const f = now ? c.down : c.up;
      if (f) pending.push(f);
    }
    if (pending.length && !flushQueued) {
      flushQueued = true;
      queueMicrotask(flush);
    }
  };

  const apply = (p: number, force = false) => {
    const key = Math.round(p * ctx.len);
    if (!force && key === lastKey) return;
    lastKey = key;
    runCrosses(p);
    lastP = p;
    mirror.p = p;
    def.render(p, ctx);
  };

  const fromTrigger = (self: ScrollTrigger, force = false) => {
    ctx.dir = self.direction < 0 ? -1 : 1;
    ctx.len = Math.max(0, self.end - self.start);
    apply(clamp01(self.progress), force);
  };
  const onLive = (self: ScrollTrigger) => fromTrigger(self);

  const desired = (): SeamMode => {
    if (reducedMotion.value) return "final";
    if (when()) return "scroll";
    return def.fallback ? "fallback" : "final";
  };

  const build = () => {
    const mode = desired();
    mirror.mode = mode;
    if (mode === "final") {
      def.reset?.();
      def.final();
      return;
    }
    if (mode === "fallback") {
      undoFallback = def.fallback!();
      return;
    }
    const el = def.trigger();
    if (!el) {
      mirror.mode = "final";
      def.final();
      return;
    }
    st = ScrollTrigger.create({
      id: `seam:${def.id}`,
      trigger: el,
      start: def.start,
      end: def.end,
      invalidateOnRefresh: true,
      onRefreshInit: () => {
        ctx.vw = window.innerWidth;
        ctx.vh = window.innerHeight;
        def.measure?.(ctx);
        lastKey = NaN;
      },
      onRefresh: (self) => fromTrigger(self, true),
      onUpdate: onLive,
      onEnter: onLive,
      onLeave: onLive,
      onEnterBack: onLive,
      onLeaveBack: onLive,
      onToggle: (self) => {
        mirror.active = self.isActive;
        def.activate?.(self.isActive);
      },
    });
  };

  const teardown = () => {
    if (st) {
      st.kill();
      st = null;
    }
    if (mirror.active) {
      mirror.active = false;
      def.activate?.(false);
    }
    if (undoFallback) {
      const u = undoFallback;
      undoFallback = null;
      u();
    }
    def.reset?.();
    pending = [];
    primed = false;
    lastKey = NaN;
    lastP = NaN;
  };

  const onGateChange = () => {
    if (desired() === mirror.mode) return;
    teardown();
    build();
    requestScrollRefresh();
  };

  const offJump = onScrollJump((e) => {
    if (e.phase !== "end" || e.mode !== "cut") return;
    pending = [];
    if (!st) return;
    const len = Math.max(0, st.end - st.start);
    const p = len > 0 ? clamp01((st.scroll() - st.start) / len) : st.scroll() >= st.end ? 1 : 0;
    ctx.len = len;
    ctx.jumping = true;
    try {
      apply(p, true);
    } finally {
      ctx.jumping = false;
    }
  });
  const offRm = reducedMotion.subscribe(onGateChange);
  const mqls = SEAM_MQ.queries.map((q) => window.matchMedia(q));
  mqls.forEach((m) => m.addEventListener("change", onGateChange));
  const offLift = refreshScrollOnLoaderLift();

  build();

  return () => {
    offJump();
    offRm();
    mqls.forEach((m) => m.removeEventListener("change", onGateChange));
    offLift();
    teardown();
    if (window.__seams?.[def.id] === mirror) delete window.__seams[def.id];
  };
}

export function useSeam(def: SeamDef | null, deps: unknown[]): void {
  useEffect(() => {
    if (!def) return;
    return mountSeam(def);
  }, deps);
}
