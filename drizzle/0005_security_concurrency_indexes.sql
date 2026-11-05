DELETE FROM "auth_tokens" a
USING "auth_tokens" b
WHERE a."user_id" = b."user_id"
  AND a."purpose" = b."purpose"
  AND a."consumed_at" IS NULL
  AND b."consumed_at" IS NULL
  AND (a."created_at", a."id") < (b."created_at", b."id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "auth_tokens_user_purpose_active_uq"
  ON "auth_tokens" USING btree ("user_id","purpose")
  WHERE "consumed_at" IS NULL;--> statement-breakpoint
UPDATE "checkout_sessions" a
SET "status" = 'failed'
FROM "checkout_sessions" b
WHERE a."org_id" = b."org_id"
  AND a."status" IN ('reserved','open')
  AND b."status" IN ('reserved','open')
  AND (a."created_at", a."id") < (b."created_at", b."id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "checkout_sessions_org_open_uq"
  ON "checkout_sessions" USING btree ("org_id")
  WHERE "status" IN ('reserved','open');
