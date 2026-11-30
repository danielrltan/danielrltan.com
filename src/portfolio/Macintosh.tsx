import { lazy, Suspense, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { refreshScrollOnLoaderLift } from "./scrollRefresh";
import { softHold } from "../seams";
import { mountMacRelay } from "./macRelay";
import { isTuneMode } from "../tuneMode";
import "./sections.css";
import "./macintosh.css";
import { ScrambleText } from "./ScrambleText";
import type { ScreenRect } from "../macintosh/MacintoshScene";
const MacintoshScene = lazy(() =>
  import("../macintosh/MacintoshScene").then((m) => ({
    default: m.MacintoshScene,
  })),
);
import { TechStackTicker } from "../macintosh/TechStackTicker";
import { MAC_PROJECTS, liveLinkLabel, type MacProject } from "../macintosh/projects";
import { track } from "../analytics";
import { ProjectTheater } from "./ProjectTheater";
import { useMacNarrow } from "../macintosh/useMacNarrow";
import { useSectionCanvasMount } from "../useSectionCanvasMount";
import { useReveal } from "./useReveal";
import { scrollToY } from "../scroll";
import {
  MAC_BEATS,
  MAC_CINE_END_DEFAULT,
  macJumpProgress,
  macLandedC,
  type MacCine,
} from "../macintosh/macBeats";

gsap.registerPlugin(ScrollTrigger);

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window === "undefined"
      ? false
      : window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mql.addEventListener("change", handler);
    setReduced(mql.matches);
    return () => mql.removeEventListener("change", handler);
  }, []);
  return reduced;
}

const STATIC_LANDED_C = macLandedC(MAC_CINE_END_DEFAULT);
const CTA_MAX_DURATION_S = 1.2;

const TUNE_MODE = isTuneMode("mac");

const PIN_FREEZE: number | null = (() => {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("pin");
  if (raw == null) return null;
  const v = parseFloat(raw);
  if (!Number.isFinite(v) || v < 0 || v > 3) return null;
  return v;
})();

export function Macintosh() {
  const sectionRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const macMounted = useSectionCanvasMount(sectionRef, {
    mountVh: 3.5,
    unmountVh: 5,
  });
  const cineRef = useRef<MacCine>({
    c: TUNE_MODE ? STATIC_LANDED_C : PIN_FREEZE != null ? PIN_FREEZE : 0,
    end: MAC_CINE_END_DEFAULT,
    live: true,
    wake: null,
  });
  const [selected, setSelected] = useState<MacProject | null>(null);
  const [hoveredControl, setHoveredControl] = useState<
    "back" | "link" | "video" | null
  >(null);
  const [theaterProject, setTheaterProject] = useState<MacProject | null>(null);
  const [openMobileId, setOpenMobileId] = useState<string | null>(
    MAC_PROJECTS[0]?.id ?? null,
  );
  const toggleMobileProject = (id: string) =>
    setOpenMobileId((cur) => (cur === id ? null : id));
  const [screenRect, setScreenRect] = useState<ScreenRect | null>(null);
  const openerFocusRef = useRef<HTMLElement | null>(null);
  const backBtnRef = useRef<HTMLButtonElement>(null);

  const handleScreenRect = (next: ScreenRect | null) => {
    setScreenRect((prev) => {
      if (next === null) return prev === null ? prev : null;
      if (
        prev &&
        Math.abs(prev.x - next.x) < 0.5 &&
        Math.abs(prev.y - next.y) < 0.5 &&
        Math.abs(prev.w - next.w) < 0.5 &&
        Math.abs(prev.h - next.h) < 0.5 &&
        Math.abs(prev.vis - next.vis) < 0.01 &&
        prev.linkWFrac === next.linkWFrac
      ) {
        return prev;
      }
      return next;
    });
  };

  const openProject = (p: MacProject) => {
    if (!staticLanded && pastPowerOff()) return;
    track("project_open", { project: p.title });
    openerFocusRef.current = document.activeElement as HTMLElement | null;
    setSelected(p);
    if (staticLanded) {
      const stage = sectionRef.current?.querySelector<HTMLElement>(".mac-stage");
      if (stage) {
        const r = stage.getBoundingClientRect();
        const y = window.scrollY + r.top + r.height / 2 - window.innerHeight / 2;
        void scrollToY(y, { preset: "glide" });
      }
    }
  };
  const closeProject = () => {
    setSelected(null);
    setScreenRect(null);
    setHoveredControl(null);
    const prev = openerFocusRef.current;
    openerFocusRef.current = null;
    if (prev && typeof prev.focus === "function") {
      prev.focus({ preventScroll: true });
    }
  };

  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const closeRef = useRef(closeProject);
  closeRef.current = closeProject;
  function pastPowerOff() {
    const { c, end } = cineRef.current;
    return c >= end - MAC_BEATS.powerOffLead;
  }

  useEffect(() => {
    if (!selected) return;
    const id = requestAnimationFrame(() => {
      backBtnRef.current?.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeProject();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("keydown", onKey);
    };
  }, [selected]);
  const narrow = useMacNarrow();
  const reducedMotion = usePrefersReducedMotion();
  const staticLanded = narrow || reducedMotion;
  useReveal(sectionRef, { enabled: narrow && !reducedMotion });
  const revealAttr = narrow ? "" : undefined;

  useEffect(() => {
    if (!TUNE_MODE && PIN_FREEZE == null) return;
    setTimeout(() => {
      sectionRef.current?.scrollIntoView({ block: "start" });
    }, 100);
  }, []);

  const createdRef = useRef(false);
  useEffect(() => {
    if (TUNE_MODE || PIN_FREEZE != null || staticLanded) return;
    const el = sectionRef.current;
    const sticky = el?.querySelector<HTMLElement>(".mac-sticky");
    if (!el || !sticky) return;
    const cine = cineRef.current;

    const hold = softHold({ id: "mac-pin", section: el, stage: sticky });
    const stopRelay = mountMacRelay({ hold, sticky });

    const syncHeader = (c: number) => {
      const h = headerRef.current;
      if (!h) return;
      const f = Math.min(
        1,
        Math.max(0, (c - MAC_BEATS.headFadeStart) / (MAC_BEATS.headFadeEnd - MAC_BEATS.headFadeStart)),
      );
      const v = (1 - f).toFixed(3);
      if (h.style.getPropertyValue("--mac-head-fade") !== v) {
        h.style.setProperty("--mac-head-fade", v);
      }
    };
    const syncJump = () => {
      const v = macJumpProgress(cine.end).toFixed(3);
      if (el.getAttribute("data-jump-progress") !== v) el.setAttribute("data-jump-progress", v);
    };
    const syncCine = (self: ScrollTrigger) => {
      const vh = window.innerHeight || 1;
      const len = Math.max(0, self.end - self.start);
      const end = Math.max(1, (len - vh) / vh);
      const c = Math.min(end, Math.max(0, (self.progress * len) / vh));
      cine.c = c;
      cine.end = end;
      if (selectedRef.current && pastPowerOff()) closeRef.current();
      const live = self.progress < 1;
      if (live !== cine.live) {
        cine.live = live;
        if (live) cine.wake?.();
      }
      syncHeader(c);
    };
    const st = ScrollTrigger.create({
      id: "mac-cine",
      trigger: el,
      start: "top bottom",
      end: "bottom top",
      invalidateOnRefresh: true,
      onUpdate: syncCine,
      onEnter: syncCine,
      onLeave: syncCine,
      onEnterBack: syncCine,
      onLeaveBack: syncCine,
      onRefresh: (self) => {
        syncCine(self);
        syncJump();
      },
    });

    const onMacZoom = () => {
      const vh = window.innerHeight;
      void scrollToY(hold.st.start + (macLandedC(cine.end) - 1) * vh, {
        preset: "glide",
        mode: "smooth",
        maxDuration: CTA_MAX_DURATION_S,
      });
    };
    window.addEventListener("mac-zoom-request", onMacZoom);

    const stage = el.querySelector(".mac-stage") as HTMLElement | null;
    const setStageVisible = (v: boolean) =>
      stage?.setAttribute("data-stage-visible", String(v));
    const STAGE_LEAD_VH = 1.0;
    const stageST = ScrollTrigger.create({
      trigger: el,
      start: () => `top bottom+=${Math.round(window.innerHeight * STAGE_LEAD_VH)}`,
      end: "max",
      invalidateOnRefresh: true,
      onEnter: () => setStageVisible(true),
      onLeaveBack: () => setStageVisible(false),
      onRefresh: (s) => setStageVisible(s.progress > 0),
    });
    setStageVisible(stageST.progress > 0 || !!stageST.isActive);

    if (createdRef.current) {
      ScrollTrigger.sort();
      ScrollTrigger.refresh();
    }
    createdRef.current = true;

    const stopLoaderWatch = refreshScrollOnLoaderLift();

    return () => {
      stopLoaderWatch();
      stageST.kill();
      st.kill();
      stopRelay();
      hold.kill();
      cine.live = true;
      headerRef.current?.style.removeProperty("--mac-head-fade");
      window.removeEventListener("mac-zoom-request", onMacZoom);
    };
  }, [staticLanded]);

  useEffect(() => {
    if (staticLanded && PIN_FREEZE == null && !TUNE_MODE) {
      cineRef.current.c = STATIC_LANDED_C;
      cineRef.current.end = MAC_CINE_END_DEFAULT;
      cineRef.current.live = true;
    }
    const h = headerRef.current;
    if (h && staticLanded && !narrow) h.style.setProperty("--mac-head-fade", "0");
    else if (h && staticLanded) h.style.removeProperty("--mac-head-fade");
  }, [staticLanded, narrow]);

  const stageStyle: React.CSSProperties | undefined =
    PIN_FREEZE != null
      ? { position: "fixed", inset: 0, zIndex: 50 }
      : undefined;

  return (
    <section
      ref={sectionRef}
      className="portfolio-section portfolio-mac"
      data-seam-stack=""
      data-jump-progress={macJumpProgress(MAC_CINE_END_DEFAULT).toFixed(3)}
    >
      <div className="mac-sticky">
        <div
          className="mac-stage"
          data-stage-visible={
            TUNE_MODE || PIN_FREEZE != null || staticLanded ? "true" : "false"
          }
          style={stageStyle}
          aria-hidden="true"
        >
          {macMounted && (
            <Suspense fallback={null}>
              <MacintoshScene
                cineRef={cineRef}
                projects={MAC_PROJECTS}
                onSelectProject={openProject}
                selected={selected}
                onScreenRect={staticLanded ? undefined : handleScreenRect}
                hoveredControl={hoveredControl}
              />
            </Suspense>
          )}
        </div>
        <div
          ref={headerRef}
          className={`portfolio-col mac-col${selected ? " is-detail-open" : ""}`}
        >
          <span className="section-marker" data-reveal={revealAttr}>
            02
          </span>
          <h2 data-reveal={revealAttr}>
            <ScrambleText text="Projects" />
          </h2>
        </div>

        {selected && !staticLanded && screenRect && screenRect.vis > 0.4 && (() => {
          const { x, y, w, h } = screenRect;
          const pad = 0.06 * w;
          const barH = 0.135 * h;
          const backW = 0.16 * w;
          const backH = 0.56 * barH;
          const btnH = 0.085 * h;
          const bx = 0.007 * w;
          const by = 0.010 * h;
          const closeStyle: React.CSSProperties = {
            left: x + pad + bx,
            top: y + (barH - backH) / 2 + by,
            width: backW,
            height: Math.max(backH, 30),
          };
          const linkStyle: React.CSSProperties = {
            left: x + pad + bx,
            top: y + h - pad - btnH - by,
            height: Math.max(btnH, 34),
            width:
              (screenRect.linkWFrac && screenRect.linkWFrac > 0
                ? screenRect.linkWFrac
                : 0.26) *
                w +
              6,
          };
          return (
            <div className="mac-crt-controls" aria-hidden="true">
              <button
                ref={backBtnRef}
                type="button"
                className="mac-crt-close"
                style={closeStyle}
                onClick={closeProject}
                onPointerEnter={() => setHoveredControl("back")}
                onPointerLeave={() => setHoveredControl(null)}
                aria-label="Close project"
              />
              {selected.video && screenRect.videoFrac && (() => {
                const f = screenRect.videoFrac;
                const vx = x + (f.x - 0.008) * w;
                const vy = y + (f.y + 0.006) * h;
                return (
                  <button
                    type="button"
                    className="mac-crt-video"
                    style={{ left: vx, top: vy, width: f.w * w, height: f.h * h }}
                    onClick={() => setTheaterProject(selected)}
                    onPointerEnter={() => setHoveredControl("video")}
                    onPointerLeave={() => setHoveredControl(null)}
                    aria-label={`Watch the ${selected.title} demo`}
                  />
                );
              })()}
              {(selected.liveHref || selected.repoHref) && (
                <a
                  className="mac-crt-link"
                  style={linkStyle}
                  href={(selected.liveHref || selected.repoHref)!}
                  target="_blank"
                  rel="noreferrer"
                  onPointerEnter={() => setHoveredControl("link")}
                  onPointerLeave={() => setHoveredControl(null)}
                  onClick={() =>
                    track("project_link", {
                      project: selected.title,
                      type: selected.liveHref ? "live" : "repo",
                    })
                  }
                >
                  {selected.liveHref ? liveLinkLabel(selected.liveHref) : "Source"}
                </a>
              )}
            </div>
          );
        })()}
      </div>
      <div className="mac-ticker-slot" data-reveal={revealAttr}>
        <TechStackTicker />
      </div>

      {staticLanded && (
        <ul
          className="mac-project-list mac-project-acc"
          aria-label="Projects"
          data-reveal={revealAttr}
        >
          {MAC_PROJECTS.map((p) => {
            const open = openMobileId === p.id;
            const panelId = `mac-acc-panel-${p.id}`;
            return (
              <li
                key={p.id}
                className={`mac-acc-item${open ? " is-open" : ""}`}
              >
                <button
                  type="button"
                  className="mac-project-btn mac-acc-head"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => toggleMobileProject(p.id)}
                >
                  <span
                    className="mac-project-swatch"
                    style={
                      p.image
                        ? {
                            backgroundImage: `url(${p.image})`,
                            backgroundSize: "cover",
                            backgroundPosition: "center",
                          }
                        : { background: p.color }
                    }
                    aria-hidden="true"
                  />
                  <span className="mac-project-text">
                    <span className="mac-project-meta">
                      {p.meta.split(" · ")[0]}
                    </span>
                    <span className="mac-project-title">{p.title}</span>
                  </span>
                  <span className="mac-acc-chevron" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
                      <path
                        d="M6 9l5 5 5-5"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="square"
                      />
                    </svg>
                  </span>
                </button>
                <div id={panelId} className="mac-acc-panel" role="region">
                  <div className="mac-acc-panel-inner">
                    {p.video && (
                      <button
                        type="button"
                        className="mac-acc-video"
                        onClick={() => setTheaterProject(p)}
                        aria-label={`Watch the ${p.title} demo`}
                      >
                        <img src={p.video.poster} alt="" loading="lazy" />
                        <span className="mac-acc-play" aria-hidden="true">
                          <svg width="18" height="18" viewBox="0 0 18 18">
                            <path d="M5 3l10 6-10 6z" fill="currentColor" />
                          </svg>
                        </span>
                      </button>
                    )}
                    <p className="mac-acc-blurb">{p.blurb}</p>
                    {p.tags.length > 0 && (
                      <ul className="mac-detail-tags">
                        {p.tags.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    )}
                    {p.liveHref && (
                      <a
                        className="mac-acc-link"
                        href={p.liveHref}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() =>
                          track("project_link", {
                            project: p.title,
                            type: "live",
                          })
                        }
                      >
                        {liveLinkLabel(p.liveHref)}{" "}
                        <span aria-hidden="true">→</span>
                      </a>
                    )}
                    {p.repoHref && (
                      <a
                        className="mac-acc-link"
                        href={p.repoHref}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() =>
                          track("project_link", {
                            project: p.title,
                            type: "repo",
                          })
                        }
                      >
                        Source <span aria-hidden="true">→</span>
                      </a>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <nav className="sr-only" aria-label="Projects">
        <h3>Selected projects</h3>
        <ul>
          {MAC_PROJECTS.map((p) => {
            const href = p.liveHref || p.repoHref;
            return (
              <li key={p.id}>
                {href ? (
                  <a href={href}>
                    {p.title}: {p.meta}
                  </a>
                ) : (
                  <span>
                    {p.title}: {p.meta}
                  </span>
                )}{" "}
                <button type="button" onClick={() => openProject(p)}>
                  Open {p.title} detail
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div
        className="mac-detail-a11y"
        role="region"
        aria-live="polite"
        aria-label={selected ? `${selected.title}: project detail` : undefined}
      >
        {selected && (
          <article>
            {selected.image && (
              <img
                className="mac-detail-thumb"
                src={selected.image}
                alt=""
                aria-hidden="true"
                loading="lazy"
              />
            )}
            <p className="mac-detail-meta">{selected.meta}</p>
            <h3>{selected.title}</h3>
            <p className="mac-detail-blurb">{selected.blurb}</p>
            {selected.tags.length > 0 && (
              <ul className="mac-detail-tags">
                {selected.tags.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            {selected.video && (
              <button
                type="button"
                className="mac-detail-link"
                onClick={() => setTheaterProject(selected)}
              >
                Watch demo
              </button>
            )}
            {selected.liveHref && (
              <a
                className="mac-detail-link"
                href={selected.liveHref}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  track("project_link", {
                    project: selected.title,
                    type: "live",
                  })
                }
              >
                {liveLinkLabel(selected.liveHref)} <span aria-hidden="true">→</span>
              </a>
            )}
            {selected.repoHref && (
              <a
                className="mac-detail-link"
                href={selected.repoHref}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  track("project_link", {
                    project: selected.title,
                    type: "repo",
                  })
                }
              >
                Source <span aria-hidden="true">→</span>
              </a>
            )}
          </article>
        )}
      </div>
      <ProjectTheater project={theaterProject} onClose={() => setTheaterProject(null)} />
    </section>
  );
}

