import { useEffect, useState } from "react";
import {
  eventsToStrokes,
  loadSignatureData,
  type SignatureData,
} from "./hero/signatureGeometry";

type SigPath = { d: string; aspect: number };
let cached: SigPath | null = null;

function buildPath(data: SignatureData): SigPath {
  const b = data.bounds ?? { minX: 0, minY: 0, maxX: 1000, maxY: 384 };
  const aspect = (b.maxX - b.minX) / Math.max(1, b.maxY - b.minY);
  const d = eventsToStrokes(data.events)
    .map((s) =>
      s.points
        .map(
          (p, i) =>
            `${i === 0 ? "M" : "L"}${(p.x * aspect).toFixed(4)} ${p.y.toFixed(4)}`,
        )
        .join(" "),
    )
    .join(" ");
  return { d, aspect };
}

async function loadSignature(): Promise<SigPath | null> {
  if (cached) return cached;
  const data = await loadSignatureData();
  if (!data) return null;
  cached = buildPath(data);
  return cached;
}

interface Props {
  height: number;
  strokeRatio?: number;
  className?: string;
}

export function SignatureMark({ height, strokeRatio = 0.052, className }: Props) {
  const [path, setPath] = useState<SigPath | null>(cached);
  useEffect(() => {
    if (path) return;
    let alive = true;
    void loadSignature().then((p) => {
      if (alive) setPath(p);
    });
    return () => {
      alive = false;
    };
  }, [path]);

  if (!path) {
    return (
      <span
        className={className}
        style={{ display: "block", height, width: height * 2.6 }}
        aria-hidden="true"
      />
    );
  }

  return (
    <svg
      className={className}
      viewBox={`0 0 ${path.aspect.toFixed(4)} 1`}
      style={{ height, width: "auto", display: "block", overflow: "visible" }}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeRatio}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path.d} />
    </svg>
  );
}
