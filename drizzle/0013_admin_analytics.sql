-- V2.2: admin role, signup attribution, self-hosted visit analytics.

alter table "users" add column "role" text not null default 'user';
alter table "users" add constraint "users_role_chk" check ("role" in ('user', 'admin'));

alter table "users" add column "signup_referrer_domain" text;
alter table "users" add column "signup_country" text;
alter table "users" add column "signup_source" text;
alter table "users" add constraint "users_signup_source_chk" check ("signup_source" in ('email_code', 'google'));

create table "site_visits" (
  "id" uuid primary key default gen_random_uuid(),
  "visitor_id" text not null,
  "visit_session_id" text not null,
  "path" text not null,
  "referrer_domain" text,
  "referrer_class" text not null default 'other',
  "country" text,
  "ip_hash" text,
  "ua_hash" text,
  "created_at" timestamptz not null default now(),
  constraint "site_visits_referrer_class_chk" check ("referrer_class" in ('direct', 'search', 'social', 'other'))
);

create index "site_visits_created_idx" on "site_visits" ("created_at");
create index "site_visits_session_idx" on "site_visits" ("visit_session_id");
create index "site_visits_visitor_idx" on "site_visits" ("visitor_id");