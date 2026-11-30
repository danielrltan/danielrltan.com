import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "../../motion";
import { createPodiumScene, type PodiumEntry, type PodiumScene } from "./podiumScene";

export interface HonoursEntry extends PodiumEntry {
  blurb?: string;
}

export interface PodiumBuild {
  p: number;
  scene: PodiumScene | null;
}

export function HonoursPodium({
  entries,
  active,
  build,
}: {
  entries: readonly HonoursEntry[];
  active: boolean;
  build: PodiumBuild;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<number | null>(null);

  useEffect(() => {
    const host = stageRef.current;
    if (!host || !active) return;
    let cancelled = false;
    let scene: PodiumScene | null = null;
    const fonts = document.fonts
      ? Promise.all([document.fonts.load("700 40px Offbit"), document.fonts.load("600 20px Geist")]).catch(() => [])
      : Promise.resolve([]);
    fonts.then(() => {
      if (cancelled) return;
      const reduced = reducedMotion.value;
      scene = createPodiumScene(host, entries, { reduced, onFocus: setFocus });
      build.scene = scene;
      if (reduced) scene.start();
      else scene.setProgress(build.p);
    });
    return () => {
      cancelled = true;
      if (scene && build.scene === scene) build.scene = null;
      scene?.dispose();
      setFocus(null);
    };
  }, [active, entries, build]);

  const e = focus != null ? entries[focus] : null;
  return (
    <div className="bp-podium">
      <div ref={stageRef} className="bp-podium-stage" />
      <article className={`bp-podium-card${e ? "" : " is-hidden"}`} aria-live="polite">
        {e && (
          <>
            <span className="bp-podium-cat">{e.category}</span>
            <h3 className="bp-podium-title">{e.title}</h3>
            {e.metric && <span className="bp-podium-metric">{e.metric}</span>}
            {e.context && <span className="bp-podium-ctx">{e.context}</span>}
            {e.blurb && <p className="bp-podium-blurb">{e.blurb}</p>}
          </>
        )}
      </article>
    </div>
  );
}
