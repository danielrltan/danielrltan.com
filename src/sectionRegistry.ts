export interface SectionEntry {
  number: string;
  label: string;
  selector: string;
  pinId?: string;
  jumpProgress?: number;
}

export const SECTION_REGISTRY: SectionEntry[] = [
  { number: "00", label: "Hero", selector: ".portfolio-section--hero" },
  { number: "01", label: "About", selector: ".portfolio-about" },
  { number: "02", label: "Projects", selector: ".portfolio-mac", pinId: "mac-pin" },
  { number: "03", label: "Work", selector: ".portfolio-work" },
  { number: "04", label: "Play", selector: ".other-pin-wrap" },
  { number: "05", label: "Honours", selector: ".portfolio-bp", pinId: "bp-pin" },
  { number: "06", label: "Recents", selector: ".portfolio-photos", pinId: "photos-pin" },
  { number: "07", label: "Contact", selector: ".keypad-section", pinId: "keypad-pin" },
];

export function findSectionElements(): Array<{
  entry: SectionEntry;
  el: Element | null;
}> {
  return SECTION_REGISTRY.map((entry) => ({
    entry,
    el: document.querySelector(entry.selector),
  }));
}
