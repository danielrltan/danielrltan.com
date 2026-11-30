import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SEAM, reducedMotion } from "../motion";
import { requestScrollRefresh } from "../portfolio/scrollRefresh";
import { holdOffset, stageTop } from "./holdMath";
import { registerHold, unregisterHold } from "./holds";

gsap.registerPlugin(ScrollTrigger);

export interface SoftHold {
  st: ScrollTrigger;
  offsetAt(scrollY: number): number;
  stageTopAt(scrollY: number): number;
  kill(): void;
}

export function softHold(opts: {
  id: string;
  section: HTMLElement;
  stage: HTMLElement;
  engage?: boolean;
  release?: boolean;
}): SoftHold {
  const { id, section, stage } = opts;
  const engage = opts.engage ?? true;
  const release = opts.release ?? true;

  const hold = ScrollTrigger.create({
    id,
    trigger: section,
    start: "top top",
    end: () => `+=${Math.max(0, section.offsetHeight - stage.offsetHeight)}`,
    invalidateOnRefresh: true,
  });
  registerHold(hold);

  const edge = () => {
    const len = Math.max(0, hold.end - hold.start);
    return Math.min(SEAM.holdEdgeVh * window.innerHeight, SEAM.holdEdgeFrac * len);
  };
  const offsetAt = (s: number) =>
    reducedMotion.value ? 0 : holdOffset(s, hold.start, hold.end, edge(), engage, release);
  const stageTopAt = (s: number) =>
    stageTop(s, hold.start, hold.end, reducedMotion.value ? 0 : edge(), engage, release);

  let last = 0;
  const write = (s: number) => {
    const r = Math.round(offsetAt(s) * 2) / 2;
    if (r === last) return;
    last = r;
    stage.style.translate = r ? `0 ${r}px` : "";
  };
  const onScroll = (self: ScrollTrigger) => write(self.scroll());

  const writer =
    engage || release
      ? ScrollTrigger.create({
          trigger: section,
          start: () => (engage ? hold.start : hold.end) - edge() / 2,
          end: () => (release ? hold.end : hold.start) + edge() / 2,
          invalidateOnRefresh: true,
          onRefresh: onScroll,
          onUpdate: onScroll,
          onEnter: onScroll,
          onLeave: onScroll,
          onEnterBack: onScroll,
          onLeaveBack: onScroll,
        })
      : null;

  const offRm = reducedMotion.subscribe(() => {
    write(window.scrollY);
    requestScrollRefresh();
  });

  return {
    st: hold,
    offsetAt,
    stageTopAt,
    kill() {
      offRm();
      writer?.kill();
      unregisterHold(hold);
      hold.kill();
      last = 0;
      stage.style.translate = "";
    },
  };
}
