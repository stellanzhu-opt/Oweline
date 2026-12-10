CREATE TABLE external_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES stripe_connections(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  replaces_id uuid REFERENCES external_payments(id),
  status text NOT NULL DEFAULT 'reported',
  version integer NOT NULL DEFAULT 0,
  amount integer NOT NULL,
  currency text NOT NULL,
  paid_on text NOT NULL,
  method text NOT NULL,
  reference text,
  reference_normalized text,
  note text,
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  verified_by uuid REFERENCES users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  closed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at timestamptz,
  reason text,
  stripe_invoice_payment_id text,
  stripe_amount integer,
  stripe_matched_at timestamptz,
  stripe_paid_at timestamptz,
  stripe_payment_kind text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX external_payments_invoice_idx ON external_payments(invoice_id, status);
--> statement-breakpoint
CREATE UNIQUE INDEX external_payments_reference_uq ON external_payments(org_id, method, reference_normalized) WHERE status IN ('reported', 'pending_reconciliation', 'verified');
--> statement-breakpoint
CREATE UNIQUE INDEX external_payments_replacement_uq ON external_payments(replaces_id) WHERE status IN ('reported', 'pending_reconciliation', 'verified');
--> statement-breakpoint
CREATE UNIQUE INDEX external_payments_stripe_link_uq ON external_payments(connection_id, stripe_invoice_payment_id) WHERE status = 'verified';
