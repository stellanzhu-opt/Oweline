ALTER TYPE "failure_category" ADD VALUE IF NOT EXISTS 'unknown';
--> statement-breakpoint
ALTER TYPE "dunning_status" ADD VALUE IF NOT EXISTS 'manual_sent';
--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN IF NOT EXISTS "dunning_instruction" text;
--> statement-breakpoint
ALTER TABLE "dunning_events" ADD COLUMN IF NOT EXISTS "manual_send_snapshot" jsonb;
--> statement-breakpoint
ALTER TABLE "email_provider_accounts" ADD COLUMN IF NOT EXISTS "receivables_approval" jsonb;
