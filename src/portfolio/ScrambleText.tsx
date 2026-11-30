import { Fragment, useLayoutEffect, useRef } from "react";
import { reducedMotion } from "../motion";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%*+";
const LOCK_BASE_MS = 120;
const LOCK_STEP_MS = 42;
const FLICKER_MS = 48;

export function ScrambleText({
  text,
  play = true,
}: {
  text: string;
  play?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const doneRef = useRef(false);
  const gatedRef = useRef(!play);
  if (!play) gatedRef.current = true;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || doneRef.current || !play) return;
    if (reducedMotion.value) {
      doneRef.current = true;
      return;
    }

    const slots = Array.from(
      el.querySelectorAll<HTMLSpanElement>("[data-scr-c]"),
    );
    if (slots.length !== text.replace(/ /g, "").length) return;
    const chars = text.split("").filter((c) => c !== " ");

    let raf = 0;
    let lastFlicker = 0;
    let start = 0;
    let pinned = false;

    const pin = () => {
      const widths = slots.map((s) => s.getBoundingClientRect().width);
      slots.forEach((s, i) => {
        s.style.display = "inline-block";
        s.style.width = `${widths[i]!.toFixed(2)}px`;
        s.style.overflow = "hidden";
        s.style.verticalAlign = "top";
        s.style.textAlign = "center";
      });
      pinned = true;
    };
    const release = () => {
      slots.forEach((s, i) => {
        s.removeAttribute("style");
        s.textContent = chars[i]!;
      });
      pinned = false;
    };

    const tick = (now: number) => {
      if (!start) start = now;
      const elapsed = now - start;
      const lockedCount = Math.max(
        0,
        Math.floor((elapsed - LOCK_BASE_MS) / LOCK_STEP_MS) + 1,
      );
      if (lockedCount >= chars.length) {
        release();
        doneRef.current = true;
        return;
      }
      if (now - lastFlicker >= FLICKER_MS) {
        lastFlicker = now;
        for (let i = 0; i < chars.length; i++) {
          slots[i]!.textContent =
            i < lockedCount
              ? chars[i]!
              : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]!;
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const startDecode = () => {
      const go = () => {
        if (doneRef.current) return;
        pin();
        raf = requestAnimationFrame(tick);
      };
      const fonts = document.fonts;
      if (fonts && fonts.status !== "loaded") {
        void fonts.ready.then(() => requestAnimationFrame(go));
      } else {
        go();
      }
    };

    let io: IntersectionObserver | null = null;
    const onScreen = () => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
    };
    if (gatedRef.current && onScreen()) {
      startDecode();
    } else {
      io = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting && !doneRef.current && !raf) {
              io?.disconnect();
              startDecode();
            }
          }
        },
        { threshold: 0.3 },
      );
      io.observe(el);
    }

    return () => {
      io?.disconnect();
      if (raf) cancelAnimationFrame(raf);
      if (pinned) release();
      else slots.forEach((s, i) => (s.textContent = chars[i]!));
    };
  }, [text, play]);

  const words = text.split(" ");
  return (
    <>
      <span className="sr-only">{text}</span>
      <span ref={ref} aria-hidden="true">
        {words.map((w, wi) => (
          <Fragment key={wi}>
            {wi > 0 ? " " : null}
            <span style={{ whiteSpace: "nowrap" }}>
              {w.split("").map((c, k) => (
                <span key={k} data-scr-c="">
                  {c}
                </span>
              ))}
            </span>
          </Fragment>
        ))}
      </span>
    </>
  );
}
