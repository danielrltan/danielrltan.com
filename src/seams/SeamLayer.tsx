import { useEffect, useState } from "react";
import { MQ, reducedMotion } from "../motion";
import { useMedia } from "../useMedia";

export function SeamLayer() {
  const narrow = useMedia(MQ.narrow);
  const touch = useMedia(MQ.touchPrimary);
  const [reduced, setReduced] = useState(reducedMotion.value);
  useEffect(() => reducedMotion.subscribe(setReduced), []);
  if (narrow || touch || reduced) return null;
  return (
    <div
      id="seam-layer"
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: "var(--seam-z, 12)",
        pointerEvents: "none",
        contain: "strict",
        visibility: "hidden",
      }}
    />
  );
}
