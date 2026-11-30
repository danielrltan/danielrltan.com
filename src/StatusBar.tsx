import { lazy, Suspense, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useIsMobile } from "./useIsMobile";
import { SECTION_REGISTRY, findSectionElements } from "./sectionRegistry";
import { SectionDial, type DialHudState } from "./SectionDial";
import { hudTopOffset, useShownAfterPaint } from "./RoomHUD";
import { track } from "./analytics";
import { isScrollLocked } from "./scroll";
import { requestScrollRefresh } from "./portfolio/scrollRefresh";
const NavSpillMenu = lazy(() =>
  import("./NavSpillMenu").then((m) => ({ default: m.NavSpillMenu })),
);

gsap.registerPlugin(ScrollTrigger);

const ACTIVE_LINE = 0.45;
const ACTIVE_START = `top ${Math.round(ACTIVE_LINE * 100)}%`;

function lastIndexWithStartLE(starts: readonly number[], y: number): number {
  let best = 0;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i]! <= y) best = i;
  }
  return best;
}

const LAYOUT_SETTLE_MS = 250;

function measureActiveNow(): number {
  if (typeof window === "undefined") return 0;
  const line = (window.innerHeight || 1) * ACTIVE_LINE;
  let best = 0;
  findSectionElements().forEach(({ el }, i) => {
    if (el && el.getBoundingClientRect().top <= line) best = i;
  });
  return best;
}

interface Props {
  visible?: boolean;
}

export function StatusBar({ visible = true }: Props) {
  const isMobile = useIsMobile();
  const [activeIdx, setActiveIdx] = useState(measureActiveNow);
  const [menuOpen, setMenuOpen] = useState(false);
  const [navMounted, setNavMounted] = useState(false);
  useEffect(() => {
    if (navMounted) return;
    const warm = () => setNavMounted(true);
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(warm);
      return () => w.cancelIdleCallback?.(id);
    }
    const tm = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(tm);
  }, [navMounted]);
  useEffect(() => {
    if (menuOpen) setNavMounted(true);
  }, [menuOpen]);

  const lastIdxRef = useRef(activeIdx);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const pendingResolveRef = useRef(false);
  const resolveIdxRef = useRef<(() => number) | null>(null);
  if (visible && pendingResolveRef.current && resolveIdxRef.current) {
    pendingResolveRef.current = false;
    const idx = resolveIdxRef.current();
    lastIdxRef.current = idx;
    if (idx !== activeIdx) setActiveIdx(idx);
  }
  useEffect(() => {
    const found = findSectionElements();
    const starts: number[] = found.map(() => Number.POSITIVE_INFINITY);
    const sectionSts = found.map(({ el }) =>
      el
        ? ScrollTrigger.create({
            trigger: el,
            start: ACTIVE_START,
            refreshPriority: -10,
          })
        : null,
    );
    const setActive = (idx: number) => {
      if (!visibleRef.current) {
        if (idx !== lastIdxRef.current) pendingResolveRef.current = true;
        return;
      }
      if (idx === lastIdxRef.current) return;
      lastIdxRef.current = idx;
      setActiveIdx(idx);
    };
    const readStarts = () => {
      sectionSts.forEach((st, i) => {
        starts[i] = st ? st.start : Number.POSITIVE_INFINITY;
      });
    };
    let lastScrollAt = 0;
    const page = ScrollTrigger.create({
      start: 0,
      end: "max",
      refreshPriority: -10,
      onUpdate: (self) => {
        lastScrollAt = performance.now();
        setActive(lastIndexWithStartLE(starts, self.scroll()));
      },
    });

    const container =
      found.find((f) => f.el)?.el?.closest("main") ?? document.body;
    let measuredH = (container as HTMLElement).offsetHeight;
    let observedH = measuredH;
    let settleT = 0;
    const settle = () => {
      settleT = 0;
      if (Math.abs(observedH - measuredH) <= 1) return;
      if (
        document.documentElement.classList.contains("loading-active") ||
        isScrollLocked() ||
        performance.now() - lastScrollAt < LAYOUT_SETTLE_MS
      ) {
        settleT = window.setTimeout(settle, LAYOUT_SETTLE_MS);
        return;
      }
      requestScrollRefresh();
    };
    const ro = new ResizeObserver((entries) => {
      const e = entries[entries.length - 1];
      if (!e) return;
      observedH = e.borderBoxSize?.[0]?.blockSize ?? e.contentRect.height;
      if (Math.abs(observedH - measuredH) <= 1) return;
      if (document.documentElement.classList.contains("loading-active")) return;
      if (settleT) window.clearTimeout(settleT);
      settleT = window.setTimeout(settle, LAYOUT_SETTLE_MS);
    });
    ro.observe(container);

    const onRefresh = () => {
      readStarts();
      setActive(lastIndexWithStartLE(starts, page.scroll()));
      measuredH = (container as HTMLElement).offsetHeight;
      observedH = measuredH;
    };
    ScrollTrigger.addEventListener("refresh", onRefresh);
    onRefresh();
    resolveIdxRef.current = () => lastIndexWithStartLE(starts, page.scroll());
    return () => {
      resolveIdxRef.current = null;
      ScrollTrigger.removeEventListener("refresh", onRefresh);
      ro.disconnect();
      if (settleT) window.clearTimeout(settleT);
      page.kill();
      sectionSts.forEach((st) => st?.kill());
    };
  }, []);

  const trackedIdxRef = useRef(-1);
  useEffect(() => {
    if (!visible) {
      trackedIdxRef.current = -1;
      return;
    }
    if (trackedIdxRef.current === activeIdx) return;
    trackedIdxRef.current = activeIdx;
    track("section_view", { section: SECTION_REGISTRY[activeIdx]?.label });
  }, [visible, activeIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "m" && e.key !== "M" && e.key !== "/") return;
      if (!visibleRef.current) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable)
      )
        return;
      e.preventDefault();
      menuViaRef.current = "hotkey";
      setMenuOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const menuViaRef = useRef("dial");
  useEffect(() => {
    if (menuOpen) track("nav_open", { via: menuViaRef.current });
  }, [menuOpen]);
  const toggleMenu = (via: string) => {
    menuViaRef.current = via;
    setMenuOpen((o) => !o);
  };

  const shown = useShownAfterPaint(visible);
  const hud: DialHudState = !shown ? "hidden" : menuOpen ? "menu" : "shown";
  const hudStateRef = useRef<{ prev: DialHudState; delay: string }>({
    prev: "hidden",
    delay: "0s",
  });
  if (hudStateRef.current.prev !== hud) {
    hudStateRef.current.delay =
      hudStateRef.current.prev === "hidden" ? "var(--stagger)" : "0s";
    hudStateRef.current.prev = hud;
  }

  const active = SECTION_REGISTRY[activeIdx] ?? SECTION_REGISTRY[0]!;
  const cardAria = `Open section menu. Current: ${active.number} ${active.label}`;

  const top = hudTopOffset(isMobile);
  const right = isMobile
    ? "max(14px, env(safe-area-inset-right, 0px) + 8px)"
    : "max(22px, env(safe-area-inset-right, 0px) + 12px)";

  return (
    <>
      <SectionDial
        activeIdx={activeIdx}
        menuOpen={menuOpen}
        onToggle={() => toggleMenu("dial")}
        cardAria={cardAria}
        isMobile={isMobile}
        hud={hud}
        hudDelay={hudStateRef.current.delay}
        style={{
          position: "fixed",
          top,
          right,
          zIndex: 40,
        }}
      />
      {navMounted && (
        <Suspense fallback={null}>
          <NavSpillMenu
            open={menuOpen}
            activeIdx={activeIdx}
            onClose={() => {
              menuViaRef.current = "menu";
              setMenuOpen(false);
            }}
            onJump={(label) => track("nav_jump", { section: label, source: "menu" })}
          />
        </Suspense>
      )}
    </>
  );
}
