CREATE TABLE "recovery_links" (
  "connection_id" uuid NOT NULL REFERENCES "stripe_connections"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "url" text NOT NULL,
  "account_id" text NOT NULL,
  "livemode" boolean NOT NULL,
  "verified_at" timestamptz,
  "challenge" text,
  "credential_fingerprint" text,
  PRIMARY KEY ("connection_id", "kind")
);
--> statement-breakpoint
CREATE TABLE "receivable_reviews" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "org_id" uuid NOT NULL REFERENCES "orgs"("id") ON DELETE CASCADE,
  "invoice_id" uuid NOT NULL REFERENCES "invoices"("id") ON DELETE CASCADE,
  "reviewed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "projection_version" integer NOT NULL,
  "reviewed_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX "receivable_review_version_idx" ON "receivable_reviews" ("invoice_id", "projection_version");
--> statement-breakpoint
CREATE TABLE "receivables_product_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "org_id" uuid REFERENCES "orgs"("id") ON DELETE CASCADE,
  "event" text NOT NULL,
  "dedupe_key" text UNIQUE,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "receivables_product_events_org_idx" ON "receivables_product_events" ("org_id", "event", "created_at");
--> statement-breakpoint
CREATE INDEX "payment_failures_invoice_activity_idx" ON "payment_failures" ("invoice_id", "connection_id", "occurred_at" DESC);
--> statement-breakpoint
CREATE INDEX "call_outcomes_invoice_activity_idx" ON "call_outcomes" ("invoice_id", "created_at" DESC);
