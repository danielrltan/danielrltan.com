import { lazy, memo, Suspense, useEffect, useRef } from "react";
import { refreshScrollOnLoaderLift, requestScrollRefresh } from "./scrollRefresh";
import { softHold } from "../seams";
import { SOCIALS } from "../socials";
import { isTuneMode } from "../tuneMode";
import { ensureLenis, getLenis } from "../scroll";
import { useSectionCanvasMount } from "../useSectionCanvasMount";
const KeypadScene = lazy(() =>
  import("../keypad/KeypadScene").then((m) => ({ default: m.KeypadScene })),
);
import { useIsMobile } from "../useIsMobile";
import { useReveal } from "./useReveal";
import { track } from "../analytics";
import "./keypad.css";

const TUNE_MODE = isTuneMode("keypad");

const DROP_TRIGGER_VH = 0.2;
const FAST_LATE_VH = 0.08;
const FAST_APPROACH_PX_S = 950;
const FAST_TOTAL_S = 0.4;
const DROP_TOTAL_S = 0.8;
const SILENT_LAND_VH = 0.6;
const GLOW_APPROACH_MARGIN = "0px 0px 10% 0px";
const MENU_ROOT_SELECTOR = ".navx-spill-root";
const SCROLL_COVER_SELECTOR = ".scroll-cover";
const COVER_OPACITY_EPS = 0.05;
const COVER_WAIT_MAX_MS = 2500;

function pageCovered(): boolean {
  const cover = document.querySelector<HTMLElement>(SCROLL_COVER_SELECTOR);
  if (cover && (cover.classList.contains("is-on") || Number(getComputedStyle(cover).opacity) > COVER_OPACITY_EPS))
    return true;
  const menu = document.querySelector<HTMLElement>(MENU_ROOT_SELECTOR);
  if (!menu) return false;
  if (menu.dataset.open === "true") return true;
  return Number(getComputedStyle(menu).opacity) > COVER_OPACITY_EPS;
}

export interface KeypadDropState {
  armed: boolean;
  t: number;
  contactFired: boolean;
  triggerTop: number | null;
  coverWaitMs: number | null;
  rate: number;
  approachPxS: number | null;
}

export const Keypad = memo(function Keypad() {
  const sectionRef = useRef<HTMLElement>(null);
  const isMobile = useIsMobile();
  useReveal(sectionRef, { enabled: isMobile });
  const mounted = useSectionCanvasMount(sectionRef, {
    mountVh: 3.75,
    unmountVh: 5,
  });

  const dropRef = useRef<KeypadDropState>({
    armed: TUNE_MODE,
    t: TUNE_MODE ? 60 : 0,
    contactFired: TUNE_MODE,
    triggerTop: null,
    coverWaitMs: null,
    rate: 1,
    approachPxS: null,
  });

  const glowOpacityRef = useRef<number>(TUNE_MODE ? 1 : 0);

  useEffect(() => {
    if (TUNE_MODE) return;
    const el = sectionRef.current;
    if (!el) return;
    let glowAt: { time: number; top: number } | null = null;
    const glowIO = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (!hit) return;
        glowAt = { time: hit.time, top: hit.boundingClientRect.top };
        glowOpacityRef.current = 1;
        glowIO.disconnect();
      },
      { rootMargin: GLOW_APPROACH_MARGIN },
    );
    let coverRaf = 0;
    let watchRaf = 0;
    const arm = (waitedMs: number) => {
      const d = dropRef.current;
      if (d.armed) return;
      d.armed = true;
      d.coverWaitMs = waitedMs;
      const foot = document.querySelector(".portfolio-footer");
      if (foot) {
        const lenis = getLenis();
        const ahead = lenis ? Math.max(0, lenis.targetScroll - window.scrollY) : 0;
        if (foot.getBoundingClientRect().top - ahead < SILENT_LAND_VH * window.innerHeight) {
          d.t = 60;
          d.contactFired = true;
        } else {
          const watch = () => {
            watchRaf = 0;
            if (d.contactFired || d.t >= DROP_TOTAL_S) return;
            if (foot.getBoundingClientRect().top < 0.5 * window.innerHeight) {
              d.contactFired = true;
              return;
            }
            watchRaf = requestAnimationFrame(watch);
          };
          watchRaf = requestAnimationFrame(watch);
        }
      }
      window.dispatchEvent(new Event("keypad-drop-armed"));
    };
    const dropIO = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting);
        if (!hit) return;
        dropIO.disconnect();
        const d = dropRef.current;
        if (d.armed) return;
        const top = hit.boundingClientRect.top;
        d.triggerTop = Math.round(top);
        if (!pageCovered()) {
          const dt = glowAt ? (hit.time - glowAt.time) / 1000 : 0;
          const v = glowAt && dt > 0.05 ? (glowAt.top - top) / dt : null;
          d.approachPxS = v == null ? null : Math.round(v);
          const late = top < FAST_LATE_VH * window.innerHeight;
          const unsampled = v == null;
          if (late || unsampled || v > FAST_APPROACH_PX_S)
            d.rate = DROP_TOTAL_S / FAST_TOTAL_S;
          return arm(0);
        }
        const t0 = performance.now();
        const poll = () => {
          const waited = performance.now() - t0;
          if (!pageCovered() || waited >= COVER_WAIT_MAX_MS) {
            coverRaf = 0;
            arm(Math.round(waited));
          } else coverRaf = requestAnimationFrame(poll);
        };
        coverRaf = requestAnimationFrame(poll);
      },
      {
        rootMargin: `0px 0px -${((1 - DROP_TRIGGER_VH) * 100).toFixed(1)}% 0px`,
      },
    );
    glowIO.observe(el);
    dropIO.observe(el);
    return () => {
      glowIO.disconnect();
      dropIO.disconnect();
      cancelAnimationFrame(coverRaf);
      cancelAnimationFrame(watchRaf);
    };
  }, []);

  useEffect(() => {
    if (!TUNE_MODE) return;
    const scroll = () => {
      sectionRef.current?.scrollIntoView({ block: "start" });
    };
    setTimeout(scroll, 50);
  }, []);

  useEffect(() => {
    if (TUNE_MODE) return;
    ensureLenis();
  }, []);

  const holdRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (TUNE_MODE || isMobile) {
      if (!document.documentElement.classList.contains("loading-active")) requestScrollRefresh();
      return;
    }
    const el = sectionRef.current;
    const stage = holdRef.current;
    if (!el || !stage) return;
    const hold = softHold({ id: "keypad-pin", section: el, stage, release: false });
    const stopLoaderWatch = refreshScrollOnLoaderLift();
    return () => {
      stopLoaderWatch();
      hold.kill();
    };
  }, [isMobile]);

  return (
    <section
      ref={sectionRef}
      className="portfolio-section keypad-section"
      data-jump-progress="0"
      data-seam-stack=""
    >
      <div className="sr-only">
        <h2>Find me elsewhere</h2>
        <ul>
          {SOCIALS.map((s) => (
            <li key={s.label}>
              <a href={s.href}>{s.aria}</a>
            </li>
          ))}
        </ul>
      </div>

      <div className="keypad-hold" ref={holdRef}>
        <div className="keypad-stage">
          {mounted ? (
            <Suspense fallback={<div className="keypad-placeholder" />}>
              <KeypadScene dropRef={dropRef} glowOpacityRef={glowOpacityRef} />
            </Suspense>
          ) : (
            <div className="keypad-placeholder" />
          )}
        </div>
      </div>

      {isMobile && (
        <div className="keypad-mobile">
          <header className="keypad-mhead" data-reveal="">
            <span className="keypad-mnum">07</span>
            <h2 className="keypad-mtitle">Contact</h2>
          </header>

          <div data-reveal="">
            <a
              className="keypad-email"
              href="mailto:hello@danielrltan.com"
              onClick={() => track("contact_email", { context: "contact" })}
            >
              <span className="keypad-email-k">Email</span>
              <span className="keypad-email-v">hello@danielrltan.com</span>
            </a>
          </div>

          <div className="keypad-elsewhere" data-reveal="">
            <span className="keypad-elsewhere-k">Find me elsewhere</span>
            <nav className="keypad-contact" aria-label="Find me elsewhere">
              {SOCIALS.map((s) => (
                <a
                  key={s.label}
                  className="keypad-contact-chip"
                  href={s.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`${s.aria}: opens in a new tab`}
                  onClick={() =>
                    track("outbound_link", {
                      url: s.label.toLowerCase(),
                      context: "contact",
                    })
                  }
                >
                  <span className="keypad-contact-name">{s.label}</span>
                  <span className="keypad-contact-meta">
                    <span className="keypad-contact-host">{s.host}</span>
                    <svg
                      className="keypad-contact-arrow"
                      width="11"
                      height="11"
                      viewBox="0 0 10 10"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M2.6 7.4 L7.4 2.6 M4 2.6 H7.4 V6"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="square"
                      />
                    </svg>
                  </span>
                </a>
              ))}
            </nav>
          </div>
        </div>
      )}
    </section>
  );
});
