-- Platform-granted Starter/Growth access (fill-gap only).
--
-- This table is separate from plans_billing and entitlement_segments so an
-- operator grant never rewrites what a customer actually paid for. The
-- application resolves paid entitlements first and only falls back to these
-- rows when no paid window covers the current moment.

create table if not exists "admin_plan_grants" (
  "id" uuid primary key default gen_random_uuid(),
  "user_id" uuid not null references "users"("id") on delete cascade,
  "tier" text not null check ("tier" in ('starter', 'growth')),
  "starts_at" timestamptz not null,
  "ends_at" timestamptz not null,
  "reason" text,
  "created_by" uuid references "users"("id") on delete set null,
  "created_at" timestamptz not null default now()
);

create index if not exists "admin_plan_grants_user_idx"
  on "admin_plan_grants" ("user_id", "starts_at");

-- Independent-IP analytics counts distinct ip_hash across all history, so an
-- index makes the full-table aggregation cheap.
create index if not exists "site_visits_ip_hash_idx"
  on "site_visits" ("ip_hash");
