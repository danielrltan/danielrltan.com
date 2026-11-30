import { useEffect, useRef, useState } from "react";
import { FooterSignature } from "./FooterSignature";
import { ScrambleText } from "./ScrambleText";
import { requestScrollRefresh } from "./scrollRefresh";
import { useSeam } from "../seams";
import { track } from "../analytics";
import { SECTION_REGISTRY } from "../sectionRegistry";
import { jumpToSection, scrollToY } from "../scroll";
import "./footer.css";

const PRINT_MARGIN_PX = 24;
const PRINT_MAX_P = 0.98;

interface JumpLink {
  number: string;
  label: string;
  top: boolean;
}

interface ElsewhereLink {
  glyph: string;
  label: string;
  href: string;
  aria: string;
}

const JUMP_LINKS: JumpLink[] = SECTION_REGISTRY.map((entry, i) => ({
  number: entry.number,
  label: entry.label,
  top: i === 0,
}));

const ELSEWHERE: ElsewhereLink[] = [
  {
    glyph: "→",
    label: "GitHub",
    href: "https://github.com/danielrltan",
    aria: "GitHub: opens in a new tab",
  },
  {
    glyph: "→",
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/danielrltan",
    aria: "LinkedIn: opens in a new tab",
  },
  {
    glyph: "@",
    label: "Email",
    href: "mailto:hello@danielrltan.com",
    aria: "Email hello@danielrltan.com",
  },
  {
    glyph: "↓",
    label: "Résumé",
    href: "/resume/Daniel_Tan_Resume.pdf",
    aria: "Résumé (PDF, opens in a new tab)",
  },
];

function jumpTo(link: JumpLink) {
  if (link.top) void scrollToY(0, { preset: "jump" });
  else void jumpToSection(link.label);
}

export function Footer() {
  const year = new Date().getFullYear();

  const footerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;
    const root = document.documentElement;
    let last = -1;
    const write = () => {
      const h = Math.round(el.offsetHeight);
      if (h === last) return;
      last = h;
      root.style.setProperty("--footer-h", `${h}px`);
      requestScrollRefresh();
    };
    write();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(write) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty("--footer-h");
    };
  }, []);

  const signReplay = useRef<(() => void) | null>(null);
  const [markerRun, setMarkerRun] = useState(0);
  const printRef = useRef<{ rows: HTMLElement[]; at: number[] }>({ rows: [], at: [] });
  const crosses = useRef([
    { at: 2, down: () => setMarkerRun((n) => n + 1) },
    { at: 2, down: () => signReplay.current?.() },
  ]).current;
  const printRows = () =>
    Array.from(footerRef.current?.querySelectorAll<HTMLElement>("[data-print-row]") ?? []);
  useSeam(
    {
      id: "contact-footer",
      trigger: () => footerRef.current,
      start: "top bottom",
      end: "bottom bottom",
      when: () => true,
      measure: () => {
        const el = footerRef.current;
        if (!el) return;
        const F = Math.max(1, el.offsetHeight);
        const top = el.getBoundingClientRect().top;
        const rows = printRows();
        const at = rows.map((r) =>
          Math.min((r.getBoundingClientRect().bottom - top + PRINT_MARGIN_PX) / F, PRINT_MAX_P),
        );
        printRef.current = { rows, at };
        const atOf = (name: string) => at[rows.findIndex((r) => r.dataset.printRow === name)] ?? 2;
        crosses[0]!.at = atOf("marker");
        crosses[1]!.at = atOf("sign");
      },
      render: (p, ctx) => {
        const { rows, at } = printRef.current;
        const el = footerRef.current;
        if (ctx.jumping && el) {
          el.classList.add("print-snap");
          requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("print-snap")));
        }
        rows.forEach((r, i) => r.classList.toggle("is-printed", p >= at[i]!));
      },
      cross: crosses,
      final: () => printRows().forEach((r) => r.classList.add("is-printed")),
      reset: () => printRows().forEach((r) => r.classList.remove("is-printed")),
    },
    [],
  );

  return (
    <footer
      ref={footerRef}
      className="portfolio-footer"
      aria-labelledby="footer-heading"
      data-seam-stack=""
    >
      <h2 id="footer-heading" className="sr-only">
        Site footer: navigation, links, and colophon
      </h2>
      <div className="footer-marker" aria-hidden="true" data-print-row="marker">
        <ScrambleText key={markerRun} text="07" play={markerRun > 0} />
      </div>
      <div className="footer-inner">
        <div className="footer-grid">
          <div className="footer-col footer-col-elsewhere">
            <h3 className="footer-col-label" id="footer-elsewhere-label" data-print-row="label">
              Elsewhere
            </h3>
            <nav className="footer-nav" aria-labelledby="footer-elsewhere-label">
              {ELSEWHERE.map((l) => {
                const isMail = l.href.startsWith("mailto:");
                return (
                  <a
                    key={l.label}
                    href={l.href}
                    target={isMail ? undefined : "_blank"}
                    rel={isMail ? undefined : "noreferrer noopener"}
                    aria-label={l.aria}
                    className="footer-link"
                    data-print-row="link"
                    onClick={() => {
                      if (isMail) track("contact_email", { context: "footer" });
                      else if (l.href.endsWith(".pdf"))
                        track("resume_download", { context: "footer" });
                      else
                        track("outbound_link", {
                          url: l.label.toLowerCase(),
                          context: "footer",
                        });
                    }}
                  >
                    <span className="footer-link-num" aria-hidden="true">
                      {l.glyph}
                    </span>
                    <span className="footer-link-label">{l.label}</span>
                  </a>
                );
              })}
            </nav>
            <div className="footer-elsewhere-sign" aria-hidden="true" data-print-row="sign">
              <FooterSignature height={110} brushRadius={4} replayRef={signReplay} />
            </div>
          </div>

          <div className="footer-col">
            <h3 className="footer-col-label" id="footer-index-label" data-print-row="label">
              Index
            </h3>
            <nav className="footer-nav" aria-labelledby="footer-index-label">
              {JUMP_LINKS.map((l) => (
                <button
                  key={l.label}
                  type="button"
                  className="footer-link"
                  data-print-row="link"
                  aria-label={`Jump to ${l.label}`}
                  onClick={() => {
                    track("nav_jump", { section: l.label, source: "footer" });
                    jumpTo(l);
                  }}
                >
                  <span className="footer-link-num" aria-hidden="true">
                    {l.number}
                  </span>
                  <span className="footer-link-label">{l.label}</span>
                </button>
              ))}
            </nav>
          </div>

          <div className="footer-col footer-col-meta footer-col-colophon">
            <h3 className="footer-col-label" data-print-row="label">
              Colophon
            </h3>
            <dl className="footer-meta">
              <div data-print-row="colophon">
                <dt className="footer-meta-key">Stack</dt>
                <dd className="footer-meta-val">
                  React, TypeScript, Three.js, R3F
                </dd>
              </div>
              <div data-print-row="colophon">
                <dt className="footer-meta-key">Type</dt>
                <dd className="footer-meta-val">
                  Offbit · Geist
                </dd>
              </div>
              <div data-print-row="colophon">
                <dt className="footer-meta-key">Accent</dt>
                <dd className="footer-meta-val">International Orange · FF4F00</dd>
              </div>
              <div data-print-row="colophon">
                <dt className="footer-meta-key">Build</dt>
                <dd className="footer-meta-val">v0.1 · {year}</dd>
              </div>
              <div data-print-row="colophon">
                <dt className="footer-meta-key">Location</dt>
                <dd className="footer-meta-val">Toronto / London, ON</dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="footer-bottom" data-print-row="bottom">
          <span className="footer-copy">&copy; Daniel Tan {year}</span>
          <span className="footer-mark">Made with intent and the orange crab.</span>
        </div>

      </div>
    </footer>
  );
}
