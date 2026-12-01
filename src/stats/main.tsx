import { StrictMode, useCallback, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Activity, ArrowUpRight, BarChart3, Gauge, Inbox, KeyRound, Megaphone, RefreshCw, Users, type LucideIcon } from "lucide-react";
import { KeyError, loadPoddle, loadSite, type Day, type Row, type SiteStats } from "./data";
import { Loading } from "./Loading";
import { Admin } from "./Admin";
import { Sponsors } from "./Sponsors";
import { Support, type SupportCounts } from "./Support";
import { PODDLE, PODDLE_LOCAL } from "./poddle";
import { Hint, Insights, VIEWS_HINT, VISITORS_HINT } from "./Insights";
import "./stats.css";

const RANGES = [7, 30, 90] as const;

const PAGES: { id: string; name: string; icon: LucideIcon; range?: boolean }[] = [
  { id: "support", name: "Support", icon: Inbox },
  { id: "insights", name: "Insights", icon: Activity },
  { id: "players", name: "Players", icon: Users },
  { id: "sponsors", name: "Sponsors", icon: Megaphone },
  { id: "traffic", name: "Traffic", icon: BarChart3, range: true },
  { id: "load", name: "Load", icon: Gauge, range: true },
];
const pageOf = (h: string) => (PAGES.some((p) => p.id === h) ? h : "");
type Range = (typeof RANGES)[number];

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k) ?? "";
    } catch {
      return "";
    }
  },
  set: (k: string, v: string) => {
    try {
      if (v) localStorage.setItem(k, v);
      else localStorage.removeItem(k);
    } catch {
    }
  },
};

type SiteDef = {
  id: string;
  name: string;
  url: string;
  icon: string;
  keyName: string;
  keyLabel: string;
  load: (key: string, range: number) => Promise<SiteStats>;
};

const SITES: SiteDef[] = [
  {
    id: "poddle",
    name: "playpoddle.com",
    url: "https://playpoddle.com",
    icon: "https://playpoddle.com/favicon-32.png",
    keyName: "stats.poddleKey",
    keyLabel: "Poddle key",
    load: loadPoddle,
  },
  {
    id: "site",
    name: "danielrltan.com",
    url: "https://danielrltan.com",
    icon: "/dt.png",
    keyName: "stats.poddleKey",
    keyLabel: "Poddle key",
    load: loadSite,
  },
];

const fmt = new Intl.NumberFormat("en");
const fmtDay = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

function Delta({ now, before }: { now: number; before: number }) {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  const cls = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
  return (
    <span className={`delta ${cls}`} title={`Previous period: ${fmt.format(before)}`}>
      {pct > 0 ? "+" : ""}
      {pct}%
    </span>
  );
}

function Chart({ days }: { days: Day[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.views));
  const h = hover == null ? null : days[hover];
  return (
    <div className="chart" onPointerLeave={() => setHover(null)}>
      <div className="bars">
        {days.map((d, i) => (
          <div
            key={d.day}
            className={`col${hover === i ? " on" : ""}`}
            onPointerEnter={() => setHover(i)}
            onPointerDown={() => setHover(i)}
          >
            <div className="bar views" style={{ height: `${(d.views / max) * 100}%` }} />
            <div className="bar visitors" style={{ height: `${(d.visitors / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis">
        <span>{fmtDay(days[0].day)}</span>
        <span>{fmtDay(days[days.length - 1].day)}</span>
      </div>
      {h && (
        <div
          className="tip"
          style={{
            left: `${((hover! + 0.5) / days.length) * 100}%`,
            transform: `translateX(${hover! < days.length * 0.2 ? 0 : hover! > days.length * 0.8 ? -100 : -50}%)`,
          }}
        >
          <div className="tip-day">{fmtDay(h.day)}</div>
          <div className="tip-row">
            <i className="dot visitors" />
            Visitors <b>{fmt.format(h.visitors)}</b>
          </div>
          <div className="tip-row">
            <i className="dot views" />
            Views <b>{fmt.format(h.views)}</b>
          </div>
        </div>
      )}
    </div>
  );
}

function List({ title, rows }: { title: string; rows: Row[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="list">
      <div className="list-head">{title}</div>
      {rows.length === 0 ? (
        <div className="list-empty">None yet</div>
      ) : (
        rows.map((r) => (
          <div className="list-row" key={r.label}>
            <div className="list-fill" style={{ width: `${(r.value / max) * 100}%` }} />
            <span className="list-label">{r.label}</span>
            <span className="list-value">{fmt.format(r.value)}</span>
          </div>
        ))
      )}
    </div>
  );
}

type State = { status: "nokey" } | { status: "loading" } | { status: "error"; key: boolean; msg: string } | { status: "ok"; data: SiteStats };

function SiteCard({ site, range, tick, onKeys }: { site: SiteDef; range: Range; tick: number; onKeys: () => void }) {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    const key = store.get(site.keyName);
    if (!key) return setState({ status: "nokey" });
    let live = true;
    setState((s) => (s.status === "ok" ? s : { status: "loading" }));
    site
      .load(key, range)
      .then((data) => live && setState({ status: "ok", data }))
      .catch((e) => live && setState({ status: "error", key: e instanceof KeyError, msg: String(e?.message ?? e) }));
    return () => {
      live = false;
    };
  }, [site, range, tick]);

  return (
    <section className="card">
      <header className="card-head">
        <img className="favicon" src={site.icon} alt="" width={20} height={20} />
        <h2>{site.name}</h2>
        <a className="ext" href={site.url} target="_blank" rel="noreferrer" aria-label={`Open ${site.name}`}>
          <ArrowUpRight size={16} />
        </a>
      </header>
      {state.status === "ok" ? (
        <>
          <div className="totals">
            <div className="total">
              <div className="total-label">
                <i className="dot visitors" />
                <Hint text={VISITORS_HINT}>Visitors</Hint>
              </div>
              <div className="total-value">
                {fmt.format(state.data.totals.visitors)}
                <Delta now={state.data.totals.visitors} before={state.data.prev.visitors} />
              </div>
            </div>
            <div className="total">
              <div className="total-label">
                <i className="dot views" />
                <Hint text={VIEWS_HINT}>Views</Hint>
              </div>
              <div className="total-value">
                {fmt.format(state.data.totals.views)}
                <Delta now={state.data.totals.views} before={state.data.prev.views} />
              </div>
            </div>
          </div>
          <Chart days={state.data.days} />
          <div className="lists">
            <List title="Pages" rows={state.data.pages} />
            <List title="Sources" rows={state.data.sources} />
          </div>
          {state.data.events && (
            <div className="lists one">
              <List title="Events" rows={state.data.events} />
            </div>
          )}
        </>
      ) : state.status === "loading" ? (
        <div className="empty">
          <div className="spinner" />
        </div>
      ) : (
        <div className="empty">
          <p>{state.status === "nokey" ? `Add your ${site.keyLabel}` : state.key ? `${site.keyLabel} rejected` : `Couldn’t load (${state.msg})`}</p>
          <button className="btn" onClick={onKeys}>
            <KeyRound size={14} /> Keys
          </button>
        </div>
      )}
    </section>
  );
}

const KEYS = SITES.filter((s, i) => SITES.findIndex((x) => x.keyName === s.keyName) === i);
store.set("stats.umamiKey", "");

function Keys({ onDone }: { onDone: () => void }) {
  const [vals, setVals] = useState(() => Object.fromEntries(KEYS.map((s) => [s.keyName, store.get(s.keyName)])));
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onDone()}>
      <form
        className="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          for (const s of KEYS) store.set(s.keyName, vals[s.keyName].trim());
          onDone();
        }}
      >
        <h3>Keys</h3>
        {KEYS.map((s) => (
          <label key={s.id} className="field">
            <span>{s.keyLabel}</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={vals[s.keyName]}
              onChange={(e) => setVals((v) => ({ ...v, [s.keyName]: e.target.value }))}
            />
          </label>
        ))}
        <div className="dialog-foot">
          <button type="button" className="btn ghost" onClick={onDone}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

function App() {
  const [range, setRange] = useState<Range>(() => {
    const r = Number(store.get("stats.range"));
    return (RANGES as readonly number[]).includes(r) ? (r as Range) : 30;
  });
  const [tick, setTick] = useState(0);
  const [keys, setKeys] = useState(() => SITES.every((s) => !store.get(s.keyName)));
  const [page, setPage] = useState(() => pageOf(location.hash.slice(1)) || pageOf(store.get("stats.page")) || "support");
  const [seen, setSeen] = useState<Set<string>>(() => new Set([page]));
  const [counts, setCounts] = useState<SupportCounts | null>(null);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const onKeys = useCallback(() => setKeys(true), []);

  const go = useCallback((id: string) => {
    setPage(id);
    setSeen((s) => (s.has(id) ? s : new Set(s).add(id)));
    store.set("stats.page", id);
    if (location.hash.slice(1) !== id) history.replaceState(null, "", `#${id}`);
    window.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    if (location.hash.slice(1) !== page) history.replaceState(null, "", `#${page}`);
    const on = () => {
      const p = pageOf(location.hash.slice(1));
      if (p) go(p);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    document.title = counts && counts.unread ? `(${counts.unread}) Admin` : "Admin";
  }, [counts]);

  const cur = PAGES.find((p) => p.id === page)!;
  const view = (id: string, node: ReactNode) =>
    seen.has(id) || id === "support" ? (
      <div className="pane" hidden={page !== id} key={id}>
        {node}
      </div>
    ) : null;

  return (
    <main className="page has-nav">
      <header className="top">
        <h1>Admin</h1>
        {PODDLE_LOCAL && <span className="chip static spn-local" title="?poddle=live goes back to playpoddle.com">Poddle: {PODDLE.replace(/^http:\/\//, "")}</span>}
        <div className="controls">
          {cur.range && (
            <div className="seg" role="tablist">
              {RANGES.map((r) => (
                <button
                  key={r}
                  role="tab"
                  aria-selected={range === r}
                  className={range === r ? "on" : ""}
                  onClick={() => {
                    setRange(r);
                    store.set("stats.range", String(r));
                  }}
                >
                  {r}d
                </button>
              ))}
            </div>
          )}
          <button className="icon-btn" onClick={refresh} aria-label="Refresh" title="Refresh">
            <RefreshCw size={15} />
          </button>
          <button className="icon-btn" onClick={onKeys} aria-label="Keys" title="Keys">
            <KeyRound size={15} />
          </button>
        </div>
      </header>
      <nav className="side" aria-label="Sections">
        {PAGES.map((p) => {
          const Icon = p.icon;
          const n = p.id === "support" && counts ? counts.unread : 0;
          return (
            <a
              key={p.id}
              href={`#${p.id}`}
              className={`side-item${page === p.id ? " on" : ""}`}
              aria-current={page === p.id ? "page" : undefined}
              onClick={(e) => {
                e.preventDefault();
                go(p.id);
              }}
            >
              <Icon size={16} />
              <span>{p.name}</span>
              {n > 0 && <b className="side-n">{n}</b>}
            </a>
          );
        })}
      </nav>
      <div className="panes">
        {view("support", <Support keyName="stats.poddleKey" tick={tick} active={page === "support"} onKeys={onKeys} onCounts={setCounts} />)}
        {view("insights", <Insights tick={tick} keyName="stats.poddleKey" onKeys={onKeys} />)}
        {view("players", <Admin keyName="stats.poddleKey" onKeys={onKeys} />)}
        {view("sponsors", <Sponsors keyName="stats.poddleKey" tick={tick} onKeys={onKeys} />)}
        {view(
          "traffic",
          <div className="grid sites">
            {SITES.map((s) => (
              <SiteCard key={s.id} site={s} range={range} tick={tick} onKeys={onKeys} />
            ))}
          </div>,
        )}
        {view("load", <Loading range={range} tick={tick} onKeys={onKeys} />)}
      </div>
      {keys && (
        <Keys
          onDone={() => {
            setKeys(false);
            refresh();
          }}
        />
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
