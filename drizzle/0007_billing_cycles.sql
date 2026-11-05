-- V1.5: quarterly and annual billing cycles.
-- Existing paid rows were monthly, so backfill them explicitly. NULL remains
-- legal for non-paid states (trial / read_only) so those rows stay undefined.

alter table "plans_billing" add column "billing_cycle" text;

update "plans_billing"
set "billing_cycle" = 'month'
where "billing_cycle" is null
  and "plan" in ('starter', 'growth', 'scale');

alter table "plans_billing"
  add constraint "plans_billing_cycle_chk"
  check ("billing_cycle" is null or "billing_cycle" in ('month', 'quarter', 'year'));

alter table "checkout_sessions" add column "cycle" text not null default 'month';

alter table "checkout_sessions"
  add constraint "checkout_sessions_cycle_chk"
  check ("cycle" in ('month', 'quarter', 'year'));
