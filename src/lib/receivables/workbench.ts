import { sql } from "drizzle-orm";
import { db } from "@/db";
import { stripeDeclineCodes } from "@/lib/stripe/classify";

export const groups = ["needs_attention", "reconciliation_needed", "waiting_stripe", "waiting_customer", "promise_due", "disputed_hold", "resolved", "upcoming", "historical"] as const;
export type Group = typeof groups[number];
export const pageSize = 30;

export const validId = (id: string | undefined): id is string =>
  !!id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

export interface CaseRow extends Record<string, unknown> {
  id: string;
  connection_id: string;
  connection_label: string | null;
  customer_name: string | null;
  email: string;
  stripe_invoice_id: string;
  status: string;
  state: Group;
  currency: string;
  amount_remaining: number;
  amount_paid: number;
  due_date: Date | string;
  age: number;
  action: string;
  decline_code: string | null;
  failure_category: string | null;
  last_activity: Date | string;
  sync_status: string | null;
  last_sync_at: Date | string | null;
  projection_version: number;
  reviewed_at: Date | string | null;
  promised_date: Date | string | null;
  dispute_open: boolean;
  external_payment_pending: boolean;
  attempts: number | null;
  next_attempt: number | null;
}

function cases(orgId: string, now: Date, zone: string, invoiceId?: string) {
  const instant = sql`cast(${now.toISOString()} as timestamptz)`;
  const day = (value: ReturnType<typeof sql>) => sql`(${value} at time zone ${zone})::date`;
  return sql`
    with facts as (
      select i.id, i.connection_id, c.label as connection_label, c.status as connection_status,
        c.sync_status, c.last_sync_at, c.send_locked_reason, i.dunning_held_at, u.name as customer_name, u.email, i.stripe_invoice_id,
        i.status, i.currency, i.amount_remaining, i.amount_paid, i.due_date, i.paid_at,
        i.stripe_projection_version as projection_version, i.promised_payment_date as promised_date,
        i.dispute_open or coalesce(i.stripe_payment_context->>'disputeState' = 'open', false) as dispute_open,
        customer_dispute.id is not null as customer_dispute_open,
        exists (select 1 from external_payments evidence where evidence.org_id = c.org_id
          and evidence.invoice_id = i.id and evidence.connection_id = c.id
          and evidence.status in ('reported', 'pending_reconciliation', 'verified')
          and evidence.stripe_invoice_payment_id is null) as external_payment_pending,
        active_promise.due_at as promise_cutoff,
        internal_hold.id is not null as internal_hold,
        exists (select 1 from receivable_tasks task where task.org_id = c.org_id
          and task.invoice_id = i.id and task.connection_id = c.id
          and task.task_type = 'broken_promise_followup' and task.status = 'open') as followup_broken_promise,
        i.stripe_payment_context as context, f.decline_code, f.failure_category,
        greatest(i.created_at_stripe, i.paid_at, f.occurred_at, r.reviewed_at, a.activity_at) as last_activity,
        r.reviewed_at, ${day(instant)} - ${day(sql`i.due_date`)} as age,
        ${day(instant)} - ${day(sql`i.promised_payment_date`)} as promise_age
      from stripe_connections c
      join invoices i on i.connection_id = c.id
      join customers u on u.id = i.customer_id and u.connection_id = c.id
      left join receivable_cases customer_dispute on customer_dispute.invoice_id = i.id
        and customer_dispute.org_id = c.org_id and customer_dispute.connection_id = c.id
        and customer_dispute.kind = 'dispute' and customer_dispute.status = 'open'
      left join receivable_cases active_promise on active_promise.invoice_id = i.id
        and active_promise.org_id = c.org_id and active_promise.connection_id = c.id
        and active_promise.kind = 'promise' and active_promise.status = 'active'
      left join receivable_cases internal_hold on internal_hold.invoice_id = i.id
        and internal_hold.org_id = c.org_id and internal_hold.connection_id = c.id
        and internal_hold.kind = 'internal_hold' and internal_hold.status = 'active' and internal_hold.due_at > ${instant}
      left join lateral (
        select p.decline_code, p.failure_category, p.occurred_at from payment_failures p
        where p.invoice_id = i.id and p.connection_id = c.id and (i.status <> 'open' or p.resolved_at is null)
        order by p.occurred_at desc, p.id limit 1
      ) f on true
      left join receivable_reviews r on r.invoice_id = i.id and r.org_id = c.org_id
        and r.projection_version = i.stripe_projection_version
      left join lateral (
        select greatest(
          (select max(created_at) from call_outcomes where invoice_id = i.id),
          (select max(occurred_at) from receivable_case_events ce
           where ce.invoice_id = i.id and ce.org_id = c.org_id and ce.connection_id = c.id),
          (select max(greatest(d.created_at, d.approved_at, d.sent_at, m.updated_at))
           from dunning_events d join dunning_rules rule on rule.id = d.rule_id and rule.org_id = c.org_id
           left join email_deliveries m on m.event_id = d.id and m.org_id = c.org_id
           where d.invoice_id = i.id)
        ) as activity_at
      ) a on true
      where c.org_id = ${orgId} ${invoiceId ? sql`and i.id = ${invoiceId}` : sql``}
    ), signals as (
      select *, nullif(lower(trim(case when context is null then decline_code else context->>'declineCode' end)), '') as code,
        nullif(lower(trim(context->>'failureCode')), '') as error_code,
        nullif(lower(trim(context->>'adviceCode')), '') as advice,
        lower(trim(context->>'paymentIntentStatus')) as intent,
        case when jsonb_typeof(context->'attemptCount') = 'number' then (context->>'attemptCount')::numeric end as attempts,
        case when jsonb_typeof(context->'nextPaymentAttempt') = 'number' then (context->>'nextPaymentAttempt')::numeric end as next_attempt
      from facts
    ), recommendations as (
      select *, case
        when external_payment_pending then 'reconcile_external_payment'
        when status = 'paid' then 'resolve_paid'
        when status in ('void', 'uncollectible') then 'close_case'
        when connection_status <> 'active' then 'historical'
        when dispute_open then 'hold_dispute'
        when customer_dispute_open then 'hold_customer_dispute'
        when send_locked_reason is not null or dunning_held_at is not null or internal_hold then 'hold_sending'
        when promise_cutoff <= ${instant} then 'verify_promise'
        when promise_cutoff > ${instant} then 'wait_promise'
        when followup_broken_promise then 'broken_promise'
        when promise_age >= 0 then 'review_promise'
        when promise_age < 0 then 'wait_promise'
        when status <> 'open' or amount_remaining <= 0 then 'manual_review'
        when context->>'paymentContextStatus' = 'permission_limited' or context->>'disputeState' = 'unknown' then 'manual_review'
        when nullif(trim(context->>'networkAdviceCode'), '') is not null or advice not in ('try_again_later', 'do_not_try_again', 'confirm_card_data') then 'manual_review'
        when intent in ('processing', 'requires_capture') or (intent = 'succeeded' and context->>'collectionMethod' is distinct from 'send_invoice') then 'manual_review'
        when advice is distinct from 'do_not_try_again' and (intent = 'requires_action' or context->'paymentActionRequired' = 'true'::jsonb
          or code = any(${sql.param(["authentication_required", "invoice_payment_intent_requires_action", "payment_intent_action_required"])}::text[])
          or error_code = any(${sql.param(["authentication_required", "invoice_payment_intent_requires_action", "payment_intent_action_required"])}::text[])) then 'authenticate'
        when code = any(${sql.param(actionCodes)}::text[]) or advice in ('do_not_try_again', 'confirm_card_data') then 'update_payment_method'
        when intent = 'requires_payment_method' and context->'hasPaymentMethod' = 'false'::jsonb and context->>'paymentContextStatus' = 'complete' then 'request_payment_method'
        when code = any(${sql.param(retryCodes)}::text[]) and next_attempt > extract(epoch from ${instant}) and attempts > 0
          and context->>'collectionMethod' = 'charge_automatically' and intent = 'requires_payment_method'
          and context->'hasPaymentMethod' = 'true'::jsonb and context->>'paymentMethodType' = 'card'
          and jsonb_typeof(context->'paymentMethodCountry') = 'string' and upper(context->>'paymentMethodCountry') <> 'IN' then 'wait_retry'
        when code is null and error_code is null and context->'failureWithoutDetails' is distinct from 'true'::jsonb
          and failure_category is distinct from 'unknown' and (context->>'collectionMethod' = 'send_invoice' or failure_category = 'invoice_unpaid')
          and age < 0 then 'wait_due'
        when code is null and error_code is null and context->'failureWithoutDetails' is distinct from 'true'::jsonb
          and failure_category is distinct from 'unknown' and (context->>'collectionMethod' = 'send_invoice' or failure_category = 'invoice_unpaid')
          and age >= 0 and trim(email) <> '' then 'review_reminder'
        else 'manual_review' end as action
      from signals
    ), cases as (
      select *, case
        when action in ('resolve_paid', 'close_case') then 'resolved'
        when action = 'historical' then 'historical'
        when action = 'reconcile_external_payment' then 'reconciliation_needed'
        when action in ('hold_dispute', 'hold_sending', 'hold_customer_dispute') then 'disputed_hold'
        when action in ('review_promise', 'wait_promise', 'verify_promise', 'broken_promise') then 'promise_due'
        when action = 'wait_retry' then 'waiting_stripe'
        when action in ('authenticate', 'update_payment_method', 'request_payment_method') then 'waiting_customer'
        when action = 'wait_due' then 'upcoming'
        else 'needs_attention' end as state
      from recommendations
    )
  `;
}

const { soft: retryCodes, expired, hard } = stripeDeclineCodes;
const actionCodes = [...expired, ...hard];

export async function listCases(orgId: string, now: Date, zone: string, filters: { state: Group; q?: string; currency?: string; connection?: string; page: number }) {
  const query = filters.q?.slice(0, 100);
  const where = sql`where state = ${filters.state}
    ${query ? sql`and (position(lower(${query}) in lower(stripe_invoice_id)) > 0
      or position(lower(${query}) in lower(coalesce(customer_name, ''))) > 0
      or position(lower(${query}) in lower(email)) > 0)` : sql``}
    ${filters.currency ? sql`and currency = ${filters.currency}` : sql``}
    ${validId(filters.connection) ? sql`and connection_id = ${filters.connection}` : sql``}`;
  const result = await db.execute<CaseRow>(sql`${cases(orgId, now, zone)}
    select * from cases ${where}
    order by (dispute_open or customer_dispute_open) desc, (action in ('review_promise', 'verify_promise', 'broken_promise')) desc,
      (action in ('authenticate', 'update_payment_method', 'request_payment_method')) desc,
      age desc, currency, amount_remaining desc, last_activity asc, id
    limit ${pageSize + 1} offset ${(filters.page - 1) * pageSize}`);
  return Array.isArray(result) ? result as CaseRow[] : result.rows;
}

export interface SummaryRow extends Record<string, unknown> {
  currency: string;
  connection_id: string;
  state: string;
  count: number;
  open: number;
  balance: string;
  overdue_balance: string;
  overdue: number;
  overdue30: number;
  failed: number;
  paid: number;
  voided: number;
  uncollectible: number;
  disputes: number;
  actionable: number;
}

export async function summarizeCases(orgId: string, now: Date, zone: string) {
  const result = await db.execute<SummaryRow>(sql`${cases(orgId, now, zone)}
    select currency, connection_id, state, count(*)::int as count,
      count(*) filter (where status = 'open')::int as open,
      coalesce(sum(amount_remaining) filter (where status = 'open'), 0)::text as balance,
      coalesce(sum(amount_remaining) filter (where status = 'open' and age > 0), 0)::text as overdue_balance,
      count(*) filter (where status = 'void')::int as voided,
      count(*) filter (where status = 'uncollectible')::int as uncollectible,
      count(*) filter (where status = 'open' and (dispute_open or customer_dispute_open))::int as disputes,
      count(*) filter (where state in ('needs_attention', 'waiting_customer', 'disputed_hold', 'reconciliation_needed') or action in ('review_promise', 'verify_promise', 'broken_promise'))::int as actionable,
      count(*) filter (where status = 'open' and age >= 30 and amount_remaining > 0)::int as overdue30,
      count(*) filter (where status = 'open' and age > 0 and amount_remaining > 0)::int as overdue,
      count(*) filter (where status = 'open' and failure_category is not null and failure_category <> 'invoice_unpaid')::int as failed,
      count(*) filter (where status = 'paid' and paid_at >= cast(${new Date(now.getTime() - 30 * 86400000).toISOString()} as timestamptz))::int as paid
    from cases group by currency, connection_id, state`);
  return Array.isArray(result) ? result as SummaryRow[] : result.rows;
}

export async function findCase(orgId: string, invoiceId: string, now: Date, zone: string) {
  if (!validId(invoiceId)) return null;
  const result = await db.execute<CaseRow>(sql`${cases(orgId, now, zone, invoiceId)} select * from cases`);
  return (Array.isArray(result) ? result as CaseRow[] : result.rows)[0] ?? null;
}
