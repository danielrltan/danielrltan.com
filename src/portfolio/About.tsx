import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { requestScrollRefresh, refreshScrollOnLoaderLift } from "./scrollRefresh";
import "./sections.css";
import "./about.css";
import { ScrambleText } from "./ScrambleText";
import { track } from "../analytics";
import { MQ, reducedMotion as reducedMotionPref } from "../motion";
import { mountSeam } from "../seams/seam";
import { useMedia } from "../useMedia";
import { heroHandoff } from "../hero/heroState";
import { useReveal } from "./useReveal";
import { scrollToY } from "../scroll";

gsap.registerPlugin(ScrollTrigger);

function rasterArrow(): string[] {
  const seen = new Set<string>();
  const segs: string[][] = [];
  const T = 3;
  const dot = (seg: number, x: number, y: number) => {
    for (let i = 0; i < T; i++) for (let j = 0; j < T; j++) {
      const c = `${Math.round(x) + i},${Math.round(y) + j}`;
      if (seen.has(c)) continue;
      seen.add(c);
      (segs[seg] ??= []).push(c);
    }
  };
  const SHAFT = 14, HEAD = 4;
  const [x0, y0, cx, cy, x1, y1] = [56, 6, 34, 6, 2, 15];
  for (let i = 0; i <= 640; i++) {
    const t = i / 640, u = 1 - t;
    dot(Math.min(SHAFT - 1, Math.floor(t * SHAFT)), u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1);
  }
  const len = Math.hypot(cx - x1, cy - y1), bx = (cx - x1) / len, by = (cy - y1) / len;
  for (let i = 0; i <= 13; i++) {
    for (const a of [0.7, -0.7]) {
      const ax = bx * Math.cos(a) - by * Math.sin(a), ay = bx * Math.sin(a) + by * Math.cos(a);
      dot(SHAFT + Math.min(HEAD - 1, Math.floor((i / 14) * HEAD)), x1 + ax * i, y1 + ay * i);
    }
  }
  return Array.from({ length: SHAFT + HEAD }, (_, k) =>
    (segs[k] ?? []).map((c) => { const [x, y] = c.split(","); return `M${x} ${y}h1v1h-1z`; }).join(""));
}
const ROOM_ARROW_SEGS = rasterArrow();

const BENTO_REST = ["portrait", "now", "explore", "study", "reach", "loc"]
  .map((key) => `.card.c-${key}`)
  .join(", ");

const SWEEP_MS = 1100;
const SWEEP_STEPS = 30;
function timeSweep(cards: HTMLElement[]) {
  const rects = cards.map((c) => c.getBoundingClientRect());
  const top = Math.min(...rects.map((r) => r.top));
  const span = Math.max(...rects.map((r) => r.bottom)) - top;
  if (!(span > 0)) return;
  cards.forEach((c, i) => {
    const r = rects[i]!;
    c.style.setProperty("--sweep-delay", `${Math.round(((r.top - top) / span) * SWEEP_MS)}ms`);
    c.style.setProperty("--sweep-dur", `${Math.round((r.height / span) * SWEEP_MS)}ms`);
    c.style.setProperty("--sweep-steps", String(Math.max(3, Math.round((r.height / span) * SWEEP_STEPS))));
  });
}

const ARRIVAL = [".about-banner", ".card.c-name", ".card.c-render"];

function reveal(el: Element | null | undefined, order: number) {
  if (!el || el.classList.contains("is-revealed")) return;
  (el as HTMLElement).style.setProperty("--reveal-order", String(order));
  el.classList.add("is-revealed");
}

function drawCallout(root: Element) {
  const c = root.querySelector<HTMLElement>(".about-room-callout");
  if (!c || c.classList.contains("is-drawn")) return;
  c.classList.add("is-drawn");
}

const NARROW_REVEAL = ".about-banner, .about-grid > .card";

export function About() {
  const sectionRef = useRef<HTMLElement>(null);
  const roomRef = useRef<HTMLImageElement>(null);
  const [reducedMotion, setReducedMotion] = useState(() => reducedMotionPref.value);
  const mobile = useMedia(MQ.narrow);
  const roomless = useMedia(MQ.roomless);
  const cue = useSyncExternalStore(
    heroHandoff.subscribe,
    () => heroHandoff.cue,
    () => false,
  );

  useEffect(() => reducedMotionPref.subscribe(setReducedMotion), []);

  useEffect(() => {
    if (roomless) return;
    roomRef.current?.decode?.().catch(() => {});
  }, [roomless]);

  useReveal(sectionRef, {
    selector: NARROW_REVEAL,
    enabled: mobile && !reducedMotion,
  });

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const revealArrival = () =>
      ARRIVAL.forEach((sel, i) => reveal(el.querySelector(sel), i));
    if (heroHandoff.armed) revealArrival();
    const unsub = heroHandoff.subscribe(() => {
      if (heroHandoff.armed) revealArrival();
    });
    const arrive = ScrollTrigger.create({
      id: "about-arrive",
      trigger: el,
      start: "top 92%",
      end: "max",
      onEnter: () => heroHandoff.set("armed"),
    });
    return () => {
      unsub();
      arrive.kill();
    };
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || !reducedMotion) return;
    el.querySelectorAll(".about-banner, .card").forEach((c) => reveal(c, 0));
    drawCallout(el);
  }, [mobile, reducedMotion, roomless]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || roomless || !cue) return;
    if (mobile || el.querySelector(".card.c-portrait.is-revealed")) drawCallout(el);
  }, [mobile, roomless, cue]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      el.classList.toggle("is-onscreen", !!entry?.isIntersecting);
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    if (mobile) {
      const html = document.documentElement;
      if (!html.classList.contains("loading-active")) {
        requestScrollRefresh();
      }
      return;
    }

    let done = false;
    const revealRest = () => {
      if (done) return;
      done = true;
      const rest = [...el.querySelectorAll<HTMLElement>(BENTO_REST)];
      timeSweep(rest);
      rest.forEach((c) => reveal(c, 0));
      drawCallout(el);
    };
    if (heroHandoff.cue) revealRest();
    const unsubCue = heroHandoff.subscribe(() => {
      if (heroHandoff.cue) revealRest();
    });

    const st = ScrollTrigger.create({
      id: "about-rest",
      trigger: el,
      start: "top top",
      end: "max",
      onUpdate: revealRest,
      onRefresh: (self) => {
        if (self.progress > 0) revealRest();
      },
    });
    const stopLoaderWatch = refreshScrollOnLoaderLift();
    return () => {
      unsubCue();
      stopLoaderWatch();
      st.kill();
    };
  }, [mobile]);

  useEffect(() => {
    const el = sectionRef.current;
    const hold = el?.querySelector<HTMLElement>(".about-hold");
    if (!el || !hold) return;
    const html = document.documentElement;
    let covered: boolean | null = null;
    const setCovered = (on: boolean) => {
      if (on === covered) return;
      covered = on;
      hold.style.visibility = on ? "hidden" : "";
      html.toggleAttribute("data-about-covered", on);
    };
    return mountSeam({
      id: "about-projects",
      trigger: () => document.querySelector(".portfolio-mac"),
      start: "top bottom",
      end: "top top",
      render: (p) => setCovered(p >= 0.999),
      final: () => setCovered(false),
      reset: () => setCovered(false),
    });
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || mobile) return;
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      const mac = document.querySelector(".portfolio-mac");
      if (!t || !mac || typeof t.getBoundingClientRect !== "function") return;
      const sheetTop = mac.getBoundingClientRect().top;
      if (sheetTop >= window.innerHeight || t.getBoundingClientRect().bottom <= sheetTop) return;
      void scrollToY(el.getBoundingClientRect().top + window.scrollY, { preset: "nudge" });
    };
    el.addEventListener("focusin", onFocus);
    return () => el.removeEventListener("focusin", onFocus);
  }, [mobile]);

  return (
    <section
      ref={sectionRef}
      className="portfolio-section portfolio-about"
      data-seam-stack=""
    >
      <div className="about-hold">
      <div className="about-stage">
        <header className="about-banner" aria-hidden="true">
          <div className="about-banner-meta">
            <span className="about-crumb-idx">01</span>
            <span className="about-banner-domain">danielrltan.com</span>
          </div>
          <p className="about-banner-title">
            <ScrambleText text="About" play={cue} />
          </p>
          {!roomless && (
            <div className="about-room-callout">
              <span className="about-room-callout-text">my room in real life!</span>
              <svg className="about-room-callout-arrow" viewBox="0 0 62 24" shapeRendering="crispEdges">
                {ROOM_ARROW_SEGS.map((d, i) => (
                  <path key={i} d={d} style={{ "--i": i } as React.CSSProperties} />
                ))}
              </svg>
            </div>
          )}
        </header>

        <h2 className="about-sr-heading">About Daniel Tan</h2>

        <div className="about-grid">
          <div className="card c-name">
            <div className="pad">
              <div className="c-name-top">
                <span className="label">Software developer / Toronto</span>
              </div>
              <p className="about-name-h" aria-hidden="true">
                Daniel <span>Tan</span>
              </p>
              <p className="about-lede">
                I&rsquo;m Daniel, a{" "}
                <span className="accent">software developer</span> in Toronto
                who likes building the parts of products that{" "}
                <span className="accent">feel alive</span>. Right now that&rsquo;s{" "}
                <span className="accent">AI tooling</span>, agentic systems,
                and interactive 3D on the web.
              </p>
            </div>
          </div>

          {!roomless && (
            <div className="card c-render">
              <div className="render-frame">
                <img ref={roomRef} className="about-room" src="/render.webp" alt="" />
              </div>
            </div>
          )}

          <div className="card c-portrait">
            <div className="portrait-wrap">
              <img
                className="about-portrait"
                src="/images/Me.jpg"
                alt="Daniel Tan"
                width={800}
                height={800}
                loading="lazy"
                decoding="async"
              />
              <div className="portrait-info" aria-hidden="true">
                <span className="n">Daniel Tan</span>
                <span className="r">Software Engineer / Designer</span>
              </div>
            </div>
          </div>

          <dl className="card c-now c-info">
            <div className="pad">
              <dt className="label">Currently</dt>
              <dd className="c-info-body">
                <span className="big">
                  HBA
                  <br />
                  Candidate
                </span>
                <span className="pill">
                  @{" "}
                  <a
                    href="https://www.ivey.uwo.ca/hba/"
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      track("outbound_link", {
                        url: "ivey",
                        context: "about",
                      })
                    }
                  >
                    Ivey Business School
                  </a>
                </span>
              </dd>
            </div>
          </dl>

          <dl className="card c-explore c-info">
            <div className="pad">
              <dt className="label">Building</dt>
              <dd className="c-info-body">
                <span className="big">
                  <a
                    href="https://playpoddle.com"
                    target="_blank"
                    rel="noreferrer"
                    onClick={() =>
                      track("outbound_link", {
                        url: "poddle",
                        context: "about",
                      })
                    }
                  >
                    Poddle
                  </a>
                </span>
                <span className="tags">
                  <span className="tag">Online pickleball</span>
                  <span className="tag">Motion controls</span>
                </span>
              </dd>
            </div>
          </dl>

          <dl className="card c-study c-info">
            <div className="pad">
              <dt className="label">Studying</dt>
              <dd className="c-info-body">
                <span className="study-split">
                  <span className="study-col">
                    <span className="mini">Degree</span>
                    <span className="val">Computer Science</span>
                  </span>
                  <span className="study-col">
                    <span className="mini">+ Business</span>
                    <span className="val">Ivey Business School</span>
                  </span>
                </span>
                <span className="sub">Western University / dual degree </span>
              </dd>
            </div>
          </dl>

          <dl className="card c-reach c-info">
            <div className="pad">
              <dt className="label">Reach</dt>
              <dd className="c-info-body">
                <span className="reach-primary">
                  <a
                    className="mail"
                    href="mailto:hello@danielrltan.com"
                    onClick={() => track("contact_email", { context: "about" })}
                  >
                    hello@<wbr />
                    <span className="accent">danielrltan</span>
                    <wbr />.com
                  </a>
                  <span className="hint">Replies &lt; 24h</span>
                </span>
                <ul
                  className="reach-channels"
                  aria-label="Find Daniel elsewhere"
                  onClick={(e) => {
                    const a = (e.target as HTMLElement).closest("a");
                    if (!a) return;
                    const name =
                      a
                        .querySelector(".ch-name")
                        ?.textContent?.trim()
                        .toLowerCase() ?? "link";
                    track("outbound_link", { url: name, context: "about" });
                  }}
                >
                  <li className="ch">
                    <a
                      href="https://github.com/danielrltan"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span className="ch-name">GitHub</span>
                      <span className="ch-handle">@danielrltan</span>
                      <span className="ch-go" aria-hidden="true">
                        &#8599;
                      </span>
                    </a>
                  </li>
                  <li className="ch">
                    <a
                      href="https://www.linkedin.com/in/danielrltan"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span className="ch-name">LinkedIn</span>
                      <span className="ch-handle">in/danielrltan</span>
                      <span className="ch-go" aria-hidden="true">
                        &#8599;
                      </span>
                    </a>
                  </li>
                  <li className="ch">
                    <a
                      href="https://x.com/danielrltan"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span className="ch-name">X</span>
                      <span className="ch-handle">@danielrltan</span>
                      <span className="ch-go" aria-hidden="true">
                        &#8599;
                      </span>
                    </a>
                  </li>
                  <li className="ch">
                    <a
                      href="https://www.pinterest.com/danrlt"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span className="ch-name">Pinterest</span>
                      <span className="ch-handle">@danrlt</span>
                      <span className="ch-go" aria-hidden="true">
                        &#8599;
                      </span>
                    </a>
                  </li>
                </ul>
              </dd>
            </div>
          </dl>

          <dl className="card c-loc c-info">
            <div className="pad">
              <dt className="label">Location</dt>
              <dd className="c-info-body">
                <span className="big">Toronto</span>
                <span className="sub">Canada / EST</span>
                <span className="big loc-alt">London, ON</span>
                <span className="coord">43.01 N / 81.27 W</span>
              </dd>
            </div>
          </dl>

        </div>
      </div>
      </div>
    </section>
  );
}
