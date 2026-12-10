import { and, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { invoices, orgs, receivableCases, receivableCaseEvents, receivableTasks, receivablesProductEvents, stripeConnections } from "@/db/schema";
import { invalidateCaseReminders } from "@/lib/dunning/case-hold";
import { activeConnectionSnapshot } from "@/lib/stripe/connection-sync";
import { caseWorkerEnabled } from "./case-rollout";

type Case = typeof receivableCases.$inferSelect;
export type CaseChange = {
  type: "create_promise" | "update_promise" | "cancel_promise" | "open_dispute" | "update_dispute" | "resolve_dispute" | "pause_internal";
  caseId?: string; dueDate?: string; amount?: number; source?: string; note?: string; followupDate?: string; reason?: string;
};
type Scope = Pick<Case, "orgId" | "connectionId" | "invoiceId">;

export async function getCaseState(orgId: string, invoiceId: string) {
  const [cases, tasks, events] = await Promise.all([
    db.select().from(receivableCases).where(and(eq(receivableCases.orgId, orgId), eq(receivableCases.invoiceId, invoiceId))).orderBy(desc(receivableCases.createdAt)),
    db.select().from(receivableTasks).where(and(eq(receivableTasks.orgId, orgId), eq(receivableTasks.invoiceId, invoiceId))).orderBy(desc(receivableTasks.createdAt)),
    db.select().from(receivableCaseEvents).where(and(eq(receivableCaseEvents.orgId, orgId), eq(receivableCaseEvents.invoiceId, invoiceId))).orderBy(desc(receivableCaseEvents.occurredAt)),
  ]);
  return { cases, tasks, events };
}

export { caseHoldReasons } from "@/lib/dunning/case-hold";

function validDate(input: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return false;
  const date = new Date(input);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === input;
}

async function dayBoundary(tx: DbExecutor, date: string, zone: string, end: boolean) {
  const result = await tx.execute<{ utc: string }>(sql`select to_char((cast(${date} as date) + cast(${end ? 1 : 0} as integer))::timestamp at time zone cast(${zone} as text) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as utc`);
  return new Date((Array.isArray(result) ? result[0] : result.rows[0]).utc);
}

async function append(tx: DbExecutor, scope: Scope, row: Case, eventType: string, key: string, source: string, actorId?: string) {
  const [entry] = await tx.insert(receivableCaseEvents).values({
    ...scope, caseId: row.id, eventType, source, actorId, idempotencyKey: key,
    payload: { status: row.status, version: row.version, dueDate: row.dueDate, amount: row.amount, currency: row.currency, followupDate: row.followupDate, source: row.source, reason: row.reason, note: row.note },
  }).onConflictDoNothing().returning({ id: receivableCaseEvents.id });
  const productEvent = eventType === "promise_created" ? "promise_recorded" :
    eventType === "customer_dispute_opened" || eventType === "task_created" ? eventType : null;
  if (productEvent) {
    await tx.insert(receivablesProductEvents).values({
      orgId: scope.orgId, event: productEvent, dedupeKey: `${scope.orgId}:${productEvent}:${scope.invoiceId}:${key}`,
    }).onConflictDoNothing();
  }
  return entry?.id;
}

async function task(tx: DbExecutor, scope: Scope, row: Case, taskType: string, dueAt: Date) {
  const [previous] = await tx.select().from(receivableTasks)
    .where(and(eq(receivableTasks.caseId, row.id), eq(receivableTasks.taskType, taskType)));
  if (previous?.dueAt.getTime() === dueAt.getTime()) return;
  const key = `task:${row.id}:${taskType}`;
  const eventId = await append(tx, scope, row, previous ? "task_rescheduled" : "task_created",
    previous ? `${key}:${row.version}` : key, "system");
  await tx.insert(receivableTasks).values({ ...scope, caseId: row.id, taskType, status: "open", dueAt,
    createdFromEventId: eventId, idempotencyKey: key })
    .onConflictDoUpdate({ target: [receivableTasks.caseId, receivableTasks.taskType], set: {
      dueAt, status: "open", completedAt: null, snoozedUntil: null, updatedAt: new Date(),
      version: sql`${receivableTasks.version} + 1`,
    } });
}

async function finishTasks(tx: DbExecutor, invoiceId: string, status: "cancelled" | "completed", at: Date, caseId?: string, reason = "case_closed") {
  const closed = await tx.update(receivableTasks).set({ status, updatedAt: at, snoozedUntil: null,
    completedAt: status === "completed" ? at : null, version: sql`${receivableTasks.version} + 1` })
    .where(and(eq(receivableTasks.invoiceId, invoiceId), inArray(receivableTasks.status, ["open", "in_progress", "snoozed"]),
      caseId ? eq(receivableTasks.caseId, caseId) : undefined)).returning();
  for (const item of closed) {
    await tx.insert(receivableCaseEvents).values({
      invoiceId, orgId: item.orgId, connectionId: item.connectionId, caseId: item.caseId,
      eventType: `task_${status}`, idempotencyKey: `task:${item.id}:${status}:${item.version}`, source: "system",
      payload: { taskId: item.id, status, reason },
    }).onConflictDoNothing();
  }
}

export async function mutateCase(input: ScopeInput) {
  const { orgId, invoiceId, actorId, change, version, requestKey } = input;
  if (!/^[a-z0-9_-]{8,100}$/i.test(requestKey)) return "invalid";
  if (![orgId, invoiceId, actorId].every((id) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))) return "not_found";
  return db.transaction(async (tx) => {
    const [owner] = await tx.select({ connection: stripeConnections, timezone: orgs.timezone }).from(invoices)
      .innerJoin(stripeConnections, eq(invoices.connectionId, stripeConnections.id)).innerJoin(orgs, eq(stripeConnections.orgId, orgs.id))
      .where(and(eq(invoices.id, invoiceId), eq(orgs.id, orgId))).for("update", { of: stripeConnections });
    if (!owner) return "not_found";
    const [invoice] = await tx.select().from(invoices).where(and(eq(invoices.id, invoiceId), eq(invoices.connectionId, owner.connection.id))).for("update");
    if (!invoice) return "not_found";
    const scope = { orgId, invoiceId, connectionId: owner.connection.id };
    const key = `user:${actorId}:${requestKey}`;
    if ((await tx.select({ id: receivableCaseEvents.id }).from(receivableCaseEvents).where(and(eq(receivableCaseEvents.invoiceId, invoiceId), eq(receivableCaseEvents.idempotencyKey, key))).limit(1)).length) return "duplicate";
    if (owner.connection.status !== "active" || invoice.status !== "open" || invoice.amountRemaining <= 0) return "invalid";
    const kind = change.type.endsWith("promise") ? "promise" : change.type.endsWith("dispute") ? "dispute" : "internal_hold";
    const active = kind === "dispute" ? "open" : "active";
    const existing = (await tx.select().from(receivableCases).where(and(eq(receivableCases.invoiceId, invoiceId), eq(receivableCases.kind, kind), eq(receivableCases.status, active))).limit(1))[0];
    const close = change.type === "cancel_promise" || change.type === "resolve_dispute";
    const isNew = change.type === "create_promise" || change.type === "open_dispute";
    if ((isNew && existing) || (kind !== "internal_hold" && !isNew && (!existing || existing.id !== change.caseId || existing.version !== version))) return "conflict";
    const note = change.note?.trim() || null;
    const reason = change.reason?.trim() || null;
    if ((note?.length ?? 0) > 2000 || (reason?.length ?? 0) > 300 || (close && !reason)) return "invalid";
    const now = new Date();
    let dueDate: string | null = null;
    let dueAt: Date | null = null;
    let followupDate: string | null = null;
    let followupAt: Date | null = null;
    if (!close && kind !== "dispute") {
      if (!change.dueDate || !validDate(change.dueDate)) return "invalid";
      dueDate = change.dueDate;
      dueAt = await dayBoundary(tx, dueDate, owner.timezone, true);
      if (dueAt <= now && kind === "internal_hold") return "invalid";
      if (kind === "promise") {
        if (!Number.isSafeInteger(change.amount) || change.amount! <= 0 || change.amount! > invoice.amountRemaining + Math.max(0, invoice.amountPaid - (existing?.baselinePaid ?? invoice.amountPaid))
          || !["email", "phone", "meeting", "manual"].includes(change.source ?? "")) return "invalid";
        followupDate = change.followupDate || dueDate;
        if (!validDate(followupDate)) return "invalid";
        followupAt = await dayBoundary(tx, followupDate, owner.timezone, false);
      }
    }
    const values = close ? { status: kind === "promise" ? "cancelled" : "resolved", reason, updatedAt: now } : {
      status: active, dueAt, dueDate, followupDate, source: change.source || null, note, reason,
      amount: kind === "promise" ? change.amount : null,
      baselinePaid: kind === "promise" ? existing?.baselinePaid ?? invoice.amountPaid : null,
      currency: kind === "promise" ? invoice.currency : null,
      retryAt: null, checkedAt: null, updatedAt: now,
    };
    const [row] = existing
      ? await tx.update(receivableCases).set({ ...values, version: existing.version + 1 }).where(eq(receivableCases.id, existing.id)).returning()
      : await tx.insert(receivableCases).values({ ...scope, kind, ...values }).returning();
    const eventTypes = { create_promise: "promise_created", update_promise: "promise_updated", cancel_promise: "promise_cancelled",
      open_dispute: "customer_dispute_opened", update_dispute: "customer_dispute_updated", resolve_dispute: "customer_dispute_resolved", pause_internal: "case_paused" };
    await append(tx, scope, row, eventTypes[change.type], key, "user", actorId);
    if (followupAt) {
      await task(tx, scope, row, "promise_followup", followupAt);
    }
    if (close) await finishTasks(tx, invoiceId, "cancelled", now, row.id);
    if (kind === "promise") await tx.update(invoices).set({ promisedPaymentDate: close ? null : dueAt }).where(eq(invoices.id, invoiceId));
    await invalidateCaseReminders(tx, invoiceId);
    await input.onApplied?.(tx);
    return "applied";
  });
}

type ScopeInput = { orgId: string; invoiceId: string; actorId: string; version?: number; requestKey: string; change: CaseChange; onApplied?: (tx: DbExecutor) => Promise<void> };

type Check = { invoiceId: string; amountPaid: number; status: string; checkedAt: Date; observedAt?: Date; currency?: string; allowBroken?: boolean };

export async function reconcileCaseFromProjection(tx: DbExecutor, input: Check) {
  const { invoiceId, amountPaid, status, checkedAt } = input;
  const [row] = await tx.select().from(receivableCases).where(and(eq(receivableCases.invoiceId, invoiceId), eq(receivableCases.kind, "promise"), eq(receivableCases.status, "active"))).for("update");
  const terminal = ["paid", "void", "uncollectible"].includes(status);
  if (terminal) await finishTasks(tx, invoiceId, "completed", checkedAt, undefined, `invoice_${status}`);
  if (!row) return;
  if ((input.observedAt ?? checkedAt) < row.updatedAt) return;
  const comparable = row.currency === input.currency && row.amount != null && row.baselinePaid != null;
  const kept = comparable && status !== "void" && status !== "uncollectible" && amountPaid - row.baselinePaid! >= row.amount!;
  const broken = comparable && input.allowBroken && row.dueAt && row.dueAt <= checkedAt && status === "open";
  const next = kept ? "kept" : terminal ? "cancelled" : broken ? "broken" : null;
  if (!next) return;
  const [updated] = await tx.update(receivableCases).set({
    status: next, checkedAt, updatedAt: checkedAt, retryAt: null, version: row.version + 1,
    reason: next === "cancelled" ? `stripe_${status}` : null,
  }).where(eq(receivableCases.id, row.id)).returning();
  const scope = { orgId: row.orgId, connectionId: row.connectionId, invoiceId };
  await append(tx, scope, updated, `promise_${next}`, `stripe:${row.id}:${row.version}:${next}`, "stripe");
  await finishTasks(tx, invoiceId, "completed", checkedAt, row.id);
  if (next === "broken") {
    await task(tx, scope, updated, "broken_promise_followup", checkedAt);
  }
  await tx.update(invoices).set({ promisedPaymentDate: null }).where(eq(invoices.id, invoiceId));
  await invalidateCaseReminders(tx, invoiceId);
}

export async function runDuePromiseChecks(now = new Date()) {
  if (!caseWorkerEnabled()) return { checked: 0, deferred: 0 };
  const enabled = process.env.RECEIVABLES_CASE_WORKFLOW_ORGS?.split(",").map((id) => id.trim()) ?? [];
  const orgIds = enabled.filter((id) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id));
  if (!enabled.includes("*") && !orgIds.length) return { checked: 0, deferred: 0 };
  const { getProviderForConnection } = await import("@/lib/stripe/provider");
  const due = and(eq(receivableCases.kind, "promise"), eq(receivableCases.status, "active"), lte(receivableCases.dueAt, now),
    or(isNull(receivableCases.retryAt), lte(receivableCases.retryAt, now)));
  const rows = await db.select({ row: receivableCases, connection: stripeConnections, invoice: invoices }).from(receivableCases)
    .innerJoin(stripeConnections, eq(stripeConnections.id, receivableCases.connectionId))
    .innerJoin(invoices, eq(invoices.id, receivableCases.invoiceId))
    .where(and(due, enabled.includes("*") ? undefined : inArray(receivableCases.orgId, orgIds)))
    .orderBy(receivableCases.dueAt).limit(10);
  let checked = 0;
  let deferred = 0;
  const deadline = Date.now() + 20_000;
  for (const { row, connection, invoice } of rows) {
    if (Date.now() >= deadline) break;
    const [lease] = await db.update(receivableCases).set({ retryAt: new Date(now.getTime() + 10 * 60_000) })
      .where(and(eq(receivableCases.id, row.id), eq(receivableCases.version, row.version), due)).returning();
    if (!lease) continue;
    try {
      if (connection.status !== "active") throw new Error("inactive");
      const provider = await getProviderForConnection(connection);
      const observedAt = new Date();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const remote = await Promise.race([
        provider.getInvoiceStatus(connection.id, invoice.stripeInvoiceId),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("stripe_timeout")), 4_000); }),
      ]).finally(() => clearTimeout(timeout));
      if (!remote?.current || typeof remote.current.amountPaid !== "number" || remote.current.currency !== invoice.currency
        || remote.status !== "open" || remote.current.stripePaymentContext.paymentContextStatus === "permission_limited"
        || remote.current.stripePaymentContext.disputeState === "unknown") throw new Error("unconfirmed");
      const amountPaid = remote.current.amountPaid;
      const applied = await db.transaction(async (tx) => {
        const [active] = await tx.select({ id: stripeConnections.id }).from(stripeConnections).where(activeConnectionSnapshot(connection)).for("update");
        if (!active) return false;
        const [current] = await tx.select({ version: invoices.stripeProjectionVersion }).from(invoices).where(eq(invoices.id, invoice.id)).for("update");
        if (current?.version !== invoice.stripeProjectionVersion) return false;
        const [caseRow] = await tx.select().from(receivableCases).where(eq(receivableCases.id, row.id)).for("update");
        if (caseRow?.version !== row.version || caseRow.status !== "active" || caseRow.retryAt?.getTime() !== lease.retryAt?.getTime()) return false;
        await reconcileCaseFromProjection(tx, {
          invoiceId: row.invoiceId, amountPaid, currency: invoice.currency, status: remote.status, checkedAt: new Date(), observedAt, allowBroken: true,
        });
        await tx.update(receivableCases).set({ checkedAt: new Date() }).where(eq(receivableCases.id, row.id));
        return true;
      });
      if (applied) checked++; else deferred++;
    } catch {
      await db.update(receivableCases).set({ reason: "stripe_recheck_pending" }).where(and(
        eq(receivableCases.id, row.id), eq(receivableCases.status, "active"), eq(receivableCases.version, row.version),
        lease.retryAt ? eq(receivableCases.retryAt, lease.retryAt) : undefined,
      ));
      deferred++;
    }
  }
  return { checked, deferred };
}
