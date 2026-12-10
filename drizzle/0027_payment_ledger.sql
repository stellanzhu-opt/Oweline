CREATE TABLE payment_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES stripe_connections(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  external_payment_id uuid REFERENCES external_payments(id) ON DELETE SET NULL,
  source_id text NOT NULL,
  kind text NOT NULL,
  currency text NOT NULL,
  amount integer NOT NULL,
  occurred_at timestamptz NOT NULL,
  funding_id text,
  funding_amount integer,
  active boolean NOT NULL DEFAULT true
);
--> statement-breakpoint
CREATE UNIQUE INDEX payment_facts_source_uq ON payment_facts(connection_id, source_id);
--> statement-breakpoint
CREATE INDEX payment_facts_report_idx ON payment_facts(org_id, occurred_at, currency);
--> statement-breakpoint
CREATE INDEX payment_facts_invoice_idx ON payment_facts(invoice_id);
--> statement-breakpoint
CREATE INDEX payment_facts_funding_idx ON payment_facts(connection_id, funding_id);
--> statement-breakpoint
CREATE TABLE recovery_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_fact_id uuid NOT NULL REFERENCES payment_facts(id) ON DELETE CASCADE,
  rule_version integer NOT NULL,
  revision integer NOT NULL,
  attribution_class text NOT NULL,
  confidence text NOT NULL,
  evidence jsonb NOT NULL,
  current boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX recovery_attributions_revision_uq ON recovery_attributions(payment_fact_id, revision);
--> statement-breakpoint
CREATE UNIQUE INDEX recovery_attributions_current_uq ON recovery_attributions(payment_fact_id) WHERE current;
--> statement-breakpoint
CREATE TABLE payment_ledger_coverage (
  connection_id uuid PRIMARY KEY REFERENCES stripe_connections(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  credentials_fingerprint text NOT NULL,
  cursor text,
  scan_started_at timestamptz,
  last_complete_at timestamptz,
  covered_through timestamptz,
  failure_code text
);
