import { useEffect, useState } from "react";
import { track } from "./analytics";
import { HERO, MQ } from "./motion";
import { scrollToY } from "./scroll";
import { useMedia } from "./useMedia";
import { useShownAfterPaint } from "./RoomHUD";
import "./crt-channel-menu.css";

interface Props {
  visible?: boolean;
}

function pastHeroNow(): boolean {
  return window.scrollY >= HERO.hudRevealVh * (window.innerHeight || 1);
}

function useCompactGates(enabled: boolean) {
  const [pastAbout, setPastAbout] = useState(false);
  const [footerIn, setFooterIn] = useState(false);
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    let aboutIo: IntersectionObserver | null = null;
    let footerIo: IntersectionObserver | null = null;
    const attach = () => {
      if (!aboutIo) {
        const about = document.querySelector(".portfolio-about");
        if (about) {
          aboutIo = new IntersectionObserver(([e]) => {
            if (!e) return;
            setPastAbout(!e.isIntersecting && e.boundingClientRect.top < 0);
          });
          aboutIo.observe(about);
        }
      }
      if (!footerIo) {
        const footer = document.querySelector(".portfolio-footer");
        if (footer) {
          footerIo = new IntersectionObserver(([e]) => setFooterIn(!!e?.isIntersecting), {
            rootMargin: "0px 0px -30% 0px",
          });
          footerIo.observe(footer);
        }
      }
      if (aboutIo && footerIo) window.removeEventListener("scroll", attach);
    };
    window.addEventListener("scroll", attach, { passive: true });
    attach();
    return () => {
      window.removeEventListener("scroll", attach);
      aboutIo?.disconnect();
      footerIo?.disconnect();
      setPastAbout(false);
      setFooterIn(false);
    };
  }, [enabled]);
  return { pastAbout, footerIn };
}

export function JumpToTop({ visible = true }: Props) {
  const compact = useMedia(MQ.compact);
  const [pastHero, setPastHero] = useState(() =>
    typeof window === "undefined" ? false : pastHeroNow(),
  );
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const next = pastHeroNow();
      setPastHero((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  const { pastAbout, footerIn } = useCompactGates(compact);

  const shown = useShownAfterPaint(
    visible && pastHero && (!compact || (pastAbout && !footerIn)),
  );

  const face = compact
    ? {
        background: "transparent",
        border: "none",
        boxShadow: "none",
      }
    : {
        background: "var(--bg-surface, #ffffff)",
        border: "1px solid var(--ink-hairline)",
        boxShadow: "0 8px 24px -16px rgba(13, 14, 16, 0.25)",
      };

  return (
    <button
      type="button"
      className={`hud-btn hud-chrome hud-chrome--rise${compact ? " hud-btn--compact" : ""}`}
      data-hud={shown ? "shown" : "hidden"}
      inert={!shown}
      aria-label="Jump to top"
      onClick={() => {
        track("jump_to_top");
        void scrollToY(0, { preset: "jump" });
      }}
      style={{
        ["--hud-delay" as string]: "var(--stagger)",
        position: "fixed",
        right: compact
          ? "max(8px, env(safe-area-inset-right, 0px) + 6px)"
          : "max(18px, env(safe-area-inset-right, 0px) + 14px)",
        bottom: compact
          ? "max(8px, env(safe-area-inset-bottom, 0px) + 6px)"
          : "max(18px, env(safe-area-inset-bottom, 0px) + 14px)",
        zIndex: 35,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 44,
        height: 44,
        padding: 0,
        borderRadius: 0,
        color: "var(--ink)",
        cursor: "pointer",
        ...face,
      }}
    >
      {compact ? (
        <span className="hud-btn-face" aria-hidden>
          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 12 7-7 7 7" />
            <path d="M12 19V5" />
          </svg>
        </span>
      ) : (
        <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m5 12 7-7 7 7" />
          <path d="M12 19V5" />
        </svg>
      )}
    </button>
  );
}
