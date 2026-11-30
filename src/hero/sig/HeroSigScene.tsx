import { useEffect, useRef } from "react";
import { MQ, matches } from "../../motion";
import { heroState } from "../heroState";
import type { SignatureData } from "../signatureGeometry";
import type { SigBox } from "./layout";
import { SignatureHero } from "./signatureHero";

interface Props {
  data: SignatureData;
  start: boolean;
  onLayout: (box: SigBox) => void;
}

const COARSE = matches(MQ.compact) || !matches(MQ.finePointer);

function heroActive(): boolean {
  return (
    !heroState.culled &&
    !document.hidden &&
    !document.documentElement.hasAttribute("data-hero-diving")
  );
}

export default function HeroSigScene({ data, start, onLayout }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SignatureHero | null>(null);
  const layoutRef = useRef(onLayout);
  layoutRef.current = onLayout;

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    const overlay = overRef.current;
    if (!host || !canvas || !overlay) return;
    const scene = new SignatureHero({
      host,
      overlay,
      canvas,
      data,
      coarse: COARSE,
      onLayout: (box) => layoutRef.current(box),
      shouldRender: () => !heroState.culled && !document.hidden,
      isActive: heroActive,
    });
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [data]);

  useEffect(() => {
    if (start) sceneRef.current?.start();
  }, [start, data]);

  return (
    <>
      <div className="hero-sig-stage" ref={hostRef} aria-hidden>
        <canvas className="hero-sig-canvas" ref={canvasRef} />
      </div>
      <div className="hero-sig-over" ref={overRef} aria-hidden />
    </>
  );
}
