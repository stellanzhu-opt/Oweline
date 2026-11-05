-- 0011: Google OAuth identity persistence on the existing accounts table.
-- Idempotent and non-destructive: duplicate provider identities must be resolved
-- manually rather than silently deleting an account link.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'accounts_user_id_users_id_fk'
      AND conrelid = 'public.accounts'::regclass
  ) THEN
    ALTER TABLE "accounts"
      ADD CONSTRAINT "accounts_user_id_users_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS "accounts_provider_account_uq"
  ON "accounts" ("provider", "provider_account_id");
