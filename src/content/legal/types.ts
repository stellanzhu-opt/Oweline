export type LegalSection = {
  title: string;
  clauses: string[];
};

export type LegalKind = "terms" | "privacy" | "dpa" | "aup" | "refund";

export type LegalDoc = {
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
};