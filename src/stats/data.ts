import { PODDLE } from "./poddle";

export type Day = { day: string; views: number; visitors: number };
export type Row = { label: string; value: number };
export type Totals = { views: number; visitors: number };
export type SiteStats = {
  days: Day[];
  totals: Totals;
  prev: Totals;
  pages: Row[];
  sources: Row[];
  events?: Row[];
};

export class KeyError extends Error {}

const DAY_MS = 86400e3;
const PODDLE_API = `${PODDLE}/api/traffic`;

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const startOfUtcDay = (t: number) => Math.floor(t / DAY_MS) * DAY_MS;

function spans(range: number, now = Date.now()) {
  const today = startOfUtcDay(now);
  const cur: string[] = [];
  const prev: string[] = [];
  for (let i = range - 1; i >= 0; i--) cur.push(dayOf(today - i * DAY_MS));
  for (let i = 2 * range - 1; i >= range; i--) prev.push(dayOf(today - i * DAY_MS));
  return { cur, prev };
}

const sum = (days: Day[]): Totals =>
  days.reduce((t, d) => ({ views: t.views + d.views, visitors: t.visitors + d.visitors }), { views: 0, visitors: 0 });

function fill(byDay: Map<string, Day>, list: string[]): Day[] {
  return list.map((day) => byDay.get(day) ?? { day, views: 0, visitors: 0 });
}

function top(map: Map<string, number>, n = 8): Row[] {
  return [...map]
    .map(([label, value]) => ({ label, value }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    .slice(0, n);
}

async function getJson(url: string, key: string) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
  if (res.status === 401 || res.status === 403) throw new KeyError("key rejected");
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

type PoddleCell = { views: number; people: number };
type PoddleDay = PoddleCell & {
  day: string;
  sources: (PoddleCell & { source: string })[];
  pages: (PoddleCell & { page: string })[];
  events?: { name: string; detail: string; n: number }[];
};

export const loadPoddle = (key: string, range: number) => loadTraffic("poddleball.com", key, range);
export const loadSite = (key: string, range: number) => loadTraffic("danielrltan.com", key, range);

async function loadTraffic(site: string, key: string, range: number): Promise<SiteStats> {
  const s = spans(range);
  const body = await getJson(`${PODDLE_API}?site=${site}&days=${2 * range}`, key);
  const list: PoddleDay[] = Array.isArray(body?.days) ? body.days : [];
  const byDay = new Map<string, Day>();
  const inRange = new Set(s.cur);
  const pages = new Map<string, number>();
  const sources = new Map<string, number>();
  const events = new Map<string, number>();
  for (const d of list) {
    const bot = d.sources.find((x) => x.source === "bot");
    byDay.set(d.day, {
      day: d.day,
      views: Math.max(0, d.views - (bot?.views ?? 0)),
      visitors: Math.max(0, d.people - (bot?.people ?? 0)),
    });
    if (!inRange.has(d.day)) continue;
    for (const p of d.pages) pages.set(p.page, (pages.get(p.page) ?? 0) + p.views);
    for (const x of d.sources) {
      if (x.source === "bot") continue;
      const label = x.source === "site" ? site : x.source;
      sources.set(label, (sources.get(label) ?? 0) + x.people);
    }
    for (const e of d.events ?? []) {
      const label = e.detail ? `${e.name} · ${e.detail}` : e.name;
      events.set(label, (events.get(label) ?? 0) + e.n);
    }
  }
  const days = fill(byDay, s.cur);
  return {
    days,
    totals: sum(days),
    prev: sum(fill(byDay, s.prev)),
    pages: top(pages),
    sources: top(sources),
    ...(site === "poddleball.com" ? {} : { events: top(events, 12) }),
  };
}

export type KN = { k: string; n: number };
export type LivePlayer = { name: string | null; bot: boolean; ghost?: boolean; status: string | null; ctl?: "kb" | "phone" | "airpod" | null; cam?: boolean | null };
export type LiveCourt = { mode: string; secs: number; score: [number, number]; watchers: number; players: LivePlayer[] };
export type Live = {
  at: number;
  online: number;
  menu: number;
  court: number;
  watching: number;
  signedIn: number;
  guests: number;
  screens: { screen: string; n: number }[];
  countries: { cc: string; n: number }[];
  devices: KN[];
  courts: LiveCourt[];
};
export type InsDay = {
  day: string;
  signups: number;
  players: number;
  matches: number;
  byKind: Record<string, number>;
  sessions: number;
  avgSessionS: number;
  visitors: number;
  gameHours?: number;
  motionHours?: number | null;
};
export type Segment = {
  seg: string;
  dim: string;
  label: string;
  visitors: number;
  sessions: number;
  avgSessionS: number;
  gameHours: number;
  matches: number;
  pressesPerSession: number;
};
export type Insights = {
  gameHours?: number;
  motionHours?: number | null;
  keyboardHours?: number | null;
  playBy?: Record<string, number | null>;
  siteHours?: number;
  segments?: Segment[];
  totals: { accounts: number; players: number; matches: number; gameHoursAllTime?: number };
  active: { d1: number; d7: number; d30: number; d1Accounts: number; d7Accounts: number; d30Accounts: number };
  daily: InsDay[];
  hours: number[];
  match: { avgS: number; medianS: number; endings: Record<string, number> };
  retention: { week: string; signups: number; w1: number | null; w2: number | null; w3: number | null; w4: number | null }[];
  top: { name: string; matches: number; wins: number; trophies: number }[];
  countries: { cc: string; n: number }[];
  devices: KN[];
  os: KN[];
  browsers: KN[];
  sessionLen: KN[];
  screens: { screen: string; opens: number; ms: number }[];
  presses: { key: string; n: number }[];
  invites?: Invites;
  returns?: Returns;
  leaves?: Leaves;
};
export type GA = { g: number | null; a: number | null; n: number };
export type Returns = {
  daily: { day: string; new: GA; d1: GA | null; d7: GA | null }[];
  weekly: { week: string; new: GA; w1: GA | null; w2: GA | null; w3: GA | null; w4: GA | null }[];
  total?: { new: GA; d1: GA & { of: number }; w1: GA & { of: number } };
};
export type Cells = Record<string, Record<string, number | null>>;
export type Leaves = {
  left: number | null;
  dropped: number | null;
  grid: Cells;
  mode: Record<string, number | null>;
  preServe?: Record<string, number | null>;
  when?: Cells;
  ctl?: Cells;
  first?: Cells;
  why?: Cells;
};
export type Invites = {
  links: number;
  copies: number;
  posts: number;
  opens: number;
  openers: number;
  joined: number;
  blocked: number;
  played: number;
  coins: number;
  allTime: { links: number; joined: number; played: number; waiting: number; coins: number };
  daily: { day: string; opens: number; openers: number; joined: number; played: number; coins: number }[];
};

const INSIGHTS_API = `${PODDLE}/api/insights`;
export const loadLive = (key: string): Promise<Live> => getJson(`${INSIGHTS_API}/live`, key);
export type InsResult = Insights | { small: true };
export const loadInsights = (key: string, days: number, seg?: string): Promise<InsResult> =>
  getJson(`${INSIGHTS_API}?days=${days}${seg ? `&seg=${encodeURIComponent(seg)}` : ""}`, key);

export type AdminHit = { name: string; lastOn: number | null; createdAt: number | null };
export type AdminNotice = { id: number | string; kind: "warning" | "message"; text: string; at: number; seenAt: number | null };
export type AdminGift = { id: number | string; coins: number; item: string | null; note: string | null; at: number; shownAt: number | null; withdrawable?: boolean };
export type AdminStats = {
  gameHours: number;
  play: { hits: number; returns: number; chances: number; winners: number; aces: number; smashes: number; ptsWon: number; ptsLost: number; bestRally: number; bestHit: number; bestSpeed: number; hWins: number; hLosses: number; streak: number; bestStreak: number; tourTitles: number };
  matt: { level: string; wins: number; losses: number; bestStreak: number }[];
  ladder: { trophies: number; bestRank: { tier: number | string; div: number | string } | null };
  friends: number;
  itemsOwned: number;
  last30: {
    days: { day: string; matches: number; secs: number }[];
    byKind: { bot: number; human: number; tour: number; tourbot: number };
    endings: { won: number; forfeit: number; left: number; dropped: number };
    quits: number;
    avgMatchS: number;
    hours: number[];
  };
};
export type AdminPlayer = {
  name: string;
  createdAt: number | null;
  lastOn: number | null;
  cc?: string | null;
  renamedAt: number | null;
  lbHidden: boolean;
  sharing: boolean;
  coins: { coins: number; earned: number; spent: number };
  trophies: number;
  rank: { tier: string; div: number | string } | null;
  played: number;
  wins: number;
  losses: number;
  matches30d: number;
  owned: string[];
  notices: AdminNotice[];
  gifts: AdminGift[];
  purchases?: AdminPurchase[];
  live?: { state: "menu" | "court" | "watching" } | null;
  stats?: AdminStats;
};
export type AdminPurchase = { id: number; at: number; paidAt: number | null; endedAt: number | null; pack: string; coins: number; cents: number; status: "paid" | "refunded"; taken: number };
export type AdminItem = { id: string; name: string; kind: string; rarity: string; sold?: boolean; won?: boolean };
export type AdminCode = { code: string; coins: number; item: string | null; items?: string[]; maxUses: number; uses: number; endsAt: number | null; off: boolean; madeAt: number | null };
export type AdminLog = { at: number; action: string; target: string | null; detail: unknown };

const ADMIN_API = `${PODDLE}/api/admin`;

export const adminGet = (key: string, path: string) => getJson(`${ADMIN_API}/${path}`, key);

export async function adminPost(key: string, path: string, body: Record<string, unknown>) {
  const res = await fetch(`${ADMIN_API}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401 || res.status === 403) throw new KeyError("key rejected");
  let out: { ok?: boolean; error?: string; [k: string]: unknown } = {};
  try {
    out = await res.json();
  } catch {
  }
  if (!res.ok || out.ok === false) throw new Error(out.error ? String(out.error) : `${res.status}`);
  return out;
}

export function lsGet(k: string) {
  try {
    return localStorage.getItem(k) ?? "";
  } catch {
    return "";
  }
}
export function lsSet(k: string, v: string) {
  try {
    if (v) localStorage.setItem(k, v);
    else localStorage.removeItem(k);
  } catch {
  }
}

let names: Intl.DisplayNames | null = null;
try {
  names = new Intl.DisplayNames(["en"], { type: "region" });
} catch {
  names = null;
}
export function country(cc: string) {
  if (!/^[A-Za-z]{2}$/.test(cc) || cc === "??") return { flag: "\u{1F310}", name: "Unknown" };
  const up = cc.toUpperCase();
  const flag = String.fromCodePoint(...[...up].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  let name = up;
  try {
    name = names?.of(up) ?? up;
  } catch {
  }
  return { flag, name };
}
