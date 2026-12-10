import { and, eq, sql, count, sum } from "drizzle-orm";
import { db } from "@/db";
import { invoices, stripeConnections } from "@/db/schema";

export function copilotEnabled(orgId: string) {
  const enabled = process.env.RECEIVABLES_COPILOT_ORGS?.split(",").map((value) => value.trim());
  return enabled?.includes("*") || enabled?.includes(orgId) || false;
}

export function getCopilotCustomerSummary(orgId: string, invoiceId: string, now: Date) {
  return db.select({
    currency: invoices.currency, open: count(), outstanding: sum(invoices.amountRemaining),
    overdue: sql<number>`count(*) filter (where ${invoices.dueDate} < ${now.toISOString()}::timestamptz)::int`,
  }).from(invoices)
    .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
    .where(and(eq(stripeConnections.orgId, orgId), eq(invoices.status, "open"),
      sql`exists (select 1 from invoices selected where selected.id = ${invoiceId}
        and selected.connection_id = ${invoices.connectionId} and selected.customer_id = ${invoices.customerId})`))
    .groupBy(invoices.currency);
}

export async function getCopilotCustomerActivity(orgId: string, invoiceId: string) {
  const result = await db.execute<{ label: string; at: Date | string }>(sql`
    with scoped as (
      select i.id, i.connection_id from invoices i
      join invoices selected on selected.connection_id = i.connection_id and selected.customer_id = i.customer_id
      join stripe_connections c on c.id = i.connection_id
      where selected.id = ${invoiceId} and c.org_id = ${orgId}
    ), delivery as (
      select m.status, m.sent_at, m.accepted_at, m.delivered_at, m.updated_at
      from email_deliveries m join dunning_events d on d.id = m.event_id
      join scoped i on i.id = d.invoice_id
      join dunning_rules r on r.id = d.rule_id and r.org_id = ${orgId} where m.org_id = ${orgId}
    )
    select * from (
      select case when status = 'manual_sent' then 'manual_sent'
        when status in ('bounced', 'complained', 'failed', 'unknown', 'suppressed') then status
        when delivered_at is not null then 'delivered' else 'accepted' end as label,
        greatest(sent_at, accepted_at, delivered_at, updated_at) as at
        from delivery where status in ('manual_sent', 'bounced', 'complained', 'failed', 'unknown', 'suppressed')
          or delivered_at is not null or accepted_at is not null
      union all
      select 'call_' || c.outcome, c.created_at from call_outcomes c join scoped i on i.id = c.invoice_id
      union all
      select ce.event_type, ce.occurred_at from receivable_case_events ce
        join scoped i on i.id = ce.invoice_id and i.connection_id = ce.connection_id
        where ce.org_id = ${orgId}
    ) recent order by at desc, label limit 5
  `);
  return Array.isArray(result) ? result as { label: string; at: Date | string }[] : result.rows;
}
