import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./sections.css";
import "./bits-and-pieces.css";
import { ScrambleText } from "./ScrambleText";
import { useReveal } from "./useReveal";
import { ease, matches, MQ, reducedMotion } from "../motion";
import { useMedia } from "../useMedia";
import { useSectionCanvasMount } from "../useSectionCanvasMount";
import { HonoursPodium, type PodiumBuild } from "./honours/HonoursPodium";
import { useIdleGate } from "./honours/useIdleGate";
import { refreshScrollOnLoaderLift, requestScrollRefresh } from "./scrollRefresh";
import { oneShot, seamBus, smooth, softHold, useSeam } from "../seams";
import { ENTRIES, TOTAL_GRANTS_USD, TOTAL_WINS, TOTAL_LEADERSHIP, formatMoney, type Entry } from "./honoursData";

gsap.registerPlugin(ScrollTrigger);

const COUNT_UP_MS = 1100;
const GHOST_TRAVEL = 0.1;
const PODIUM_IDLE_MS = 1200;

type CountFormat = "money" | "int";
const FORMATS: Record<CountFormat, (n: number) => string> = {
  money: formatMoney,
  int: (n) => `${n}`,
};

function BpTile({ entry }: { entry: Entry }) {
  const label = [
    entry.category,
    entry.title,
    entry.metric,
    entry.context,
    entry.blurb,
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <li
      data-reveal=""
      className={[
        "bp-tile",
        `bp-tile--${entry.category.toLowerCase()}`,
        entry.featured ? "bp-tile--featured" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <article className="bp-tile-inner" aria-label={label}>
        <span className="bp-tile-cat" aria-hidden>
          {entry.category}
        </span>
        <h3 className="bp-tile-title" aria-hidden>
          {entry.title}
        </h3>
        {entry.metric && (
          <span className="bp-tile-metric" aria-hidden>
            {entry.metric}
          </span>
        )}
        {entry.context && (
          <span className="bp-tile-context" aria-hidden>
            {entry.context}
          </span>
        )}
        {entry.blurb && (
          <p className="bp-tile-blurb" aria-hidden>
            {entry.blurb}
          </p>
        )}
      </article>
    </li>
  );
}

function CountUp({ to, format = "int" }: { to: number; format?: CountFormat }) {
  const initial = reducedMotion.value ? to : 0;
  return (
    <span aria-hidden data-count-to={to} data-count-format={format}>
      {FORMATS[format](initial)}
    </span>
  );
}

function runCountUps(root: Element): () => void {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-count-to]")).map(
    (el) => ({
      el,
      to: Number(el.dataset.countTo) || 0,
      fmt: FORMATS[el.dataset.countFormat as CountFormat] ?? FORMATS.int,
      last: el.textContent ?? "",
    }),
  );
  const write = (t: number) => {
    for (const n of nodes) {
      const text = n.fmt(Math.round(n.to * t));
      if (text !== n.last) {
        n.last = text;
        n.el.textContent = text;
      }
    }
  };
  if (reducedMotion.value) {
    write(1);
    return () => {};
  }
  let raf = 0;
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / COUNT_UP_MS));
    write(ease.outCubic(t));
    if (t < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

function writeCounts(root: Element | null, t: number): void {
  if (!root) return;
  for (const el of root.querySelectorAll<HTMLElement>("[data-count-to]")) {
    const to = Number(el.dataset.countTo) || 0;
    const fmt = FORMATS[el.dataset.countFormat as CountFormat] ?? FORMATS.int;
    const text = fmt(Math.round(to * t));
    if (el.textContent !== text) el.textContent = text;
  }
}

function rankTilesFromCentre(tiles: HTMLElement[]): void {
  const c = tiles.map((t) => ({ t, x: t.offsetLeft + t.offsetWidth / 2, y: t.offsetTop + t.offsetHeight / 2 }));
  if (!c.length) return;
  if (new Set(c.map((k) => Math.round(k.x))).size === 1) {
    c.map((k, i) => ({ k, i }))
      .sort((a, b) => a.k.y - b.k.y || a.i - b.i)
      .forEach(({ k }, rank) => k.t.style.setProperty("--reveal-order", String(rank)));
    return;
  }
  const xs = c.map((k) => k.x);
  const ys = c.map((k) => k.y);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const centre = c.reduce((a, b) => (Math.hypot(b.x - mx, b.y - my) < Math.hypot(a.x - mx, a.y - my) ? b : a));
  c.map((k, i) => ({ k, i, d: Math.hypot(k.x - centre.x, k.y - centre.y) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .forEach(({ k }, rank) => k.t.style.setProperty("--reveal-order", String(rank)));
}

export function BitsAndPieces() {
  const sectionRef = useRef<HTMLElement>(null);
  const holdRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const narrow = useMedia(MQ.narrow);
  const narrowRef = useRef(narrow);
  narrowRef.current = narrow;
  const podiumActive = useIdleGate(useSectionCanvasMount(sectionRef), PODIUM_IDLE_MS);
  const marqueeRef = useRef<HTMLDivElement>(null);
  const stopCountRef = useRef<() => void>(() => {});
  const [build] = useState<PodiumBuild>(() => ({ p: 0, scene: null }));

  const onReveal = useCallback((el: Element) => {
    if (narrowRef.current && el.classList.contains("bp-stats")) {
      stopCountRef.current();
      stopCountRef.current = runCountUps(el);
    }
  }, []);
  useReveal(sectionRef, {
    onReveal,
    rootMargin: narrow ? undefined : "0px",
    selector: "[data-reveal]:not(.bp-tile)",
  });
  useEffect(() => () => stopCountRef.current(), []);

  const setBuild = (p: number) => {
    build.p = p;
    build.scene?.setProgress(p);
    seamBus.podiumP = p;
  };
  useSeam(
    narrow
      ? null
      : {
          id: "play-honours",
          trigger: () => sectionRef.current,
          start: "top 85%",
          end: "top top",
          render: (p) => setBuild(p),
          final: () => setBuild(1),
          fallback: () => () => {},
        },
    [narrow],
  );

  useSeam(
    narrow
      ? null
      : {
          id: "play-honours-count",
          trigger: () => sectionRef.current,
          start: () => {
            const el = sectionRef.current;
            const hold = holdRef.current;
            const stats = el?.querySelector(".bp-stats");
            if (!el || !hold || !stats) return 0;
            const secTop = el.getBoundingClientRect().top + window.scrollY;
            const off = stats.getBoundingClientRect().top - hold.getBoundingClientRect().top;
            return secTop + off - window.innerHeight;
          },
          end: (st) => {
            const el = sectionRef.current;
            if (!el) return st.start + 1;
            const secTop = el.getBoundingClientRect().top + window.scrollY;
            const holdLen = Math.max(0, el.offsetHeight - window.innerHeight);
            return Math.max(st.start + 1, secTop + 0.5 * holdLen);
          },
          render: (p) => writeCounts(sectionRef.current, smooth(p)),
          final: () => writeCounts(sectionRef.current, 1),
          fallback: () => () => {},
        },
    [narrow],
  );

  useEffect(() => {
    const el = sectionRef.current;
    const strip = marqueeRef.current;
    if (!narrow || !el || !strip) return;
    const coarsePointer =
      window.matchMedia?.("(hover: none), (pointer: coarse)").matches ?? false;
    if (reducedMotion.value || coarsePointer || matches(MQ.compact)) return;

    const setX = gsap.quickSetter(strip, "x", "px") as (v: number) => void;
    let stripW = strip.scrollWidth;
    let lastX = NaN;
    const apply = (progress: number) => {
      const dpr = window.devicePixelRatio || 1;
      const x = Math.round(-progress * GHOST_TRAVEL * stripW * dpr) / dpr;
      if (x !== lastX) {
        lastX = x;
        setX(x);
      }
    };
    const st = ScrollTrigger.create({
      trigger: el,
      start: "top bottom",
      end: "bottom top",
      onRefresh: (self) => {
        stripW = strip.scrollWidth;
        apply(self.progress);
      },
      onUpdate: (self) => apply(self.progress),
    });
    apply(st.progress);
    return () => {
      st.kill();
      gsap.set(strip, { clearProps: "transform" });
    };
  }, [narrow]);

  useEffect(() => {
    const el = sectionRef.current;
    const stage = holdRef.current;
    if (narrow) {
      if (!document.documentElement.classList.contains("loading-active")) {
        requestScrollRefresh();
      }
      return;
    }
    if (!el || !stage) return;
    const hold = softHold({ id: "bp-pin", section: el, stage });
    const stopLoaderWatch = refreshScrollOnLoaderLift();
    return () => {
      stopLoaderWatch();
      hold.kill();
    };
  }, [narrow]);

  useEffect(() => {
    const grid = gridRef.current;
    if (!narrow || !grid) return;
    const tiles = () => Array.from(grid.querySelectorAll<HTMLElement>(".bp-tile"));
    const reveal = (animate: boolean) => {
      const all = tiles();
      rankTilesFromCentre(all);
      if (animate) {
        all.forEach((t) => t.classList.add("is-revealed"));
        return;
      }
      all.forEach((t) => {
        t.style.transition = "none";
        t.classList.add("is-revealed");
      });
      void grid.offsetHeight;
      all.forEach((t) => (t.style.transition = ""));
    };
    if (reducedMotion.value) {
      reveal(false);
      return;
    }
    return oneShot({
      el: grid,
      line: 0.75,
      play: (dir) => {
        if (dir === 1) reveal(true);
      },
      snap: (dir) => {
        if (dir === 1) reveal(false);
      },
    });
  }, [narrow]);

  const layout = (
    <div className="bp-layout">
      <header className="bp-head" data-reveal="">
        {narrow ? (
          <>
            <span className="section-marker bp-marker">05</span>
          </>
        ) : (
          <div className="bp-idx">
            <span className="bp-idx-n">05</span>
          </div>
        )}
        <h2 className="bp-title">
          <ScrambleText text="The trophy wall" />
        </h2>
        {narrow && <p className="bp-blurb">Awards and leadership.</p>}
      </header>

      <dl className="bp-stats" data-reveal="">
        <div
          className="bp-stat"
          aria-label={`${formatMoney(TOTAL_GRANTS_USD)} in awards and funding`}
        >
          <dd className="bp-stat-num">
            <CountUp to={TOTAL_GRANTS_USD} format="money" />
          </dd>
          <dt className="bp-stat-label">in awards &amp; funding</dt>
        </div>
        <div className="bp-stat-rule" aria-hidden />
        <div
          className="bp-stat"
          aria-label={`${TOTAL_WINS} competition placements`}
        >
          <dd className="bp-stat-num">
            <CountUp to={TOTAL_WINS} />
          </dd>
          <dt className="bp-stat-label">competition placements</dt>
        </div>
        <div className="bp-stat-rule" aria-hidden />
        <div
          className="bp-stat"
          aria-label={`${TOTAL_LEADERSHIP} leadership roles`}
        >
          <dd className="bp-stat-num">
            <CountUp to={TOTAL_LEADERSHIP} />
          </dd>
          <dt className="bp-stat-label">leadership roles</dt>
        </div>
      </dl>

      {narrow ? (
        <ul ref={gridRef} className="bp-grid" aria-label="Awards, grants, scholarships and leadership roles">
          {ENTRIES.map((e, i) => (
            <BpTile key={i} entry={e} />
          ))}
        </ul>
      ) : (
        <>
          <HonoursPodium entries={ENTRIES} active={podiumActive} build={build} />
          <ul className="sr-only" aria-label="Awards, grants, scholarships and leadership roles">
            {ENTRIES.map((e, i) => (
              <li key={i}>
                {[e.category, e.title, e.metric, e.context, e.blurb].filter(Boolean).join(". ")}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );

  return (
    <section
      ref={sectionRef}
      className={`portfolio-section portfolio-bp${narrow ? "" : " is-podium"}`}
      data-seam-stack=""
      data-jump-progress={narrow ? undefined : "0"}
    >
      <div className="bp-marquee" aria-hidden>
        <div ref={marqueeRef} className="bp-marquee-strip">
          {Array.from({ length: 3 }).map((_, k) => (
            <span key={k}>
              LAUNCH / HACKATHON / COMPETITION / GRANT / LEADERSHIP /
              SCHOLARSHIP /{" "}
            </span>
          ))}
        </div>
      </div>

      {narrow ? (
        layout
      ) : (
        <div ref={holdRef} className="bp-hold">
          {layout}
        </div>
      )}
    </section>
  );
}
