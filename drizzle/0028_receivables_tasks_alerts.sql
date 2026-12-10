ALTER TABLE receivable_tasks ALTER COLUMN case_id DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE receivable_tasks
  ADD COLUMN assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN priority integer NOT NULL DEFAULT 0,
  ADD COLUMN title text,
  ADD COLUMN description text,
  ADD COLUMN snoozed_until timestamptz,
  ADD COLUMN completed_at timestamptz,
  ADD COLUMN created_from_event_id uuid REFERENCES receivable_case_events(id) ON DELETE SET NULL,
  ADD COLUMN idempotency_key text,
  ADD COLUMN version integer NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE UNIQUE INDEX receivable_tasks_invoice_key_uq ON receivable_tasks(invoice_id, idempotency_key);
--> statement-breakpoint
ALTER TABLE orgs ADD COLUMN receivable_alert_preferences jsonb;
--> statement-breakpoint
CREATE TABLE receivable_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  invoice_id uuid REFERENCES invoices(id) ON DELETE CASCADE,
  category text NOT NULL,
  key text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  href text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  resolved_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX receivable_alerts_org_key_uq ON receivable_alerts(org_id, key);
--> statement-breakpoint
CREATE INDEX receivable_alerts_org_created_idx ON receivable_alerts(org_id, created_at DESC);
--> statement-breakpoint
CREATE TABLE receivable_alert_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id uuid NOT NULL REFERENCES receivable_alerts(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  token uuid,
  sent_at timestamptz,
  last_error text
);
--> statement-breakpoint
CREATE UNIQUE INDEX receivable_alert_delivery_target_uq ON receivable_alert_deliveries(alert_id, channel_id);
--> statement-breakpoint
CREATE INDEX receivable_alert_delivery_due_idx ON receivable_alert_deliveries(status, next_attempt_at);
