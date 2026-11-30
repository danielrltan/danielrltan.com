import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { requestScrollRefresh } from "./scrollRefresh";
import "./sections.css";
import "./work-timeline.css";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ScrambleText } from "./ScrambleText";
import { getLenis, scrollToY } from "../scroll";
import {
  DUR,
  EASE_CSS,
  MQ,
  ease,
  matches,
  reducedMotion as reducedMotionPref,
  toMs,
} from "../motion";
import { useMedia } from "../useMedia";
import { useReveal } from "./useReveal";
import { track } from "../analytics";
import { mountSeam, oneShot, smooth, softHold, SEAM, SEAM_MQ } from "../seams";
import { STINTS } from "./workData";

const WORK_ALL_OPEN = true;
const SPINE_START = `top ${SEAM.relayDockAt * 100}%`;
const SPINE_END = "bottom bottom";
const DWELL_VH = 0.6;
const GLIDE_K = 1.2;
const GLIDE_MIN_VH = 0.15;

interface Beat {
  s: number;
  y: number;
  role: number;
  glide: number;
}
interface StepModel {
  beats: Beat[];
  dwell: number;
  len: number;
  approach: number;
}

function measureSteps(ledger: HTMLElement, list: HTMLElement): StepModel {
  const vh = window.innerHeight;
  const over = Math.max(0, ledger.offsetHeight - vh);
  const pad = parseFloat(getComputedStyle(ledger).paddingTop) || 0;
  const ys: Array<{ y: number; role: number }> = [];
  (Array.from(list.children) as HTMLElement[]).forEach((li, i) => {
    const y = Math.min(over, Math.max(0, list.offsetTop + li.offsetTop - pad));
    ys.push({ y: i === 0 ? 0 : y, role: i });
  });
  const last = ys[ys.length - 1];
  if (last && last.y < over - 1) ys.push({ y: over, role: last.role });
  const dwell = DWELL_VH * vh;
  const beats: Beat[] = [];
  let pos = (SEAM.holdEdgeVh / 2) * vh;
  ys.forEach((b, j) => {
    const next = ys[j + 1];
    const d = next ? Math.abs(next.y - b.y) : 0;
    const glide = next ? Math.max(GLIDE_MIN_VH * vh, GLIDE_K * d) : 0;
    beats.push({ s: pos, y: b.y, role: b.role, glide });
    pos += dwell + glide;
  });
  return { beats, dwell, len: pos, approach: SEAM.relayDockAt * vh };
}

function switchAt(m: StepModel, j: number): number {
  if (j <= 0) return 0;
  const prev = m.beats[j - 1]!;
  return prev.s + m.dwell + prev.glide / 2;
}

function stepAt(m: StepModel, f: number[], h: number): { y: number; role: number; fill: number } {
  const { beats, dwell, len } = m;
  if (!beats.length) return { y: 0, role: 0, fill: 0 };
  if (h <= 0) return { y: 0, role: 0, fill: 0 };
  if (h >= len) {
    const b = beats[beats.length - 1]!;
    return { y: b.y, role: b.role, fill: 1 };
  }
  let fill = 1;
  for (let j = 0; j < beats.length; j++) {
    const k0 = switchAt(m, j);
    const k1 = j + 1 < beats.length ? switchAt(m, j + 1) : len;
    if (h >= k1) continue;
    const f0 = f[beats[j]!.role] ?? 0;
    const f1 = j + 1 < beats.length ? (f[beats[j + 1]!.role] ?? 1) : 1;
    fill = f0 + (f1 - f0) * ((h - k0) / Math.max(1, k1 - k0));
    break;
  }
  for (let j = 0; j < beats.length; j++) {
    const b = beats[j]!;
    const next = beats[j + 1];
    const end = next ? next.s : len;
    if (h >= end) continue;
    if (!next || h <= b.s + dwell) return { y: b.y, role: b.role, fill };
    const t = smooth((h - b.s - dwell) / Math.max(1, b.glide));
    return { y: b.y + (next.y - b.y) * t, role: t < 0.5 ? b.role : next.role, fill };
  }
  const b = beats[beats.length - 1]!;
  return { y: b.y, role: b.role, fill: 1 };
}
const ONESHOT_LINE = 0.7;
const DROP_PX = 40;
const DROP_MS = 320;
const DRAW_LEAD_MS = 80;
const DRAW_MS = toMs(DUR.slow);

const N = STINTS.length;

function BulletText({ text }: { text: string }) {
  return (
    <>
      {text.split(/\*\*(.+?)\*\*/g).map((part, k) =>
        k % 2 ? (
          <strong key={k} className="work-acc-bullet-key">
            {part}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

interface SpineGeo {
  nodes: number[];
  f: number[];
}

function measureSpine(list: HTMLElement): SpineGeo {
  const nodes: number[] = [];
  for (const li of Array.from(list.children) as HTMLElement[]) {
    const node = li.querySelector<HTMLElement>(".work-acc-node");
    if (!node) continue;
    nodes.push(li.offsetTop + node.offsetTop + node.offsetHeight / 2);
  }
  const top = nodes[0] ?? 0;
  list.style.setProperty("--work-fill-top", `${top.toFixed(1)}px`);
  const bottom = parseFloat(getComputedStyle(list, "::after").bottom) || 0;
  const len = Math.max(1, list.offsetHeight - top - bottom);
  const f = nodes.map((y, i) => (i === 0 ? 0 : Math.min(1, Math.max(0, (y - top) / len))));
  return { nodes, f };
}

const litAt = (fill: number, f: number) => fill >= 1 || fill > f;

function initialOpen(): boolean[] {
  if (!matches(MQ.narrow) && WORK_ALL_OPEN) return STINTS.map(() => true);
  if (matches(MQ.compact)) return STINTS.map(() => false);
  const first = Math.max(0, STINTS.findIndex((s) => s.current));
  return STINTS.map((_, i) => i === first);
}

export function Work() {
  const sectionRef = useRef<HTMLElement>(null);
  const holdRef = useRef<HTMLDivElement>(null);
  const ledgerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const stepsRef = useRef<StepModel | null>(null);
  const focusRef = useRef(-1);
  const itemRefs = useRef<Array<HTMLLIElement | null>>([]);
  const headRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const reducedMotion = useSyncExternalStore(
    reducedMotionPref.subscribe,
    () => reducedMotionPref.value,
    () => false,
  );
  const [entered, setEntered] = useState(reducedMotion);

  const isMobile = useMedia(MQ.narrow);
  const multi = WORK_ALL_OPEN && !isMobile && !reducedMotion;

  const [open, setOpen] = useState<boolean[]>(initialOpen);
  const layoutRef = useRef(isMobile);

  const morphTimerRef = useRef(0);
  const refreshAfterMorph = () => {
    window.clearTimeout(morphTimerRef.current);
    morphTimerRef.current = window.setTimeout(requestScrollRefresh, toMs(DUR.morph) + 40);
  };
  useEffect(() => () => window.clearTimeout(morphTimerRef.current), []);

  useEffect(() => {
    if (layoutRef.current === isMobile) return;
    layoutRef.current = isMobile;
    setOpen(initialOpen());
    refreshAfterMorph();
  }, [isMobile]);

  useReveal(sectionRef, { enabled: isMobile && !reducedMotion });

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    if (reducedMotion || typeof IntersectionObserver === "undefined") {
      setEntered(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setEntered(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -18% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [reducedMotion]);

  const litRef = useRef<boolean[]>(STINTS.map(() => false));
  const paintLit = () => {
    itemRefs.current.forEach((li, i) => {
      if (!li) return;
      const on = !!litRef.current[i];
      li.classList.toggle("is-lit", on);
      li.classList.toggle("is-past", on);
    });
  };
  const setLit = (on: (i: number) => boolean) => {
    let changed = false;
    for (let i = 0; i < N; i++) {
      const v = on(i);
      if (litRef.current[i] !== v) {
        litRef.current[i] = v;
        changed = true;
      }
    }
    if (changed) paintLit();
  };

  const [decodes, setDecodes] = useState<number[]>(() => STINTS.map(() => 0));

  useEffect(() => {
    const section = sectionRef.current;
    const list = listRef.current;
    const ledger = ledgerRef.current;
    if (!section || !list || !ledger) return;
    let geo: SpineGeo | null = null;

    let lastY = NaN;
    let lastRole = -1;
    const setStep = (y: number, role: number) => {
      const r = Math.round(y * 2) / 2;
      if (r !== lastY) {
        lastY = r;
        ledger.style.translate = r ? `0 ${-r}px` : "";
      }
      if (role !== lastRole) {
        lastRole = role;
        focusRef.current = role;
        itemRefs.current.forEach((li, i) => li?.classList.toggle("is-focus", i === role));
      }
    };
    const unstep = () => {
      const had = section.hasAttribute("data-work-hold");
      stepsRef.current = null;
      section.removeAttribute("data-work-hold");
      section.style.removeProperty("--work-hold");
      list.classList.remove("is-stepped");
      ledger.style.translate = "";
      lastY = NaN;
      lastRole = -1;
      focusRef.current = -1;
      itemRefs.current.forEach((li) => li?.classList.remove("is-focus"));
      if (had) requestScrollRefresh();
    };
    const setFill = (v: number | null) => {
      if (v == null) list.style.removeProperty("--work-fill");
      else list.style.setProperty("--work-fill", v.toFixed(4));
    };
    const lightTo = (fill: number) => setLit((i) => !!geo && litAt(fill, geo.f[i] ?? 1));

    const cross = STINTS.map((_, i) => ({
      at: i === 0 ? 1e-6 : i / N,
      down: () => setDecodes((d) => d.map((k, j) => (j === i ? k + 1 : k))),
    }));

    const fallback = () => {
      const head = section.querySelector(".work-ledger-head");
      if (!head) return () => {};
      const dot0 = list.querySelector<HTMLElement>('[data-seam-target="work-node-0"]');
      list.classList.add("is-spine-oneshot");
      const anchor = () => {
        geo = measureSpine(list);
      };
      anchor();
      ScrollTrigger.addEventListener("refreshInit", anchor);
      let fill = 0;
      let raf = 0;
      let timer = 0;
      let drop: Animation | null = null;
      const stop = () => {
        cancelAnimationFrame(raf);
        window.clearTimeout(timer);
        raf = 0;
        timer = 0;
        drop?.cancel();
        drop = null;
      };
      const draw = (to: 0 | 1, done?: () => void, at?: number) => {
        const from = fill;
        const dur = DRAW_MS * Math.abs(to - from);
        const t0 = at ?? performance.now();
        const tick = (now: number) => {
          const k = dur > 0 ? Math.min(1, Math.max(0, now - t0) / dur) : 1;
          fill = from + (to - from) * ease.inOut(k);
          setFill(fill);
          lightTo(fill);
          if (k < 1) raf = requestAnimationFrame(tick);
          else {
            raf = 0;
            done?.();
          }
        };
        raf = requestAnimationFrame(tick);
      };
      const play = (dir: 1 | -1): Animation | void => {
        stop();
        geo = measureSpine(list);
        if (dir === 1) {
          list.classList.add("is-spine-drawn");
          if (fill > 0) return draw(1);
          drop =
            dot0?.animate(
              [
                { translate: `0 ${-DROP_PX}px`, opacity: 0 },
                { translate: "0 0", opacity: 1 },
              ],
              { duration: DROP_MS, easing: EASE_CSS.out },
            ) ?? null;
          const drawAt = performance.now() + DROP_MS - DRAW_LEAD_MS;
          timer = window.setTimeout(() => draw(1, undefined, drawAt), DROP_MS - DRAW_LEAD_MS);
          return drop ?? undefined;
        }
        draw(0, () => {
          drop =
            dot0?.animate(
              [
                { translate: "0 0", opacity: 1 },
                { translate: `0 ${-DROP_PX}px`, opacity: 0 },
              ],
              { duration: DROP_MS, easing: EASE_CSS.in, fill: "forwards" },
            ) ?? null;
          if (!drop) list.classList.remove("is-spine-drawn");
          else
            drop.onfinish = () => {
              list.classList.remove("is-spine-drawn");
              drop?.cancel();
              drop = null;
            };
        });
      };
      const snap = (dir: 1 | -1) => {
        stop();
        geo = measureSpine(list);
        fill = dir === 1 ? 1 : 0;
        list.classList.toggle("is-spine-drawn", dir === 1);
        setFill(fill);
        lightTo(fill);
      };
      const undo = oneShot({ el: head, line: ONESHOT_LINE, edge: "top", play, snap });
      return () => {
        ScrollTrigger.removeEventListener("refreshInit", anchor);
        undo();
        stop();
        list.classList.remove("is-spine-oneshot", "is-spine-drawn");
        list.style.removeProperty("--work-fill-top");
      };
    };

    const stopSpine = mountSeam({
      id: "work-spine",
      trigger: () => section,
      start: SPINE_START,
      end: SPINE_END,
      when: SEAM_MQ.fine,
      measure: () => {
        geo = measureSpine(list);
        const m = measureSteps(ledger, list);
        stepsRef.current = m;
        section.setAttribute("data-work-hold", "");
        section.style.setProperty("--work-hold", `${m.len.toFixed(1)}px`);
        list.classList.add("is-stepped");
        const total = Math.max(1, m.approach + m.len);
        cross.forEach((c, i) => {
          const j = m.beats.findIndex((x) => x.role === i);
          c.at = i === 0 ? 1e-6 : Math.max(1e-6, j >= 0 ? (m.approach + switchAt(m, j) + 1) / total : 1);
        });
      },
      render: (p) => {
        list.classList.add("is-spine-scroll");
        const m = stepsRef.current;
        if (!m || !geo) {
          setFill(p);
          lightTo(p);
          return;
        }
        const h = p * (m.approach + m.len) - m.approach;
        const st = stepAt(m, geo.f, h);
        const fill = p <= 0 ? 0 : Math.max(1e-4, st.fill);
        setStep(st.y, st.role);
        setFill(fill);
        lightTo(fill);
      },
      cross,
      final: () => {
        unstep();
        list.classList.remove("is-spine-scroll");
        geo = null;
        list.style.removeProperty("--work-fill-top");
        setFill(1);
        setLit(() => true);
      },
      reset: () => {
        unstep();
        list.classList.remove("is-spine-scroll");
        list.style.removeProperty("--work-fill-top");
        setFill(null);
        setLit(() => false);
      },
      fallback: () => {
        unstep();
        return fallback();
      },
    });

    const stage = holdRef.current;
    const hold = stage ? softHold({ id: "work-pin", section, stage }) : null;

    const onFocus = (e: FocusEvent) => {
      const m = stepsRef.current;
      const li = (e.target as HTMLElement | null)?.closest?.(".work-acc-item");
      if (!m || !li) return;
      const i = itemRefs.current.indexOf(li as HTMLLIElement);
      const b = m.beats.find((x) => x.role === i);
      if (!b) return;
      const top = section.getBoundingClientRect().top + window.scrollY;
      const y = top + b.s + m.dwell / 2;
      if (Math.abs(y - window.scrollY) > 2) void scrollToY(y, { preset: "nudge" });
    };
    list.addEventListener("focusin", onFocus);

    return () => {
      list.removeEventListener("focusin", onFocus);
      hold?.kill();
      stopSpine();
      unstep();
    };
  }, []);

  const anchorRef = useRef<{ i: number; prev: number | null; top: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const a = anchorRef.current;
    anchorRef.current = null;
    if (!a || !open[a.i]) return;
    const head = headRefs.current[a.i];
    if (!head) return;
    const prevItem = a.prev != null && a.prev < a.i ? itemRefs.current[a.prev] : null;
    prevItem?.classList.add("no-anim");
    const d = head.getBoundingClientRect().top - a.top;
    if (Math.abs(d) >= 0.5) {
      const lenis = getLenis();
      if (lenis) lenis.scrollTo(window.scrollY + d, { immediate: true, force: true });
      else window.scrollBy(0, d);
    }
    if (prevItem) requestAnimationFrame(() => prevItem.classList.remove("no-anim"));
  }, [open]);

  const handleActivate = (i: number) => {
    if (reducedMotion) return;
    if (multi) {
      setOpen((o) => o.map((v, k) => (k === i ? !v : v)));
      refreshAfterMorph();
      return;
    }
    if (open[i]) return;
    const head = headRefs.current[i];
    if (isMobile && head) {
      const prev = open.findIndex(Boolean);
      anchorRef.current = { i, prev: prev < 0 ? null : prev, top: head.getBoundingClientRect().top };
    }
    setOpen(STINTS.map((_, k) => k === i));
    refreshAfterMorph();
  };

  const isOpen = (i: number) => reducedMotion || !!open[i];

  return (
    <section
      ref={sectionRef}
      aria-label="Work experience timeline"
      className={`portfolio-section portfolio-work${entered ? " is-entered" : ""}${multi ? " is-multi" : ""}${reducedMotion ? " is-reduced-motion" : ""}`}
    >
      <div className="work-hold" ref={holdRef}>
      <div className="work-ledger" ref={ledgerRef}>
        <header className="work-ledger-head" data-reveal={isMobile ? "" : undefined}>
          <div className="work-ledger-head-text">
            <div className="work-ledger-head-left">
              <span className="work-ledger-num">03</span>
            </div>
            <h2 className="work-ledger-title">
              <ScrambleText text="Experience" />
            </h2>
          </div>

          <a
            href="/resume/Daniel_Tan_Resume.pdf"
            target="_blank"
            rel="noreferrer"
            aria-label="Download Daniel Tan's full résumé (PDF, opens in a new tab)"
            className="work-resume"
            onClick={() => track("resume_download", { context: "work" })}
          >
            <span className="work-resume-label">Full résumé</span>
            <span className="work-resume-arrow" aria-hidden>
              ↗
            </span>
          </a>
        </header>

        <ol ref={listRef} className="work-acc">
          {STINTS.map((s, i) => {
            const open = isOpen(i);
            const panelId = `work-panel-${i}`;
            return (
              <li
                key={i}
                ref={(node) => {
                  itemRefs.current[i] = node;
                }}
                style={{ ["--row-i" as string]: i }}
                className={`work-acc-item${open ? " is-open" : ""}${s.current ? " is-current" : ""}${litRef.current[i] ? " is-lit is-past" : ""}${focusRef.current === i ? " is-focus" : ""}`}
              >
                <button
                  ref={(node) => {
                    headRefs.current[i] = node;
                  }}
                  type="button"
                  className="work-acc-head"
                  data-reveal={isMobile ? "" : undefined}
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => {
                    if (!open) track("work_expand", { role: s.brand });
                    handleActivate(i);
                  }}
                >
                  <span className="work-acc-node" aria-hidden>
                    <span
                      className="work-acc-dot"
                      data-seam-target={i === 0 ? "work-node-0" : undefined}
                    />
                    <span className="work-acc-year">{s.year}</span>
                  </span>
                  <span className="work-acc-headline">
                    <span className="work-acc-brand">
                      <span className="work-acc-brand-text">{s.brand}</span>
                      {s.current && (
                        <span className="work-acc-current">Currently</span>
                      )}
                    </span>
                    <span className="work-acc-company">{s.where}</span>
                  </span>
                  <span className="work-acc-side">
                    <span className="work-acc-when">{s.when}</span>
                    <span className="work-acc-chevron" aria-hidden>
                      <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
                        <path
                          d="M6 9l5 5 5-5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="square"
                        />
                      </svg>
                    </span>
                  </span>
                </button>

                <div id={panelId} className="work-acc-panel" role="region">
                  <div className="work-acc-panel-inner">
                    <div className="work-acc-panel-body">
                      <div className="work-acc-meta">
                        {s.role && <span className="work-acc-role">{s.role}</span>}
                        {s.location && (
                          <span className="work-acc-locgroup">
                            <span className="work-acc-sep" aria-hidden>
                              /
                            </span>
                            {s.location}
                          </span>
                        )}
                      </div>

                      {s.pull.metric && (
                        <div className="work-acc-pull">
                          <div className="work-acc-pull-metric">
                            <ScrambleText
                              key={decodes[i]}
                              text={s.pull.metric}
                              play={decodes[i] > 0}
                            />
                          </div>
                          {s.pull.caption && (
                            <p className="work-acc-pull-caption">
                              {s.pull.caption}
                            </p>
                          )}
                        </div>
                      )}

                      <ul className="work-acc-bullets">
                        {s.bullets.map((b, j) => (
                          <li
                            key={j}
                            className="work-acc-bullet"
                            style={{ ["--i" as string]: j }}
                          >
                            <span className="work-acc-bullet-num">
                              {String(j + 1).padStart(2, "0")}
                            </span>
                            <span className="work-acc-bullet-text">
                              <BulletText text={b} />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      </div>
    </section>
  );
}
