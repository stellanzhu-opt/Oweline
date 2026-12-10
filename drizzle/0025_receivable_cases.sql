CREATE TABLE receivable_cases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, connection_id uuid NOT NULL REFERENCES stripe_connections(id) ON DELETE CASCADE, invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL, status text NOT NULL, version integer NOT NULL DEFAULT 0, due_date text, due_at timestamptz,
  amount integer, baseline_paid integer, currency text, source text, note text, followup_date text, reason text, checked_at timestamptz,
  retry_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE UNIQUE INDEX receivable_cases_active_idx ON receivable_cases(invoice_id,kind) WHERE status IN ('active','open');
--> statement-breakpoint
CREATE INDEX receivable_cases_due_idx ON receivable_cases(kind,status,due_at);
--> statement-breakpoint
CREATE TABLE receivable_case_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, connection_id uuid NOT NULL REFERENCES stripe_connections(id) ON DELETE CASCADE, invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(),
  case_id uuid REFERENCES receivable_cases(id) ON DELETE CASCADE, event_type text NOT NULL, source text NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL, occurred_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb, idempotency_key text NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX receivable_case_events_key_idx ON receivable_case_events(invoice_id,idempotency_key);
--> statement-breakpoint
CREATE INDEX receivable_case_events_activity_idx ON receivable_case_events(invoice_id,occurred_at);
--> statement-breakpoint
CREATE TABLE receivable_tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE, connection_id uuid NOT NULL REFERENCES stripe_connections(id) ON DELETE CASCADE, invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), case_id uuid NOT NULL REFERENCES receivable_cases(id) ON DELETE CASCADE,
  task_type text NOT NULL, status text NOT NULL, due_at timestamptz NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE UNIQUE INDEX receivable_tasks_case_type_idx ON receivable_tasks(case_id,task_type);
--> statement-breakpoint
CREATE INDEX receivable_tasks_due_idx ON receivable_tasks(org_id,status,due_at);
--> statement-breakpoint
ALTER TABLE dunning_events ADD COLUMN case_review_required boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE dunning_events ADD COLUMN case_review_version integer NOT NULL DEFAULT 0;
--> statement-breakpoint
INSERT INTO receivable_cases
  (org_id, connection_id, invoice_id, kind, status, due_date, due_at, currency, source, note, reason)
SELECT c.org_id, c.id, i.id, CASE WHEN phone.id IS NULL THEN 'internal_hold' ELSE 'promise' END,
  'active', (i.promised_payment_date AT TIME ZONE COALESCE(zone.name, 'UTC'))::date::text,
  CASE WHEN phone.id IS NULL THEN i.promised_payment_date
    ELSE (((i.promised_payment_date AT TIME ZONE COALESCE(zone.name, 'UTC'))::date + 1)::timestamp AT TIME ZONE COALESCE(zone.name, 'UTC')) END,
  i.currency, CASE WHEN phone.id IS NULL THEN NULL ELSE 'phone' END, phone.note, 'legacy_date'
FROM invoices i
JOIN stripe_connections c ON c.id = i.connection_id
JOIN orgs o ON o.id = c.org_id
LEFT JOIN pg_timezone_names zone ON zone.name = o.timezone
LEFT JOIN LATERAL (
  SELECT co.id, co.note FROM call_outcomes co
  WHERE co.invoice_id = i.id AND co.outcome = 'promised' AND co.promised_date = i.promised_payment_date
  ORDER BY co.created_at DESC, co.id LIMIT 1
) phone ON true
WHERE i.status = 'open' AND i.amount_remaining > 0 AND i.promised_payment_date IS NOT NULL
  AND (phone.id IS NOT NULL OR i.promised_payment_date > now());
--> statement-breakpoint
INSERT INTO receivable_case_events (org_id, connection_id, invoice_id, case_id, event_type, source, idempotency_key, payload)
SELECT org_id, connection_id, invoice_id, id, CASE WHEN kind = 'promise' THEN 'promise_created' ELSE 'case_paused' END,
  'import', 'legacy:' || id::text, jsonb_build_object('dueDate', due_date, 'source', source, 'reason', reason)
FROM receivable_cases WHERE reason = 'legacy_date';
