import { useEffect, useRef, useSyncExternalStore } from "react";
import { lsGet, lsSet } from "./data";

const BASE = "/admin";
const listen = (f: () => void) => {
  window.addEventListener("popstate", f);
  return () => window.removeEventListener("popstate", f);
};
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
export const href = (parts: string[]) => BASE + parts.map((p) => "/" + encodeURIComponent(p)).join("");

export function useRoute(): string[] {
  const path = useSyncExternalStore(listen, () => location.pathname);
  return path.slice(BASE.length).split("/").filter(Boolean).map(decode);
}

export function nav(parts: string[], replace = false) {
  const url = href(parts);
  if (url === location.pathname && !location.hash) return;
  history[replace ? "replaceState" : "pushState"](null, "", url + location.search);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function useHeld<T>(on: boolean, v: T): T {
  const ref = useRef(v);
  if (on) ref.current = v;
  return ref.current;
}

export function useTab<T extends string>(base: string[], seg: string | undefined, options: readonly T[], store: string): [T, (v: T) => void] {
  const hit = options.find((o) => slug(o) === seg);
  useEffect(() => {
    if (hit) lsSet(store, hit);
  }, [hit, store]);
  return [hit ?? options.find((o) => o === lsGet(store)) ?? options[0], (v) => nav([...base, slug(v)])];
}
