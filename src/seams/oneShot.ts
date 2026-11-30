import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { onScrollJump } from "../scroll";

gsap.registerPlugin(ScrollTrigger);

export function oneShot(opts: {
  el: Element;
  line?: number;
  edge?: "top" | "center";
  play: (dir: 1 | -1) => Animation | Promise<void> | void;
  rearm?: "leave-back" | "leave";
  snap?: (dir: 1 | -1) => void;
}): () => void {
  const line = opts.line ?? 0.7;
  const edge = opts.edge ?? "top";
  const rearmOnLeave = opts.rearm === "leave";

  let state: 0 | 1 = 0;
  let queued: 1 | -1 | null = null;
  let current: Animation | null = null;

  const asAnim = (r: unknown): Animation | null =>
    r && typeof (r as Animation).finish === "function" ? (r as Animation) : null;
  const snapTo = (dir: 1 | -1) => {
    current?.finish();
    current = null;
    if (opts.snap) opts.snap(dir);
    else asAnim(opts.play(dir))?.finish();
  };
  const flush = () => {
    if (queued === null) return;
    const d = queued;
    queued = null;
    current = asAnim(opts.play(d));
  };
  let primed = false;
  const request = (dir: 1 | -1) => {
    const want = dir === 1 ? 1 : 0;
    if (!primed) {
      primed = true;
      state = want;
      if (dir === 1) snapTo(1);
      return;
    }
    if (want === state) return;
    state = want;
    queued = dir;
    queueMicrotask(flush);
  };

  const sideOf = (t: ScrollTrigger): 1 | -1 => {
    const s = t.scroll();
    return s >= t.start && (!rearmOnLeave || s <= t.end) ? 1 : -1;
  };
  const st = ScrollTrigger.create({
    trigger: opts.el,
    start: `${edge} ${line * 100}%`,
    end: rearmOnLeave ? "bottom top" : undefined,
    onEnter: () => request(1),
    onLeaveBack: () => request(-1),
    onLeave: rearmOnLeave ? () => request(-1) : undefined,
    onEnterBack: rearmOnLeave ? () => request(1) : undefined,
    onRefresh: (self) => {
      if (!primed) request(sideOf(self));
    },
  });

  const offJump = onScrollJump((e) => {
    if (e.phase !== "end" || e.mode !== "cut") return;
    primed = true;
    const d = sideOf(st);
    const want = d === 1 ? 1 : 0;
    const changed = want !== state || queued !== null;
    state = want;
    queued = null;
    if (changed) snapTo(d);
    else if (current) {
      current.finish();
      current = null;
    }
  });

  return () => {
    offJump();
    st.kill();
    queued = null;
    current?.cancel();
    current = null;
  };
}
