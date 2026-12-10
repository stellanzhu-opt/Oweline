import { afterAll, beforeAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { emailOutbox, orgs, receivablesProductEvents, trialLedger, users } from "@/db/schema";
import { purgeExpiredRecords } from "@/lib/retention";
import { loadReceivablesCohorts } from "@/lib/admin/receivables-cohorts";
import { insertReceivablesEvent } from "@/lib/receivables-telemetry";
import { createBillingTestDb, type BillingTestDb } from "./helpers/billing-db";

let database: BillingTestDb;
beforeAll(async () => { database = await createBillingTestDb(); }, 30_000);
afterAll(async () => { await database?.cleanup(); });

it("uses named milestones and only counts D30 engagement once that UTC day closes", async () => {
  const email = "round09-cohort@example.com";
  const [account] = await db.insert(users).values({ email, emailNormalized: email }).returning();
  const [workspace] = await db.insert(orgs).values({
    ownerUserId: account.id, name: "Cohort", brandName: "Cohort", replyToEmail: email,
  }).returning();
  await db.insert(trialLedger).values({ userId: account.id, orgId: workspace.id, emailNormalized: email });
  const seed = [
    ["signup_completed", "2026-10-01T00:00:00Z"],
    ["trial_started", "2026-10-01T00:00:00Z"],
    ["followup_approved", "2026-10-02T11:00:00Z"],
    ["subscription_started", "2026-10-04T15:00:00Z"],
    ["followup_sent", "2026-10-04T16:00:00Z"],
    ["followup_delivered", "2026-10-04T17:00:00Z"],
    ["case_viewed", "2026-11-03T21:00:00Z"],
  ] as const;
  for (const [event, time] of seed) {
    await insertReceivablesEvent(db, { orgId: workspace.id, event, dedupeKey: "fixture" }, new Date(time));
    await insertReceivablesEvent(db, { orgId: workspace.id, event, dedupeKey: "fixture" }, new Date(time));
  }
  const [pending] = await loadReceivablesCohorts(new Date("2026-11-03T23:59:59Z"));
  expect(pending).toMatchObject({ signups: 1, firstActions: 1, trials: 1, trialsConverted: 1, paidStarts: 1,
    d30Eligible: 0, d30Active: 0 });
  const [mature] = await loadReceivablesCohorts(new Date("2026-11-04T00:00:00Z"));
  expect(mature).toMatchObject({ month: "2026-10", d30Eligible: 1, d30Active: 1 });
  expect(await db.select().from(receivablesProductEvents).where(eq(receivablesProductEvents.orgId, workspace.id))).toHaveLength(seed.length);
  await db.delete(users).where(eq(users.id, account.id));
  expect(await db.select().from(receivablesProductEvents).where(eq(receivablesProductEvents.orgId, workspace.id))).toHaveLength(0);
  expect(await db.select().from(trialLedger).where(eq(trialLedger.emailNormalized, email)))
    .toMatchObject([{ userId: null, orgId: null }]);
});

it("preserves unresolved delivery receipts while purging old finished mail", async () => {
  const expired = new Date("2020-01-01T00:00:00Z");
  const seed = { toEmail: "retention@example.com", subject: "Fixture", html: "", createdAt: expired };
  await db.insert(emailOutbox).values([
    { ...seed, status: "sent", updatedAt: expired },
    { ...seed, status: "unknown", updatedAt: expired },
    { ...seed, status: "sent", updatedAt: new Date() },
  ]);
  const result = await purgeExpiredRecords();
  expect(result.failed).toEqual({});
  expect(result.deleted.emailOutbox).toBe(1);
  const residual = await db.select({ status: emailOutbox.status }).from(emailOutbox).where(eq(emailOutbox.toEmail, seed.toEmail));
  expect(residual.map(({ status }) => status).sort()).toEqual(["sent", "unknown"]);
});
