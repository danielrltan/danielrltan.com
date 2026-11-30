const LIVE = "https://playpoddle.com";
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/;
const STORE = "stats.poddleApi";

function pick(): string {
  try {
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return LIVE;
    const q = new URLSearchParams(location.search).get("poddle");
    if (q !== null) {
      const v = q.replace(/\/+$/, "");
      if (LOCAL.test(v)) localStorage.setItem(STORE, v);
      else localStorage.removeItem(STORE);
    }
    const s = localStorage.getItem(STORE) ?? "";
    return LOCAL.test(s) ? s : LIVE;
  } catch {
    return LIVE;
  }
}

export const PODDLE = pick();
export const PODDLE_LOCAL = PODDLE !== LIVE;
