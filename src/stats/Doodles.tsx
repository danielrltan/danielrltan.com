import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { KeyError, lsGet } from "./data";
import { API, type Posted } from "../wall/doodle";
import { DoodleCanvas } from "../wall/DoodleCanvas";

type Row = Posted & { state: 0 | 1 | 2 };
const STATE = ["Waiting", "On the wall", "Hidden"] as const;
const when = (t: number) => new Date(t).toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function call(key: string, url: string, method = "GET") {
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${key}` } });
  if (r.status === 401 || r.status === 403) throw new KeyError("key rejected");
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

export function Doodles({
  keyName,
  tick,
  onKeys,
  onWaiting,
}: {
  keyName: string;
  tick: number;
  onKeys: () => void;
  onWaiting: (n: number) => void;
}) {
  const keyVal = lsGet(keyName);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [bad, setBad] = useState("");

  useEffect(() => {
    if (!keyVal) return;
    let live = true;
    call(keyVal, `${API}/all`)
      .then((j) => live && (setRows(j.notes ?? []), setBad("")))
      .catch((e) => live && setBad(e instanceof KeyError ? "Key rejected" : `Couldn’t load (${(e as Error).message})`));
    return () => {
      live = false;
    };
  }, [keyVal, tick]);
  useEffect(() => onWaiting((rows ?? []).filter((r) => r.state === 0).length), [rows, onWaiting]);

  const set = async (id: number, on: boolean) => {
    try {
      await call(keyVal, `${API}?id=${id}&on=${on ? 1 : 0}`, "PUT");
      setRows((r) => r && r.map((x) => (x.id === id ? { ...x, state: on ? 1 : 2 } : x)));
    } catch (e) {
      setBad(e instanceof KeyError ? "Key rejected" : `Couldn’t save (${(e as Error).message})`);
    }
  };

  return (
    <section className="card">
      <header className="card-head">
        <h2>Doodles</h2>
      </header>
      {!keyVal || bad ? (
        <div className="empty">
          <p>{!keyVal ? "Add your Poddle key" : bad}</p>
          <button className="btn" onClick={onKeys}>
            <KeyRound size={14} /> Keys
          </button>
        </div>
      ) : !rows ? (
        <div className="empty">
          <div className="spinner" />
        </div>
      ) : rows.length === 0 ? (
        <div className="empty">No doodles yet</div>
      ) : (
        <ul className="doodles">
          {rows.map((n) => (
            <li key={n.id} className={n.state === 2 ? "off" : undefined}>
              <DoodleCanvas doodle={n} />
              {n.text && <p>{n.text}</p>}
              <p className="doodles-by">
                {n.name && <span>{n.name}</span>}
                <span>{when(n.at)}</span>
              </p>
              <div>
                <span className={`chip static${n.state === 0 ? " st-unread" : ""}`}>{STATE[n.state]}</span>
                {n.state !== 1 && (
                  <button className="btn" onClick={() => void set(n.id, true)}>
                    Approve
                  </button>
                )}
                {n.state !== 2 && (
                  <button className="btn ghost" onClick={() => void set(n.id, false)}>
                    Hide
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
