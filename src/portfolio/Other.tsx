import { lazy, Suspense, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { refreshScrollOnLoaderLift } from "./scrollRefresh";
import { ease, reducedMotion } from "../motion";
import { mountSeam, oneShot, smooth, softHold, SEAM_MQ } from "../seams";
import "./sections.css";
import "./other.css";
import { ScrambleText } from "./ScrambleText";
import { HOBBIES, hobbiesChanged, hobbiesMotion } from "../other/hobbies";
const HobbiesScene = lazy(() =>
  import("../other/HobbiesScene").then((m) => ({ default: m.HobbiesScene })),
);
import { useSectionCanvasMount } from "../useSectionCanvasMount";

gsap.registerPlugin(ScrollTrigger);

const HEADER_REVEAL_START = "top 95%";

const ARRIVAL_START = "top bottom";
const ARRIVAL_END = "top 5%";
const ARRIVAL_DEPTH_SCROLL = 1.3;
const ARRIVAL_DEPTH_TOUCH = 0.9;
const ARRIVAL_LINE = 0.7;
const ARRIVAL_RISE_MS = 700;
const ARRIVAL_SINK_MS = 400;
const DOORS_START = "top 85%";
const DOORS_END = "top 25%";

const TAGS_LINE = 0.1;
const TAGS_IN_MS = 1600;
const TAGS_OUT_MS = 240;

const IDLE_MOUNT_TIMEOUT_MS = 1200;

function useIdleGate(open: boolean, timeout: number): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!open) {
      setReady(false);
      return;
    }
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setReady(true), { timeout });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(() => setReady(true), 120);
    return () => window.clearTimeout(id);
  }, [open, timeout]);
  return open && ready;
}

export function Other() {
  const sectionRef = useRef<HTMLElement>(null);
  const sceneMounted = useSectionCanvasMount(sectionRef, {
    disableOnMobile: false,
    mountVh: 2.5,
    unmountVh: 3,
  });
  const sceneIdle = useIdleGate(sceneMounted, IDLE_MOUNT_TIMEOUT_MS);
  const headerRef = useRef<HTMLElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;

    const revealHeader = () => {
      headerRef.current?.classList.add("is-in");
      setInView(true);
    };

    const section = sectionRef.current;
    const hold = section ? softHold({ id: "play-pin", section: el, stage: section }) : null;

    let entrance: ScrollTrigger | null = null;
    if (reducedMotion.value) {
      revealHeader();
    } else {
      entrance = ScrollTrigger.create({
        trigger: el,
        start: HEADER_REVEAL_START,
        end: "max",
        once: true,
        onEnter: revealHeader,
      });
    }

    const presence = ScrollTrigger.create({
      trigger: el,
      start: "top bottom",
      end: "bottom top",
      onToggle: (self) => setLive(self.isActive),
    });
    if (presence.isActive) setLive(true);

    const stopLoaderWatch = refreshScrollOnLoaderLift();

    const setArrival = (a: number) => {
      if (a === hobbiesMotion.arrival) return;
      hobbiesMotion.arrival = a;
      hobbiesChanged();
    };
    const stopArrival = mountSeam({
      id: "work-play",
      trigger: () => wrapRef.current,
      start: ARRIVAL_START,
      end: ARRIVAL_END,
      when: SEAM_MQ.fine,
      measure: () => {
        hobbiesMotion.depthK = ARRIVAL_DEPTH_SCROLL;
      },
      render: (p) => setArrival(p),
      final: () => setArrival(1),
      reset: () => setArrival(1),
      fallback: () => {
        hobbiesMotion.depthK = ARRIVAL_DEPTH_TOUCH;
        setArrival(0);
        let raf = 0;
        const stop = () => {
          if (raf) cancelAnimationFrame(raf);
          raf = 0;
        };
        const tween = (to: number, ms: number, curve: (t: number) => number) => {
          stop();
          const from = hobbiesMotion.arrival;
          const t0 = performance.now();
          const step = (now: number) => {
            const t = Math.min(1, (now - t0) / ms);
            setArrival(from + (to - from) * curve(t));
            raf = t < 1 ? requestAnimationFrame(step) : 0;
          };
          raf = requestAnimationFrame(step);
          return {
            finish: () => {
              stop();
              setArrival(to);
            },
            cancel: stop,
          } as unknown as Animation;
        };
        const undo = oneShot({
          el,
          line: ARRIVAL_LINE,
          play: (dir) =>
            dir === 1
              ? tween(1, ARRIVAL_RISE_MS, ease.outCubic)
              : tween(0, ARRIVAL_SINK_MS, ease.inOut),
          snap: (dir) => {
            stop();
            setArrival(dir === 1 ? 1 : 0);
          },
        });
        return () => {
          undo();
          stop();
          hobbiesMotion.depthK = ARRIVAL_DEPTH_SCROLL;
        };
      },
    });

    const setDoors = (d: number) => {
      if (d === hobbiesMotion.doors) return;
      hobbiesMotion.doors = d;
      hobbiesChanged();
    };
    const stopDoors = mountSeam({
      id: "play-honours-doors",
      trigger: () => document.querySelector(".portfolio-bp"),
      start: DOORS_START,
      end: DOORS_END,
      when: SEAM_MQ.fine,
      render: (p) => setDoors(smooth(p)),
      final: () => setDoors(0),
      reset: () => setDoors(0),
    });

    const setTags = (v: number) => {
      if (v === hobbiesMotion.labels) return;
      hobbiesMotion.labels = v;
      hobbiesChanged();
    };
    let tagsRaf = 0;
    const stopTags = () => {
      if (tagsRaf) cancelAnimationFrame(tagsRaf);
      tagsRaf = 0;
    };
    const tweenTags = (to: number, ms: number) => {
      stopTags();
      const from = hobbiesMotion.labels;
      const dur = ms * Math.abs(to - from);
      const t0 = performance.now();
      const step = (now: number) => {
        const t = dur > 0 ? Math.min(1, Math.max(0, now - t0) / dur) : 1;
        setTags(from + (to - from) * t);
        tagsRaf = t < 1 ? requestAnimationFrame(step) : 0;
      };
      tagsRaf = requestAnimationFrame(step);
    };
    let stopTagsShot: (() => void) | null = null;
    if (reducedMotion.value) {
      setTags(1);
    } else {
      stopTagsShot = oneShot({
        el,
        line: TAGS_LINE,
        play: (dir) => tweenTags(dir === 1 ? 1 : 0, dir === 1 ? TAGS_IN_MS : TAGS_OUT_MS),
        snap: (dir) => {
          if (dir === 1) tweenTags(1, TAGS_IN_MS);
          else {
            stopTags();
            setTags(0);
          }
        },
      });
    }

    return () => {
      stopTagsShot?.();
      stopTags();
      setTags(0);
      hold?.kill();
      stopLoaderWatch();
      stopDoors();
      stopArrival();
      entrance?.kill();
      presence.kill();
    };
  }, []);

  return (
    <div ref={wrapRef} className="other-pin-wrap" data-seam-stack="">
    <section
      ref={sectionRef}
      className="portfolio-section portfolio-other"
      aria-labelledby="other-sr-heading"
    >
      <h2 id="other-sr-heading" className="sr-only">
        Off the clock: some things I enjoy
      </h2>
      <ul className="sr-only" aria-label="Personal interests">
        {HOBBIES.map((h) => (
          <li key={h.id}>
            {h.label}: {h.caption}
          </li>
        ))}
      </ul>

      <header
        ref={headerRef}
        className={inView ? "other-header is-in" : "other-header"}
      >
        <div className="other-eyebrow">
          <span className="other-section-num">04</span>
        </div>
        <h2 className="other-title">
          <ScrambleText text="Some interests" play={inView} />
        </h2>
      </header>

      <div className="other-scene-wrap" aria-hidden="true">
        {sceneMounted && sceneIdle && (
          <Suspense fallback={null}>
            <HobbiesScene live={live} />
          </Suspense>
        )}
      </div>

    </section>
    </div>
  );
}
