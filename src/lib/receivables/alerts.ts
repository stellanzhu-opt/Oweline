import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  dunningEvents, dunningRules, emailOutbox, emailProviderAccounts, invoices, notificationChannels, orgs,
  paymentFailures, receivableAlertDeliveries, receivableAlertScanState, receivableAlerts, receivableCases, receivableTasks,
  stripeConnections, stripeEvents,
} from "@/db/schema";
import { notifyInternalTarget } from "@/lib/notify/dispatch";
import { getOrgTier } from "@/lib/plans/plan";
import { businessSendEnabled } from "@/lib/ops-switches";
import { diagnoseStripeInvoice } from "@/lib/stripe/diagnosis";
import { policyReviewFresh, receivablesPurposeApproved } from "@/lib/email/provider-policy";

const categories = ["task", "promise", "aging", "payment", "operations"] as const;
type Category = typeof categories[number];
type Preferences = { categories?: string[]; channels?: Partial<Record<Category, string[]>>; agingDays?: number[] };
type Signal = { category: Category; key: string; invoiceId?: string; title: string; body: string; href: string };
const dayMs = 86_400_000;
const taskStates = ["open", "in_progress", "snoozed"];
const closed = ["paid", "void", "uncollectible"];

export function localAlertDay(date: Date, timeZone: string) {
  try { return new Intl.DateTimeFormat("sv-SE", { timeZone }).format(date); }
  catch { return date.toISOString().slice(0, 10); }
}

export function agingAlertBand(age: number, thresholds?: number[]) {
  const values = thresholds?.length ? thresholds : [1, 8, 15, 31, 61];
  return Math.max(0, ...values.filter((v) => Number.isInteger(v) && v > 0 && v <= age));
}

function enabled(category: Category, preferences: Preferences) {
  return (preferences.categories ?? categories).includes(category);
}

function targetEnabled(category: Category, channel: string, preferences: Preferences) {
  return enabled(category, preferences) && Boolean(preferences.channels?.[category]?.includes(channel));
}

function orgScope() {
  const raw = process.env.RECEIVABLES_ALERT_ORGS?.split(",").map((entry) => entry.trim()) ?? [];
  return {
    all: raw.includes("*"),
    ids: raw.filter((entry) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(entry)),
  };
}

function invoiceHref(id: string) { return `/dashboard/receivables?invoice=${id}`; }

type ScanGroup = "invoices" | "promises" | "tasks";
type ScanCursors = Record<ScanGroup, string | null>;
const beginning: ScanCursors = { invoices: null, promises: null, tasks: null };
const scanGroups: ScanGroup[] = ["invoices", "promises", "tasks"];
const invoiceLimit = 250;
const itemLimit = 150;

function scanKey(orgId: string, group: ScanGroup) { return `${orgId}:${group}`; }

async function advanceCursor(key: string, orgId: string | null, from: string | null, to: string | null) {
  if (from === to) return;
  await db.insert(receivableAlertScanState).values({ key, orgId, cursor: to }).onConflictDoUpdate({
    target: receivableAlertScanState.key,
    set: { cursor: to },
    setWhere: sql`${receivableAlertScanState.cursor} is not distinct from ${from}::uuid`,
  });
}

type Focus = { invoiceId?: string | null; taskId?: string; promiseId?: string; customerId?: string };

async function collect(org: typeof orgs.$inferSelect, now: Date, cursors: ScanCursors, focus?: Focus) {
  const localDay = localAlertDay(now, org.timezone);
  const dayOrdinal = (day: string) => Date.parse(day) / dayMs;
  const signals: Signal[] = [];
  const invoiceAlert = (category: Category, invoiceId: string, key: string, title: string, body: string) =>
    signals.push({ category, invoiceId, key: `${category}:${invoiceId}:${key}`, title, body, href: invoiceHref(invoiceId) });
  const health = (key: string, title: string, body: string, href: string) =>
    signals.push({ category: "operations", key: `operations:${key}`, title, body, href });
  const connectionScope = and(eq(stripeConnections.orgId, org.id), eq(stripeConnections.status, "active"));
  const recent = new Date(now.getTime() - 7 * dayMs).toISOString();
  const recentFailure = and(eq(paymentFailures.invoiceId, invoices.id), eq(paymentFailures.connectionId, invoices.connectionId),
    isNull(paymentFailures.resolvedAt), sql`${paymentFailures.occurredAt} >= ${recent}::timestamptz`);
  const [open, cases, tasks, conns, queue, outbox, approvals, providers] = await Promise.all([
    db.select({ invoice: invoices, failures: sql<number>`(select count(*)::int from ${paymentFailures}
      where ${recentFailure})`,
      siblingFailure: sql<boolean>`exists (select 1 from invoices sibling join payment_failures failure
        on failure.invoice_id = sibling.id and failure.connection_id = sibling.connection_id
        where sibling.customer_id = ${invoices.customerId} and sibling.connection_id = ${invoices.connectionId}
        and sibling.id <> ${invoices.id} and sibling.status = 'open' and sibling.amount_remaining > 0
        and failure.resolved_at is null and failure.occurred_at >= ${recent}::timestamptz)`,
    })
      .from(invoices).innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
      .where(and(connectionScope, eq(invoices.status, "open"), gt(invoices.amountRemaining, 0),
        focus ? focus.invoiceId ? eq(invoices.id, focus.invoiceId) : focus.customerId
          ? and(eq(invoices.customerId, focus.customerId), sql`exists (select 1 from ${paymentFailures} where ${recentFailure})`) : sql`false`
          : cursors.invoices ? gt(invoices.id, cursors.invoices) : undefined))
      .orderBy(asc(invoices.id)).limit(invoiceLimit),
    db.select({ row: receivableCases }).from(receivableCases).innerJoin(invoices, eq(invoices.id, receivableCases.invoiceId))
      .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
      .where(and(connectionScope, eq(receivableCases.orgId, org.id), eq(receivableCases.kind, "promise"),
        inArray(receivableCases.status, ["active", "broken"]), eq(invoices.status, "open"), gt(invoices.amountRemaining, 0),
        focus ? focus.promiseId ? eq(receivableCases.id, focus.promiseId) : sql`false`
          : cursors.promises ? gt(receivableCases.id, cursors.promises) : undefined))
      .orderBy(asc(receivableCases.id)).limit(itemLimit),
    db.select({ row: receivableTasks }).from(receivableTasks).innerJoin(invoices, eq(invoices.id, receivableTasks.invoiceId))
      .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
      .where(and(connectionScope, eq(receivableTasks.orgId, org.id), inArray(receivableTasks.status, taskStates),
        sql`${invoices.status} not in ('paid','void','uncollectible')`,
        focus ? focus.taskId ? eq(receivableTasks.id, focus.taskId) : sql`false`
          : cursors.tasks ? gt(receivableTasks.id, cursors.tasks) : undefined))
      .orderBy(asc(receivableTasks.id)).limit(itemLimit),
    db.select().from(stripeConnections).where(connectionScope).limit(100),
    db.select({ id: stripeEvents.id }).from(stripeEvents)
      .innerJoin(stripeConnections, eq(stripeConnections.id, stripeEvents.connectionId))
      .where(and(connectionScope, isNull(stripeEvents.processedAt), lte(stripeEvents.receivedAt, new Date(now.getTime() - 3_600_000))))
      .orderBy(asc(stripeEvents.receivedAt)).limit(1),
    db.select({ id: emailOutbox.id }).from(emailOutbox).where(and(eq(emailOutbox.orgId, org.id),
      eq(emailOutbox.purpose, "customer"), inArray(emailOutbox.status, ["failed", "unknown"]),
      gt(emailOutbox.updatedAt, new Date(now.getTime() - dayMs))))
      .orderBy(asc(emailOutbox.createdAt)).limit(1),
    db.select({ id: dunningEvents.id }).from(dunningEvents).innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
      .where(and(eq(dunningRules.orgId, org.id), eq(dunningEvents.status, "awaiting_approval"),
        lte(dunningEvents.createdAt, new Date(now.getTime() - dayMs))))
      .orderBy(asc(dunningEvents.createdAt)).limit(1),
    db.select().from(emailProviderAccounts).where(and(eq(emailProviderAccounts.enabled, true), eq(emailProviderAccounts.role, "merchant"))),
  ]);
  for (const { row } of tasks) {
    const due = row.snoozedUntil && row.snoozedUntil > row.dueAt ? row.snoozedUntil : row.dueAt;
    if (due <= now) invoiceAlert("task", row.invoiceId, `${row.id}:${due.toISOString()}`, "Receivables task due", "An internal follow-up task is due.");
  }
  for (const { row } of cases) {
    if (!row.dueDate || !row.dueAt) continue;
    const remaining = dayOrdinal(row.dueDate) - dayOrdinal(localDay);
    const stage = row.status === "broken" ? "broken" : remaining === 1 ? "tomorrow"
      : remaining === 0 ? "today" : remaining < 0 ? "unconfirmed" : null;
    if (!stage) continue;
    const body = stage === "broken" ? "Stripe verified an outstanding balance after the promised date."
      : stage === "unconfirmed" ? "The promised date passed. Stripe verification is still pending."
      : `Payment promise due ${stage}.`;
    invoiceAlert("promise", row.invoiceId, `${row.id}:${row.dueDate}:${stage}`, "Payment promise", body);
  }
  const preferences = (org.receivableAlertPreferences ?? {}) as Preferences;
  for (const { invoice, failures, siblingFailure } of open) {
    const band = agingAlertBand(dayOrdinal(localDay) - dayOrdinal(localAlertDay(invoice.dueDate, org.timezone)), preferences.agingDays);
    if (band) invoiceAlert("aging", invoice.id, `${localAlertDay(invoice.dueDate, org.timezone)}:${band}`, "Overdue receivable", `The invoice reached the ${band}-day overdue threshold.`);
    const diagnosis = diagnoseStripeInvoice({ ...invoice, now });
    const context = invoice.stripePaymentContext;
    const retry = typeof context?.nextPaymentAttempt === "number" ? context.nextPaymentAttempt : null;
    const exception = diagnosis.kind === "authenticate" ? "authentication_required"
      : diagnosis.category === "expired" ? "card_expired"
      : context?.hasPaymentMethod === false && context?.paymentIntentStatus === "requires_payment_method" ? "payment_method_missing"
      : retry && retry * 1000 < now.getTime() && (!invoice.remoteStatusCheckedAt || invoice.remoteStatusCheckedAt.getTime() < retry * 1000) ? "retry_status_overdue"
      : failures && diagnosis.kind === "manual_review" && diagnosis.category === "unknown" ? "unknown_decline" : null;
    if (exception) invoiceAlert("payment", invoice.id, exception, "Payment exception", exception.replaceAll("_", " "));
    if (failures > 0 && siblingFailure) {
      signals.push({ category: "payment", key: `payment:multiple:${invoice.customerId}`, title: "Multiple payment failures",
        body: "One customer has multiple open invoices with recent failed payments.", href: "/dashboard/receivables" });
    }
  }
  for (const con of conns) {
    if (con.syncStatus === "failed") health(`sync_failed:${con.id}:${con.lastSyncAt?.toISOString() ?? "new"}`, "Stripe sync failed", "Review the Stripe connection.", "/dashboard/settings/connections");
    if ((con.lastSyncAt ?? con.createdAt).getTime() <= now.getTime() - 36 * 3_600_000) health(`sync_stale:${con.id}:${con.lastSyncAt?.toISOString() ?? "new"}`, "Stripe sync overdue", "The complete Stripe sync is more than 36 hours old.", "/dashboard/settings/connections");
    if (con.sendLockedReason && /identity|revok/i.test(con.sendLockedReason)) health(`identity:${con.id}:${con.sendLockedReason}`, "Sending identity needs review", "Review the current sending identity.", "/dashboard/settings/email");
  }
  if (queue.length) health(`stripe_queue:${queue[0].id}`, "Stripe event backlog", "A verified event has been waiting for more than one hour.", "/dashboard/settings/connections");
  if (outbox.length) health(`email:${outbox[0].id}`, "Email delivery needs review", "A recent customer email failed or has an unknown result.", "/dashboard/outbox");
  if (approvals.length) health(`approval:${approvals[0].id}`, "Approvals waiting", "A draft has been waiting for more than 24 hours.", "/dashboard/approvals");
  const merchant = providers.find((item) => item.receivablesApproval
    && (!policyReviewFresh(item, now) || !receivablesPurposeApproved(item.receivablesApproval, item.provider, now)));
  if (merchant && conns.length) health(`policy:${merchant.id}:${merchant.reviewedAt?.toISOString() ?? "unknown"}`, "Provider approval needs review",
    "The provider's approval for receivables requires review.", "/dashboard/settings/email");
  return {
    signals: new Map(signals.filter(({ category }) => enabled(category, preferences)).map((signal) => [signal.key, signal])),
    inspectedInvoices: new Set(open.map(({ invoice }) => invoice.id)),
    inspectedTasks: new Set(tasks.map(({ row }) => row.id)),
    inspectedPromises: new Set(cases.map(({ row }) => row.id)),
    next: {
      invoices: open.length === invoiceLimit ? open.at(-1)!.invoice.id : null,
      tasks: tasks.length === itemLimit ? tasks.at(-1)!.row.id : null,
      promises: cases.length === itemLimit ? cases.at(-1)!.row.id : null,
    },
  };
}

export async function runReceivableAlerts(now = new Date()) {
  const result = { created: 0, sent: 0, failed: 0, unknown: 0 };
  if (process.env.RECEIVABLES_ALERT_WORKER_ENABLED !== "1") return result;
  const scope = orgScope();
  if (!scope.all && !scope.ids.length) return result;
  const deadline = Date.now() + 20_000;
  const [scan] = await db.select().from(receivableAlertScanState).where(eq(receivableAlertScanState.key, "orgs"));
  const fromOrg = scan?.cursor ?? null;
  const organizations = await db.select().from(orgs)
    .where(and(scope.all ? undefined : inArray(orgs.id, scope.ids), fromOrg ? gt(orgs.id, fromOrg) : undefined))
    .orderBy(asc(orgs.id)).limit(50);
  let toOrg = fromOrg;
  let finishedOrganizations = 0;
  for (const org of organizations) {
    if (Date.now() >= deadline) break;
    const preferences = (org.receivableAlertPreferences ?? {}) as Preferences;
    const terminalInvoices = db.select({ id: invoices.id }).from(invoices)
      .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
      .where(and(eq(stripeConnections.orgId, org.id), inArray(invoices.status, closed)));
    await db.update(receivableAlerts).set({ resolvedAt: now }).where(and(eq(receivableAlerts.orgId, org.id),
      isNull(receivableAlerts.resolvedAt), inArray(receivableAlerts.invoiceId, terminalInvoices)));
    const keys = scanGroups.map((group) => scanKey(org.id, group));
    const states = await db.select().from(receivableAlertScanState).where(inArray(receivableAlertScanState.key, keys));
    const cursors = { ...beginning };
    for (const group of scanGroups) cursors[group] = states.find((state) => state.key === scanKey(org.id, group))?.cursor ?? null;
    const { signals, inspectedInvoices, inspectedTasks, inspectedPromises, next } = await collect(org, now, cursors);
    const baseKey = (key: string) => key.split("#")[0];
    const sourceKey = (key: string) => key.split(":")[2];
    const recentAlerts = await db.select().from(receivableAlerts).where(eq(receivableAlerts.orgId, org.id))
      .orderBy(desc(receivableAlerts.createdAt)).limit(1000);
    const recentByKey = new Map<string, typeof receivableAlerts.$inferSelect>();
    for (const previous of recentAlerts) {
      const key = baseKey(previous.key);
      if (!recentByKey.has(key)) recentByKey.set(key, previous);
      const inspected = previous.category === "operations"
        || (previous.category === "task" && inspectedTasks.has(sourceKey(previous.key)))
        || (previous.category === "promise" && inspectedPromises.has(sourceKey(previous.key)))
        || (["payment", "aging"].includes(previous.category) && previous.invoiceId && inspectedInvoices.has(previous.invoiceId));
      if (inspected && !previous.resolvedAt && !signals.has(key)) {
        await db.update(receivableAlerts).set({ resolvedAt: now }).where(and(eq(receivableAlerts.id, previous.id), isNull(receivableAlerts.resolvedAt)));
      }
    }
    const tier = (await getOrgTier(org.id)).tier;
    const channels = tier.features.notifications ? await db.select().from(notificationChannels)
      .where(and(eq(notificationChannels.orgId, org.id), eq(notificationChannels.enabled, true))) : [];
    for (const signal of signals.values()) {
      if (Date.now() >= deadline) break;
      const previous = recentByKey.get(signal.key);
      if (previous && (!previous.resolvedAt || signal.category === "aging")) continue;
      const created = await db.transaction(async (tx) => {
        const key = previous?.resolvedAt && signal.category !== "aging"
          ? `${signal.key}#${previous.id}` : previous?.key ?? signal.key;
        const [alert] = await tx.insert(receivableAlerts).values({ orgId: org.id, ...signal, key })
          .onConflictDoNothing().returning({ id: receivableAlerts.id });
        if (!alert) return false;
        const targets = channels.filter(({ channel }) => targetEnabled(signal.category, channel, preferences)
          && (channel !== "slack" || tier.slackNotifications));
        if (targets.length) await tx.insert(receivableAlertDeliveries).values(targets.map((channel) =>
          ({ alertId: alert.id, channelId: channel.id, nextAttemptAt: now }))).onConflictDoNothing();
        return true;
      });
      if (created) result.created++;
    }
    if (Date.now() < deadline) {
      for (const group of scanGroups) await advanceCursor(scanKey(org.id, group), org.id, cursors[group], next[group]);
      toOrg = org.id;
      finishedOrganizations++;
    }
    if (!businessSendEnabled()) continue;
    const deliveries = await db.select({ delivery: receivableAlertDeliveries, alert: receivableAlerts, channel: notificationChannels })
      .from(receivableAlertDeliveries).innerJoin(receivableAlerts, eq(receivableAlerts.id, receivableAlertDeliveries.alertId))
      .innerJoin(notificationChannels, and(eq(notificationChannels.id, receivableAlertDeliveries.channelId),
        eq(notificationChannels.orgId, receivableAlerts.orgId)))
      .where(and(eq(receivableAlerts.orgId, org.id), sql`(
        (${receivableAlertDeliveries.status} = 'pending' and ${receivableAlertDeliveries.nextAttemptAt} <= ${now.toISOString()}::timestamptz)
        or (${receivableAlertDeliveries.status} = 'sending' and ${receivableAlertDeliveries.leaseUntil} <= ${now.toISOString()}::timestamptz))`))
      .orderBy(asc(receivableAlertDeliveries.nextAttemptAt)).limit(20);
    for (const { delivery, alert, channel } of deliveries) {
      if (Date.now() >= deadline) break;
      const unchanged = and(eq(receivableAlertDeliveries.id, delivery.id), eq(receivableAlertDeliveries.status, delivery.status),
        eq(receivableAlertDeliveries.attempts, delivery.attempts));
      if (delivery.status === "sending") {
        await db.update(receivableAlertDeliveries).set({ status: "unknown", lastError: "lease_expired", leaseUntil: null, token: null }).where(unchanged);
        result.unknown++;
        continue;
      }
      const token = randomUUID();
      const [claimed] = await db.update(receivableAlertDeliveries).set({ status: "sending", token,
        attempts: delivery.attempts + 1, leaseUntil: new Date(Date.now() + 60_000) }).where(unchanged).returning();
      if (!claimed) continue;
      let outcome: Awaited<ReturnType<typeof notifyInternalTarget>> = "cancelled";
      try {
        const taskId = alert.category === "task" ? sourceKey(alert.key) : undefined;
        const [[current], [currentChannel], [invoice], currentTier, [latestAlert], [task]] = await Promise.all([
          db.select().from(orgs).where(eq(orgs.id, org.id)),
          db.select().from(notificationChannels).where(eq(notificationChannels.id, channel.id)),
          alert.invoiceId ? db.select({ status: invoices.status, amount: invoices.amountRemaining }).from(invoices)
            .where(eq(invoices.id, alert.invoiceId)) : Promise.resolve([]),
          getOrgTier(org.id),
          db.select({ resolvedAt: receivableAlerts.resolvedAt }).from(receivableAlerts).where(eq(receivableAlerts.id, alert.id)),
          taskId ? db.select().from(receivableTasks).where(and(eq(receivableTasks.id, taskId),
            eq(receivableTasks.orgId, org.id))) : Promise.resolve([]),
        ]);
        const currentPrefs = (current?.receivableAlertPreferences ?? {}) as Preferences;
        if (current && currentChannel?.enabled && currentChannel.orgId === org.id && currentTier.tier.features.notifications
          && (currentChannel.channel !== "slack" || currentTier.tier.slackNotifications)
          && targetEnabled(alert.category as Category, currentChannel.channel, currentPrefs)
          && (!alert.invoiceId || (invoice && !closed.includes(invoice.status) && invoice.amount > 0))
          && latestAlert && !latestAlert.resolvedAt
          && (!taskId || (task && taskStates.includes(task.status)
            && task.dueAt <= new Date() && (!task.snoozedUntil || task.snoozedUntil <= new Date())))) {
          const key = baseKey(alert.key);
          const focus = {
            invoiceId: alert.invoiceId,
            taskId,
            promiseId: alert.category === "promise" ? sourceKey(key) : undefined,
            customerId: key.startsWith("payment:multiple:") ? sourceKey(key) : undefined,
          };
          const currentSignals = await collect(current, new Date(), beginning, focus);
          if (currentSignals.signals.has(key)) {
            outcome = await notifyInternalTarget({ orgId: org.id, channel: currentChannel.channel, target: currentChannel.target,
              title: alert.title, body: `${alert.body}\n${alert.href}`, idempotencyKey: `receivable-alert:${delivery.id}` });
          }
        }
      } catch { outcome = "unknown"; }
      const retry = outcome === "retry" && claimed.attempts <= 3;
      await db.update(receivableAlertDeliveries).set({
        status: retry ? "pending" : outcome === "retry" ? "failed" : outcome,
        nextAttemptAt: retry ? new Date(Date.now() + 15 * 60_000 * 2 ** (claimed.attempts - 1)) : now,
        sentAt: outcome === "sent" ? new Date() : null, lastError: outcome === "sent" ? null : outcome,
        leaseUntil: null, token: null,
      }).where(and(eq(receivableAlertDeliveries.id, delivery.id), eq(receivableAlertDeliveries.token, token)));
      if (outcome === "sent" || outcome === "unknown" || outcome === "failed") result[outcome]++;
    }
  }
  const wrapped = finishedOrganizations === organizations.length && organizations.length < 50;
  await advanceCursor("orgs", null, fromOrg, wrapped ? null : toOrg);
  return result;
}
