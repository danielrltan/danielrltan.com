import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Camera, CameraOff, Eye, Headphones, Keyboard, KeyRound, Smartphone } from "lucide-react";
import { adminGet, country, KeyError, loadInsights, loadLive, lsGet, lsSet, type InsResult, type Insights as Ins, type Live, type LivePlayer, type Segment, type GA, type Cells, type Leaves } from "./data";
import type { MapRow } from "./WorldMap";
import { nav, useRoute, useTab } from "./route";

const WorldMap = lazy(() => import("./WorldMap"));

const TABS = ["Live", "Players", "Play", "Audience", "Behaviour", "Invites"] as const;
type Tab = (typeof TABS)[number];
const DAYS = [7, 30, 90, 365] as const;
type Days = (typeof DAYS)[number];

const fmt = new Intl.NumberFormat("en");
const n0 = (v: number | undefined | null) => fmt.format(Math.round(v ?? 0));
const pct = (v: number, of: number) => (of > 0 ? Math.round((v / of) * 100) : 0);
const fmtDay = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });

export function dur(s: number) {
  s = Math.max(0, Math.round(s));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return h < 100 ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${fmt.format(h)}h`;
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, "0")}`;

const fmt1 = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const hrs = (v: number | undefined | null) => fmt1.format(v ?? 0);
const HINT = {
  matches: "Finished or abandoned matches, Matt included.",
  gameHours: "Time on court summed over every player: a 10-minute match between two people is 20 minutes.",
  siteHours: "Total time the game was open, menus included.",
  motionHours: "Time on court with a phone or AirPod paddle, Body camera or Auto, by the controls at the end of each match. Counted since Dec 12, 2026.",
  keyboardHours: "Time on court playing with the keyboard. Counted since Dec 12, 2026.",
  sessions: "Each time the game was open, from opening to closing the tab.",
  avgSession: "Mean time the game stayed open per session.",
  visitors: "Different people each day: one person counts once per day, however many pages they load. Summed over the days shown.",
  players: "Anyone who played at least one match (guests and accounts).",
  accounts: "Signed in with Google.",
  a1: "Played or signed in within the last 1 day.",
  a7: "Played or signed in within the last 7 days.",
  a30: "Played or signed in within the last 30 days.",
};
export const VIEWS_HINT = "Every page load, reloads included.";
export const VISITORS_HINT = HINT.visitors;

const prettyKey = (k: string) => k.replace(/[-_]/g, " ");

export function Hint({ text, children }: { text: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(240, window.innerWidth - 24);
    setPos({ left: Math.max(12, Math.min(r.left, window.innerWidth - w - 12)), top: r.bottom + 6 });
  };
  const hide = () => setPos(null);
  return (
    <>
      <span
        ref={ref}
        className="hinted"
        tabIndex={0}
        onPointerEnter={show}
        onPointerLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={() => (pos ? hide() : show())}
      >
        {children}
      </span>
      {pos && (
        <div className="tip hint-tip" role="tooltip" style={{ left: pos.left, top: pos.top }}>
          {text}
        </div>
      )}
    </>
  );
}

export function Tiles({ items }: { items: { label: string; value: string; hint?: string; sub?: string; live?: boolean }[] }) {
  return (
    <div className="ins-tiles" style={{ ["--n" as string]: items.length }}>
      {items.map((t) => (
        <div className="tile" key={t.label}>
          <div className="total-label">{t.live !== undefined && <span className={t.live ? "live-dot on" : "live-dot"} aria-hidden="true" />}{t.hint ? <Hint text={t.hint}>{t.label}</Hint> : t.label}</div>
          <div className="tile-value">{t.value}</div>
          {t.sub && <div className="tile-sub">{t.sub}</div>}
        </div>
      ))}
    </div>
  );
}

export function Block({ title, right, children }: { title?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="ins-block">
      {(title || right) && (
        <div className="ins-block-head">
          <span>{title}</span>
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

type BarRow = { key: string; label: ReactNode; value: number; sub?: string };
function BarList({ rows, empty = "None yet" }: { rows: BarRow[]; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <div className="list-empty">{empty}</div>;
  return (
    <div className="ins-bars">
      {rows.map((r) => (
        <div className="list-row" key={r.key}>
          <div className="list-fill" style={{ width: `${(r.value / max) * 100}%` }} />
          <span className="list-label">{r.label}</span>
          <span className="list-value">
            {n0(r.value)}
            {r.sub && <em>{r.sub}</em>}
          </span>
        </div>
      ))}
    </div>
  );
}

const withShare = (rows: { k: string; n: number }[], label?: (k: string) => ReactNode): BarRow[] => {
  const total = rows.reduce((a, r) => a + r.n, 0);
  return rows.map((r) => ({ key: r.k, label: label ? label(r.k) : r.k, value: r.n, sub: `${pct(r.n, total)}%` }));
};

const countryRows = (rows: { cc: string; n: number }[], share: boolean): BarRow[] => {
  const total = rows.reduce((a, r) => a + r.n, 0);
  return rows.map((r) => {
    const c = country(r.cc);
    return {
      key: r.cc,
      label: (
        <>
          <span className="flag">{c.flag}</span> {c.name}
        </>
      ),
      value: r.n,
      sub: share ? `${pct(r.n, total)}%` : undefined,
    };
  });
};

function CountryMap({ rows, unit, share }: { rows: { cc: string; n: number }[]; unit: string; share: boolean }) {
  const mapRows = useMemo(() => {
    const total = rows.reduce((a, r) => a + r.n, 0);
    const out = new Map<string, MapRow>();
    for (const r of rows) {
      if (!/^[A-Za-z]{2}$/.test(r.cc)) continue;
      const cc = r.cc.toUpperCase();
      const n = (out.get(cc)?.value ?? 0) + r.n;
      const c = country(cc);
      out.set(cc, { cc, label: `${c.flag} ${c.name}`, value: n, sub: share ? `${pct(n, total)}%` : undefined });
    }
    return [...out.values()];
  }, [rows, share]);
  return (
    <Suspense fallback={<div className="wm" />}>
      <WorldMap rows={mapRows} unit={unit} />
    </Suspense>
  );
}

type Series = { name: string; color: string };
export function DayChart({ days, series, values, dec = 0, fmtV }: { days: string[]; series: Series[]; values: number[][]; dec?: number; fmtV?: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = days.map((_, i) => values.reduce((a, v) => a + (v[i] ?? 0), 0));
  const max = Math.max(1, ...totals);
  return (
    <div className="chart ins-chart" onPointerLeave={() => setHover(null)}>
      <div className="bars short">
        {days.map((d, i) => (
          <div key={d} className={`col${hover === i ? " on" : ""}`} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
            <div className="stk" style={{ height: `${(totals[i] / max) * 100}%` }}>
              {series.map((s, si) => (
                <div key={s.name} style={{ flex: values[si][i] ?? 0, background: s.color }} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="axis">
        <span>{days.length ? fmtDay(days[0]) : ""}</span>
        <span>{days.length ? fmtDay(days[days.length - 1]) : ""}</span>
      </div>
      {hover != null && days[hover] && (
        <div
          className="tip"
          style={{
            left: `${((hover + 0.5) / days.length) * 100}%`,
            transform: `translateX(${hover < days.length * 0.2 ? 0 : hover > days.length * 0.8 ? -100 : -50}%)`,
          }}
        >
          <div className="tip-day">{fmtDay(days[hover])}</div>
          {series.map((s, si) => (
            <div className="tip-row" key={s.name}>
              <i className="dot" style={{ background: s.color }} />
              {s.name} <b>{fmtV ? fmtV(values[si][hover] ?? 0) : dec ? hrs(values[si][hover]) : n0(values[si][hover])}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <div className="legend ins-legend">
      {series.map((s) => (
        <span className="legend-item" key={s.name}>
          <i style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

export function Hist({ items, every = 1, unit }: { items: { label: string; value: number; tip?: string }[]; every?: number; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...items.map((i) => i.value));
  const n = items.length;
  return (
    <div className="hist" onPointerLeave={() => setHover(null)}>
      <div className="hist-bars">
        {items.map((it, i) => (
          <div className={`hist-col${hover === i ? " on" : ""}`} key={it.label} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
            {n <= 8 && <span className="hist-val">{n0(it.value)}</span>}
            <div className="hist-bar" style={{ height: `${(it.value / max) * 100}%` }} />
          </div>
        ))}
      </div>
      {hover != null && items[hover] && (
        <div className="tip" style={{ left: `${((hover + 0.5) / n) * 100}%`, transform: `translateX(${hover < n * 0.2 ? 0 : hover > n * 0.8 ? -100 : -50}%)` }}>
          <div className="tip-day">{items[hover].tip ?? items[hover].label}</div>
          <div className="tip-row">
            {unit} <b>{n0(items[hover].value)}</b>
          </div>
        </div>
      )}
      <div className="hist-axis">
        {items.map((it, i) => (
          <span key={it.label}>{i % every === 0 ? it.label : ""}</span>
        ))}
      </div>
    </div>
  );
}

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: readonly T[]; onChange: (v: T) => void; label?: (v: T) => string }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button key={String(o)} role="tab" aria-selected={value === o} className={value === o ? "on" : ""} onClick={() => onChange(o)}>
          {label ? label(o) : String(o)}
        </button>
      ))}
    </div>
  );
}

const MODES: Record<string, string> = { human: "Human", bot: "Matt", ghost: "Ghost", tour: "Tournament", tourbot: "Tournament Matt" };
const mode = (m: string) => MODES[m] ?? m.charAt(0).toUpperCase() + m.slice(1);

const CTL = { kb: [Keyboard, "Keyboard"], phone: [Smartphone, "Phone paddle"], airpod: [Headphones, "AirPod paddle"] } as const;

function Seat({ p, side }: { p?: LivePlayer; side: "a" | "b" }) {
  if (!p) return <div className={`seat ${side} waiting`}>Waiting</div>;
  const kind = p.ghost ? " ghost" : p.bot ? " bot" : p.name ? "" : " guest";
  const name = p.name;
  const [Ctl, ctl] = (p.ctl && CTL[p.ctl]) || [];
  const cam = p.ctl !== "kb" && typeof p.cam === "boolean" ? p.cam : null;
  return (
    <div className={`seat ${side}${kind}`}>
      {name && !p.bot ? (
        <button className="seat-name" onClick={() => nav(["players", name])}>
          {name}
        </button>
      ) : (
        <span className="seat-name">{name ?? "Guest"}</span>
      )}
      {p.bot && !p.ghost && !/matt/i.test(name ?? "") && <span className="chip static bot">Matt</span>}
      {p.ghost && <span className="chip static ghost-seat">Ghost</span>}
      {p.status && <span className={`chip static st-${p.status}`}>{p.status}</span>}
      {(Ctl || cam != null) && (
        <span className="seat-ctl">
          {Ctl && (
            <span title={ctl} aria-label={ctl} role="img">
              <Ctl size={14} />
            </span>
          )}
          {cam != null && (
            <span className={cam ? "" : "off"} title={cam ? "Camera on" : "No camera"} aria-label={cam ? "Camera on" : "No camera"} role="img">
              {cam ? <Camera size={14} /> : <CameraOff size={14} />}
            </span>
          )}
        </span>
      )}
    </div>
  );
}

function LiveTab({ data }: { data: Live }) {
  const courts = data.courts ?? [];
  return (
    <>
      <Tiles
        items={[
          { label: "Online", value: n0(data.online), live: (data.online ?? 0) > 0 },
          { label: "In a menu", value: n0(data.menu) },
          { label: "On court", value: n0(data.court) },
          { label: "Watching", value: n0(data.watching) },
          { label: "Signed in", value: n0(data.signedIn) },
          { label: "Guests", value: n0(data.guests) },
        ]}
      />
      <Block title="Courts" right={<span className="chip static">{courts.length}</span>}>
        {courts.length === 0 ? (
          <div className="list-empty">No courts</div>
        ) : (
          <div className="courts">
            {courts.map((c, i) => (
              <div className="court" key={i}>
                <span className="chip static">{mode(c.mode)}</span>
                <Seat p={c.players[0]} side="a" />
                <div className="court-vs">
                  <b>{c.score?.[0] ?? 0}</b>
                  <i>vs</i>
                  <b>{c.score?.[1] ?? 0}</b>
                </div>
                <Seat p={c.players[1]} side="b" />
                <span className="court-time">{clock(c.secs)}</span>
                <span className="court-watch" title="Watching">
                  <Eye size={13} />
                  {c.watchers}
                </span>
              </div>
            ))}
          </div>
        )}
      </Block>
      <div className="ins-cols">
        <Block title="Countries">
          <div className="wm-split">
            <CountryMap rows={data.countries ?? []} unit="Online" share={false} />
            <BarList rows={countryRows(data.countries ?? [], false)} />
          </div>
        </Block>
      </div>
      <div className="ins-cols two">
        <Block title="Screens">
          <BarList rows={(data.screens ?? []).map((s) => ({ key: s.screen, label: prettyKey(s.screen), value: s.n }))} />
        </Block>
        <Block title="Devices">
          <BarList rows={(data.devices ?? []).map((d) => ({ key: d.k, label: d.k, value: d.n }))} />
        </Block>
      </div>
    </>
  );
}

function Cohorts({ rows }: { rows: Ins["retention"] }) {
  if (!rows.length) return <div className="list-empty">None yet</div>;
  return (
    <div className="scroll">
      <table className="ins-table cohorts">
        <thead>
          <tr>
            <th>Week</th>
            <th>Signups</th>
            {[1, 2, 3, 4].map((w) => (
              <th key={w}>W{w}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.week}>
              <td>{fmtDay(r.week)}</td>
              <td>{n0(r.signups)}</td>
              {[r.w1, r.w2, r.w3, r.w4].map((v, i) => {
                if (v == null) return <td key={i} className="heat">–</td>;
                const p = pct(v, r.signups);
                return (
                  <td key={i} className="heat" style={{ background: `rgba(82,168,255,${Math.min(0.75, (p / 100) * 1.4)})` }} title={`${n0(v)} of ${n0(r.signups)}`}>
                    {p}%
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Returns({ cols, rows }: { cols: string[]; rows: { key: string; label: string; n: GA; cells: (GA | null)[] }[] }) {
  if (!rows.length) return <div className="list-empty">None yet</div>;
  return (
    <div className="scroll">
      <table className="ins-table cohorts">
        <thead>
          <tr>
            <th>First seen</th>
            <th>New</th>
            <th>Guests</th>
            {cols.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{r.label}</td>
              <td>{n0(r.n.n)}</td>
              <td>{r.n.g == null ? "–" : `${pct(r.n.g, r.n.n)}%`}</td>
              {r.cells.map((v, i) => {
                if (v == null) return <td key={i} className="heat">–</td>;
                const p = pct(v.n, r.n.n);
                return (
                  <td key={i} className="heat" style={{ background: `rgba(82,168,255,${Math.min(0.75, (p / 100) * 1.4)})` }}>
                    {p}%{v.g != null && <span className="heat-split">{n0(v.g)} · {n0(v.a)}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const RET_HINT =
  "Browsers new since this count began, guests or signed in. A cell is the share of the cohort that came back; under it, how many were guests · signed in on that day (hidden when either is under 5). Opted-out browsers are never counted; cohorts under 5 are hidden.";
function GuestReturns({ r }: { r: NonNullable<Ins["returns"]> }) {
  const t = r.total, split = (x: GA) => (x.g == null ? undefined : `${n0(x.g)} guests · ${n0(x.a)} signed in`);
  return (
    <Block title="Guest returns" right={<Hint text={RET_HINT}>How it is counted</Hint>}>
      {t && (
        <Tiles
          items={[
            { label: "New browsers", value: n0(t.new.n) },
            { label: "Guests when new", value: t.new.g == null ? "–" : `${pct(t.new.g, t.new.n)}%` },
            { label: "Back next day", value: t.d1.of ? `${pct(t.d1.n, t.d1.of)}%` : "–", sub: t.d1.of ? split(t.d1) : undefined },
            { label: "Back in week 1", value: t.w1.of ? `${pct(t.w1.n, t.w1.of)}%` : "–", sub: t.w1.of ? split(t.w1) : undefined },
          ]}
        />
      )}
      <div className="ins-cols two">
        <Returns cols={["W1", "W2", "W3", "W4"]} rows={r.weekly.map((w) => ({ key: w.week, label: fmtDay(w.week), n: w.new, cells: [w.w1, w.w2, w.w3, w.w4] }))} />
        <Returns cols={["Day 1", "Day 7"]} rows={[...r.daily].reverse().slice(0, 14).map((x) => ({ key: x.day, label: fmtDay(x.day), n: x.new, cells: [x.d1, x.d7] }))} />
      </div>
    </Block>
  );
}

function PlayersTab({ d }: { d: Ins }) {
  const days = d.daily.map((x) => x.day);
  const a = d.active;
  return (
    <>
      <Tiles
        items={[
          { label: "Accounts", value: n0(d.totals.accounts), hint: HINT.accounts },
          { label: "Players", value: n0(d.totals.players), hint: HINT.players },
          { label: "Active 1d", value: n0(a.d1), hint: HINT.a1 },
          { label: "Active 7d", value: n0(a.d7), hint: HINT.a7 },
          { label: "Active 30d", value: n0(a.d30), hint: HINT.a30 },
          { label: "Signed in", value: `${pct(a.d30Accounts, a.d30)}%` },
        ]}
      />
      <div className="ins-cols two">
        <Block title="Signups">
          <DayChart days={days} series={[{ name: "Signups", color: "var(--blue)" }]} values={[d.daily.map((x) => x.signups)]} />
        </Block>
        <Block title="Players">
          <DayChart days={days} series={[{ name: "Players", color: "var(--blue)" }]} values={[d.daily.map((x) => x.players)]} />
        </Block>
      </div>
      <Block title="Retention">
        <Cohorts rows={d.retention} />
      </Block>
      {d.returns && <GuestReturns r={d.returns} />}
      <Block title="Top players">
        {d.top.length === 0 ? (
          <div className="list-empty">None yet</div>
        ) : (
          <div className="scroll">
            <table className="ins-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th className="l">Player</th>
                  <th>Matches</th>
                  <th>Wins</th>
                  <th>Win rate</th>
                  <th>Trophies</th>
                </tr>
              </thead>
              <tbody>
                {d.top.map((t, i) => (
                  <tr key={t.name}>
                    <td className="dim">{i + 1}</td>
                    <td className="l">{t.name}</td>
                    <td>{n0(t.matches)}</td>
                    <td>{n0(t.wins)}</td>
                    <td>{pct(t.wins, t.matches)}%</td>
                    <td>{n0(t.trophies)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Block>
    </>
  );
}

const KINDS: { k: string; name: string; color: string }[] = [
  { k: "bot", name: "Matt", color: "#52a8ff" },
  { k: "human", name: "Human", color: "#3fb950" },
  { k: "tour", name: "Tournament", color: "#ffb347" },
  { k: "tourbot", name: "Tournament Matt", color: "#a78bfa" },
];
const ENDINGS: Record<string, string> = { won: "Played out", forfeit: "Forfeit" };
const WHO: [string, string][] = [["matt", "Matt"], ["ghost", "Ghost"], ["person", "Person"], ["tour", "Tournament"]];
const AT: [string, string][] = [["start", "Before 1st point"], ["behind", "Behind"], ["level", "Level"], ["ahead", "Ahead"], ["card", "Result card"]];
const MODE: Record<string, string> = { classic: "Classic", twist: "Court Chaos", super: "Superpowers", mayhem: "Mayhem" };
const LEAVES_HINT = "Every seat that left a court with an opponent or a result card up, guests included, from tabs that send usage totals. Dropped = the tab closed or lost its connection and did not come back within 15 s (Matt and ghost courts too since Dec 12).";
function Leaving({ l }: { l: NonNullable<Ins["leaves"]> }) {
  const cell = (w: string, a: string) => l.grid[w]?.[a] ?? 0;
  const whoT = (w: string) => AT.reduce((n, [a]) => n + cell(w, a), 0), atT = (a: string) => WHO.reduce((n, [w]) => n + cell(w, a), 0);
  const total = (l.left ?? 0) + (l.dropped ?? 0), max = Math.max(1, ...WHO.flatMap(([w]) => AT.map(([a]) => cell(w, a))));
  return (
    <>
      <Tiles
        items={[
          { label: "Matches left", value: n0(total), hint: LEAVES_HINT },
          { label: "Pressed Leave", value: l.left === null ? "under 5" : n0(l.left) },
          { label: "Dropped", value: l.dropped === null ? "under 5" : n0(l.dropped) },
          { label: "From result card", value: `${pct(atT("card"), total)}%` },
          { label: "While behind", value: `${pct(atT("behind"), total)}%` },
        ]}
      />
      <div className="scroll">
        <table className="ins-table cohorts">
          <thead>
            <tr>
              <th className="l">Against</th>
              {AT.map(([, n]) => (
                <th key={n}>{n}</th>
              ))}
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {WHO.map(([w, n]) => (
              <tr key={w}>
                <td className="l">{n}</td>
                {AT.map(([a]) => (
                  <td key={a} className="heat" style={{ background: `rgba(82,168,255,${Math.min(0.75, (cell(w, a) / max) * 0.75)})` }}>
                    {n0(cell(w, a))}
                  </td>
                ))}
                <td>{n0(whoT(w))}</td>
              </tr>
            ))}
            <tr>
              <td className="l dim">Total</td>
              {AT.map(([a]) => (
                <td key={a}>{n0(atT(a))}</td>
              ))}
              <td>{n0(total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

const WHEN: [string, string][] = [["<10s", "Under 10 s"], ["10-30s", "10 to 30 s"], ["30-60s", "30 to 60 s"], ["60s+", "Over 60 s"]];
const SETUP: [string, string][] = [
  ["wait", "Nothing set up"],
  ["wait-phone", "Phone joined, not ready"],
  ["wait-airpod", "AirPod, not ready"],
  ["kb", "Keyboard"],
  ["phone-body", "Phone, camera"],
  ["phone-auto", "Phone, Auto"],
  ["airpod-body", "AirPod, camera"],
  ["airpod-auto", "AirPod, Auto"],
];
const FIRST: [string, string][] = [["first", "First match"], ["again", "Played before"], ["unknown", "Unknown"]];
const WHY: [string, string][] = [["away", "Page closed"], ["lost", "Connection lost"], ["nopong", "No answer"], ["slow", "Too slow"], ["other", "Other"]];
function Split({ cells, cols }: { cells?: Cells; cols: [string, string][] }) {
  const rows = WHO.flatMap(([w, wn]) => AT.filter(([a]) => cells?.[`${w}.${a}`]).map(([a, an]) => ({ k: `${w}.${a}`, label: `${wn}, ${an.toLowerCase()}`, c: cells![`${w}.${a}`] })));
  const shown = cols.filter(([c]) => rows.some((r) => c in r.c));
  if (!rows.length) return <div className="list-empty">None yet</div>;
  return (
    <div className="scroll">
      <table className="ins-table cohorts">
        <thead>
          <tr>
            <th className="l">Leaving</th>
            {shown.map(([c, n]) => (
              <th key={c}>{n}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const sum = Math.max(1, shown.reduce((n, [c]) => n + (r.c[c] ?? 0), 0));
            return (
              <tr key={r.k}>
                <td className="l">{r.label}</td>
                {shown.map(([c]) => {
                  const v = r.c[c];
                  return (
                    <td key={c} className="heat" style={{ background: `rgba(82,168,255,${Math.min(0.75, ((v ?? 0) / sum) * 0.75)})` }}>
                      {v === null ? <span className="dim">under 5</span> : n0(v)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
function WhyLeave({ l }: { l: Leaves }) {
  const pre = WHO.filter(([w]) => l.preServe?.[w] !== undefined);
  return (
    <>
      <Block title="Seconds into the match" right={<Hint text="From the moment both seats were filled. A seat let go after a drop counts at the moment it dropped.">How</Hint>}>
        {pre.length > 0 && <Tiles items={pre.map(([w, n]) => ({ label: `${n}, before any serve`, value: l.preServe![w] === null ? "under 5" : n0(l.preServe![w]), hint: "Left at 0-0 before a ball was struck." }))} />}
        <Split cells={l.when} cols={WHEN} />
      </Block>
      <Block title="Controls set up" right={<Hint text="What the leaver's seat had when they left. Not ready: no paddle movement had reached the court yet, so the serve countdown never started. AirPod is a seat moving without a phone joined.">How</Hint>}>
        <Split cells={l.ctl} cols={SETUP} />
      </Block>
      <Block title="First match" right={<Hint text="Signed in: the account had no counted match before this one. Guest: this browser was first seen today and it is the first match since the page opened. Unknown: a guest whose page did not say its first day (an older browser, or a second page load that day).">How</Hint>}>
        <Split cells={l.first} cols={FIRST} />
      </Block>
      <Block title="Why the connection closed" right={<Hint text="Dropped seats only. Page closed: the browser closed the page or went to another one. Connection lost: no goodbye from the browser (a crash, sleep or the network). No answer and Too slow: our server cut a connection that stopped answering pings or could not keep up.">How</Hint>}>
        <Split cells={l.why} cols={WHY} />
      </Block>
    </>
  );
}

export function HourOfDay({ hours }: { hours: number[] }) {
  const [local, setLocal] = useState(false);
  const rows = useMemo(() => {
    const base = hours?.length === 24 ? hours : Array(24).fill(0);
    const off = local ? Math.round(-new Date().getTimezoneOffset() / 60) : 0;
    const out: number[] = Array(24).fill(0);
    base.forEach((v, h) => (out[(((h + off) % 24) + 24) % 24] = v));
    const zone = local ? new Intl.DateTimeFormat("en", { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? "Local" : "UTC";
    const at = (h: number) => new Date(Date.UTC(2000, 0, 1, h % 24)).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
    return out.map((v, h) => ({ label: String(h), value: v, tip: `${at(h)} – ${at(h + 1)} ${zone}` }));
  }, [hours, local]);
  return (
    <Block title="Hour of day" right={<Seg value={local ? "Local" : "UTC"} options={["UTC", "Local"] as const} onChange={(v) => setLocal(v === "Local")} />}>
      <Hist items={rows} every={3} unit="Matches" />
    </Block>
  );
}

function PlayTab({ d }: { d: Ins }) {
  const days = d.daily.map((x) => x.day);
  const total = d.daily.reduce((a, x) => a + x.matches, 0);
  const kinds = KINDS.filter((k) => d.daily.some((x) => (x.byKind?.[k.k] ?? 0) > 0));
  const endings = Object.entries(d.match.endings ?? {}).filter(([k]) => k in ENDINGS).sort((a, b) => b[1] - a[1]);
  const endTotal = endings.reduce((a, [, v]) => a + v, 0);
  return (
    <>
      <Tiles
        items={[
          ...(d.motionHours !== undefined ? [{ label: "Motion hours", value: d.motionHours === null ? "under 5" : `${hrs(d.motionHours)}h`, hint: HINT.motionHours }] : []),
          ...(d.gameHours != null ? [{ label: "Game hours", value: `${hrs(d.gameHours)}h`, hint: HINT.gameHours }] : []),
          ...(d.keyboardHours !== undefined ? [{ label: "Keyboard hours", value: d.keyboardHours === null ? "under 5" : `${hrs(d.keyboardHours)}h`, hint: HINT.keyboardHours }] : []),
          { label: "Matches", value: n0(total), hint: HINT.matches },
          { label: "Average length", value: dur(d.match.avgS) },
          { label: "Median length", value: dur(d.match.medianS) },
          ...(d.totals.gameHoursAllTime != null ? [{ label: "All-time game hours", value: `${hrs(d.totals.gameHoursAllTime)}h`, hint: HINT.gameHours }] : []),
        ]}
      />
      <Block title="Matches">
        <DayChart days={days} series={kinds.map((k) => ({ name: k.name, color: k.color }))} values={kinds.map((k) => d.daily.map((x) => x.byKind?.[k.k] ?? 0))} />
        <Legend series={kinds} />
      </Block>
      <div className="ins-cols two">
        {d.daily.some((x) => x.motionHours != null) && (
          <Block title="Motion hours">
            <DayChart days={days} series={[{ name: "Motion hours", color: "var(--blue)" }]} values={[d.daily.map((x) => x.motionHours ?? 0)]} dec={1} />
          </Block>
        )}
        {d.daily.some((x) => x.gameHours != null) && (
          <Block title="Game hours">
            <DayChart days={days} series={[{ name: "Game hours", color: "#3fb950" }]} values={[d.daily.map((x) => x.gameHours ?? 0)]} dec={1} />
          </Block>
        )}
      </div>
      <div className="ins-cols two">
        <HourOfDay hours={d.hours} />
        <Block title="Endings, signed in" right={<Hint text="From the match log: signed-in players only. Forfeit mixes leaving a person or tournament match, a dropped seat let go, an agreed forfeit and conceding to Matt; leaving Matt or a ghost is never logged (see Leaving matches).">Why no Left</Hint>}>
          <BarList rows={endings.map(([k, v]) => ({ key: k, label: ENDINGS[k] ?? k, value: v, sub: `${pct(v, endTotal)}%` }))} />
        </Block>
      </div>
      {d.leaves && (
        <>
          <Block title="Leaving matches">
            <Leaving l={d.leaves} />
          </Block>
          <Block title="Left by mode">
            <BarList rows={Object.entries(d.leaves.mode).map(([k, v]) => [k, v ?? 0] as const).sort((a, b) => b[1] - a[1]).map(([k, v], _, all) => ({ key: k, label: MODE[k] ?? k, value: v, sub: `${pct(v, all.reduce((n, [, x]) => n + x, 0))}%` }))} />
          </Block>
          <WhyLeave l={d.leaves} />
        </>
      )}
    </>
  );
}

const DIMS = [
  { dim: "country", name: "Country", group: "Country" },
  { dim: "device", name: "Device", group: "Device" },
  { dim: "os", name: "OS", group: "OS" },
  { dim: "browser", name: "Browser", group: "Browser" },
  { dim: "account", name: "Account", group: "Signed in / Guest" },
  { dim: "newret", name: "New vs returning accounts", group: "Accounts: new / returning" },
] as const;

const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
function segLabel(s: Segment) {
  const v = s.seg.slice(2);
  if (s.seg === "c:other") return "Other countries";
  switch (s.seg[0]) {
    case "c": {
      const c = country(v);
      return `${c.flag} ${c.name}`;
    }
    case "a":
      return v === "in" ? "Signed in" : "Guest";
    case "n":
      return v === "new" ? "New account" : "Returning account";
    case "d":
      return cap(v);
    default:
      return s.label || v;
  }
}
const queryable = (s: Segment) => s.seg !== "c:other";

function Compare({ segments, seg, onPick }: { segments: Segment[]; seg: string; onPick: (s: string) => void }) {
  const [dim, setDim] = useState<string>(() => {
    const v = lsGet("stats.insDim");
    return DIMS.some((x) => x.dim === v) ? v : "country";
  });
  const rows = segments.filter((s) => s.dim === dim).sort((a, b) => b.visitors - a.visitors);
  const cols: { name: string; get: (s: Segment) => number; show: (v: number) => string }[] = [
    { name: "Visitors", get: (s) => s.visitors, show: n0 },
    { name: "Sessions", get: (s) => s.sessions, show: n0 },
    { name: "Avg session", get: (s) => s.avgSessionS, show: dur },
    { name: "Game hours", get: (s) => s.gameHours, show: (v) => `${hrs(v)}h` },
    { name: "Matches / visitor", get: (s) => (s.visitors ? s.matches / s.visitors : 0), show: (v) => v.toFixed(2) },
    { name: "Presses / session", get: (s) => s.pressesPerSession, show: (v) => fmt1.format(v) },
  ];
  const max = cols.map((c) => Math.max(1e-9, ...rows.map(c.get)));
  return (
    <Block
      title="Compare"
      right={
        <Seg
          value={dim}
          options={DIMS.map((x) => x.dim)}
          label={(v) => DIMS.find((x) => x.dim === v)?.name ?? v}
          onChange={(v) => {
            setDim(v);
            lsSet("stats.insDim", v);
          }}
        />
      }
    >
      {rows.length === 0 ? (
        <div className="list-empty">Too few people</div>
      ) : (
        <div className="scroll">
          <table className="ins-table compare">
            <thead>
              <tr>
                <th>{DIMS.find((x) => x.dim === dim)?.name}</th>
                {cols.map((c) => (
                  <th key={c.name}>{c.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr
                  key={s.seg}
                  className={`${queryable(s) ? "pick" : ""}${s.seg === seg ? " on" : ""}`}
                  onClick={queryable(s) ? () => onPick(s.seg) : undefined}
                  onKeyDown={queryable(s) ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick(s.seg)) : undefined}
                  tabIndex={queryable(s) ? 0 : undefined}
                >
                  <td>{segLabel(s)}</td>
                  {cols.map((c, i) => {
                    const v = c.get(s);
                    return (
                      <td key={c.name} className="cmp">
                        <i style={{ ["--f" as string]: v / max[i] }} />
                        <span>{c.show(v)}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Block>
  );
}

function WhoSelect({ segments, value, onChange }: { segments: Segment[]; value: string; onChange: (v: string) => void }) {
  return (
    <select className="who" aria-label="Who" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Everyone</option>
      {DIMS.map((g) => {
        const rows = segments.filter((s) => s.dim === g.dim && queryable(s)).sort((a, b) => b.visitors - a.visitors);
        return rows.length ? (
          <optgroup key={g.dim} label={g.group}>
            {rows.map((s) => (
              <option key={s.seg} value={s.seg}>
                {segLabel(s)}
              </option>
            ))}
          </optgroup>
        ) : null;
      })}
    </select>
  );
}

function AudienceTab({ d, segments, seg, onPick }: { d: Ins; segments: Segment[]; seg: string; onPick: (s: string) => void }) {
  const days = d.daily.map((x) => x.day);
  const sessions = d.daily.reduce((a, x) => a + x.sessions, 0);
  const avg = sessions ? d.daily.reduce((a, x) => a + x.avgSessionS * x.sessions, 0) / sessions : 0;
  return (
    <>
      <Tiles
        items={[
          { label: "Sessions", value: n0(sessions), hint: HINT.sessions },
          { label: "Average session", value: dur(avg), hint: HINT.avgSession },
          { label: "Visitors", value: n0(d.daily.reduce((a, x) => a + x.visitors, 0)), hint: HINT.visitors },
          ...(d.siteHours != null ? [{ label: "Hours on site", value: `${hrs(d.siteHours)}h`, hint: HINT.siteHours }] : []),
        ]}
      />
      <Compare segments={segments} seg={seg} onPick={onPick} />
      <div className="ins-cols two">
        <Block title="Countries">
          <CountryMap rows={d.countries} unit="Visitors" share />
          <BarList rows={countryRows(d.countries, true)} />
          <a className="credit" href="https://db-ip.com" target="_blank" rel="noreferrer">
            IP geolocation by DB-IP
          </a>
        </Block>
        <div className="ins-stack">
          <Block title="Devices">
            <BarList rows={withShare(d.devices)} />
          </Block>
          <Block title="Operating systems">
            <BarList rows={withShare(d.os)} />
          </Block>
          <Block title="Browsers">
            <BarList rows={withShare(d.browsers)} />
          </Block>
        </div>
      </div>
      <div className="ins-cols two">
        <Block title="Session length">
          <Hist items={d.sessionLen.map((s) => ({ label: s.k, value: s.n }))} unit="Sessions" />
        </Block>
        <Block title="Sessions per day">
          <DayChart days={days} series={[{ name: "Sessions", color: "var(--blue)" }]} values={[d.daily.map((x) => x.sessions)]} />
        </Block>
      </div>
    </>
  );
}

function BehaviourTab({ d }: { d: Ins }) {
  const [q, setQ] = useState("");
  const totalMs = d.screens.reduce((a, s) => a + s.ms, 0);
  const screens = [...d.screens].sort((a, b) => b.ms - a.ms);
  const needle = q.trim().toLowerCase();
  const presses = d.presses.filter((p) => !needle || p.key.toLowerCase().includes(needle)).slice(0, 40);
  return (
    <>
      <Block title="Screens">
        {screens.length === 0 ? (
          <div className="list-empty">None yet</div>
        ) : (
          <div className="scroll">
            <table className="ins-table">
              <thead>
                <tr>
                  <th>Screen</th>
                  <th>Opens</th>
                  <th>Total time</th>
                  <th>Per open</th>
                  <th className="share-col">Share</th>
                </tr>
              </thead>
              <tbody>
                {screens.map((s) => {
                  const share = pct(s.ms, totalMs);
                  return (
                    <tr key={s.screen}>
                      <td>{prettyKey(s.screen)}</td>
                      <td>{n0(s.opens)}</td>
                      <td>{dur(s.ms / 1000)}</td>
                      <td>{s.opens ? dur(s.ms / 1000 / s.opens) : "–"}</td>
                      <td className="share-col">
                        <div className="share">
                          <div className="share-track">
                            <div style={{ width: `${(s.ms / Math.max(1, screens[0].ms)) * 100}%` }} />
                          </div>
                          <span>{share}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Block>
      <Block title="Buttons pressed" right={<input className="filter" type="search" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter buttons" />}>
        <BarList rows={presses.map((p) => ({ key: p.key, label: <span className="mono">{p.key}</span>, value: p.n }))} empty="No match" />
      </Block>
    </>
  );
}

const INV_HINT = {
  links: "Accounts whose invite link was made: Invite friends, or a phone's Friends view, opened for the first time.",
  copies: "Presses of Copy invite, or of a phone's Invite button.",
  posts: "Presses of the X post link. X never tells Poddle who posted or where.",
  blocked: "Joins refused by the farming rules: the inviter's own browser, device or network.",
  coins: "Gift coins given to both players, claimed or not.",
  opened: "Different people each day who loaded an invite link. Crawlers and link previews are left out.",
  joined: "New accounts made through an invite link, blocked ones left out.",
  played: "Invited accounts that finished their first counted match. This is what pays both players.",
  waiting: "Joined, first counted match not played yet.",
};

function InvitesTab({ d, keyName, days: range, tick }: { d: Ins; keyName: string; days: number; tick: number }) {
  const v = d.invites;
  if (!v)
    return (
      <div className="empty">
        <p>No invite data</p>
      </div>
    );
  const days = v.daily.map((x) => x.day);
  const row = (name: string, hint: string, value: number, of?: number): BarRow => ({ key: name, label: <Hint text={of == null ? hint : `${hint} The percentage is of the row above.`}>{name}</Hint>, value, sub: of == null ? undefined : `${pct(value, of)}%` });
  return (
    <>
      <Tiles
        items={[
          { label: "Links made", value: n0(v.links), hint: INV_HINT.links },
          { label: "Copies", value: n0(v.copies), hint: INV_HINT.copies },
          { label: "X posts", value: n0(v.posts), hint: INV_HINT.posts },
          { label: "Blocked", value: n0(v.blocked), hint: INV_HINT.blocked },
          { label: "Coins given", value: n0(v.coins), hint: INV_HINT.coins },
        ]}
      />
      <div className="ins-cols two">
        <Block title="Funnel">
          <BarList rows={[row("Opened a link", INV_HINT.opened, v.openers), row("Joined", INV_HINT.joined, v.joined, v.openers), row("Played", INV_HINT.played, v.played, v.joined)]} />
        </Block>
        <Block title="All time">
          <BarList
            rows={[
              row("Links made", INV_HINT.links, v.allTime.links),
              row("Joined", INV_HINT.joined, v.allTime.joined),
              row("Played", INV_HINT.played, v.allTime.played),
              row("To play", INV_HINT.waiting, v.allTime.waiting),
            ]}
          />
        </Block>
      </div>
      <div className="ins-cols two">
        <Block title="Joined">
          <DayChart days={days} series={[{ name: "Joined", color: "var(--blue)" }]} values={[v.daily.map((x) => x.joined)]} />
        </Block>
        <Block title="Played">
          <DayChart days={days} series={[{ name: "Played", color: "var(--blue)" }]} values={[v.daily.map((x) => x.played)]} />
        </Block>
      </div>
      <InviteJoins keyName={keyName} days={range} tick={tick} />
    </>
  );
}

type InviteJoin = { inviter: string | null; name: string | null; joinedAt: number; decidedAt: number | null; how: "paid" | "capped" | "blocked" | null; inviterCoins: number; coins: number };
const JOIN_HOW = {
  paid: ["Paid", "First counted match played: both players got their gift."],
  capped: ["Capped", "First counted match played, but the inviter was over the invite cap: only the new player got a gift."],
  blocked: ["Blocked", INV_HINT.blocked],
  wait: ["To play", INV_HINT.waiting],
} as const;
const stamp = (t: number) => new Date(t).toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Who({ name }: { name: string | null }) {
  return name ? (
    <button className="seat-name" onClick={() => nav(["players", name])}>
      {name}
    </button>
  ) : (
    <span className="dim">Deleted</span>
  );
}

function InviteJoins({ keyName, days, tick }: { keyName: string; days: number; tick: number }) {
  const [rows, setRows] = useState<InviteJoin[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    const key = lsGet(keyName);
    if (!key) return;
    let alive = true;
    adminGet(key, `invites?days=${days}`)
      .then((x: { joins?: InviteJoin[] }) => alive && (setRows(x.joins ?? []), setErr("")))
      .catch((e) => alive && setErr(e instanceof KeyError ? "Key rejected" : `Couldn’t load (${e?.message ?? e})`));
    return () => {
      alive = false;
    };
  }, [keyName, days, tick]);
  return (
    <Block title="Joins">
      {err ? (
        <div className="list-empty">{err}</div>
      ) : !rows ? (
        <div className="list-empty">Loading</div>
      ) : rows.length === 0 ? (
        <div className="list-empty">None yet</div>
      ) : (
        <div className="scroll">
          <table className="ins-table">
            <thead>
              <tr>
                <th className="l">Inviter</th>
                <th className="l">New player</th>
                <th className="l">Joined</th>
                <th className="l">Status</th>
                <th>To inviter</th>
                <th>To new player</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const [label, hint] = JOIN_HOW[r.how ?? "wait"];
                return (
                  <tr key={`${r.joinedAt}-${i}`}>
                    <td className="l">
                      <Who name={r.inviter} />
                    </td>
                    <td className="l">
                      <Who name={r.name} />
                    </td>
                    <td className="l dim">{stamp(r.joinedAt)}</td>
                    <td className="l">
                      <Hint text={r.decidedAt ? `${hint} Decided ${stamp(r.decidedAt)}.` : hint}>{label}</Hint>
                    </td>
                    <td>{r.inviterCoins ? n0(r.inviterCoins) : <span className="dim">0</span>}</td>
                    <td>{r.coins ? n0(r.coins) : <span className="dim">0</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Block>
  );
}

type Fetch<T> = { status: "loading" } | { status: "error"; key: boolean; msg: string } | { status: "ok"; data: T };

export function Insights({ tick, keyName, onKeys }: { tick: number; keyName: string; onKeys: () => void }) {
  const r = useRoute();
  const [tab, setTab] = useTab(["insights"], r[0] === "insights" ? r[1] : undefined, TABS, "stats.insTab");
  const [days, setDays] = useState<Days>(() => {
    const v = Number(lsGet("stats.insDays"));
    return (DAYS as readonly number[]).includes(v) ? (v as Days) : 30;
  });
  const [live, setLive] = useState<Fetch<Live>>({ status: "loading" });
  const [ins, setIns] = useState<Fetch<Ins>>({ status: "loading" });
  const [seg, setSeg] = useState<string>(() => lsGet("stats.insSeg"));
  const [segIns, setSegIns] = useState<Fetch<Ins | "small"> & { for?: string }>({ status: "loading" });
  const isLive = tab === "Live";
  const whoTab = tab === "Play" || tab === "Audience" || tab === "Behaviour";
  const segments = (ins.status === "ok" ? ins.data.segments : undefined) ?? [];
  const segKnown = ins.status === "ok" && ins.data.segments != null;
  const activeSeg = segKnown && segments.some((s) => s.seg === seg && s.seg !== "c:other") ? seg : "";
  useEffect(() => {
    if (segKnown && seg && !activeSeg) {
      setSeg("");
      lsSet("stats.insSeg", "");
    }
  }, [segKnown, seg, activeSeg]);
  const pick = (v: string) => {
    setSeg(v);
    lsSet("stats.insSeg", v);
  };

  useEffect(() => {
    if (!isLive) return;
    const key = lsGet(keyName);
    if (!key) return setLive({ status: "error", key: true, msg: "no key" });
    let alive = true;
    const pull = () => {
      if (document.hidden) return;
      loadLive(key)
        .then((data) => alive && setLive({ status: "ok", data }))
        .catch((e) => alive && setLive((s) => (s.status === "ok" ? s : { status: "error", key: e instanceof KeyError, msg: String(e?.message ?? e) })));
    };
    pull();
    const id = setInterval(pull, 5000);
    document.addEventListener("visibilitychange", pull);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", pull);
    };
  }, [isLive, keyName, tick]);

  useEffect(() => {
    if (isLive) return;
    const key = lsGet(keyName);
    if (!key) return setIns({ status: "error", key: true, msg: "no key" });
    let alive = true;
    setIns((s) => (s.status === "ok" ? s : { status: "loading" }));
    loadInsights(key, days)
      .then((data) => alive && setIns({ status: "ok", data: normalise(data as Ins) }))
      .catch((e) => alive && setIns({ status: "error", key: e instanceof KeyError, msg: String(e?.message ?? e) }));
    return () => {
      alive = false;
    };
  }, [isLive, days, keyName, tick]);

  useEffect(() => {
    if (isLive || !activeSeg || !whoTab) return;
    const key = lsGet(keyName);
    if (!key) return;
    let alive = true;
    const tag = `${days}|${activeSeg}`;
    setSegIns((s) => (s.status === "ok" && s.for === tag ? s : { status: "loading" }));
    loadInsights(key, days, activeSeg)
      .then((r: InsResult) => alive && setSegIns({ status: "ok", for: tag, data: "small" in r && r.small ? "small" : normalise(r as Ins) }))
      .catch((e) => alive && setSegIns({ status: "error", key: e instanceof KeyError, msg: String(e?.message ?? e) }));
    return () => {
      alive = false;
    };
  }, [isLive, days, activeSeg, whoTab, keyName, tick]);

  const useSeg = !isLive && whoTab && !!activeSeg;
  const state: Fetch<unknown> = isLive ? live : useSeg && ins.status === "ok" ? segIns : ins;
  let body: ReactNode;
  if (state.status === "ok" && useSeg && (segIns as { for?: string }).for !== `${days}|${activeSeg}`) {
    body = (
      <div className="empty">
        <div className="spinner" />
      </div>
    );
  } else if (state.status === "ok") {
    const sd = (segIns as { data?: Ins | "small" }).data;
    body = isLive ? (
      <LiveTab data={(live as { data: Live }).data} />
    ) : useSeg && sd === "small" ? (
      <div className="empty">
        <p>Too few people</p>
      </div>
    ) : (
      <Static d={useSeg ? (sd as Ins) : (ins as { data: Ins }).data} tab={tab} segments={segments} seg={activeSeg} onPick={pick} keyName={keyName} days={days} tick={tick} />
    );
  } else if (state.status === "loading") {
    body = (
      <div className="empty">
        <div className="spinner" />
      </div>
    );
  } else {
    body = (
      <div className="empty">
        <p>{state.key ? "Poddle key missing or rejected" : `Couldn’t load (${state.msg})`}</p>
        <button className="btn" onClick={onKeys}>
          <KeyRound size={14} /> Keys
        </button>
      </div>
    );
  }

  return (
    <section className="card ins-card">
      <header className="card-head ins-head">
        <h2>Poddle</h2>
        <div className="ins-tabs">
          <Seg
            value={tab}
            options={TABS}
            onChange={setTab}
          />
        </div>
        {whoTab && segKnown && <WhoSelect segments={segments} value={activeSeg} onChange={pick} />}
        {!isLive && (
          <Seg
            value={days}
            options={DAYS}
            label={(v) => `${v}d`}
            onChange={(v) => {
              setDays(v);
              lsSet("stats.insDays", String(v));
            }}
          />
        )}
      </header>
      {body}
    </section>
  );
}

function Static({ d, tab, segments, seg, onPick, keyName, days, tick }: { d: Ins; tab: Tab; segments: Segment[]; seg: string; onPick: (s: string) => void; keyName: string; days: number; tick: number }) {
  return tab === "Players" ? (
    <PlayersTab d={d} />
  ) : tab === "Play" ? (
    <PlayTab d={d} />
  ) : tab === "Audience" ? (
    <AudienceTab d={d} segments={segments} seg={seg} onPick={onPick} />
  ) : tab === "Invites" ? (
    <InvitesTab d={d} keyName={keyName} days={days} tick={tick} />
  ) : (
    <BehaviourTab d={d} />
  );
}

function normalise(d: Partial<Ins>): Ins {
  return {
    gameHours: d.gameHours,
    motionHours: d.motionHours,
    keyboardHours: d.keyboardHours,
    playBy: d.playBy,
    siteHours: d.siteHours,
    segments: d.segments,
    totals: d.totals ?? { accounts: 0, players: 0, matches: 0 },
    active: d.active ?? { d1: 0, d7: 0, d30: 0, d1Accounts: 0, d7Accounts: 0, d30Accounts: 0 },
    daily: d.daily ?? [],
    hours: d.hours ?? [],
    match: d.match ?? { avgS: 0, medianS: 0, endings: {} },
    retention: d.retention ?? [],
    top: d.top ?? [],
    countries: d.countries ?? [],
    devices: d.devices ?? [],
    os: d.os ?? [],
    browsers: d.browsers ?? [],
    sessionLen: d.sessionLen ?? [],
    screens: d.screens ?? [],
    presses: d.presses ?? [],
    invites: d.invites,
    returns: d.returns,
    leaves: d.leaves,
  };
}
