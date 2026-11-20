-- Fail rather than silently rewriting historical tenant/payment ownership.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.connection_id <> c.connection_id
  ) OR EXISTS (
    SELECT 1 FROM payment_failures f JOIN invoices i ON i.id = f.invoice_id
    WHERE f.connection_id <> i.connection_id
  ) THEN
    RAISE EXCEPTION 'Cross-connection invoice/customer/payment-failure references require manual repair';
  END IF;
  IF EXISTS (
    SELECT 1 FROM entitlement_segments WHERE source = 'payment' AND reference IS NOT NULL
    GROUP BY user_id, reference HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate payment entitlement references require manual reconciliation';
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX "customers_id_connection_uq" ON "customers" ("id", "connection_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_id_connection_uq" ON "invoices" ("id", "connection_id");
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_customer_connection_fk"
  FOREIGN KEY ("customer_id", "connection_id") REFERENCES "customers" ("id", "connection_id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "payment_failures" ADD CONSTRAINT "payment_failures_invoice_connection_fk"
  FOREIGN KEY ("invoice_id", "connection_id") REFERENCES "invoices" ("id", "connection_id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE UNIQUE INDEX "entitlement_segments_payment_reference_uq" ON "entitlement_segments" ("user_id", "reference")
  WHERE "source" = 'payment' AND "reference" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "provider_events"
  ADD COLUMN "normalized_payload" jsonb,
  ADD COLUMN "payload_version" integer;
--> statement-breakpoint
CREATE INDEX "provider_events_creem_retry_idx" ON "provider_events" (("normalized_payload"->>'transactionId'))
  WHERE "provider" = 'creem' AND "status" = 'awaiting_transaction' AND "processed_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "email_sending_budgets" ADD COLUMN "granted_tier" text;
