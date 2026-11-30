import type { ScrollTrigger } from "gsap/ScrollTrigger";

const holds = new WeakSet<ScrollTrigger>();

export function registerHold(st: ScrollTrigger): void {
  holds.add(st);
}

export function unregisterHold(st: ScrollTrigger): void {
  holds.delete(st);
}

export function isHoldTrigger(st: ScrollTrigger): boolean {
  return holds.has(st);
}
