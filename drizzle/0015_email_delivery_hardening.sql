create table if not exists "email_provider_accounts" (
  "id" uuid primary key default gen_random_uuid(),
  "provider" text not null,
  "role" text not null,
  "region" text not null default 'us-east-1',
  "credential_ref" text not null,
  "policy_status" text not null default 'policy_pending',
  "approval_reference" text,
  "approved_at" timestamptz,
  "reviewed_at" timestamptz,
  "enabled" boolean not null default false,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "email_provider_accounts_provider_role_uq"
  on "email_provider_accounts" ("provider", "role");

insert into "email_provider_accounts" (
  "id", "provider", "role", "region", "credential_ref",
  "policy_status", "enabled"
) values (
  '00000000-0000-4000-8000-000000001501',
  'resend', 'merchant', 'us-east-1', 'env:RESEND_API_KEY',
  'policy_pending', false
) on conflict ("provider", "role") do nothing;

alter table "email_sender_domains"
  add column if not exists "provider_account_id" uuid references "email_provider_accounts"("id") on delete set null,
  add column if not exists "ownership_status" text not null default 'reserved',
  add column if not exists "ownership_verified_at" timestamptz,
  add column if not exists "reservation_expires_at" timestamptz,
  add column if not exists "provider_state" text,
  add column if not exists "health_status" text not null default 'unknown',
  add column if not exists "last_health_checked_at" timestamptz,
  add column if not exists "sending_key_encrypted" text,
  add column if not exists "sending_key_id" text,
  add column if not exists "identity_revision" integer not null default 1,
  add column if not exists "disabled_at" timestamptz;

update "email_sender_domains"
set "provider_account_id" = '00000000-0000-4000-8000-000000001501'
where "provider_account_id" is null;

create table if not exists "email_domain_ownership_challenges" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "domain_id" uuid not null references "email_sender_domains"("id") on delete cascade,
  "record_name" text not null,
  "record_value" text not null,
  "status" text not null default 'pending',
  "expires_at" timestamptz not null,
  "verified_at" timestamptz,
  "consumed_at" timestamptz,
  "created_at" timestamptz not null default now()
);
create index if not exists "email_domain_ownership_domain_idx"
  on "email_domain_ownership_challenges" ("domain_id", "created_at");

alter table "stripe_connection_sender_overrides"
  add column if not exists "identity_revision" integer not null default 1;

alter table "email_outbox"
  add column if not exists "provider_account_id" uuid references "email_provider_accounts"("id") on delete set null,
  add column if not exists "transport_kind" text not null default 'managed_esp',
  add column if not exists "identity_revision" integer not null default 1,
  add column if not exists "content_hash" text;

alter table "email_deliveries"
  add column if not exists "provider_account_id" uuid references "email_provider_accounts"("id") on delete set null,
  add column if not exists "transport_kind" text not null default 'managed_esp',
  add column if not exists "identity_revision" integer not null default 1,
  add column if not exists "attempt_state" text not null default 'pending',
  add column if not exists "accepted_at" timestamptz,
  add column if not exists "unknown_at" timestamptz;

alter table "provider_events"
  add column if not exists "provider_account_id" uuid references "email_provider_accounts"("id") on delete set null;
create unique index if not exists "provider_events_provider_account_id_uq"
  on "provider_events" ("provider_account_id", "provider_event_id");

create table if not exists "email_sending_budgets" (
  "org_id" uuid primary key references "orgs"("id") on delete cascade,
  "monthly_period" text not null,
  "monthly_used" integer not null default 0,
  "daily_period" text not null,
  "daily_used" integer not null default 0,
  "trial_total_used" integer not null default 0,
  "trial_unique_recipients" integer not null default 0,
  "updated_at" timestamptz not null default now()
);

create table if not exists "email_budget_recipients" (
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "email_norm" text not null,
  "first_reserved_at" timestamptz not null default now(),
  primary key ("org_id", "email_norm")
);

create table if not exists "email_delivery_attempts" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "outbox_id" uuid references "email_outbox"("id") on delete set null,
  "transport_kind" text not null default 'managed_esp',
  "provider_account_id" uuid references "email_provider_accounts"("id") on delete set null,
  "identity_revision" integer not null default 1,
  "state" text not null default 'pending',
  "provider_message_id" text,
  "error_code" text,
  "retry_at" timestamptz,
  "lease_token" text,
  "created_at" timestamptz not null default now(),
  "completed_at" timestamptz
);
create index if not exists "email_delivery_attempts_outbox_idx"
  on "email_delivery_attempts" ("outbox_id", "created_at");
