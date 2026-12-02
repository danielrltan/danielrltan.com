import { useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, Square, Trash2 } from "lucide-react";
import { adminGet, adminPost, KeyError, lsGet, lsSet } from "./data";
import { Block, DayChart, Legend, Seg, Tiles } from "./Insights";

type Sums = {
  gross: number;
  fees: number;
  refunds: number;
  disputes: number;
  net: number;
  count: number;
};
type Expense = {
  id: number;
  label: string;
  cents: number;
  currency: string;
  monthly: boolean;
  day: string;
  endDay: string | null;
  at: number;
  times: number;
  total: number;
};
type Buy = {
  id: number;
  at: number;
  paidAt: number | null;
  endedAt: number | null;
  pack: string;
  coins: number;
  cents: number;
  status: "paid" | "refunded" | "open" | "expired";
  taken: number;
  name: string | null;
};
type Report = {
  days: number | null;
  from: string;
  to: string;
  currency: string;
  coins: {
    on: boolean;
    started: number;
    paid: number;
    refunded: number;
    abandoned: number;
    open: number;
    buyers: number;
    usd: { gross: number; refunded: number; net: number };
    packs: {
      pack: string;
      coins: number;
      cents: number;
      paid: number;
      refunded: number;
    }[];
  };
  stripe:
    | { off: true }
    | { error: true }
    | {
        currency: string | null;
        all: Sums;
        coins: Sums;
        other: Sums;
        payouts: number;
        balance: { available: number; pending: number } | null;
        more: boolean;
      };
  expenses: { list: Expense[]; total: number; otherCurrency: number };
  profit: number | null;
  series: {
    days: string[];
    gross: number[];
    fees: number[];
    refunds: number[];
    net: number[];
    expenses: number[];
    salesUsd: number[];
  };
  top: {
    name: string | null;
    buys: number;
    refunds: number;
    cents: number;
    coins: number;
    lastAt: number;
  }[];
  purchases: Buy[];
};

const RANGES = ["7d", "30d", "90d", "1y", "All"] as const;
type Range = (typeof RANGES)[number];
const RANGE_Q: Record<Range, string> = {
  "7d": "7",
  "30d": "30",
  "90d": "90",
  "1y": "365",
  All: "all",
};

const money = (cents: number, cur: string) => {
  const c = (cur || "usd").toUpperCase();
  const v = new Intl.NumberFormat("en", {
    style: "currency",
    currency: c,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
  return v;
};
const fmt = new Intl.NumberFormat("en");
const when = (t: number) =>
  new Date(t).toLocaleString("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const dayLabel = (d: string) =>
  new Date(d + "T00:00:00Z").toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
const today = () => new Date().toISOString().slice(0, 10);
const STATUS: Record<Buy["status"], string> = {
  paid: "Paid",
  refunded: "Refunded",
  open: "Open",
  expired: "Abandoned",
};

function isLive(
  s: Report["stripe"],
): s is Extract<Report["stripe"], { all: Sums }> {
  return !!s && "all" in s;
}

function Expenses({
  keyVal,
  r,
  reload,
}: {
  keyVal: string;
  r: Report;
  reload: () => void;
}) {
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(today());
  const [monthly, setMonthly] = useState(true);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const cents = Math.round(parseFloat(amount) * 100);
  const valid = label.trim().length > 0 && Number.isFinite(cents) && cents > 0;
  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setErr("");
    try {
      await fn();
      reload();
      return true;
    } catch (e) {
      setErr(
        e instanceof KeyError ? "Key rejected" : String((e as Error).message),
      );
      return false;
    } finally {
      setBusy("");
    }
  };
  const cur = r.currency;
  return (
    <Block
      title="Expenses"
      right={<span className="dim">{money(r.expenses.total, cur)}</span>}
    >
      <div className="pay-exp-form">
        <input
          className="adm-in"
          placeholder="Fly hosting"
          value={label}
          maxLength={60}
          onChange={(e) => setLabel(e.target.value)}
          aria-label="Expense"
        />
        <input
          className="adm-in mono pay-amt"
          inputMode="decimal"
          placeholder={`0.00 ${cur.toUpperCase()}`}
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
          aria-label="Amount"
        />
        <input
          className="adm-in mono"
          type="date"
          value={day}
          max={today()}
          onChange={(e) => setDay(e.target.value)}
          aria-label="Date"
        />
        <Seg
          value={monthly ? "Monthly" : "Once"}
          options={["Monthly", "Once"] as const}
          onChange={(v) => setMonthly(v === "Monthly")}
        />
        <button
          className="btn primary"
          disabled={!valid || busy === "add"}
          onClick={() =>
            act("add", () =>
              adminPost(keyVal, "expenses", {
                label: label.trim(),
                amount: cents,
                currency: cur,
                day,
                monthly,
              }),
            ).then((ok) => {
              if (ok) {
                setLabel("");
                setAmount("");
              }
            })
          }
        >
          {busy === "add" ? <i className="adm-spin" /> : <Plus size={14} />}
          Add
        </button>
      </div>
      {err && <div className="adm-res err pay-err">{err}</div>}
      {r.expenses.list.length === 0 ? (
        <div className="list-empty adm-pad">None</div>
      ) : (
        <div className="scroll">
          <table className="ins-table pay-table">
            <thead>
              <tr>
                <th>Expense</th>
                <th>Amount</th>
                <th>Repeats</th>
                <th>From</th>
                <th>In range</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {r.expenses.list.map((e) => (
                <tr key={e.id}>
                  <td>{e.label}</td>
                  <td className="mono">{money(e.cents, e.currency)}</td>
                  <td>
                    {e.monthly
                      ? e.endDay
                        ? `Monthly, stopped ${dayLabel(e.endDay)}`
                        : "Monthly"
                      : "Once"}
                  </td>
                  <td className="dim">{dayLabel(e.day)}</td>
                  <td className="mono">
                    {e.currency === cur
                      ? money(e.total, e.currency)
                      : `${money(e.total, e.currency)} ${e.currency.toUpperCase()}*`}
                  </td>
                  <td className="pay-acts">
                    {e.monthly && !e.endDay && (
                      <button
                        className="icon-btn"
                        title="Stop from today"
                        aria-label="Stop from today"
                        disabled={!!busy}
                        onClick={() =>
                          act(`s${e.id}`, () =>
                            adminPost(keyVal, "expenses/stop", { id: e.id }),
                          )
                        }
                      >
                        <Square size={13} />
                      </button>
                    )}
                    <button
                      className="icon-btn"
                      title="Delete"
                      aria-label="Delete"
                      disabled={!!busy}
                      onClick={() =>
                        act(`d${e.id}`, () =>
                          adminPost(keyVal, "expenses/delete", { id: e.id }),
                        )
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {r.expenses.otherCurrency > 0 && (
        <div className="dim adm-pad">
          * Not in {cur.toUpperCase()}, left out of the totals
        </div>
      )}
    </Block>
  );
}

export function Payments({
  keyName,
  onKeys,
  tick,
}: {
  keyName: string;
  onKeys: () => void;
  tick?: number;
}) {
  const keyVal = lsGet(keyName);
  const [range, setRange] = useState<Range>(() =>
    (RANGES as readonly string[]).includes(lsGet("stats.payRange"))
      ? (lsGet("stats.payRange") as Range)
      : "30d",
  );
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState("");
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    if (!keyVal) return;
    let live = true;
    adminGet(keyVal, `payments?days=${RANGE_Q[range]}`)
      .then((x: Report) => {
        if (!live) return;
        setR(x);
        setErr("");
      })
      .catch(
        (e) =>
          live &&
          setErr(
            e instanceof KeyError
              ? "Key rejected"
              : `Couldn’t load (${e.message})`,
          ),
      );
    return () => {
      live = false;
    };
  }, [keyVal, range, tick, n]);

  const head = (
    <header className="card-head ins-head">
      <h2>Payments</h2>
      {r && <span className="chip static">{r.currency.toUpperCase()}</span>}
      <div className="ins-tabs">
        <Seg
          value={range}
          options={RANGES}
          onChange={(v) => {
            setRange(v);
            lsSet("stats.payRange", v);
          }}
        />
      </div>
    </header>
  );

  if (!keyVal || err === "Key rejected")
    return (
      <section className="card ins-card">
        {head}
        <div className="empty">
          <p>{!keyVal ? "Add your Poddle key" : err}</p>
          <button className="btn" onClick={onKeys}>
            <KeyRound size={14} /> Keys
          </button>
        </div>
      </section>
    );
  if (!r)
    return (
      <section className="card ins-card">
        {head}
        {err ? (
          <div className="list-empty adm-pad">{err}</div>
        ) : (
          <div className="adm-pad">
            <div className="spinner" />
          </div>
        )}
      </section>
    );

  const S = r.stripe,
    live = isLive(S),
    cur = r.currency;
  const tiles = live
    ? [
        {
          label: "Sales",
          value: money(S.all.gross, cur),
          sub: `${fmt.format(S.all.count)} payments`,
        },
        {
          label: "Stripe fees",
          value: money(S.all.fees, cur),
          sub: S.all.gross
            ? `${((S.all.fees / S.all.gross) * 100).toFixed(1)}%`
            : undefined,
        },
        {
          label: "Refunds",
          value: money(S.all.refunds + S.all.disputes, cur),
          sub: S.all.disputes
            ? `${money(S.all.disputes, cur)} disputed`
            : undefined,
        },
        { label: "Net received", value: money(S.all.net, cur) },
        { label: "Expenses", value: money(r.expenses.total, cur) },
        { label: "Profit", value: money(r.profit ?? 0, cur) },
      ]
    : [
        { label: "Coin sales", value: money(r.coins.usd.gross, "usd") },
        { label: "Refunded", value: money(r.coins.usd.refunded, "usd") },
        { label: "Expenses", value: money(r.expenses.total, cur) },
      ];
  const sd = r.series;
  const costs = [
    { name: "Stripe fees", color: "#ffb347" },
    { name: "Refunds", color: "#f85149" },
    { name: "Expenses", color: "#a78bfa" },
  ];
  const conv = r.coins.started
    ? Math.round((r.coins.paid / r.coins.started) * 100)
    : 0;

  return (
    <section className="card ins-card pay-card">
      {head}
      {S && "off" in S && (
        <div className="dim adm-pad">Stripe is not set up on the server</div>
      )}
      {S && "error" in S && (
        <div className="adm-res err adm-pad">
          Stripe didn’t answer, showing Poddle’s own records
        </div>
      )}
      <Tiles items={tiles} />
      {live && S.balance && (
        <Tiles
          items={[
            { label: "Stripe balance", value: money(S.balance.available, cur) },
            { label: "On the way", value: money(S.balance.pending, cur) },
            { label: "Paid out to bank", value: money(S.payouts, cur) },
          ]}
        />
      )}

      {live && (
        <div className="pay-two">
          <Block
            title="Sales per day"
            right={<span className="dim">{cur.toUpperCase()}</span>}
          >
            <DayChart
              days={sd.days}
              series={[{ name: "Sales", color: "#3fb950" }]}
              values={[sd.gross]}
              fmtV={(v) => money(v, cur)}
            />
          </Block>
          <Block title="Costs per day" right={<Legend series={costs} />}>
            <DayChart
              days={sd.days}
              series={costs}
              values={[sd.fees, sd.refunds, sd.expenses]}
              fmtV={(v) => money(v, cur)}
            />
          </Block>
        </div>
      )}

      {live && (
        <Block title="By source">
          <div className="scroll">
            <table className="ins-table pay-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Payments</th>
                  <th>Sales</th>
                  <th>Fees</th>
                  <th>Refunds</th>
                  <th>Net</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Coin packs", S.coins],
                    ["Sponsors", S.other],
                  ] as [string, Sums][]
                ).map(([nm, x]) => (
                  <tr key={nm}>
                    <td>{nm}</td>
                    <td className="mono">{fmt.format(x.count)}</td>
                    <td className="mono">{money(x.gross, cur)}</td>
                    <td className="mono">{money(x.fees, cur)}</td>
                    <td className="mono">
                      {money(x.refunds + x.disputes, cur)}
                    </td>
                    <td className="mono">{money(x.net, cur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {S.more && (
            <div className="dim adm-pad">
              Over 2,000 Stripe entries in range: the oldest are left out
            </div>
          )}
        </Block>
      )}

      <div className="pay-two">
        <Block title="Coin packs" right={<span className="dim">USD</span>}>
          <Tiles
            items={[
              {
                label: "Bought",
                value: fmt.format(r.coins.paid - r.coins.refunded),
                sub: r.coins.refunded
                  ? `${fmt.format(r.coins.refunded)} refunded`
                  : undefined,
              },
              { label: "Buyers", value: fmt.format(r.coins.buyers) },
              {
                label: "Checkouts",
                value: fmt.format(r.coins.started),
                sub: `${conv}% paid`,
              },
              { label: "Kept", value: money(r.coins.usd.net, "usd") },
            ]}
          />
          <div className="scroll">
            <table className="ins-table pay-table">
              <thead>
                <tr>
                  <th>Pack</th>
                  <th>Price</th>
                  <th>Sold</th>
                  <th>Refunded</th>
                  <th>Kept</th>
                </tr>
              </thead>
              <tbody>
                {r.coins.packs.map((p) => (
                  <tr key={p.pack}>
                    <td>{fmt.format(p.coins)} coins</td>
                    <td className="mono">{money(p.cents, "usd")}</td>
                    <td className="mono">{fmt.format(p.paid)}</td>
                    <td className="mono">{fmt.format(p.refunded)}</td>
                    <td className="mono">
                      {money((p.paid - p.refunded) * p.cents, "usd")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>
        <Block title="Top buyers">
          {r.top.length === 0 ? (
            <div className="list-empty adm-pad">None</div>
          ) : (
            <div className="scroll">
              <table className="ins-table pay-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Packs</th>
                    <th>Spent</th>
                    <th>Last</th>
                  </tr>
                </thead>
                <tbody>
                  {r.top.map((t, i) => (
                    <tr key={`${t.name}-${i}`}>
                      <td>{t.name ?? <span className="dim">Deleted</span>}</td>
                      <td className="mono">
                        {fmt.format(t.buys - t.refunds)}
                        {t.refunds ? (
                          <span className="dim">
                            {" "}
                            +{fmt.format(t.refunds)} refunded
                          </span>
                        ) : null}
                      </td>
                      <td className="mono">{money(t.cents, "usd")}</td>
                      <td className="dim">{when(t.lastAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Block>
      </div>

      <Expenses keyVal={keyVal} r={r} reload={reload} />

      <Block
        title="Purchases"
        right={<span className="dim">{fmt.format(r.purchases.length)}</span>}
      >
        {r.purchases.length === 0 ? (
          <div className="list-empty adm-pad">None</div>
        ) : (
          <div className="scroll pay-list">
            <table className="ins-table pay-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Player</th>
                  <th>Pack</th>
                  <th>Price</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {r.purchases.map((b) => (
                  <tr key={b.id}>
                    <td className="dim">{when(b.paidAt ?? b.at)}</td>
                    <td>{b.name ?? <span className="dim">Deleted</span>}</td>
                    <td>{fmt.format(b.coins)} coins</td>
                    <td className="mono">{money(b.cents, "usd")}</td>
                    <td>
                      <span
                        className={`chip static${b.status === "refunded" ? " st-away" : ""}`}
                      >
                        {STATUS[b.status]}
                      </span>
                      {b.status === "refunded" && b.taken < b.coins ? (
                        <span className="dim">
                          {" "}
                          {fmt.format(b.coins - b.taken)} coins already spent
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Block>
    </section>
  );
}
