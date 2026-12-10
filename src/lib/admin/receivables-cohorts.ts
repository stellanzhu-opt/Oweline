import { sql } from "drizzle-orm";
import { db } from "@/db";
import { rowsOf } from "@/lib/db-result";
import { DEMO_ORG_ID } from "@/db/seed";

export interface ReceivablesCohort extends Record<string, unknown> {
  month: string;
  signups: number;
  firstActions: number;
  trials: number;
  trialsConverted: number;
  paidStarts: number;
  d30Eligible: number;
  d30Active: number;
  resolvedCases: number;
}

/** UTC calendar cohorts. A D30 observation is counted only after that day closes. */
export async function loadReceivablesCohorts(now = new Date()): Promise<ReceivablesCohort[]> {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const result = await db.execute<ReceivablesCohort>(sql`
    with activity as (
      select org_id, event, created_at
      from receivables_product_events
      where org_id is not null and org_id <> ${DEMO_ORG_ID}
        and created_at <= ${now.toISOString()}::timestamptz
    ), milestones as (
      select org_id,
        min(created_at) filter (where event = 'signup_completed') as signup,
        min(created_at) filter (where event = 'trial_started') as trial,
        min(created_at) filter (where event = 'subscription_started') as paid
      from activity
      where event in ('signup_completed', 'trial_started', 'subscription_started')
      group by org_id
    ), observations as (
      select date_trunc('month', signup at time zone 'UTC') as month,
        1 as signups,
        exists (select 1 from activity a where a.org_id = m.org_id and a.created_at >= m.signup
          and a.event in ('followup_approved', 'promise_recorded', 'customer_dispute_opened', 'external_payment_reported'))::int as first_actions,
        0 as trials, 0 as trials_converted, 0 as paid_starts, 0 as d30_eligible, 0 as d30_active, 0 as resolved_cases
      from milestones m where signup >= ${from.toISOString()}::timestamptz
      union all
      select date_trunc('month', trial at time zone 'UTC'), 0, 0, 1, (paid is not null and paid >= trial)::int, 0, 0, 0, 0
      from milestones where trial >= ${from.toISOString()}::timestamptz
      union all
      select date_trunc('month', paid at time zone 'UTC'), 0, 0, 0, 0, 1,
        (${now.toISOString()}::timestamptz >= d30.day_end)::int,
        (${now.toISOString()}::timestamptz >= d30.day_end and exists (
          select 1 from activity a where a.org_id = m.org_id
            and a.created_at >= d30.day_start and a.created_at < d30.day_end
            and a.event in ('action_queue_opened', 'case_viewed', 'followup_approved',
              'promise_recorded', 'customer_dispute_opened', 'external_payment_reported')
        ))::int, 0
      from milestones m cross join lateral (
        select ((paid at time zone 'UTC')::date + 30)::timestamp at time zone 'UTC' as day_start,
               ((paid at time zone 'UTC')::date + 31)::timestamp at time zone 'UTC' as day_end
      ) d30 where paid >= ${from.toISOString()}::timestamptz
      union all
      select date_trunc('month', created_at at time zone 'UTC'), 0, 0, 0, 0, 0, 0, 0, 1
      from activity where event = 'receivable_resolved' and created_at >= ${from.toISOString()}::timestamptz
    )
    select to_char(month, 'YYYY-MM') as month, sum(signups)::int as signups,
      sum(first_actions)::int as "firstActions", sum(trials)::int as trials, sum(trials_converted)::int as "trialsConverted",
      sum(paid_starts)::int as "paidStarts", sum(d30_eligible)::int as "d30Eligible", sum(d30_active)::int as "d30Active",
      sum(resolved_cases)::int as "resolvedCases"
    from observations group by month order by month desc
  `);
  return rowsOf(result);
}
