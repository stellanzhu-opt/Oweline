import { and, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  orgs, stripeConnections, customers, invoices, paymentFailures,
  dunningRules, dunningEvents, suppressionList,
} from "@/db/schema";
import { daysBetween } from "@/lib/utils";
import { signToken } from "@/lib/crypto";
import { buildDunningEmail } from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/send";
import { notifyOrg } from "@/lib/notify/dispatch";
import { getOrgTier, isReadOnly } from "@/lib/plans/plan";
import { plansBilling } from "@/db/schema";

const DAY = 86_400_000;
const MAX_SENDS_PER_24H = 5;

export interface CycleSummary {
  orgsProcessed: number;
  eventsCreated: number;
  eventsSent: number;
  eventsPaused: number;
  eventsSkipped: number;
}

export interface PauseContext {
  invoiceStatus: string;
  disputeOpen: boolean;
  suppressed: boolean;
  sendsLast24h: number;
  promisedPaymentDate: Date | null;
}

/** Pure decision helper — unit tested. */
export function evaluatePause(ctx: PauseContext): "send" | "paused" | "skipped" {
  if (ctx.suppressed) return "skipped";
  if (ctx.promisedPaymentDate && ctx.promisedPaymentDate.getTime() > Date.now()) return "paused";
  if (ctx.invoiceStatus !== "open" || ctx.disputeOpen) return "paused";
  if (ctx.sendsLast24h >= MAX_SENDS_PER_24H) return "paused";
  return "send";
}

/** Pure helper: backfilled invoices stay paused until explicitly confirmed. */
export function canChaseInvoice(backfillStatus: string | null): boolean {
  return backfillStatus !== "imported";
}

/** Pure helper: approval queue anti-pileup — awaiting events older than 7 days auto-skip. */
export function isApprovalTimedOut(scheduledAt: Date, now: Date, maxDays = 7): boolean {
  return now.getTime() - scheduledAt.getTime() > maxDays * DAY;
}

/** Pure decision helper — which rule offsets are due for this invoice. */
export function dueOffsets(
  anchor: Date,
  now: Date,
  offsets: { offsetDays: number; ruleId: string; requireApproval: boolean }[]
): { ruleId: string; requireApproval: boolean }[] {
  // Anchor not reached yet (e.g. invoice not yet due and no failure): nothing is due.
  if (now.getTime() < anchor.getTime()) return [];
  const daysOver = Math.max(0, daysBetween(now, anchor));
  return offsets.filter((o) => daysOver >= o.offsetDays).map(({ ruleId, requireApproval }) => ({ ruleId, requireApproval }));
}

/** Shared pause evaluation: suppression list + 24h frequency cap + promise/dispute state. */
async function pauseVerdictFor(
  orgId: string,
  invoice: { status: string; disputeOpen: boolean; promisedPaymentDate: Date | null; customerId: string },
  customerEmail: string,
): Promise<"send" | "paused" | "skipped"> {
  const suppressed = await db
    .select({ id: suppressionList.id })
    .from(suppressionList)
    .where(and(eq(suppressionList.orgId, orgId), eq(suppressionList.email, customerEmail)))
    .limit(1);
  const cutoff = new Date(Date.now() - 24 * 3600_000);
  const [{ count } = { count: 0 }] = await db
    .select({ count: sql<number>`cast(count(*) as int)` })
    .from(dunningEvents)
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .where(and(
      eq(dunningEvents.status, "sent"),
      gte(dunningEvents.sentAt, cutoff),
      eq(invoices.customerId, invoice.customerId),
    ));
  return evaluatePause({
    invoiceStatus: invoice.status,
    disputeOpen: invoice.disputeOpen,
    suppressed: suppressed.length > 0,
    sendsLast24h: count,
    promisedPaymentDate: invoice.promisedPaymentDate ?? null,
  });
}

async function sendEvent(eventId: string): Promise<"sent" | "paused" | "skipped"> {
  const [row] = await db
    .select({
      event: dunningEvents,
      rule: dunningRules,
      invoice: invoices,
      customer: customers,
      org: orgs,
    })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(orgs, eq(orgs.id, dunningRules.orgId))
    .where(eq(dunningEvents.id, eventId))
    .limit(1);
  if (!row) return "paused";

  const verdict = await pauseVerdictFor(row.org.id, row.invoice, row.customer.email);
  if (verdict !== "send") {
    await db.update(dunningEvents).set({ status: verdict }).where(eq(dunningEvents.id, eventId));
    return verdict;
  }

  const email = buildDunningEmail({
    brandName: row.org.brandName,
    customerName: row.customer.name,
    invoiceRef: row.invoice.stripeInvoiceId.replace("in_demo_", "#").slice(-8),
    amountDueCents: row.invoice.amountDue,
    dueDate: row.invoice.dueDate,
    hostedUrl: row.invoice.hostedUrl,
    tone: row.rule.tone as "friendly" | "firm" | "final",
    category: row.rule.category,
    unsubscribeUrl:
      (process.env.NEXT_PUBLIC_APP_URL ?? "") +
      "/api/unsubscribe/" +
      signToken({ email: row.customer.email, orgId: row.org.id }),
  });
  // Multi-contact routing: primary customer email + stored billing contacts (AP dept etc.)
  const recipients = Array.from(new Set([row.customer.email, ...(row.customer.billingContacts ?? [])]));
  let res: Awaited<ReturnType<typeof sendEmail>> = { id: "none", via: "outbox" };
  for (const to of recipients) {
    res = await sendEmail({ orgId: row.org.id, to, subject: email.subject, html: email.html });
  }
  await db.update(dunningEvents).set({ status: "sent", sentAt: new Date(), emailMessageId: res.id }).where(eq(dunningEvents.id, eventId));
  return "sent";
}

/** Hourly cycle (Cron + manual trigger). Creates due events, then sends auto-send ones. */
export async function runDunningCycle(): Promise<CycleSummary> {
  const now = new Date();
  const summary: CycleSummary = { orgsProcessed: 0, eventsCreated: 0, eventsSent: 0, eventsPaused: 0, eventsSkipped: 0 };

  // Lazy trial downgrade: expired trials become read-only rows.
  await db.update(plansBilling).set({ plan: "read_only" }).where(and(eq(plansBilling.plan, "trial"), sql`${plansBilling.trialEndsAt} < now()`));

  const allOrgs = await db.select().from(orgs);
  for (const org of allOrgs) {
    const conns = await db.select().from(stripeConnections).where(and(eq(stripeConnections.orgId, org.id), eq(stripeConnections.status, "active")));
    if (conns.length === 0) continue;
    // Tier gate: read-only orgs (expired trial / canceled) are not chased.
    const { tier } = await getOrgTier(org.id, now);
    if (isReadOnly(tier)) continue;
    summary.orgsProcessed++;
    const connIds = conns.map((c) => c.id);

    // Approval anti-pileup: skip awaiting events older than 7 days.
    await db.execute(sql`update dunning_events de set status = 'skipped' from dunning_rules dr where de.rule_id = dr.id and dr.org_id = ${org.id} and de.status = 'awaiting_approval' and de.scheduled_at < now() - interval '7 days'`);

    const rules = await db.select().from(dunningRules).where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.enabled, true)));
    const byCategory = new Map<string, { offsetDays: number; ruleId: string; requireApproval: boolean }[]>();
    for (const r of rules) {
      const list = byCategory.get(r.category) ?? [];
      list.push({ offsetDays: r.offsetDays, ruleId: r.id, requireApproval: r.requireApproval });
      byCategory.set(r.category, list);
    }

    const invRows = await db
      .select({ invoice: invoices, customer: customers })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(
        inArray(invoices.connectionId, connIds),
        eq(invoices.status, "open"),
        or(isNull(invoices.backfillStatus), ne(invoices.backfillStatus, "imported")),
      ));

    let awaitingCreated = 0;
    for (const { invoice } of invRows) {
      const [latestFailure] = await db
        .select()
        .from(paymentFailures)
        .where(eq(paymentFailures.invoiceId, invoice.id))
        .orderBy(sql`${paymentFailures.occurredAt} desc`)
        .limit(1);
      const category = latestFailure?.failureCategory ?? "invoice_unpaid";
      const anchor = latestFailure ? latestFailure.occurredAt : invoice.dueDate;
      const offsets = byCategory.get(category) ?? [];
      const existing = await db
        .select({ ruleId: dunningEvents.ruleId })
        .from(dunningEvents)
        .where(eq(dunningEvents.invoiceId, invoice.id));
      const existingRuleIds = new Set(existing.map((e) => e.ruleId));

      for (const o of dueOffsets(anchor, now, offsets)) {
        if (existingRuleIds.has(o.ruleId)) continue;
        await db.insert(dunningEvents).values({
          invoiceId: invoice.id,
          ruleId: o.ruleId,
          status: o.requireApproval ? "awaiting_approval" : "pending",
          scheduledAt: now,
        });
        summary.eventsCreated++;
        if (o.requireApproval) awaitingCreated++;
      }
    }

    // Path B notification: merged digest, de-duplicated to one per 24h.
    const [oldestAwaiting] = await db
      .select({ scheduledAt: dunningEvents.scheduledAt })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .where(and(eq(dunningRules.orgId, org.id), eq(dunningEvents.status, "awaiting_approval")))
      .orderBy(dunningEvents.scheduledAt)
      .limit(1);
    const oldestDays = oldestAwaiting ? Math.floor((now.getTime() - oldestAwaiting.scheduledAt.getTime()) / DAY) : 0;
    const digestDue = awaitingCreated > 0 || oldestDays >= 2;
    const lastDigestAt = org.approvalDigestLastSentAt?.getTime() ?? 0;
    if (digestDue && now.getTime() - lastDigestAt >= DAY) {
      const oldestNote = oldestDays >= 2 ? ` Oldest one has been waiting ${oldestDays} day(s).` : "";
      await notifyOrg(org.id, "ChargeRecover: approval needed", `${awaitingCreated > 0 ? awaitingCreated + " new" : "Several"} dunning email(s) are awaiting your approval.${oldestNote}`);
      await db.update(orgs).set({ approvalDigestLastSentAt: now }).where(eq(orgs.id, org.id));
    }
    // Resume channel: paused is a SNOOZE, not a terminal state. Re-evaluate
    // every paused event; when the pause condition cleared (promise date
    // passed, 24h frequency window slid open) it returns to pending and is
    // picked up by the send pass below.
    const pausedRows = await db
      .select({ ev: dunningEvents, inv: invoices, cust: customers })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(eq(dunningRules.orgId, org.id), eq(dunningEvents.status, "paused")));
    for (const p of pausedRows) {
      const verdict = await pauseVerdictFor(org.id, p.inv, p.cust.email);
      if (verdict === "send") {
        await db
          .update(dunningEvents)
          .set({ status: "pending" })
          .where(and(eq(dunningEvents.id, p.ev.id), eq(dunningEvents.status, "paused")));
      }
    }

    // Send pass: auto-send pending events whose time has come
    const pending = await db
      .select({ id: dunningEvents.id })
      .from(dunningEvents)
      .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .where(and(eq(dunningRules.orgId, org.id), eq(dunningEvents.status, "pending")));
    for (const p of pending) {
      const verdict = await sendEvent(p.id);
      if (verdict === "sent") summary.eventsSent++;
      else if (verdict === "paused") summary.eventsPaused++;
      else summary.eventsSkipped++;
    }
  }
  return summary;
}

/** Manual approval from the queue: send immediately (pause checks still apply). */
export async function approveAndSend(eventId: string): Promise<"sent" | "paused" | "skipped"> {
  await db.update(dunningEvents).set({ status: "pending" }).where(and(eq(dunningEvents.id, eventId), eq(dunningEvents.status, "awaiting_approval")));
  return sendEvent(eventId);
}

export async function skipEvent(eventId: string) {
  await db
    .update(dunningEvents)
    .set({ status: "skipped" })
    .where(inArray(dunningEvents.id, [eventId]));
}





