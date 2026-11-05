create table if not exists "email_sender_domains" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "provider" text not null default 'resend',
  "provider_domain_id" text,
  "domain" text not null,
  "status" text not null default 'not_started',
  "region" text not null default 'us-east-1',
  "from_name" text,
  "from_local_part" text,
  "is_default" boolean not null default false,
  "dns_records" jsonb not null default '[]'::jsonb,
  "last_checked_at" timestamptz,
  "verified_at" timestamptz,
  "last_error" text,
  "created_by" uuid references "users"("id") on delete set null,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now(),
  constraint "email_sender_domains_status_chk" check (
    "status" in ('not_started','pending','partially_verified','verified','failed','partially_failed','disabled')
  )
);
create unique index if not exists "email_sender_domains_domain_uq"
  on "email_sender_domains" ("domain");
create unique index if not exists "email_sender_domains_provider_id_uq"
  on "email_sender_domains" ("provider_domain_id");
create index if not exists "email_sender_domains_org_idx"
  on "email_sender_domains" ("org_id", "created_at");
create unique index if not exists "email_sender_domains_one_default_uq"
  on "email_sender_domains" ("org_id") where "is_default" = true;

create table if not exists "email_reply_addresses" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "email" text not null,
  "email_norm" text not null,
  "status" text not null default 'pending',
  "verified_at" timestamptz,
  "is_default" boolean not null default false,
  "created_by" uuid references "users"("id") on delete set null,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now(),
  constraint "email_reply_addresses_status_chk" check ("status" in ('pending','verified','revoked'))
);
create unique index if not exists "email_reply_addresses_org_email_uq"
  on "email_reply_addresses" ("org_id", "email_norm");
create index if not exists "email_reply_addresses_org_idx"
  on "email_reply_addresses" ("org_id", "created_at");
create unique index if not exists "email_reply_addresses_one_default_uq"
  on "email_reply_addresses" ("org_id") where "is_default" = true;

create table if not exists "email_identity_challenges" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "user_id" uuid not null references "users"("id") on delete cascade,
  "email_norm" text not null,
  "code_hmac" text not null,
  "attempts" integer not null default 0,
  "expires_at" timestamptz not null,
  "consumed_at" timestamptz,
  "created_ip_hash" text,
  "created_at" timestamptz not null default now()
);
create index if not exists "email_identity_challenges_lookup_idx"
  on "email_identity_challenges" ("org_id", "email_norm", "created_at");

create table if not exists "stripe_connection_sender_overrides" (
  "connection_id" uuid primary key references "stripe_connections"("id") on delete cascade,
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "sender_domain_id" uuid references "email_sender_domains"("id") on delete set null,
  "mode" text not null default 'inherit',
  "from_name" text,
  "from_local_part" text,
  "reply_to_address_id" uuid references "email_reply_addresses"("id") on delete set null,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);

alter table "orgs" add column if not exists "sender_identity_mode" text not null default 'platform';
alter table "email_outbox" add column if not exists "connection_id" uuid references "stripe_connections"("id") on delete set null;
alter table "email_outbox" add column if not exists "sender_domain_id" uuid references "email_sender_domains"("id") on delete set null;
alter table "email_outbox" add column if not exists "sender_source" text not null default 'platform';
alter table "email_outbox" add column if not exists "from_email" text;
alter table "email_outbox" add column if not exists "from_name" text;
alter table "email_outbox" add column if not exists "reply_to_email" text;

insert into "email_reply_addresses" (
  "org_id", "email", "email_norm", "status", "verified_at", "is_default", "created_by"
)
select
  o."id",
  o."reply_to_email",
  lower(o."reply_to_email"),
  case when o."reply_to_verified_at" is null then 'pending' else 'verified' end,
  o."reply_to_verified_at",
  true,
  o."owner_user_id"
from "orgs" o
where o."reply_to_email" <> ''
on conflict ("org_id", "email_norm") do nothing;
