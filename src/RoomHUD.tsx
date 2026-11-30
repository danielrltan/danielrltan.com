import { useEffect, useRef, useState } from "react";
import { useIsMobile } from "./useIsMobile";
import { scrollToY } from "./scroll";
import "./crt-channel-menu.css";

export function useShownAfterPaint(visible: boolean): boolean {
  const [shown, setShown] = useState(false);
  const paintedRef = useRef(false);
  useEffect(() => {
    let id2 = 0;
    const id1 = requestAnimationFrame(() => {
      id2 = requestAnimationFrame(() => {
        paintedRef.current = true;
      });
    });
    return () => {
      cancelAnimationFrame(id1);
      cancelAnimationFrame(id2);
    };
  }, []);
  useEffect(() => {
    if (!visible) {
      setShown(false);
      return;
    }
    if (paintedRef.current) {
      setShown(true);
      return;
    }
    let id2 = 0;
    const id1 = requestAnimationFrame(() => {
      id2 = requestAnimationFrame(() => setShown(true));
    });
    return () => {
      cancelAnimationFrame(id1);
      cancelAnimationFrame(id2);
    };
  }, [visible]);
  return shown;
}

interface Props {
  visible: boolean;
}

const HUD_Z = 30;

const TOP_STRIP_TOP = 20;
const TOP_STRIP_LEFT = 22;
const TOP_STRIP_CHIP_H = 54;
const BRAND_FONT_PX = 22;

export function hudTopOffset(compact: boolean): string {
  return compact
    ? "max(14px, env(safe-area-inset-top, 0px) + 8px)"
    : `max(${TOP_STRIP_TOP}px, env(safe-area-inset-top, 0px) + 12px)`;
}

export function RoomHUD({ visible }: Props) {
  const isMobile = useIsMobile();
  const chipH = isMobile ? 34 : TOP_STRIP_CHIP_H;
  const brandFontPx = isMobile ? 18 : BRAND_FONT_PX;
  const topOffset = hudTopOffset(isMobile);
  const leftOffset = isMobile
    ? "max(14px, env(safe-area-inset-left, 0px) + 8px)"
    : `max(${TOP_STRIP_LEFT}px, env(safe-area-inset-left, 0px) + 12px)`;
  const shown = useShownAfterPaint(visible);
  const [dodge, setDodge] = useState(false);

  useEffect(() => {
    const target = document.getElementById("footer-index-label");
    if (!target || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => setDodge(!!entry?.isIntersecting),
      { rootMargin: "0px 0px -88% 0px" },
    );
    io.observe(target);
    return () => io.disconnect();
  }, []);

  return (
    <div
      className="hud-chrome hud-chrome--plain"
      data-hud={shown ? "shown" : "hidden"}
      inert={!shown}
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: HUD_Z,
      }}
    >
      {isMobile && (
        <div
          className="hud-top-backing"
          aria-hidden
          data-dodge={dodge ? "true" : "false"}
        />
      )}
      <a
        href="#top"
        aria-label="Daniel Tan, back to top"
        className="brand-mark"
        onClick={(e) => {
          e.preventDefault();
          void scrollToY(0, { preset: "jump" });
        }}
        style={{
          position: "absolute",
          top: topOffset,
          left: leftOffset,
          width: "auto",
          height: isMobile ? 44 : chipH,
          minWidth: 44,
          padding: isMobile ? "0 12px" : "0 16px",
          zIndex: HUD_Z,
          pointerEvents: dodge ? "none" : "auto",
          opacity: dodge ? 0 : 1,
          color: "var(--accent)",
          fontFamily: "var(--font-pixel)",
          fontWeight: 700,
          fontSize: brandFontPx,
          lineHeight: 1,
          whiteSpace: "nowrap",
        }}
      >
        Daniel Tan
      </a>
    </div>
  );
}
