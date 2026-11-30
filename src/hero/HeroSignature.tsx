import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
const HeroSigScene = lazy(() => import("./sig/HeroSigScene"));
import { loadSignatureData, type SignatureData } from "./signatureGeometry";
import { signatureBox, type SigBox } from "./sig/layout";
import { SignatureMark } from "../SignatureMark";
import { useAssembly } from "../loading";
import { useTier } from "../capabilityTier";
import "./hero-composition.css";

const PREFERS_REDUCED_MOTION =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const FALLBACK_ASPECT = 2.6074;

type Phase = "drawing" | "transition" | "settled";

export function HeroSignature() {
  const [data, setData] = useState<SignatureData | null>(null);
  const [phase, setPhase] = useState<Phase>("drawing");
  const assembly = useAssembly();
  const staticHero = useTier() === "low" || PREFERS_REDUCED_MOTION;

  useEffect(() => {
    let cancelled = false;
    void loadSignatureData().then((d) => {
      if (!cancelled && d) setData(d);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const [revealStarted, setRevealStarted] = useState(false);
  useEffect(() => {
    if (revealStarted) return;
    const on = () => setRevealStarted(true);
    window.addEventListener("loader-reveal-start", on, { once: true });
    return () => window.removeEventListener("loader-reveal-start", on);
  }, [revealStarted]);
  const loaderLifting = assembly.loaderDone || revealStarted;
  useEffect(() => {
    if (phase !== "drawing") return;
    if (!loaderLifting) return;
    setPhase("transition");
  }, [phase, loaderLifting]);
  useEffect(() => {
    if (phase !== "transition") return;
    const t = window.setTimeout(() => setPhase("settled"), 520);
    return () => window.clearTimeout(t);
  }, [phase]);
  useEffect(() => {
    if (phase !== "settled") return;
    window.dispatchEvent(new Event("hero-composed"));
  }, [phase]);
  const compositionVisible = phase !== "drawing";

  const compRef = useRef<HTMLDivElement | null>(null);
  const [staticBox, setStaticBox] = useState<SigBox | null>(null);
  const applyBox = useCallback((box: SigBox) => {
    const el = compRef.current;
    if (!el) return;
    el.style.setProperty("--sig-l", `${box.left.toFixed(1)}px`);
    el.style.setProperty("--sig-r", `${box.right.toFixed(1)}px`);
    el.style.setProperty("--sig-t", `${box.top.toFixed(1)}px`);
    el.style.setProperty("--sig-b", `${box.bottom.toFixed(1)}px`);
    el.toggleAttribute("data-narrow", box.narrow);
  }, []);
  useEffect(() => {
    if (!staticHero) return;
    const b = data?.bounds;
    const aspect = b ? (b.maxX - b.minX) / Math.max(1, b.maxY - b.minY) : FALLBACK_ASPECT;
    const run = () => {
      const box = signatureBox(window.innerWidth, window.innerHeight, aspect);
      applyBox(box);
      setStaticBox(box);
    };
    run();
    window.addEventListener("resize", run, { passive: true });
    return () => window.removeEventListener("resize", run);
  }, [staticHero, data, applyBox]);

  return (
    <>
      <div
        ref={compRef}
        className={`hero-composition${compositionVisible ? " is-visible" : ""}${phase === "settled" ? " is-settled" : ""}`}
        aria-hidden={!compositionVisible}
      >
        <h1 className="hero-sr-heading">Daniel Tan, Software Engineer and Designer</h1>

        {staticHero ? (
          staticBox && (
            <div
              className="hero-sig-static"
              aria-hidden
              style={{ left: staticBox.left, top: staticBox.top + staticBox.height * 0.1 }}
            >
              <SignatureMark height={staticBox.height} strokeRatio={0.1} />
            </div>
          )
        ) : (
          data && (
            <Suspense fallback={null}>
              <HeroSigScene data={data} start={compositionVisible} onLayout={applyBox} />
            </Suspense>
          )
        )}

        <span className="hero-brand" aria-hidden>
          Daniel Tan
        </span>
        <p className="hero-say hero-say--hello" aria-hidden>
          hello!
        </p>
        <p className="hero-say hero-say--name" aria-hidden>
          I&rsquo;m Daniel Tan
        </p>
        <p className="hero-say hero-say--role" aria-hidden>
          <span>software engineer</span>
          <span>&amp; designer</span>
        </p>
        <div className="hero-name-box" aria-hidden />
      </div>

      <canvas className="hero-iris-rim" aria-hidden="true" />

      <div className="hero-scroll-cue" aria-hidden="true">
        <svg width="46" height="26" viewBox="0 0 9 5" fill="#ffffff" shapeRendering="crispEdges">
          <rect x="0" y="0" width="1" height="1" />
          <rect x="8" y="0" width="1" height="1" />
          <rect x="1" y="1" width="1" height="1" />
          <rect x="7" y="1" width="1" height="1" />
          <rect x="2" y="2" width="1" height="1" />
          <rect x="6" y="2" width="1" height="1" />
          <rect x="3" y="3" width="1" height="1" />
          <rect x="5" y="3" width="1" height="1" />
          <rect x="4" y="4" width="1" height="1" />
        </svg>
      </div>
    </>
  );
}
