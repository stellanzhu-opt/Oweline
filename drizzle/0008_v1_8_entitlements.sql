-- V1.8: soft quota, Growth segmentation, multi-connection support, refund ledger.

alter table "orgs" add column "quota_exceeded_since" timestamptz;

alter table "invoices" add column "dunning_held_at" timestamptz;

alter table "plans_billing" add column "first_term_refund_used_at" timestamptz;

alter table "dunning_rules"
  add column "min_amount_cents" integer,
  add column "max_amount_cents" integer,
  add column "customer_scope" text not null default 'any',
  add column "metadata_key" text,
  add column "metadata_value" text;

alter table "dunning_rules"
  add constraint "dunning_rules_customer_scope_chk"
  check ("customer_scope" in ('any', 'new', 'existing'));

alter table "dunning_rules"
  add constraint "dunning_rules_amount_range_chk"
  check (
    ("min_amount_cents" is null or "min_amount_cents" >= 0)
    and ("max_amount_cents" is null or "max_amount_cents" >= 0)
    and ("min_amount_cents" is null or "max_amount_cents" is null or "min_amount_cents" <= "max_amount_cents")
  );

alter table "customers" add column "metadata" jsonb not null default '{}'::jsonb;

alter table "stripe_connections" add column "label" text;

-- Multi-account support: one org may own several Stripe connections.
drop index if exists "stripe_connections_org_uq";
