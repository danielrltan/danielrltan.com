export type Category =
  | "Launch"
  | "Hackathon"
  | "Competition"
  | "Grant"
  | "Leadership"
  | "Scholarship";

export interface Entry {
  category: Category;
  title: string;
  metric?: string;
  context?: string;
  blurb?: string;
  featured?: boolean;
}

export const ENTRIES: Entry[] = [
  {
    category: "Launch",
    title: "Poddle on Product Hunt",
    metric: "#25",
    context: "Oct 4, 2026",
    blurb: "Launch-day ranking for Poddle, my motion-controlled online pickleball game.",
    featured: true,
  },
  {
    category: "Hackathon",
    title: "Hack The 6ix",
    metric: "Finalist",
    context: "Top 1% · 400+",
    blurb: "Revamp universal BMS for second-life EV modules.",
    featured: true,
  },
  {
    category: "Competition",
    title: "IBM Watsonx Orchestrate",
    metric: "Top 50",
    context: "of 2000+",
    blurb: "Global agentic-AI build challenge.",
    featured: true,
  },
  {
    category: "Competition",
    title: "TRREB 2024",
    metric: "2nd",
    context: "$2,500",
    blurb: "Toronto Regional Real Estate Board student competition.",
  },
  {
    category: "Competition",
    title: "WFN Odyssey Cup",
    metric: "1st",
    context: "$500",
    blurb: "Western Founders Network annual venture competition.",
  },
  {
    category: "Competition",
    title: "TD Innovation Sprint",
    metric: "Finalist",
  },
  {
    category: "Grant",
    title: "Ontario Summer Company",
    metric: "$3,000",
    blurb: "Small-business operating grant, summer 2023.",
  },
  {
    category: "Scholarship",
    title: "Western Scholarship of Distinction",
    metric: "$3,500",
  },
  {
    category: "Scholarship",
    title: "National Merit Scholarship",
    metric: "$2,000",
  },
  {
    category: "Scholarship",
    title: "Chris Binns-Smith Memorial",
    metric: "$5,000",
  },
  {
    category: "Leadership",
    title: "VP of Design",
    blurb: "Western Founders Network.",
  },
  {
    category: "Leadership",
    title: "VP of Marketing",
    blurb: "Tethos.",
  },
];

export const TOTAL_GRANTS_USD = 16500;
export const TOTAL_WINS = ENTRIES.filter(
  (e) => e.category === "Hackathon" || e.category === "Competition",
).length;
export const TOTAL_LEADERSHIP = ENTRIES.filter((e) => e.category === "Leadership").length;

export function formatMoney(n: number): string {
  if (n >= 1000) return `$${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return `$${n}`;
}
