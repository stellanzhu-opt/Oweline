ALTER TABLE "trial_ledger" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "trial_ledger" ALTER COLUMN "org_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "trial_ledger" DROP CONSTRAINT IF EXISTS "trial_ledger_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "trial_ledger" ADD CONSTRAINT "trial_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trial_ledger" DROP CONSTRAINT IF EXISTS "trial_ledger_org_id_orgs_id_fk";--> statement-breakpoint
ALTER TABLE "trial_ledger" ADD CONSTRAINT "trial_ledger_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
INSERT INTO "trial_ledger" ("user_id", "org_id", "email_normalized")
SELECT u."id", o."id", u."email_normalized"
FROM "users" u
JOIN "orgs" o ON o."owner_user_id" = u."id"
WHERE u."email_normalized" <> ''
ON CONFLICT ("email_normalized") DO NOTHING;
