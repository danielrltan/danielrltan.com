export interface LoadStats {
  elapsedMs: number;
  bytes: number;
  files: number;
  cached: number;
  bytesPerSec: number;
}

let started = false;
let bytes = 0;
let netBytes = 0;
let files = 0;
let cached = 0;
let netSpanEnd = 0;

function add(e: PerformanceResourceTiming) {
  const t = e.transferSize || 0;
  const size = t || e.encodedBodySize || 0;
  files++;
  bytes += size;
  if (t > 0) {
    netBytes += t;
    netSpanEnd = Math.max(netSpanEnd, e.responseEnd);
  } else cached++;
}

export function startLoadStats() {
  if (started || typeof performance === "undefined") return;
  started = true;
  const nav = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (nav) add(nav);
  try {
    const po = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) add(e as PerformanceResourceTiming);
    });
    po.observe({ type: "resource", buffered: true });
  } catch {
    for (const e of performance.getEntriesByType("resource"))
      add(e as PerformanceResourceTiming);
  }
}

export function readLoadStats(): LoadStats {
  const span = netSpanEnd / 1000;
  return {
    elapsedMs: performance.now(),
    bytes,
    files,
    cached,
    bytesPerSec: span > 0 ? netBytes / span : 0,
  };
}

export const fmtKB = (b: number) =>
  b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`;
export const fmtSec = (ms: number) => `${(ms / 1000).toFixed(2)}s`;
export const fmtRate = (bps: number) =>
  bps <= 0 ? "cached" : bps >= 1e6 ? `${(bps / 1e6).toFixed(1)} MB/s` : `${Math.round(bps / 1e3)} KB/s`;
