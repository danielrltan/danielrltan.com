export interface Social {
  label: string;
  aria: string;
  href: string;
  host: string;
  node: string;
}

export const SOCIALS: readonly Social[] = [
  { label: "X", aria: "X (Twitter)", href: "https://x.com/danielrltan", host: "x.com", node: "x" },
  {
    label: "LinkedIn",
    aria: "LinkedIn",
    href: "https://www.linkedin.com/in/danielrltan",
    host: "linkedin.com",
    node: "linkedin",
  },
  {
    label: "GitHub",
    aria: "GitHub",
    href: "https://github.com/danielrltan",
    host: "github.com",
    node: "github",
  },
  {
    label: "Pinterest",
    aria: "Pinterest",
    href: "https://www.pinterest.com/danrlt",
    host: "pinterest.com",
    node: "pinterest",
  },
];
