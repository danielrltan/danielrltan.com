export interface SignatureEvent {
  type: "down" | "move" | "up";
  t: number;
  nx: number;
  ny: number;
}

interface SignatureBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SignatureData {
  events: SignatureEvent[];
  bounds?: SignatureBounds;
  totalDuration: number;
}

export interface StrokePolyline {
  points: { x: number; y: number; t: number }[];
}

export function eventsToStrokes(events: SignatureEvent[]): StrokePolyline[] {
  const out: StrokePolyline[] = [];
  let current: StrokePolyline | null = null;
  for (const ev of events) {
    if (ev.type === "down") {
      current = { points: [{ x: ev.nx, y: ev.ny, t: ev.t }] };
    } else if (ev.type === "move" && current) {
      current.points.push({ x: ev.nx, y: ev.ny, t: ev.t });
    } else if (ev.type === "up" && current) {
      if (current.points.length > 1) out.push(current);
      current = null;
    }
  }
  if (current && current.points.length > 1) out.push(current);
  return out;
}

let cached: SignatureData | null = null;
let inflight: Promise<SignatureData | null> | null = null;

export function loadSignatureData(): Promise<SignatureData | null> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = (async () => {
      try {
        const r = await fetch("/signature.json");
        if (!r.ok) return null;
        cached = (await r.json()) as SignatureData;
        return cached;
      } catch {
        return null;
      }
    })();
  }
  return inflight;
}
