import { useLayoutEffect, useRef, type RefObject } from "react";
import { reducedMotion } from "../motion";

export interface UseRevealOptions {
  selector?: string;
  rootMargin?: string;
  onReveal?: (el: Element) => void;
  enabled?: boolean;
}

function layoutPos(el: Element): { top: number; left: number } {
  let top = 0;
  let left = 0;
  let node: HTMLElement | null = el as HTMLElement;
  while (node) {
    top += node.offsetTop || 0;
    left += node.offsetLeft || 0;
    node = node.offsetParent as HTMLElement | null;
  }
  return { top, left };
}

export function useReveal(
  rootRef: RefObject<HTMLElement | null>,
  {
    selector = "[data-reveal]",
    rootMargin = "0px 0px -15% 0px",
    onReveal,
    enabled = true,
  }: UseRevealOptions = {},
): void {
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !enabled) return;

    const reveal = (el: HTMLElement, i: number) => {
      el.style.setProperty("--i", String(i));
      el.classList.add("is-revealed");
    };

    const noIO = typeof IntersectionObserver === "undefined";
    const immediate = reducedMotion.value || noIO;

    const tracked = new WeakSet<Element>();
    const pending = (): HTMLElement[] =>
      Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
        (el) => !tracked.has(el) && !el.classList.contains("is-revealed"),
      );

    let observer: IntersectionObserver | null = null;
    let adopt: (els: HTMLElement[]) => void;

    if (immediate) {
      adopt = (els) =>
        els.forEach((el) => {
          tracked.add(el);
          reveal(el, 0);
          onRevealRef.current?.(el);
        });
    } else {
      root.setAttribute("data-reveal-armed", "");
      const io = new IntersectionObserver(
        (entries) => {
          const batch: HTMLElement[] = [];
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            io.unobserve(entry.target);
            batch.push(entry.target as HTMLElement);
          }
          if (batch.length === 0) return;
          const keyed = batch.map((el) => ({ el, ...layoutPos(el) }));
          keyed.sort((a, b) =>
            Math.abs(a.top - b.top) > 2 ? a.top - b.top : a.left - b.left,
          );
          keyed.forEach(({ el }, i) => {
            reveal(el, i);
            onRevealRef.current?.(el);
          });
        },
        { rootMargin },
      );
      observer = io;
      adopt = (els) =>
        els.forEach((el) => {
          tracked.add(el);
          io.observe(el);
        });
    }

    adopt(pending());

    const mo =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver((records) => {
            if (records.some((r) => r.addedNodes.length > 0)) {
              const fresh = pending();
              if (fresh.length) adopt(fresh);
            }
          });
    mo?.observe(root, { childList: true, subtree: true });

    return () => {
      mo?.disconnect();
      observer?.disconnect();
      root.removeAttribute("data-reveal-armed");
    };
  }, [rootRef, selector, rootMargin, enabled]);
}
