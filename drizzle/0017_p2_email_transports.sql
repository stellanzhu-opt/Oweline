-- P2 transport hardening. Additive only: existing Gmail/Resend data remains valid.

alter table "email_sender_domains"
  add column if not exists "released_at" timestamptz;

drop index if exists "email_sender_domains_domain_uq";
create unique index if not exists "email_sender_domains_domain_uq"
  on "email_sender_domains" ("domain")
  where "released_at" is null;

alter table "mailbox_connections"
  add column if not exists "provider_account_id" uuid references "email_provider_accounts"("id") on delete set null,
  add column if not exists "transport_kind" text not null default 'gmail_api',
  add column if not exists "provider_tenant_id" text,
  add column if not exists "from_name" text,
  add column if not exists "health_status" text not null default 'unknown',
  add column if not exists "last_health_checked_at" timestamptz,
  add column if not exists "identity_revision" integer not null default 1,
  add column if not exists "capabilities_json" jsonb not null default '{}'::jsonb,
  add column if not exists "capabilities_checked_at" timestamptz,
  add column if not exists "disconnected_reason" text;

create unique index if not exists "mailbox_connections_org_id_id_uq"
  on "mailbox_connections" ("org_id", "id");

alter table "mailbox_oauth_states"
  add column if not exists "provider" text not null default 'google',
  add column if not exists "nonce_hash" text;

create table if not exists "mailbox_smtp_credentials" (
  "connection_id" uuid primary key references "mailbox_connections"("id") on delete cascade,
  "secret_encrypted" text not null,
  "secret_last4" text,
  "credential_version" integer not null default 1,
  "validated_at" timestamptz,
  "rotated_at" timestamptz not null default now()
);

create table if not exists "org_email_transport_entitlements" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "transport_kind" text not null,
  "provider" text not null,
  "status" text not null default 'active',
  "contract_reference" text,
  "max_connections" integer not null default 1,
  "valid_until" timestamptz,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "org_email_transport_entitlements_org_provider_uq"
  on "org_email_transport_entitlements" ("org_id", "transport_kind", "provider");

create table if not exists "byo_esp_contracts" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "provider" text not null,
  "status" text not null default 'pending',
  "approval_reference" text,
  "allowed_domains" jsonb not null default '[]'::jsonb,
  "max_recipients_per_month" integer not null default 0,
  "valid_until" timestamptz,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "byo_esp_contracts_org_provider_uq"
  on "byo_esp_contracts" ("org_id", "provider");

create table if not exists "byo_esp_connections" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "provider" text not null,
  "domain" text not null,
  "from_email" text not null,
  "from_name" text,
  "credential_encrypted" text not null,
  "credential_version" integer not null default 1,
  "webhook_route_token_hash" text,
  "webhook_secret_encrypted" text,
  "status" text not null default 'pending',
  "from_validated_at" timestamptz,
  "identity_revision" integer not null default 1,
  "last_error" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "byo_esp_connections_org_domain_uq"
  on "byo_esp_connections" ("org_id", "domain");
create unique index if not exists "byo_esp_connections_org_id_id_uq"
  on "byo_esp_connections" ("org_id", "id");
create index if not exists "byo_esp_connections_org_idx"
  on "byo_esp_connections" ("org_id", "created_at");

alter table "stripe_connection_sender_overrides"
  add column if not exists "byo_esp_connection_id" uuid references "byo_esp_connections"("id") on delete set null;

alter table "email_outbox"
  add column if not exists "mailbox_connection_id" uuid references "mailbox_connections"("id") on delete set null,
  add column if not exists "byo_esp_connection_id" uuid references "byo_esp_connections"("id") on delete set null,
  add column if not exists "credential_version" integer,
  add column if not exists "purpose" text not null default 'customer';
drop index if exists "email_outbox_idempotency_uq";
create unique index if not exists "email_outbox_idempotency_uq"
  on "email_outbox" ("org_id", "idempotency_key");

alter table "email_deliveries"
  add column if not exists "mailbox_connection_id" uuid references "mailbox_connections"("id") on delete set null,
  add column if not exists "byo_esp_connection_id" uuid references "byo_esp_connections"("id") on delete set null,
  add column if not exists "credential_version" integer;

alter table "email_delivery_attempts"
  add column if not exists "mailbox_connection_id" uuid references "mailbox_connections"("id") on delete set null,
  add column if not exists "byo_esp_connection_id" uuid references "byo_esp_connections"("id") on delete set null,
  add column if not exists "credential_version" integer,
  add column if not exists "attempt_no" integer not null default 1,
  add column if not exists "lease_expires_at" timestamptz,
  add column if not exists "worker_id" text;
create index if not exists "email_delivery_attempts_retry_idx"
  on "email_delivery_attempts" ("state", "retry_at", "lease_expires_at");

alter table "provider_events"
  add column if not exists "status" text not null default 'received',
  add column if not exists "attempts" integer not null default 0,
  add column if not exists "next_attempt_at" timestamptz;
drop index if exists "provider_events_provider_id_uq";
create index if not exists "provider_events_status_idx"
  on "provider_events" ("status", "next_attempt_at");

alter table "mailbox_aliases"
  add constraint "mailbox_aliases_org_connection_fk"
  foreign key ("org_id", "connection_id")
  references "mailbox_connections" ("org_id", "id") on delete cascade;

alter table "stripe_connection_sender_overrides"
  add constraint "stripe_sender_override_org_mailbox_fk"
  foreign key ("org_id", "mailbox_connection_id")
  references "mailbox_connections" ("org_id", "id") on delete set null,
  add constraint "stripe_sender_override_org_byo_fk"
  foreign key ("org_id", "byo_esp_connection_id")
  references "byo_esp_connections" ("org_id", "id") on delete set null;

alter table "email_outbox"
  add constraint "email_outbox_org_mailbox_fk"
  foreign key ("org_id", "mailbox_connection_id")
  references "mailbox_connections" ("org_id", "id") on delete set null,
  add constraint "email_outbox_org_byo_fk"
  foreign key ("org_id", "byo_esp_connection_id")
  references "byo_esp_connections" ("org_id", "id") on delete set null;

alter table "email_deliveries"
  add constraint "email_deliveries_org_mailbox_fk"
  foreign key ("org_id", "mailbox_connection_id")
  references "mailbox_connections" ("org_id", "id") on delete set null,
  add constraint "email_deliveries_org_byo_fk"
  foreign key ("org_id", "byo_esp_connection_id")
  references "byo_esp_connections" ("org_id", "id") on delete set null;

alter table "email_delivery_attempts"
  add constraint "email_attempts_org_mailbox_fk"
  foreign key ("org_id", "mailbox_connection_id")
  references "mailbox_connections" ("org_id", "id") on delete set null,
  add constraint "email_attempts_org_byo_fk"
  foreign key ("org_id", "byo_esp_connection_id")
  references "byo_esp_connections" ("org_id", "id") on delete set null;

update "mailbox_connections" mc
set "provider_account_id" = epa."id",
    "transport_kind" = case when mc."provider" = 'google' then 'gmail_api' else mc."transport_kind" end
from "email_provider_accounts" epa
where epa."provider" = 'google'
  and epa."role" = 'mailbox'
  and mc."provider" = 'google'
  and mc."provider_account_id" is null;

insert into "email_provider_accounts" (
  "provider", "role", "region", "credential_ref", "policy_status", "enabled"
) values
  ('microsoft', 'mailbox', 'global', 'oauth:user-consent', 'policy_pending', false),
  ('smtp_qq', 'mailbox', 'cn', 'preset:qq', 'policy_pending', false),
  ('smtp_163', 'mailbox', 'cn', 'preset:163', 'policy_pending', false),
  ('smtp_tencent_exmail', 'mailbox', 'cn', 'preset:tencent_exmail', 'policy_pending', false),
  ('smtp_aliyun_exmail', 'mailbox', 'cn', 'preset:aliyun_exmail', 'policy_pending', false),
  ('smtp_139', 'mailbox', 'cn', 'preset:139', 'policy_pending', false),
  ('smtp_yahoo', 'mailbox', 'global', 'preset:yahoo', 'policy_pending', false),
  ('smtp_icloud', 'mailbox', 'global', 'preset:icloud', 'policy_pending', false),
  ('byo_resend', 'byo_esp', 'global', 'contract:scale', 'policy_pending', false)
on conflict ("provider", "role") do nothing;

update "orgs"
set "sending_status" = case
  when "sending_suspended_reason" = 'spam_complaint_review' then 'complaint_suspended'
  when "sending_status" = 'locked' then 'identity_locked'
  when "sending_status" = 'suspended' then 'provider_suspended'
  else 'user_paused'
end
where "sending_status" in ('paused', 'locked', 'suspended');

update "provider_events"
set "status" = case
  when "processed_at" is not null then 'processed'
  when "last_error" is not null then 'failed'
  else 'received'
end
where "status" = 'received';

insert into "legal_sets" (
  "version", "terms_version", "privacy_version", "dpa_version",
  "aup_version", "refund_version", "requires_reacceptance"
) values (
  '2026-11-02-v1', '2026-11-02', '2026-11-02', '2026-11-02',
  '2026-11-02', '2026-11-02', true
) on conflict ("version") do nothing;
