import { useEffect, useRef } from "react";
import { COLS, ROWS, describe, paintDoodle, useFontTick, type Posted } from "./doodle";

export function DoodleCanvas({ doodle }: { doodle: Posted }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const font = useFontTick();
  useEffect(() => {
    if (ref.current) paintDoodle(ref.current, doodle);
  }, [doodle, font]);
  return <canvas ref={ref} width={COLS * 8} height={ROWS * 8} role="img" aria-label={describe(doodle, doodle.name)} />;
}
