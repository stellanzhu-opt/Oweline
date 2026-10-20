alter table invoices add column if not exists promised_payment_date timestamptz;
create table if not exists notification_channels (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  channel text not null,
  target text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
