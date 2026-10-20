import { and, eq, gte, inArray, sql } from "drizzle-orm";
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

  const suppressed = await db
    .select({ id: suppressionList.id })
    .from(suppressionList)
    .where(and(eq(suppressionList.orgId, row.org.id), eq(suppressionList.email, row.customer.email)))
    .limit(1);
  const cutoff = new Date(Date.now() - 24 * 3600_000);
  const [{ count } = { count: 0 }] = await db
    .select({ count: sql<number>`cast(count(*) as int)` })
    .from(dunningEvents)
    .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
    .where(and(
      eq(dunningEvents.status, "sent"),
      gte(dunningEvents.sentAt, cutoff),
      eq(invoices.customerId, row.invoice.customerId),
    ));

  const verdict = evaluatePause({
    invoiceStatus: row.invoice.status,
    disputeOpen: row.invoice.disputeOpen,
    suppressed: suppressed.length > 0,
    sendsLast24h: count,
    promisedPaymentDate: row.invoice.promisedPaymentDate ?? null,
  });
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

  const allOrgs = await db.select().from(orgs);
  for (const org of allOrgs) {
    const conns = await db.select().from(stripeConnections).where(and(eq(stripeConnections.orgId, org.id), eq(stripeConnections.status, "active")));
    if (conns.length === 0) continue;
    summary.orgsProcessed++;
    const connIds = conns.map((c) => c.id);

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
      .where(and(inArray(invoices.connectionId, connIds), eq(invoices.status, "open")));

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

    // Path B notification: digest when new approvals are waiting
    if (awaitingCreated > 0) {
      await notifyOrg(org.id, "ChargeRecover: approval needed", `${awaitingCreated} dunning email(s) are awaiting your approval.`);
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





