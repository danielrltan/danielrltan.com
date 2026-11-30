import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { softHold } from "../seams";
import { refreshScrollOnLoaderLift } from "./scrollRefresh";
import { smoothstep } from "../math";
import "./sections.css";
import "./photos.css";
import { ScrambleText } from "./ScrambleText";
import { RecentsCanvas } from "./RecentsCanvas";
import { useSectionCanvasMount } from "../useSectionCanvasMount";
import { reducedMotion } from "../motion";

gsap.registerPlugin(ScrollTrigger);

const PLANE_TAIL_VH = 0.5;
const PAN_RATE = 0.4;

function applyGalleryHead(el: HTMLElement | null, p: number) {
  if (!el) return;
  const eye = smoothstep(0, 0.4, p).toFixed(3);
  const title = smoothstep(0.25, 0.75, p).toFixed(3);
  if (el.style.getPropertyValue("--gh-eye") !== eye) el.style.setProperty("--gh-eye", eye);
  if (el.style.getPropertyValue("--gh-title") !== title) {
    el.style.setProperty("--gh-title", title);
  }
}

export function Photos() {
  const sectionRef = useRef<HTMLElement>(null);
  const progressRef = useRef(0.5);
  const panPxRef = useRef(0);
  const irisRef = useRef(reducedMotion.value ? 1 : 0);
  const planeWakeRef = useRef<(() => void) | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const planeMounted = useSectionCanvasMount(sectionRef, {
    mountVh: 3,
    unmountVh: 4.5,
    disableOnMobile: false,
  });

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    if (reducedMotion.value) {
      applyGalleryHead(headerRef.current, 1);
      progressRef.current = 0.5;
      irisRef.current = 1;
      return;
    }

    const stage = el.querySelector<HTMLElement>(".photos-stage");
    const hold = stage ? softHold({ id: "photos-pin", section: el, stage }) : null;

    const plane = ScrollTrigger.create({
      id: "photos-plane",
      trigger: el,
      start: "top bottom",
      end: () => `bottom ${Math.round((1 - PLANE_TAIL_VH) * 100)}%`,
      invalidateOnRefresh: true,
      onUpdate: (s) => {
        progressRef.current = s.progress;
        planeWakeRef.current?.();
      },
      onRefresh: (s) => {
        panPxRef.current = PAN_RATE * Math.max(0, s.end - s.start);
        progressRef.current = s.progress;
        planeWakeRef.current?.();
      },
    });

    const writeEntrance = (self: ScrollTrigger) => {
      applyGalleryHead(headerRef.current, self.progress);
      if (irisRef.current !== self.progress) {
        irisRef.current = self.progress;
        planeWakeRef.current?.();
      }
    };
    const entrance = ScrollTrigger.create({
      trigger: el,
      start: "top bottom",
      end: "top top",
      invalidateOnRefresh: true,
      onUpdate: writeEntrance,
      onRefresh: writeEntrance,
      onLeave: writeEntrance,
      onLeaveBack: writeEntrance,
    });

    const stopLoaderWatch = refreshScrollOnLoaderLift();

    return () => {
      stopLoaderWatch();
      hold?.kill();
      plane.kill();
      entrance.kill();
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      className="portfolio-section portfolio-photos"
      aria-labelledby="photos-sr-heading"
      data-seam-stack=""
      data-jump-progress="0.25"
    >
      <div className="photos-stage">
        <h2 id="photos-sr-heading" className="sr-only">
          Recents: a few frames from off the clock
        </h2>

        <header
          ref={headerRef}
          className="other-gallery-header"
          aria-hidden="true"
          style={
            {
              "--gh-eye": reducedMotion.value ? "1" : "0",
              "--gh-title": reducedMotion.value ? "1" : "0",
            } as React.CSSProperties
          }
        >
          <div className="other-gallery-eyebrow">
            <span className="other-gallery-num">06</span>
          </div>
          <h2 className="other-gallery-title">
            <ScrambleText text="Recents" />
          </h2>
        </header>

        {planeMounted && (
          <RecentsCanvas
            progressRef={progressRef}
            panPxRef={panPxRef}
            irisRef={irisRef}
            wakeRef={planeWakeRef}
          />
        )}
      </div>
    </section>
  );
}
