import { StrictMode, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Activity, ArrowUpRight, BarChart3, DollarSign, Gauge, Inbox, KeyRound, Megaphone, Pencil, RefreshCw, Users, type LucideIcon } from "lucide-react";
import { KeyError, loadPoddle, loadSite, lsGet, lsSet, type Day, type Row, type SiteStats } from "./data";
import { Loading } from "./Loading";
import { Admin } from "./Admin";
import { Sponsors } from "./Sponsors";
import { Payments } from "./Payments";
import { Doodles } from "./Doodles";
import { Support, type SupportCounts } from "./Support";
import { PODDLE, PODDLE_LOCAL } from "./poddle";
import { Hint, Insights, Seg, VIEWS_HINT, VISITORS_HINT } from "./Insights";
import { href, nav, useRoute } from "./route";
import "../styles/corners.css";
import "./stats.css";

const RANGES = [7, 30, 90] as const;

const PAGES: { id: string; name: string; icon: LucideIcon; range?: boolean }[] = [
  { id: "support", name: "Support", icon: Inbox },
  { id: "insights", name: "Insights", icon: Activity },
  { id: "players", name: "Players", icon: Users },
  { id: "payments", name: "Payments", icon: DollarSign },
  { id: "sponsors", name: "Sponsors", icon: Megaphone },
  { id: "doodles", name: "Doodles", icon: Pencil },
  { id: "traffic", name: "Traffic", icon: BarChart3, range: true },
  { id: "load", name: "Load", icon: Gauge, range: true },
];
const pageOf = (h?: string) => (PAGES.some((p) => p.id === h) ? h! : h === "codes" || h === "log" ? "players" : "");
type Range = (typeof RANGES)[number];

type SiteDef = {
  id: string;
  name: string;
  url: string;
  icon: string;
  load: (key: string, range: number) => Promise<SiteStats>;
};

const KEY = "stats.poddleKey";

const SITES: SiteDef[] = [
  {
    id: "poddle",
    name: "playpoddle.com",
    url: "https://playpoddle.com",
    icon: "https://playpoddle.com/favicon-32.png?v=3",
    load: loadPoddle,
  },
  {
    id: "site",
    name: "danielrltan.com",
    url: "https://danielrltan.com",
    icon: "/dt.png",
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
    const key = lsGet(KEY);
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
          <p>{state.status === "nokey" ? "Add your Poddle key" : state.key ? "Poddle key rejected" : `Couldn’t load (${state.msg})`}</p>
          <button className="btn" onClick={onKeys}>
            <KeyRound size={14} /> Keys
          </button>
        </div>
      )}
    </section>
  );
}

lsSet("stats.umamiKey", "");

function Keys({ onDone }: { onDone: () => void }) {
  const [val, setVal] = useState(() => lsGet(KEY));
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onDone()}>
      <form
        className="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          lsSet(KEY, val.trim());
          onDone();
        }}
      >
        <h3>Keys</h3>
        <label className="field">
          <span>Poddle key</span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={val}
            onChange={(e) => setVal(e.target.value)}
          />
        </label>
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
    const r = Number(lsGet("stats.range"));
    return (RANGES as readonly number[]).includes(r) ? (r as Range) : 30;
  });
  const [tick, setTick] = useState(0);
  const [keys, setKeys] = useState(() => !lsGet(KEY));
  const route = useRoute();
  const at = route.join("/");
  const [first] = useState(() => pageOf(location.hash.slice(1)) || pageOf(lsGet("stats.page")) || "support");
  const page = pageOf(route[0]) || first;
  const last = useRef<Record<string, string[]>>({});
  const [seen, setSeen] = useState<Set<string>>(() => new Set([page]));
  const [counts, setCounts] = useState<SupportCounts | null>(null);
  const [waiting, setWaiting] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const onKeys = useCallback(() => setKeys(true), []);

  const go = (id: string) => {
    nav(last.current[id] ?? [id]);
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    if (!pageOf(route[0])) return nav([page], true);
    last.current[page] = route;
    setSeen((s) => (s.has(page) ? s : new Set(s).add(page)));
    lsSet("stats.page", page);
  }, [at]);
  useEffect(() => {
    document.title = counts && counts.unread ? `(${counts.unread}) Admin` : "Admin";
  }, [counts]);

  const cur = PAGES.find((p) => p.id === page)!;
  const view = (id: string, node: ReactNode) =>
    seen.has(id) || id === "support" || id === "doodles" ? (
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
            <Seg
              value={range}
              options={RANGES}
              label={(r) => `${r}d`}
              onChange={(r) => {
                setRange(r);
                lsSet("stats.range", String(r));
              }}
            />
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
          const n = p.id === "support" && counts ? counts.unread : p.id === "doodles" ? waiting : 0;
          return (
            <a
              key={p.id}
              href={href([p.id])}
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
        {view("support", <Support keyName={KEY} tick={tick} active={page === "support"} onKeys={onKeys} onCounts={setCounts} />)}
        {view("insights", <Insights tick={tick} keyName={KEY} onKeys={onKeys} />)}
        {view("players", <Admin keyName={KEY} tick={tick} onKeys={onKeys} />)}
        {view("payments", <Payments keyName={KEY} tick={tick} onKeys={onKeys} />)}
        {view("sponsors", <Sponsors keyName={KEY} tick={tick} onKeys={onKeys} />)}
        {view("doodles", <Doodles keyName={KEY} tick={tick} onKeys={onKeys} onWaiting={setWaiting} />)}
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
