import type { Lang } from "@/i18n";
import type { LegalDoc, LegalKind } from "./types";

import { TERMS } from "./terms";
import { PRIVACY } from "./privacy";
import { DPA } from "./dpa";
import { AUP } from "./aup";
import { REFUND } from "./refund";

export type { LegalDoc, LegalKind, LegalSection } from "./types";

export const LEGAL_DOCS: Record<LegalKind, Record<Lang, LegalDoc>> = {
  terms: TERMS,
  privacy: PRIVACY,
  dpa: DPA,
  aup: AUP,
  refund: REFUND,
};

export const LEGAL_KINDS: readonly LegalKind[] = ["terms", "privacy", "dpa", "aup", "refund"];