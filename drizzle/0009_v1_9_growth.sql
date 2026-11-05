-- V1.9: pre-due reminders, weekly recovery digest, outbound webhooks.

-- WP1: rule trigger. Negative offsets are only valid for before_due rules
-- (enforced in application code, since the sign depends on the trigger).
alter table "dunning_rules" add column "trigger" text not null default 'after_failure';
alter table "dunning_rules"
  add constraint "dunning_rules_trigger_chk"
  check ("trigger" in ('after_failure', 'before_due'));

-- WP2: weekly recovery digest.
alter table "orgs" add column "recovery_digest_last_sent_at" timestamptz;
alter table "orgs" add column "recovery_digest_enabled" boolean not null default true;

-- WP3: outbound webhooks.
create table "webhook_endpoints" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "url" text not null,
  "secret_encrypted" text not null,
  "events" jsonb not null default '[]'::jsonb,
  "enabled" boolean not null default true,
  "last_delivery_at" timestamptz,
  "last_error" text,
  "created_at" timestamptz not null default now()
);

create index "webhook_endpoints_org_idx" on "webhook_endpoints" ("org_id");

create table "webhook_deliveries" (
  "id" uuid primary key default gen_random_uuid(),
  "endpoint_id" uuid not null references "webhook_endpoints"("id") on delete cascade,
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "event_type" text not null,
  "payload" jsonb not null,
  "status" text not null default 'pending',
  "attempts" integer not null default 0,
  "next_attempt_at" timestamptz not null default now(),
  "last_error" text,
  "created_at" timestamptz not null default now(),
  "delivered_at" timestamptz,
  constraint "webhook_deliveries_status_chk" check ("status" in ('pending', 'delivered', 'failed'))
);

create index "webhook_deliveries_pending_idx"
  on "webhook_deliveries" ("status", "next_attempt_at");
create index "webhook_deliveries_endpoint_idx" on "webhook_deliveries" ("endpoint_id");
