import { useEffect, useState, type RefObject } from "react";
import { isLowTier, isTouchPrimary } from "./capabilityTier";
import { MQ } from "./motion";

const MOBILE_QUERY = MQ.compact;

const MIN_MOUNTED_MS = 4000;

const CREATED_ATTR = "data-section-canvas-created";
const PENDING_SEL = `[data-section-canvas]:not([${CREATED_ATTR}])`;
const CREATE_POLL_MS = 500;
const CREATE_WAIT_CAP_MS = 30_000;

export function markSectionCanvasCreated(canvas: HTMLCanvasElement): void {
  canvas.closest("[data-section-canvas]")?.setAttribute(CREATED_ATTR, "");
}

const QUEUE_FALLBACK_MS = 6000;
const QUEUE_IDLE_TIMEOUT_MS = 700;
type Waiting = { el: HTMLElement; go: () => void };
const waiting: Waiting[] = [];
let queueOpen = false;
let queueBusy = false;

function pumpQueue() {
  if (!queueOpen || queueBusy || !waiting.length) return;
  waiting.sort((a, b) =>
    a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
  const next = waiting.shift()!;
  queueBusy = true;
  next.go();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const done = () => {
        queueBusy = false;
        pumpQueue();
      };
      const w = window as Window & {
        requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      };
      if (w.requestIdleCallback) w.requestIdleCallback(done, { timeout: QUEUE_IDLE_TIMEOUT_MS });
      else window.setTimeout(done, 120);
    }),
  );
}

if (typeof window !== "undefined") {
  const open = () => {
    if (queueOpen) return;
    queueOpen = true;
    pumpQueue();
  };
  for (const e of ["loader-reveal-start", "loader-revealed"])
    window.addEventListener(e, open, { once: true });
  window.setTimeout(open, QUEUE_FALLBACK_MS);
}

function enqueueEager(el: HTMLElement, go: () => void): () => void {
  const w: Waiting = { el, go };
  waiting.push(w);
  pumpQueue();
  return () => {
    const i = waiting.indexOf(w);
    if (i >= 0) waiting.splice(i, 1);
  };
}

function isMobileViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(MOBILE_QUERY).matches
  );
}

export function useSectionCanvasMount(
  ref: RefObject<HTMLElement | null>,
  {
    mountVh = 1.75,
    unmountVh = 3,
    unmountDelayMs = 600,
    disableOnMobile = true,
  }: {
    mountVh?: number;
    unmountVh?: number;
    unmountDelayMs?: number;
    disableOnMobile?: boolean;
  } = {},
): boolean {
  const [mounted, setMounted] = useState(false);
  const [isMobile, setIsMobile] = useState(isMobileViewport);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function")
      return;
    const mql = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setIsMobile(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (typeof window === "undefined" || !el) return;
    if (isMobile && disableOnMobile) {
      setMounted(false);
      return;
    }
    if (!isMobile && !isLowTier() && !isTouchPrimary()) {
      let done = false;
      let cancel = () => {};
      let near: IntersectionObserver | null = null;
      const mount = () => {
        if (done) return;
        done = true;
        cancel();
        near?.disconnect();
        setMounted(true);
      };
      cancel = enqueueEager(el, mount);
      if (!done && typeof IntersectionObserver !== "undefined") {
        near = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && mount(), {
          rootMargin: `${Math.round(mountVh * 100)}% 0px ${Math.round(mountVh * 100)}% 0px`,
        });
        near.observe(el);
      }
      return () => {
        cancel();
        near?.disconnect();
      };
    }
    if (typeof IntersectionObserver === "undefined") {
      setMounted(true);
      return;
    }

    let unmountTimer = 0;
    let mountedAt = 0;
    const cancelUnmount = () => {
      if (unmountTimer) {
        clearTimeout(unmountTimer);
        unmountTimer = 0;
      }
    };

    const mountIO = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          cancelUnmount();
          mountedAt = performance.now();
          setMounted(true);
        }
      },
      { rootMargin: `${Math.round(mountVh * 100)}% 0px ${Math.round(mountVh * 100)}% 0px` },
    );

    const unmountIO = new IntersectionObserver(
      (entries) => {
        const near = entries.some((e) => e.isIntersecting);
        if (near) {
          cancelUnmount();
        } else if (!unmountTimer) {
          const sinceMount = performance.now() - mountedAt;
          const delay = Math.max(unmountDelayMs, MIN_MOUNTED_MS - sinceMount);
          const release = () => {
            if (
              el.querySelector(PENDING_SEL) &&
              performance.now() - mountedAt < CREATE_WAIT_CAP_MS
            ) {
              unmountTimer = window.setTimeout(release, CREATE_POLL_MS);
              return;
            }
            unmountTimer = 0;
            setMounted(false);
          };
          unmountTimer = window.setTimeout(release, delay);
        }
      },
      { rootMargin: `${Math.round(unmountVh * 100)}% 0px ${Math.round(unmountVh * 100)}% 0px` },
    );

    mountIO.observe(el);
    unmountIO.observe(el);
    return () => {
      mountIO.disconnect();
      unmountIO.disconnect();
      cancelUnmount();
    };
  }, [ref, mountVh, unmountVh, unmountDelayMs, isMobile, disableOnMobile]);

  return mounted;
}
