import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { initialLevel, readFxMode } from "./gate";
import { startChromeCanvas } from "./engine";
import "./chrome-canvas.css";

export function ChromeCanvasFx({ phone }: { phone: boolean }) {
  const [mode] = useState(readFxMode);
  const defsRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const grainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mode === "off") return;
    const defs = defsRef.current;
    const overlay = overlayRef.current;
    const grain = grainRef.current;
    if (!defs || !overlay || !grain) return;
    return startChromeCanvas({
      defs,
      overlay,
      grain,
      phone,
      forced: mode === "force",
      level: initialLevel(mode),
    });
  }, [mode, phone]);

  if (mode === "off" || typeof document === "undefined") return null;

  return createPortal(
    <>
      <div ref={defsRef} className="ccfx-defs" aria-hidden="true" />
      <div ref={overlayRef} className="ccfx-ov" aria-hidden="true" />
      <div ref={grainRef} className="ccfx-grain" aria-hidden="true" />
    </>,
    document.body,
  );
}
