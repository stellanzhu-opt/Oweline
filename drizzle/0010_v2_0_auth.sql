-- V2.0: email OTP signup/login, consent ledger, trial abuse key, live-key MFA grace.

create table "auth_challenges" (
  "id" uuid primary key default gen_random_uuid(),
  "purpose" text not null,
  "email_norm" text not null,
  "user_id" uuid references "users"("id") on delete cascade,
  "code_hmac" text not null,
  "attempts" integer not null default 0,
  "expires_at" timestamptz not null,
  "consumed_at" timestamptz,
  "created_ip_hash" text,
  "created_at" timestamptz not null default now(),
  constraint "auth_challenges_purpose_chk" check ("purpose" in ('signup', 'login', 'reset'))
);

create index "auth_challenges_lookup_idx"
  on "auth_challenges" ("email_norm", "purpose", "created_at" desc);

create table "user_consents" (
  "user_id" uuid not null references "users"("id") on delete cascade,
  "document" text not null,
  "version" text not null,
  "accepted_at" timestamptz not null default now(),
  primary key ("user_id", "document", "version")
);

alter table "trial_ledger" add column "abuse_key" text;
create index "trial_ledger_abuse_key_idx" on "trial_ledger" ("abuse_key");

update "trial_ledger"
   set "abuse_key" = lower(regexp_replace("email_normalized", '\+[^@]*@', '@'))
 where "abuse_key" is null;

alter table "orgs" add column "live_key_first_connected_at" timestamptz;
