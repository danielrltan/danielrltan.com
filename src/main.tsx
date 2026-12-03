import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/corners.css";
import App from "./App";
import { initTier } from "./capabilityTier";
import "./index.css";

initTier();

document.documentElement.classList.add("loading-active");

if ("scrollRestoration" in history) {
  const proto = Object.getPrototypeOf(history);
  const desc = Object.getOwnPropertyDescriptor(proto, "scrollRestoration");
  if (desc?.get && desc?.set) {
    const origSet = desc.set.bind(history);
    Object.defineProperty(history, "scrollRestoration", {
      get: desc.get.bind(history),
      set() {
        origSet("manual");
      },
      configurable: true,
    });
  }
  history.scrollRestoration = "manual";
}
window.scrollTo(0, 0);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

document.getElementById("seo-fallback")?.remove();
