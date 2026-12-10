import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { invoices, orgs, receivableCaseEvents, receivableTasks, receivablesProductEvents, stripeConnections } from "@/db/schema";

export const taskStates = ["open", "in_progress", "snoozed", "completed", "cancelled"] as const;
export type TaskState = typeof taskStates[number];
export const taskOperations = ["create", "claim", "unassign", "start", "complete", "cancel", "snooze", "resume"] as const;
export type TaskOperation = typeof taskOperations[number];
const activeStates = ["open", "in_progress", "snoozed"];

export function taskWorkflowEnabled(orgId: string) {
  const list = process.env.RECEIVABLES_TASK_ORGS?.split(",").map((item) => item.trim());
  return list?.includes("*") === true || list?.includes(orgId) === true;
}

export function listReceivableTasks(orgId: string, state?: TaskState) {
  return db.select({ task: receivableTasks, reference: invoices.stripeInvoiceId }).from(receivableTasks)
    .innerJoin(invoices, and(eq(invoices.id, receivableTasks.invoiceId), eq(invoices.connectionId, receivableTasks.connectionId)))
    .innerJoin(stripeConnections, and(eq(stripeConnections.id, invoices.connectionId), eq(stripeConnections.orgId, orgId)))
    .where(and(eq(receivableTasks.orgId, orgId), state ? eq(receivableTasks.status, state) : inArray(receivableTasks.status, activeStates)))
    .orderBy(sql`case when coalesce(${receivableTasks.snoozedUntil}, ${receivableTasks.dueAt}) < now() then 0 else 1 end`,
      sql`${receivableTasks.priority} desc`, receivableTasks.dueAt, receivableTasks.id).limit(100);
}

type Input = {
  orgId: string; actorId: string; invoiceId: string; key: string; operation: TaskOperation;
  id?: string; version?: number; title?: string; description?: string; priority?: number; date?: Date;
};

export function mutateReceivableTask(input: Input) {
  return db.transaction(async (tx) => {
    if (!/^[a-z0-9_-]{8,100}$/i.test(input.key)) return "invalid";
    const [connection] = await tx.select({ id: stripeConnections.id, status: stripeConnections.status }).from(invoices)
      .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
      .innerJoin(orgs, eq(orgs.id, stripeConnections.orgId))
      .where(and(eq(invoices.id, input.invoiceId), eq(orgs.id, input.orgId), eq(orgs.ownerUserId, input.actorId)))
      .for("update", { of: stripeConnections });
    if (!connection) return "not_found";
    const [invoice] = await tx.select().from(invoices)
      .where(and(eq(invoices.id, input.invoiceId), eq(invoices.connectionId, connection.id))).for("update");
    if (!invoice) return "not_found";
    const key = `task:${input.actorId}:${input.key}`;
    const [previous] = await tx.select({ id: receivableCaseEvents.id }).from(receivableCaseEvents)
      .where(and(eq(receivableCaseEvents.invoiceId, invoice.id), eq(receivableCaseEvents.idempotencyKey, key)));
    if (previous) return "duplicate";
    const scope = { orgId: input.orgId, connectionId: connection.id, invoiceId: invoice.id };
    if (connection.status !== "active" || invoice.status !== "open" || invoice.amountRemaining <= 0) return "invalid";
    const now = new Date();
    let task;
    let event: string;
    if (input.operation === "create") {
      const title = input.title?.trim();
      const description = input.description?.trim() || null;
      if (!title || title.length > 150 || (description?.length ?? 0) > 1000 || !input.date
        || !Number.isFinite(input.date.getTime()) || ![0, 1, 2].includes(input.priority ?? 0)) return "invalid";
      [task] = await tx.insert(receivableTasks).values({
        ...scope, taskType: "manual", status: "open", title, description, priority: input.priority ?? 0,
        dueAt: input.date, idempotencyKey: key,
      }).returning();
      event = "task_created";
    } else {
      if (!input.id || input.version === undefined) return "invalid";
      const [current] = await tx.select().from(receivableTasks).where(and(eq(receivableTasks.id, input.id),
        eq(receivableTasks.invoiceId, invoice.id), eq(receivableTasks.orgId, input.orgId),
        eq(receivableTasks.connectionId, connection.id)));
      if (!current) return "not_found";
      if (current.version !== input.version) return "conflict";
      if (!activeStates.includes(current.status)) return "invalid";
      const fields: Partial<typeof receivableTasks.$inferInsert> = { updatedAt: now, version: current.version + 1 };
      switch (input.operation) {
        case "claim":
          if (current.assignedTo === input.actorId) return "duplicate";
          fields.assignedTo = input.actorId;
          break;
        case "unassign":
          if (!current.assignedTo) return "duplicate";
          fields.assignedTo = null;
          break;
        case "start":
          if (current.status !== "open") return "invalid";
          fields.status = "in_progress";
          break;
        case "complete": fields.status = "completed"; fields.completedAt = now; fields.snoozedUntil = null; break;
        case "cancel": fields.status = "cancelled"; fields.snoozedUntil = null; break;
        case "snooze":
          if (!input.date || !Number.isFinite(input.date.getTime()) || input.date <= now) return "invalid";
          fields.status = "snoozed"; fields.snoozedUntil = input.date; break;
        case "resume":
          if (current.status !== "snoozed") return "invalid";
          fields.status = "open"; fields.snoozedUntil = null; break;
      }
      [task] = await tx.update(receivableTasks).set(fields).where(eq(receivableTasks.id, current.id)).returning();
      event = input.operation === "claim" || input.operation === "unassign" ? "task_assigned"
        : ({ start: "task_started", complete: "task_completed", cancel: "task_cancelled", snooze: "task_snoozed",
          resume: "task_resumed" } as const)[input.operation];
    }
    const [entry] = await tx.insert(receivableCaseEvents).values({
      ...scope, caseId: task.caseId, actorId: input.actorId, source: "user", idempotencyKey: key, eventType: event,
      payload: { taskId: task.id, status: task.status, assignedTo: task.assignedTo, snoozedUntil: task.snoozedUntil, version: task.version },
    }).returning({ id: receivableCaseEvents.id });
    if (input.operation === "create") {
      await tx.update(receivableTasks).set({ createdFromEventId: entry.id }).where(eq(receivableTasks.id, task.id));
      await tx.insert(receivablesProductEvents).values({ orgId: scope.orgId, event,
        dedupeKey: `${scope.orgId}:task_created:${task.id}` }).onConflictDoNothing();
    }
    return "applied";
  });
}
