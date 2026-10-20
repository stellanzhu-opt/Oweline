-- V1.2: trial state machine, gating wiring, historical backfill, bonus items.
alter table users add column if not exists password_hash text;
alter table plans_billing add column if not exists trial_ends_at timestamptz;
alter table invoices add column if not exists backfill_status text;
alter table orgs add column if not exists invoice_volume_bracket text;
alter table orgs add column if not exists invoicing_platform text;
alter table orgs add column if not exists approval_digest_last_sent_at timestamptz;
create table if not exists call_outcomes (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  outcome text not null,
  promised_date timestamptz,
  note text,
  created_at timestamptz not null default now()
);
