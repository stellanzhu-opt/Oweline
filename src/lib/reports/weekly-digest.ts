import { and, count, desc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { customers, dunningEvents, dunningRules, invoices, orgs, paymentFailures, stripeConnections, users } from "@/db/schema";
import { sendSystemEmail } from "@/lib/email/system-mail";
import { notifyOrg } from "@/lib/notify/dispatch";
import { escapeHtml } from "@/lib/email/templates";
import { getUserTier, isReadOnly } from "@/lib/plans/plan";
import { BUSINESS_SENDING_DISABLED, businessSendEnabled } from "@/lib/ops-switches";
import { formatMoney } from "@/lib/utils";
import { getRecentRecoverySummary, type RecoverySummary } from "./recovery-summary";
import { buildReceivablesHealth } from "./receivables-health";

const DAY = 86_400_000;
export const DIGEST_INTERVAL_DAYS = 7;

export interface AgingBuckets {
  d0_30: number;
  d31_60: number;
  d61plus: number;
}

export interface WeeklyDigest {
  currency?: string;
  periodStart: Date;
  periodEnd: Date;
  overdueTotalCents: number;
  aging: AgingBuckets;
  recoveredTotalCents: number;
  recoveredStripeAutoCents: number;
  recoveredOurFlowCents: number;
  newFailures: number;
  resolvedFailures: number;
  pendingApprovals: number;
  topCustomers: { name: string; amountCents: number }[];
  paymentEvidence?: RecoverySummary | null;
  health?: Awaited<ReturnType<typeof buildReceivablesHealth>>;
}

export function isDigestDue(lastSentAt: Date | null, now: Date, intervalDays = DIGEST_INTERVAL_DAYS): boolean {
  if (!lastSentAt) return true;
  return now.getTime() - lastSentAt.getTime() >= intervalDays * DAY;
}

export function bucketAging(
  now: Date,
  rows: { dueDate: Date; amountRemaining: number }[],
): { totalCents: number; aging: AgingBuckets } {
  const aging: AgingBuckets = { d0_30: 0, d31_60: 0, d61plus: 0 };
  let totalCents = 0;
  for (const row of rows) {
    const daysOverdue = Math.floor((now.getTime() - row.dueDate.getTime()) / DAY);
    if (daysOverdue <= 30) aging.d0_30 += row.amountRemaining;
    else if (daysOverdue <= 60) aging.d31_60 += row.amountRemaining;
    else aging.d61plus += row.amountRemaining;
    totalCents += row.amountRemaining;
  }
  return { totalCents, aging };
}

export function formatDigestSummary(digest: WeeklyDigest, money: (cents: number) => string): string {
  const evidence = digest.paymentEvidence;
  const bucket = evidence?.currencies.find((row) => row.currency === (digest.currency ?? "usd"));
  const legacy = [
    `Paid this week: ${money(digest.recoveredTotalCents)} (Legacy follow-up window)`,
    `Oweline follow-up observed within 14 days before payment: ${money(digest.recoveredOurFlowCents)}`,
    `No Oweline follow-up observed in that window: ${money(digest.recoveredStripeAutoCents)}`,
  ];
  return [
    ...(evidence?.basis === "ledger" ? [
      `Payment ledger · ${evidence.from.slice(0, 10)} to ${evidence.to.slice(0, 10)} UTC (end exclusive)`,
      `Stripe collected: ${money(bucket?.stripe ?? 0)} · confirmed external payments: ${money(bucket?.external ?? 0)}`,
      `Oweline follow-up observed: ${money(bucket?.oweline ?? 0)} · manual follow-up: ${money(bucket?.manual ?? 0)}`,
      `Refunds: ${money(bucket?.refunds ?? 0)} · credits: ${money(bucket?.credits ?? 0)} · excess: ${money(bucket?.overpaid ?? 0)}`,
    ] : [...legacy, ...(evidence ? [
      `Ledger coverage incomplete or unreconciled · observed Stripe: ${money(bucket?.stripe ?? 0)} · external: ${money(bucket?.external ?? 0)}`,
      `Ledger difference: ${money(bucket?.gap ?? 0)} · unidentified source: ${money(bucket?.unknown ?? 0)}`,
    ] : [])]),
    `Outstanding overdue: ${money(digest.overdueTotalCents)} across 0-30 ${money(digest.aging.d0_30)}, 31-60 ${money(digest.aging.d31_60)}, 61+ ${money(digest.aging.d61plus)}`,
    `Pending approvals: ${digest.pendingApprovals} · new failures: ${digest.newFailures}`,
    ...(digest.health ? [
      `Due tasks: ${digest.health.dueTasks} · active promises: ${digest.health.promises} · affected invoices: ${digest.health.exceptions}`,
      `Stripe connections needing review: ${digest.health.syncIssues} · recent delivery failures: ${digest.health.deliveryFailures}`,
    ] : []),
  ].join("\n");
}

export async function buildWeeklyDigest(orgId: string, now = new Date(), currency = "usd"): Promise<WeeklyDigest> {
  const periodStart = new Date(now.getTime() - DIGEST_INTERVAL_DAYS * DAY);
  const paymentEvidence = await getRecentRecoverySummary(orgId, DIGEST_INTERVAL_DAYS, now);
  const connIds = (await db
    .select({ id: stripeConnections.id })
    .from(stripeConnections)
    .where(eq(stripeConnections.orgId, orgId))).map((row) => row.id);

  const overdueRows = connIds.length
    ? await db
        .select({ dueDate: invoices.dueDate, amountRemaining: invoices.amountRemaining, amountDue: invoices.amountDue })
        .from(invoices)
        .where(and(
          inArray(invoices.connectionId, connIds),
          eq(invoices.currency, currency),
          eq(invoices.status, "open"),
          lte(invoices.dueDate, now),
        ))
    : [];
  const overdue = bucketAging(
    now,
    overdueRows.map((row) => ({ dueDate: row.dueDate, amountRemaining: row.amountRemaining })),
  );

  const resolvedRows = connIds.length
    ? await db
        .selectDistinctOn([invoices.id], {
          invoiceId: invoices.id,
          resolution: paymentFailures.resolution,
          amount: invoices.amountPaid,
          customerName: customers.name,
          customerEmail: customers.email,
        })
        .from(paymentFailures)
        .innerJoin(invoices, eq(invoices.id, paymentFailures.invoiceId))
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(and(
          inArray(invoices.connectionId, connIds),
          eq(invoices.currency, currency),
          gte(paymentFailures.resolvedAt, periodStart),
          lte(paymentFailures.resolvedAt, now),
          inArray(paymentFailures.resolution, ["stripe_auto", "our_flow"]),
        ))
        .orderBy(invoices.id, desc(paymentFailures.resolvedAt), desc(paymentFailures.id))
    : [];

  const recoveredStripeAuto = resolvedRows
    .filter((row) => row.resolution === "stripe_auto")
    .reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const recoveredOurFlow = resolvedRows
    .filter((row) => row.resolution === "our_flow")
    .reduce((sum, row) => sum + Number(row.amount ?? 0), 0);

  const byCustomer = new Map<string, number>();
  for (const row of resolvedRows) {
    const label = row.customerName || row.customerEmail || "Customer";
    byCustomer.set(label, (byCustomer.get(label) ?? 0) + Number(row.amount ?? 0));
  }
  const topCustomers = [...byCustomer.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, amountCents]) => ({ name, amountCents }));

  const failureRows = connIds.length
    ? await db
        .select({ resolvedAt: paymentFailures.resolvedAt, occurredAt: paymentFailures.occurredAt })
        .from(paymentFailures)
        .innerJoin(invoices, eq(invoices.id, paymentFailures.invoiceId))
        .where(and(inArray(paymentFailures.connectionId, connIds), eq(invoices.currency, currency), or(gte(paymentFailures.occurredAt, periodStart), gte(paymentFailures.resolvedAt, periodStart))))
    : [];
  const newFailures = failureRows.filter((row) => row.occurredAt >= periodStart && row.occurredAt <= now).length;
  const resolvedFailures = failureRows.filter((row) => row.resolvedAt && row.resolvedAt >= periodStart && row.resolvedAt <= now).length;

  const pendingRows = await db
    .select({ total: count() })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .where(and(eq(dunningRules.orgId, orgId), eq(dunningEvents.status, "awaiting_approval")));

  return {
    currency,
    periodStart,
    periodEnd: now,
    overdueTotalCents: overdue.totalCents,
    aging: overdue.aging,
    recoveredTotalCents: recoveredStripeAuto + recoveredOurFlow,
    recoveredStripeAutoCents: recoveredStripeAuto,
    recoveredOurFlowCents: recoveredOurFlow,
    newFailures,
    resolvedFailures,
    pendingApprovals: pendingRows[0]?.total ?? 0,
    topCustomers,
    paymentEvidence,
    health: await buildReceivablesHealth(orgId, now),
  };
}

export function renderWeeklyDigestEmail(digest: WeeklyDigest): { subject: string; html: string; text: string } {
  const money = (cents: number) => formatMoney(cents, digest.currency ?? "usd");
  const summary = formatDigestSummary(digest, money);
  const top = digest.topCustomers.length
    ? digest.topCustomers.map((c) => `<li>${escapeHtml(c.name)} — ${money(c.amountCents)}</li>`).join("")
    : "<li>No payments recorded in the Legacy follow-up buckets this week.</li>";
  const html = [
    "<h2>Your weekly recovery digest</h2>",
    `<p>${escapeHtml(summary).replace(/\n/g, "<br/>")}</p>`,
    ...(digest.paymentEvidence?.basis === "ledger" ? [] : ["<h3>Top recorded payments · Legacy</h3>", `<ul>${top}</ul>`]),
    `<p>${digest.resolvedFailures} failure(s) resolved this week.</p>`,
  ].join("");
  return { subject: "Oweline weekly recovery digest", html, text: summary };
}

export async function runWeeklyDigestForOrg(org: {
  id: string;
  ownerUserId: string;
  recoveryDigestEnabled: boolean;
  recoveryDigestLastSentAt: Date | null;
}, now = new Date(), options: { force?: boolean } = {}): Promise<"sent" | "skipped" | "failed"> {
  // Both scheduled and manual sends obey the operational kill switch.
  if (!businessSendEnabled()) return "skipped";
  if (!org.recoveryDigestEnabled) return "skipped";
  if (!options.force && !isDigestDue(org.recoveryDigestLastSentAt, now)) return "skipped";

  const cutoff = new Date(now.getTime() - DIGEST_INTERVAL_DAYS * DAY);
  const claimed = await db
    .update(orgs)
    .set({ recoveryDigestLastSentAt: now })
    .where(and(eq(orgs.id, org.id), options.force ? undefined : eq(orgs.recoveryDigestEnabled, true), options.force
      ? (org.recoveryDigestLastSentAt ? eq(orgs.recoveryDigestLastSentAt, org.recoveryDigestLastSentAt) : isNull(orgs.recoveryDigestLastSentAt))
      : or(isNull(orgs.recoveryDigestLastSentAt), lte(orgs.recoveryDigestLastSentAt, cutoff))))
    .returning({ id: orgs.id });
  if (claimed.length === 0) return "skipped";

  try {
    const currencyRows = await db.selectDistinct({ currency: invoices.currency }).from(invoices).innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId)).where(eq(stripeConnections.orgId, org.id));
    const digests = await Promise.all((currencyRows.length ? currencyRows : [{ currency: "usd" }]).map(({ currency }) => buildWeeklyDigest(org.id, now, currency)));
    const rendered = digests.map(renderWeeklyDigestEmail);
    const email = { subject: "Oweline weekly recovery digest", html: rendered.map((item) => item.html).join("<hr/>"), text: rendered.map((item) => item.text).join("\n\n") };
    const [owner] = await db
      .select({ email: users.email, id: users.id })
      .from(users)
      .where(eq(users.id, org.ownerUserId))
      .limit(1);
    if (owner?.email) {
      await sendSystemEmail({
        userId: owner.id,
        to: owner.email,
        subject: email.subject,
        template: "weekly_digest",
        html: email.html,
        text: email.text,
      });
    }
    await notifyOrg(org.id, "Weekly recovery digest", email.text, {
      channels: ["telegram", "slack"],
    });
    return "sent";
  } catch (error) {
    await db.update(orgs).set({ recoveryDigestLastSentAt: org.recoveryDigestLastSentAt })
      .where(and(eq(orgs.id, org.id), eq(orgs.recoveryDigestLastSentAt, now)));
    console.error(`[digest] failed for org ${org.id}:`, error);
    return "failed";
  }
}

export async function runWeeklyDigests(now = new Date()): Promise<{ sent: number; skipped: number; failed: number; reason?: string }> {
  if (!businessSendEnabled()) {
    return { sent: 0, skipped: 0, failed: 0, reason: BUSINESS_SENDING_DISABLED };
  }
  const all = await db.select({
    id: orgs.id,
    ownerUserId: orgs.ownerUserId,
    recoveryDigestEnabled: orgs.recoveryDigestEnabled,
    recoveryDigestLastSentAt: orgs.recoveryDigestLastSentAt,
  }).from(orgs);
  const result = { sent: 0, skipped: 0, failed: 0 };
  for (const org of all) {
    // Read-only workspaces (expired trial, cancelled subscription) must not keep
    // receiving a reporting benefit for free.
    const tier = await getUserTier(org.ownerUserId, now);
    if (isReadOnly(tier)) {
      result.skipped++;
      continue;
    }
    const outcome = await runWeeklyDigestForOrg(org, now);
    result[outcome]++;
  }
  return result;
}
