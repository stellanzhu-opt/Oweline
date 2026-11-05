-- Subscription lifecycle hardening: separate provider billing facts, change
-- requests, paid entitlement windows and resource locks.
-- Additive only: existing plans_billing rows keep working through the legacy
-- resolver until an account enters the segment model.

alter table "plans_billing"
  add column if not exists "billing_source" text not null default 'creem',
  add column if not exists "entitlement_tier" text,
  add column if not exists "entitlement_cycle" text,
  add column if not exists "entitlement_until" timestamptz,
  add column if not exists "paid_through" timestamptz,
  add column if not exists "current_period_start" timestamptz,
  add column if not exists "next_charge_at" timestamptz,
  add column if not exists "provider_status" text,
  add column if not exists "pending_tier" text,
  add column if not exists "pending_cycle" text,
  add column if not exists "pending_kind" text,
  add column if not exists "pending_effective_at" timestamptz,
  add column if not exists "pending_request_id" uuid,
  add column if not exists "sync_state" text not null default 'synced',
  add column if not exists "last_successful_sync_at" timestamptz,
  add column if not exists "catalog_version" integer not null default 1,
  add column if not exists "row_version" integer not null default 1;

create table if not exists "entitlement_segments" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "tier" text not null,
  "cycle" text,
  "valid_from" timestamptz not null,
  "valid_until" timestamptz,
  "source" text not null,
  "reference" text,
  "created_at" timestamptz not null default now()
);

create index if not exists "entitlement_segments_user_from_idx"
  on "entitlement_segments" ("user_id", "valid_from");

create table if not exists "billing_change_requests" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "kind" text not null,
  "from_tier" text,
  "from_cycle" text,
  "to_tier" text,
  "to_cycle" text,
  "from_product_id" text,
  "to_product_id" text,
  "status" text not null default 'draft',
  "effective_at" timestamptz,
  "estimated_credit_cents" integer,
  "estimated_charge_cents" integer,
  "estimated_tax_cents" integer,
  "estimated_total_cents" integer,
  "quote_kind" text not null default 'estimate',
  "snapshot_version" integer not null default 1,
  "subscription_id" text,
  "attempt_id" text,
  "idempotency_key" text,
  "last_error" text,
  "supersedes_id" uuid,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now(),
  "confirmed_at" timestamptz,
  "applied_at" timestamptz
);

-- One live request per account. Terminal and manually-reviewable states are
-- excluded so a stuck request never blocks a new, explicit change.
create unique index if not exists "billing_change_requests_open_uq"
  on "billing_change_requests" ("user_id")
  where "status" in (
    'draft', 'confirmed', 'awaiting_payment', 'scheduled',
    'provider_prepared', 'awaiting_recheckout', 'applying'
  );

create unique index if not exists "billing_change_requests_idempotency_uq"
  on "billing_change_requests" ("idempotency_key")
  where "idempotency_key" is not null;

create index if not exists "billing_change_requests_user_created_idx"
  on "billing_change_requests" ("user_id", "created_at");

create table if not exists "billing_transactions" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "provider" text not null default 'creem',
  "transaction_id" text not null,
  "subscription_id" text,
  "order_id" text,
  "type" text not null default 'payment',
  "status" text not null default 'paid',
  "amount_cents" integer not null default 0,
  "paid_cents" integer not null default 0,
  "tax_cents" integer not null default 0,
  "discount_cents" integer not null default 0,
  "refunded_cents" integer not null default 0,
  "currency" text not null default 'USD',
  "period_start" timestamptz,
  "period_end" timestamptz,
  "created_at" timestamptz not null default now(),
  "paid_at" timestamptz
);

create unique index if not exists "billing_transactions_provider_tx_uq"
  on "billing_transactions" ("provider", "transaction_id");

create index if not exists "billing_transactions_user_created_idx"
  on "billing_transactions" ("user_id", "created_at");

create table if not exists "resource_entitlement_state" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "resource_type" text not null,
  "resource_id" text not null,
  "state" text not null default 'active',
  "reason" text,
  "lock_at" timestamptz,
  "selected_for_retention" boolean not null default false,
  "unlock_condition" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);

create unique index if not exists "resource_entitlement_state_uq"
  on "resource_entitlement_state" ("resource_type", "resource_id");

create index if not exists "resource_entitlement_state_org_idx"
  on "resource_entitlement_state" ("org_id", "resource_type");

create table if not exists "email_sending_grants" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "counter" text not null,
  "granted" integer not null,
  "source" text not null,
  "reference" text,
  "created_at" timestamptz not null default now()
);

create index if not exists "email_sending_grants_org_counter_idx"
  on "email_sending_grants" ("org_id", "counter");

alter table "email_sending_budgets"
  add column if not exists "granted_monthly" integer,
  add column if not exists "granted_daily" integer,
  add column if not exists "granted_reason" text,
  add column if not exists "granted_at" timestamptz;
