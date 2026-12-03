import { SKILL_LOGOS } from "./projects";
import { MQ } from "../motion";
import { useMedia } from "../useMedia";

export function TechStackTicker() {
  const narrow = useMedia(MQ.narrow);
  if (!narrow) return null;
  return (
    <div className="tech-ticker" aria-hidden tabIndex={-1}>
      <div className="tech-ticker-track">
        {SKILL_LOGOS.map((logo, i) => (
          <div key={i} className="tech-ticker-chip">
            <span className="tech-ticker-label">{logo.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
