import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { legalSets, userLegalAcceptances } from "@/db/schema";
import { LEGAL_DOCS, LEGAL_KINDS } from "@/content/legal";

export type LegalKind = (typeof LEGAL_KINDS)[number];

/**
 * Single source of truth for legal document versions. The content hash is
 * computed from the live document text, so any edit to a legal file changes
 * the hash recorded with future acceptances without touching this module.
 */
export const LEGAL_SET_VERSION = "2026-11-07-v1";
export const LEGAL_DOC_VERSION = "2026-11-07";
export const LEGAL_CHANGE_CLASS = "clarifying" as const;
export const STATEMENT_VERSION = "2026-11-07";

export function currentLegalSetValues() {
  return {
    version: LEGAL_SET_VERSION,
    termsVersion: LEGAL_DOC_VERSION,
    privacyVersion: LEGAL_DOC_VERSION,
    dpaVersion: LEGAL_DOC_VERSION,
    aupVersion: LEGAL_DOC_VERSION,
    refundVersion: LEGAL_DOC_VERSION,
    requiresReacceptance: false,
  };
}

export function legalDocHashes(): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const kind of LEGAL_KINDS) {
    const doc = LEGAL_DOCS[kind];
    hashes[kind] = createHash("sha256").update(JSON.stringify({ en: doc.en, zh: doc.zh })).digest("hex");
  }
  return hashes;
}

export function legalSetHash(): string {
  return createHash("sha256").update(JSON.stringify(legalDocHashes())).digest("hex");
}

/** Has this user accepted the current required legal set? */
export async function hasAcceptedLegalSet(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: userLegalAcceptances.id })
    .from(userLegalAcceptances)
    .where(and(eq(userLegalAcceptances.userId, userId), eq(userLegalAcceptances.legalSetVersion, LEGAL_SET_VERSION)))
    .limit(1);
  return Boolean(row);
}

export interface RecordLegalAcceptanceInput {
  userId: string;
  method: "email_signup" | "google_signup" | "gate";
  locale: "en" | "zh";
  termsAcceptedAt: Date;
  privacyAcknowledgedAt: Date;
  ipHash?: string | null;
  uaHash?: string | null;
  ticketId?: string | null;
}

export async function recordLegalAcceptance(input: RecordLegalAcceptanceInput): Promise<void> {
  // user_legal_acceptances.legal_set_version is a foreign key, so the set row
  // must exist before the acceptance can be recorded. Kept here (rather than in
  // a migration) so a future version bump cannot fail at signup time.
  await db
    .insert(legalSets)
    .values(currentLegalSetValues())
    .onConflictDoNothing();
  await db
    .insert(userLegalAcceptances)
    .values({
      userId: input.userId,
      legalSetVersion: LEGAL_SET_VERSION,
      termsAcceptedAt: input.termsAcceptedAt,
      privacyAcknowledgedAt: input.privacyAcknowledgedAt,
      method: input.method,
      locale: input.locale,
      docHashes: legalDocHashes(),
      ipHash: input.ipHash ?? null,
      uaHash: input.uaHash ?? null,
      ticketId: input.ticketId ?? null,
    })
    .onConflictDoNothing();
}

/**
 * Fail-closed readiness for production: until the operator confirms the legal
 * entity facts (env flag), signup and live connections stay blocked in
 * production. Local development is never blocked.
 */
export function isLegalReady(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.LEGAL_READY === "1";
}
