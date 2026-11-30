import { useEffect, useState } from "react";
import { MQ } from "./motion";

export function useMedia(query: string) {
  const [match, setMatch] = useState(() =>
    typeof window === "undefined" || !window.matchMedia ? false : window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatch(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return match;
}

export const useFinePointer = () => useMedia(MQ.finePointer);
