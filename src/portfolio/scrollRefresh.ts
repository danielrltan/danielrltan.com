import { ScrollTrigger } from "gsap/ScrollTrigger";

let pending = false;
export function requestScrollRefresh() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    ScrollTrigger.refresh();
  });
}

export function refreshScrollOnLoaderLift(): () => void {
  const html = document.documentElement;
  let lastLoading = html.classList.contains("loading-active");
  const obs = new MutationObserver(() => {
    const now = html.classList.contains("loading-active");
    if (lastLoading && !now) requestScrollRefresh();
    lastLoading = now;
  });
  obs.observe(html, { attributes: true, attributeFilter: ["class"] });
  if (!lastLoading) requestScrollRefresh();
  return () => obs.disconnect();
}
