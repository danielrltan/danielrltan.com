import { SKILL_LOGOS } from "./projects";
import { useMacNarrow } from "./useMacNarrow";

export function TechStackTicker() {
  const narrow = useMacNarrow();
  if (!narrow) return null;
  return (
    <div className="tech-ticker" aria-hidden>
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
