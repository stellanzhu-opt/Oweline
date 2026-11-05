insert into "email_provider_accounts" (
  "id", "provider", "role", "region", "credential_ref",
  "policy_status", "enabled"
) values (
  '00000000-0000-4000-8000-000000001601',
  'google', 'mailbox', 'global', 'oauth:user-consent',
  'policy_pending', false
) on conflict ("provider", "role") do nothing;

alter table "orgs"
  add column if not exists "default_mailbox_connection_id" uuid;

create table if not exists "mailbox_connections" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "user_id" uuid not null references "users"("id") on delete cascade,
  "provider" text not null,
  "provider_subject" text not null,
  "issuer" text not null,
  "primary_email" text not null,
  "email_norm" text not null,
  "granted_scopes" jsonb not null default '[]'::jsonb,
  "status" text not null default 'oauth_pending',
  "from_validated_at" timestamptz,
  "last_authenticated_at" timestamptz,
  "last_refreshed_at" timestamptz,
  "revoked_at" timestamptz,
  "last_error" text,
  "created_at" timestamptz not null default now(),
  "updated_at" timestamptz not null default now()
);
create unique index if not exists "mailbox_connections_provider_subject_uq"
  on "mailbox_connections" ("provider", "provider_subject");
create unique index if not exists "mailbox_connections_org_email_uq"
  on "mailbox_connections" ("org_id", "email_norm");
create index if not exists "mailbox_connections_org_idx"
  on "mailbox_connections" ("org_id", "created_at");

create table if not exists "mailbox_credentials" (
  "connection_id" uuid primary key references "mailbox_connections"("id") on delete cascade,
  "access_token_encrypted" text not null,
  "refresh_token_encrypted" text,
  "expires_at" timestamptz,
  "key_version" integer not null default 1,
  "credential_version" integer not null default 1,
  "rotated_at" timestamptz not null default now()
);

alter table "orgs"
  add constraint "orgs_default_mailbox_connection_fk"
  foreign key ("default_mailbox_connection_id")
  references "mailbox_connections"("id") on delete set null;

create table if not exists "mailbox_aliases" (
  "id" uuid primary key default gen_random_uuid(),
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "connection_id" uuid not null references "mailbox_connections"("id") on delete cascade,
  "address" text not null,
  "address_norm" text not null,
  "permission_source" text not null default 'primary',
  "enabled" boolean not null default true,
  "checked_at" timestamptz not null default now()
);
create unique index if not exists "mailbox_aliases_connection_address_uq"
  on "mailbox_aliases" ("connection_id", "address_norm");

create table if not exists "mailbox_oauth_states" (
  "id" uuid primary key default gen_random_uuid(),
  "state_hash" text not null unique,
  "org_id" uuid not null references "orgs"("id") on delete cascade,
  "user_id" uuid not null references "users"("id") on delete cascade,
  "session_id" text not null,
  "session_version" integer not null,
  "purpose" text not null default 'gmail_send',
  "code_verifier_encrypted" text not null,
  "redirect_uri" text not null,
  "expires_at" timestamptz not null,
  "used_at" timestamptz,
  "created_at" timestamptz not null default now()
);

alter table "stripe_connection_sender_overrides"
  add column if not exists "mailbox_connection_id" uuid references "mailbox_connections"("id") on delete set null;
