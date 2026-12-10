ALTER TABLE "stripe_connections"
  ADD COLUMN IF NOT EXISTS "sync_status" text,
  ADD COLUMN IF NOT EXISTS "sync_details" jsonb,
  ADD COLUMN IF NOT EXISTS "sync_attempted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "invoices"
  ADD COLUMN IF NOT EXISTS "stripe_projection_version" integer DEFAULT 0 NOT NULL,
  ADD COLUMN IF NOT EXISTS "stripe_payment_context" jsonb;
--> statement-breakpoint
ALTER TABLE "stripe_events"
  ADD COLUMN IF NOT EXISTS "connection_id" uuid REFERENCES "stripe_connections" ("id") ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS "object_id" text,
  ADD COLUMN IF NOT EXISTS "api_version" text,
  ADD COLUMN IF NOT EXISTS "connection_fingerprint" text,
  ADD COLUMN IF NOT EXISTS "event_created_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "lease_token" text,
  ADD COLUMN IF NOT EXISTS "lease_expires_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "next_attempt_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stripe_events_due_idx" ON "stripe_events" ("next_attempt_at")
  WHERE "connection_id" IS NOT NULL AND "processed_at" IS NULL AND "next_attempt_at" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stripe_events_connection_idx" ON "stripe_events" ("connection_id");
