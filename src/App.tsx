import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { MoveableCursor } from "./MoveableCursor";
import { PanCursor } from "./PanCursor";
import { JumpToTop } from "./JumpToTop";
import { RoomHUD } from "./RoomHUD";
const SignatureCapture = lazy(() =>
  import("./SignatureCapture").then((m) => ({ default: m.SignatureCapture })),
);
const PhoneSite = lazy(() => import("./phone/PhoneSite"));
const ChromeCanvasFx = lazy(() =>
  import("./fx/ChromeCanvasFx").then((m) => ({ default: m.ChromeCanvasFx })),
);
import { AssemblyProvider } from "./loading";
import { BootLoader } from "./loading/BootLoader";
import { HeroSignature } from "./hero/HeroSignature";
import { PortfolioSections } from "./portfolio/PortfolioSections";
import "./seams/stack.css";
import { SeamLayer } from "./seams/SeamLayer";
import { installHeroWipe } from "./hero/heroWipe";
import { useFinePointer } from "./useMedia";
import { StatusBar } from "./StatusBar";
import { isLowTier, demoteTier } from "./capabilityTier";
import { BREAKPOINT, HERO, MQ, matches } from "./motion";

const PHONE = (() => {
  if (typeof window === "undefined") return false;
  const force = new URLSearchParams(window.location.search).get("phone");
  if (force === "1" || force === "0") return force === "1";
  return matches(`(max-width: ${BREAKPOINT.phone}px)`);
})();
if (PHONE) document.documentElement.setAttribute("data-phone", "");

function installScrollChoreography(): void {
  if (typeof window === "undefined") return;

  const root = document.documentElement;

  let perfLocked = false;
  let slowFrames = 0;
  const updateHeroLite = () => {
    if (perfLocked || isLowTier() || (window.devicePixelRatio || 1) > 1.4)
      root.setAttribute("data-hero-lite", "");
    else root.removeAttribute("data-hero-lite");
  };
  updateHeroLite();

  const SETTLE_MS = 650;
  let lastTs = performance.now();
  let lastInput = lastTs;
  let running = false;

  const loop = (ts: number) => {
    const rawDt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (!perfLocked && performance.now() - lastInput < SETTLE_MS) {
      if (rawDt > 0.055) {
        if (++slowFrames >= 8) {
          perfLocked = true;
          root.setAttribute("data-hero-lite", "");
          demoteTier();
        }
      } else if (slowFrames > 0) {
        slowFrames--;
      }
    }
    if (performance.now() - lastInput < SETTLE_MS) {
      requestAnimationFrame(loop);
    } else {
      running = false;
    }
  };
  const wake = () => {
    lastInput = performance.now();
    if (!running) {
      running = true;
      lastTs = performance.now();
      requestAnimationFrame(loop);
    }
  };
  const onResize = () => {
    updateHeroLite();
    wake();
  };
  window.addEventListener("scroll", wake, { passive: true });
  window.addEventListener("resize", onResize, { passive: true });
}

export default function App() {
  if (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("sign") === "1"
  ) {
    return (
      <Suspense fallback={null}>
        <SignatureCapture />
      </Suspense>
    );
  }

  const [ready, setReady] = useState(false);
  const [hudVisible, setHudVisible] = useState(false);
  const [moveableHover, setMoveableHover] = useState(false);
  const finePointer = useFinePointer();

  const choreoInstalled = useRef(false);
  if (!choreoInstalled.current) {
    choreoInstalled.current = true;
    installScrollChoreography();
    installHeroWipe();
  }

  useEffect(() => {
    const html = document.documentElement;
    if (!html.classList.contains("loading-active")) {
      setReady(true);
      return;
    }
    const obs = new MutationObserver(() => {
      if (!html.classList.contains("loading-active")) {
        setReady(true);
        obs.disconnect();
      }
    });
    obs.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!ready || hudVisible) return;
    const check = () => {
      const vhRatio = window.scrollY / Math.max(1, window.innerHeight);
      if (vhRatio >= HERO.hudRevealVh) setHudVisible(true);
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [ready, hudVisible]);

  useEffect(() => {
    const onKeypadHover = (e: Event) => {
      const ev = e as CustomEvent<{ hot: boolean }>;
      setMoveableHover(!!ev.detail?.hot);
    };
    const clearHot = () => setMoveableHover(false);
    window.addEventListener("keypad-cursor-hover", onKeypadHover);
    window.addEventListener("scroll", clearHot, { passive: true });
    window.addEventListener("blur", clearHot);
    return () => {
      window.removeEventListener("keypad-cursor-hover", onKeypadHover);
      window.removeEventListener("scroll", clearHot);
      window.removeEventListener("blur", clearHot);
    };
  }, []);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);

  useEffect(() => {
    if (!finePointer) return;
    let lastX = -1;
    let lastY = -1;
    let queued = false;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const fire = () => {
      queued = false;
      if (lastX < 0) return;
      if (window.scrollY < (window.innerHeight || 1) * 1.1) return;
      const el = document.elementFromPoint(lastX, lastY);
      if (!el) return;
      el.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: lastX,
          clientY: lastY,
          bubbles: true,
          cancelable: true,
          pointerType: "mouse",
        }),
      );
    };
    const onScroll = () => {
      if (queued) return;
      queued = true;
      raf = requestAnimationFrame(fire);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [finePointer]);

  useEffect(() => {
    if (PHONE) return;
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const ids: number[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    const schedule = (cb: () => void, idleTimeout: number, fallbackMs: number) => {
      if (typeof w.requestIdleCallback === "function") {
        ids.push(w.requestIdleCallback(cb, { timeout: idleTimeout }));
      } else {
        timers.push(setTimeout(cb, fallbackMs));
      }
    };
    if (!matches(MQ.compact)) {
      schedule(() => void import("./keypad/KeypadScene"), 300, 120);
      schedule(() => void import("./macintosh/MacintoshScene"), 450, 200);
    }
    schedule(() => void import("./other/HobbiesScene"), 1400, 800);
    return () => {
      ids.forEach((id) => w.cancelIdleCallback?.(id));
      timers.forEach((t) => clearTimeout(t));
    };
  }, []);

  return (
    <AssemblyProvider>
      <div
        className="app-wrapper"
        style={{
          position: "relative",
          minHeight: "100vh",
        }}
        onPointerLeave={() => setMoveableHover(false)}
      >
        <BootLoader />

        <div
          className="scroll-layer--hero"
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100vw",
            height: "100vh",
            pointerEvents: "none",
            zIndex: 11,
          }}
        >
          <HeroSignature />
        </div>

        {finePointer && <MoveableCursor hot={moveableHover} />}
        {ready && finePointer && <PanCursor />}

        {PHONE ? (
          <Suspense fallback={null}>
            <PhoneSite />
          </Suspense>
        ) : (
          <>
            <PortfolioSections />

            <SeamLayer />

            <RoomHUD visible={hudVisible} />

            {ready && (
              <>
                <StatusBar visible={hudVisible} />
                <JumpToTop visible={hudVisible} />
              </>
            )}
          </>
        )}

        {ready && (
          <Suspense fallback={null}>
            <ChromeCanvasFx phone={PHONE} />
          </Suspense>
        )}
      </div>
    </AssemblyProvider>
  );
}
