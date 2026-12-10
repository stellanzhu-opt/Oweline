import { sql } from "drizzle-orm";
import { db } from "@/db";

export async function caseActivity(orgId: string, id: string) {
  const result = await db.execute<{ kind: string; label: string; at: string | Date }>(sql`
    with owned as (
      select i.id, i.connection_id from invoices i
      join stripe_connections c on c.id = i.connection_id
      where c.org_id = ${orgId} and i.id = ${id}
    ), events as (
      select d.* from dunning_events d join owned i on i.id = d.invoice_id
      join dunning_rules r on r.id = d.rule_id and r.org_id = ${orgId}
    ), delivery as (
      select m.* from email_deliveries m join events e on e.id = m.event_id where m.org_id = ${orgId}
    ), history as (
      select 'failure' as kind, p.failure_category::text as label, p.occurred_at as at
        from payment_failures p join owned i on i.id = p.invoice_id and i.connection_id = p.connection_id
      union all select 'call', c.outcome, c.created_at from call_outcomes c join owned i on i.id = c.invoice_id
      union all select 'reminder', 'created', created_at from events
      union all select 'reminder', 'approved', approved_at from events where approved_at is not null
      union all select 'delivery', 'accepted', accepted_at from delivery where accepted_at is not null
      union all select 'delivery', 'delivered', delivered_at from delivery where delivered_at is not null
      union all select 'delivery', 'manual_sent', coalesce(sent_at, updated_at) from delivery where status = 'manual_sent'
      union all select 'delivery', status, updated_at from delivery where status in ('bounced', 'complained', 'failed', 'unknown', 'suppressed')
      union all select 'review', 'reviewed', r.reviewed_at from receivable_reviews r join owned i on i.id = r.invoice_id where r.org_id = ${orgId}
      union all select 'case', ce.event_type, ce.occurred_at
        from receivable_case_events ce join owned i on i.id = ce.invoice_id and i.connection_id = ce.connection_id
        where ce.org_id = ${orgId}
    )
    select * from history order by at desc, kind, label limit 101
  `);
  return Array.isArray(result) ? result as Array<{ kind: string; label: string; at: string | Date }> : result.rows;
}
