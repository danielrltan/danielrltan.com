import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, KeyRound, Mail, RotateCcw, Send, Trash2 } from "lucide-react";
import { adminGet, adminPost, KeyError, lsGet } from "./data";
import { nav, useHeld, useRoute } from "./route";

type Pad = { view: string; orient: boolean; motion: boolean; rates: boolean; perm: string; at: number };
type Diag = Record<string, string | number | boolean | Pad | undefined> & { pad?: Pad };
type Reply = { at: number; text: string; ok: boolean };
export type Ticket = {
  id: number;
  at: number;
  topic: string;
  email: string;
  message: string;
  about: string | null;
  username: string | null;
  diag: Diag | null;
  mailed: boolean;
  status: "open" | "done";
  readAt: number | null;
  note: string | null;
  replies: Reply[];
};
export type SupportCounts = { open: number; done: number; unread: number };
type ListRes = { items: Ticket[]; counts: SupportCounts; topics: Record<string, string>; mailOn: boolean };

const FILTERS = ["Open", "Done", "All"] as const;
type Filter = (typeof FILTERS)[number];

const LABELS: [string, string][] = [
  ["account", "Poddle account"],
  ["cc", "Country"],
  ["device", "Device"],
  ["browser", "Browser"],
  ["ua", "User agent"],
  ["lang", "Language"],
  ["langs", "Languages"],
  ["tz", "Time zone"],
  ["screen", "Screen"],
  ["viewport", "Window"],
  ["touch", "Touch points"],
  ["cores", "Cores"],
  ["mem", "Memory (GB)"],
  ["net", "Network"],
  ["sensors", "Sensors"],
  ["camera", "Camera"],
  ["webgl", "WebGL"],
  ["from", "Came from"],
  ["paddle", "Paddle"],
  ["ctrl", "Controls"],
];
const PAD_VIEW: Record<string, string> = {
  live: "Worked",
  nogyro: "No gyroscope",
  denied: "Motion switched off",
  nomotion: "No motion sensors",
  noapi: "No motion API",
  insecure: "Not a secure page",
};

const flag = (cc: string) => (/^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");
function ago(t: number): string {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  if (m < 60 * 36) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
}
const when = (t: number) => new Date(t).toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const firstLine = (s: string) => s.split("\n")[0].slice(0, 120);

function guessDevice(d: Diag | null): string {
  if (!d) return "";
  if (typeof d.device === "string" && d.device) return d.device;
  const ua = typeof d.ua === "string" ? d.ua : "";
  const os = /Android [\d.]+/.exec(ua)?.[0] ?? /iPhone OS [\d_]+/.exec(ua)?.[0]?.replace(/_/g, ".") ?? (/Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : "");
  const br = /SamsungBrowser\/[\d.]+/.exec(ua)?.[0] ?? /CriOS\/\d+/.exec(ua)?.[0] ?? /Edg\/\d+/.exec(ua)?.[0] ?? /Chrome\/\d+/.exec(ua)?.[0] ?? /Firefox\/\d+/.exec(ua)?.[0] ?? (/Safari/.test(ua) ? "Safari" : "");
  return [os, br].filter(Boolean).join(" · ");
}

function DiagList({ d }: { d: Diag }) {
  const rows = LABELS.filter(([k]) => d[k] !== undefined && d[k] !== "" && d[k] !== null);
  return (
    <dl className="sup-dl">
      {d.pad && (
        <div className="sup-dl-row">
          <dt>Phone paddle</dt>
          <dd>
            <b className={d.pad.view === "live" ? "sup-ok" : "sup-bad"}>{PAD_VIEW[d.pad.view] ?? d.pad.view}</b>
            <span className="sup-pad">
              <i className={d.pad.orient ? "on" : ""}>Orientation</i>
              <i className={d.pad.motion ? "on" : ""}>Motion</i>
              <i className={d.pad.rates ? "on" : ""}>Gyroscope</i>
              {d.pad.perm && d.pad.perm !== "none" && <i className={d.pad.perm === "granted" ? "on" : ""}>Permission {d.pad.perm}</i>}
            </span>
            {d.pad.at > 0 && <span className="sup-faint">{when(d.pad.at)}</span>}
          </dd>
        </div>
      )}
      {rows.map(([k, label]) => {
        const v = d[k];
        return (
          <div className="sup-dl-row" key={k}>
            <dt>{label}</dt>
            <dd className={k === "ua" ? "mono" : ""}>
              {k === "cc" && typeof v === "string" ? `${flag(v)} ${v}` : typeof v === "boolean" ? (v ? "yes" : "no") : String(v)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Detail({
  t,
  topics,
  mailOn,
  keyVal,
  onChange,
  onGone,
  onBack,
}: {
  t: Ticket;
  topics: Record<string, string>;
  mailOn: boolean;
  keyVal: string;
  onChange: (t: Ticket) => void;
  onGone: (id: number) => void;
  onBack: () => void;
}) {
  const [text, setText] = useState("");
  const [note, setNote] = useState(t.note ?? "");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sure, setSure] = useState(false);
  useEffect(() => {
    setText("");
    setNote(t.note ?? "");
    setErr("");
    setSure(false);
  }, [t.id]);

  const act = async (name: string, path: string, body: Record<string, unknown>) => {
    setBusy(name);
    setErr("");
    try {
      const r = (await adminPost(keyVal, path, { id: t.id, ...body })) as { item?: Ticket };
      if (r.item) onChange(r.item);
      return true;
    } catch (e) {
      setErr(e instanceof KeyError ? "Key rejected" : String((e as Error).message) === "mail" ? "Resend refused it. Try again or reply from Gmail." : `Failed (${(e as Error).message})`);
      return false;
    } finally {
      setBusy("");
    }
  };
  const send = async (done: boolean) => {
    if (!text.trim()) return;
    if (await act(done ? "sendclose" : "send", "support/reply", { text: text.trim(), done })) setText("");
  };
  const subject = `Re: ${firstLine(t.message).slice(0, 60)}`;
  const quoted = t.message
    .split("\n")
    .map((l) => "> " + l)
    .join("\n");
  const gmail = `mailto:${t.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`\n\n\nOn ${when(t.at)} you wrote:\n${quoted}`)}`;

  return (
    <div className="sup-detail">
      <div className="sup-detail-top">
        <button className="icon-btn sup-back" onClick={onBack} aria-label="Back to the list">
          <ArrowLeft size={15} />
        </button>
        <div className="sup-who">
          <a href={`mailto:${t.email}`} className="sup-email">
            {t.email}
          </a>
          <span className="sup-faint">
            {topics[t.topic] ?? t.topic} · {when(t.at)} · #{t.id}
            {!t.mailed && " · not emailed"}
          </span>
        </div>
        <div className="sup-tools">
          <button
            className="btn"
            disabled={!!busy}
            onClick={() => act("status", "support/set", { status: t.status === "open" ? "done" : "open" })}
          >
            {t.status === "open" ? "Close" : (
              <>
                <RotateCcw size={13} /> Reopen
              </>
            )}
          </button>
          <button className="btn ghost" disabled={!!busy} onClick={() => act("unread", "support/set", { read: false })}>
            Unread
          </button>
          <button
            className={`btn ghost${sure ? " danger" : ""}`}
            disabled={!!busy}
            onClick={async () => {
              if (!sure) return setSure(true);
              setBusy("delete");
              try {
                await adminPost(keyVal, "support/delete", { id: t.id });
                onGone(t.id);
              } catch (e) {
                setErr(`Failed (${(e as Error).message})`);
              } finally {
                setBusy("");
              }
            }}
            aria-label="Delete"
            title="Delete"
          >
            <Trash2 size={13} />
            {sure && "Delete?"}
          </button>
        </div>
      </div>

      <div className="sup-msg">{t.message}</div>
      {(t.about || t.username) && (
        <div className="sup-tags">
          {t.username && <span className="chip static">Signed in as {t.username}</span>}
          {t.about && <span className="chip static">Reports {t.about}</span>}
        </div>
      )}

      {t.replies.length > 0 && (
        <div className="sup-replies">
          {t.replies.map((r, i) => (
            <div className={`sup-reply${r.ok ? "" : " failed"}`} key={i}>
              <div className="sup-faint">
                You · {when(r.at)}
                {!r.ok && " · not sent"}
              </div>
              <div className="sup-msg">{r.text}</div>
            </div>
          ))}
        </div>
      )}

      <div className="sup-compose">
        <textarea
          className="adm-in sup-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Reply to ${t.email}`}
          maxLength={4000}
          rows={5}
        />
        <div className="sup-compose-row">
          <button className="btn primary" disabled={!mailOn || !text.trim() || !!busy} onClick={() => send(true)}>
            <Send size={13} /> {busy === "sendclose" ? "Sending…" : "Send and close"}
          </button>
          <button className="btn" disabled={!mailOn || !text.trim() || !!busy} onClick={() => send(false)}>
            {busy === "send" ? "Sending…" : "Send"}
          </button>
          <a className="btn ghost" href={gmail}>
            <Mail size={13} /> Mail app
          </a>
          {err && <span className="sup-err">{err}</span>}
        </div>
      </div>

      <label className="sup-note">
        <span>Note</span>
        <textarea
          className="adm-in"
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => {
            if ((t.note ?? "") !== note.trim()) act("note", "support/set", { note: note.trim() || null });
          }}
        />
      </label>

      {t.diag && (
        <div className="sup-diag">
          <h3>Device</h3>
          <DiagList d={t.diag} />
        </div>
      )}
    </div>
  );
}

export function Support({
  keyName,
  tick,
  active,
  onKeys,
  onCounts,
}: {
  keyName: string;
  tick: number;
  active: boolean;
  onKeys: () => void;
  onCounts: (c: SupportCounts | null) => void;
}) {
  const keyVal = lsGet(keyName);
  const [filter, setFilter] = useState<Filter>("Open");
  const [data, setData] = useState<ListRes | null>(null);
  const [bad, setBad] = useState("");
  const r = useRoute();
  const sel = useHeld(r[0] === "support", /^\d+$/.test(r[1] ?? "") ? Number(r[1]) : null);
  const setSel = (id: number | null, replace = false) => nav(id == null ? ["support"] : ["support", String(id)], replace);
  const [poll, setPoll] = useState(0);

  const load = useCallback(async () => {
    if (!keyVal) return;
    try {
      const r = (await adminGet(keyVal, `support?status=${filter.toLowerCase()}`)) as ListRes;
      setData(r);
      setBad("");
      onCounts(r.counts);
    } catch (e) {
      const m = String((e as Error).message);
      setBad(e instanceof KeyError ? "Key rejected" : m === "404" ? "This Poddle server has no support inbox yet" : `Couldn’t load (${m})`);
      onCounts(null);
    }
  }, [keyVal, filter, onCounts]);

  useEffect(() => {
    load();
  }, [load, tick, poll]);
  useEffect(() => {
    const id = setInterval(() => setPoll((p) => p + 1), 60000);
    return () => clearInterval(id);
  }, []);

  const items = data?.items ?? [];
  const cur = useMemo(() => items.find((x) => x.id === sel) ?? null, [items, sel]);

  const patch = (t: Ticket) => {
    setData((d) => {
      if (!d) return d;
      const was = d.items.find((x) => x.id === t.id);
      const c = { ...d.counts };
      if (was) {
        if (was.status !== t.status) {
          c[was.status]--;
          c[t.status]++;
        }
        const wu = was.status === "open" && !was.readAt, nu = t.status === "open" && !t.readAt;
        c.unread += (nu ? 1 : 0) - (wu ? 1 : 0);
      }
      onCounts(c);
      return { ...d, counts: c, items: d.items.map((x) => (x.id === t.id ? t : x)) };
    });
  };
  const open = (t: Ticket) => {
    setSel(t.id);
    if (!t.readAt)
      adminPost(keyVal, "support/set", { id: t.id, read: true })
        .then((r) => (r as { item?: Ticket }).item && patch((r as { item: Ticket }).item))
        .catch(() => {});
  };

  if (!keyVal || bad)
    return (
      <section className="card">
        <header className="card-head">
          <h2>Support</h2>
        </header>
        <div className="empty">
          <p>{!keyVal ? "Add your Poddle key" : bad}</p>
          {(!keyVal || bad === "Key rejected") && (
            <button className="btn" onClick={onKeys}>
              <KeyRound size={14} /> Keys
            </button>
          )}
        </div>
      </section>
    );

  return (
    <section className={`card sup-card${cur ? " has-sel" : ""}`} aria-hidden={!active}>
      <header className="card-head">
        <h2>Support</h2>
        {data && !data.mailOn && <span className="chip static sup-warn">Sending is off</span>}
        <div className="seg sup-filter" role="tablist">
          {FILTERS.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              className={filter === f ? "on" : ""}
              onClick={() => {
                setFilter(f);
                setSel(null);
              }}
            >
              {f}
              {data && f !== "All" && <span className="sup-n">{data.counts[f === "Open" ? "open" : "done"]}</span>}
            </button>
          ))}
        </div>
      </header>
      {!data ? (
        <div className="empty">
          <div className="spinner" />
        </div>
      ) : (
        <div className="sup-split">
          <ul className="sup-list">
            {items.length === 0 && <li className="sup-none">{filter === "Open" ? "Inbox zero" : "Nothing here"}</li>}
            {items.map((t) => (
              <li key={t.id}>
                <button className={`sup-item${t.id === sel ? " on" : ""}${!t.readAt && t.status === "open" ? " unread" : ""}`} onClick={() => open(t)}>
                  <span className="sup-item-top">
                    <b>{t.username ?? t.email}</b>
                    <span className="sup-faint">{ago(t.at)}</span>
                  </span>
                  <span className="sup-item-topic">
                    {data.topics[t.topic] ?? t.topic}
                    {t.diag?.cc && typeof t.diag.cc === "string" ? ` · ${flag(t.diag.cc)}` : ""}
                    {guessDevice(t.diag) ? ` · ${guessDevice(t.diag)}` : ""}
                  </span>
                  <span className="sup-item-line">{firstLine(t.message)}</span>
                  {t.replies.length > 0 && <span className="sup-replied">Replied</span>}
                </button>
              </li>
            ))}
          </ul>
          {cur ? (
            <Detail
              t={cur}
              topics={data.topics}
              mailOn={data.mailOn}
              keyVal={keyVal}
              onChange={patch}
              onGone={(id) => {
                setSel(null, true);
                setData((d) => (d ? { ...d, items: d.items.filter((x) => x.id !== id) } : d));
                load();
              }}
              onBack={() => setSel(null)}
            />
          ) : (
            <div className="sup-detail sup-blank">{items.length > 0 && "Pick a message"}</div>
          )}
        </div>
      )}
    </section>
  );
}
