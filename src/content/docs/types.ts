import type { Lang } from "@/i18n";

export const FIGURE_KINDS = [
  "flow",
  "connect",
  "overview",
  "invoices",
  "billing",
  "quota",
  "rules",
  "conditions",
  "autosend",
  "approvals",
  "outbox",
  "channels",
  "security",
  "signup",
  "webhooks",
] as const;

export type FigureKind = (typeof FIGURE_KINDS)[number];

export type DocStep = { title: string; detail: string };
export type DocSection = { heading: string; paragraphs?: string[]; steps?: DocStep[] };
export type DocFaq = { q: string; a: string };
export type DocItem = {
  slug: string;
  title: string;
  summary: string;
  minutes: number;
  figure?: FigureKind;
  intro: string;
  prerequisites?: string[];
  sections: DocSection[];
  faq?: DocFaq[];
};
export type DocGroup = { id: string; title: string; description: string; items: DocItem[] };
export type { Lang };