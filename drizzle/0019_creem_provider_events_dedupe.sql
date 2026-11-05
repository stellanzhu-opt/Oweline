-- Durable Creem event de-duplication.
--
-- WHY: provider_events only had a unique index on
-- (provider_account_id, provider_event_id). Creem rows have no
-- provider_account_id and NULLs are distinct in a unique index, so the same
-- Creem event id could be stored more than once. The application lock only
-- covers one process.
--
-- NOTE: drizzle runs all pending migrations inside a single transaction, so
-- CREATE INDEX CONCURRENTLY cannot be used here. The table is small before
-- the first live payment and the deploy script stops the web and worker
-- services before migrating, so a plain CREATE UNIQUE INDEX is acceptable.
-- If the table has already grown large, apply the index out of band with
-- deploy/scripts/apply-creem-dedupe-index.sh instead.
--
-- The statement below aborts when duplicates already exist. It never deletes
-- rows: duplicates must be reviewed by a human first.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "provider_events"
    WHERE "provider" = 'creem'
    GROUP BY "provider_event_id"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate creem provider_events found; resolve them before creating the unique index';
  END IF;
END $$;

--> statement-breakpoint

create unique index if not exists "provider_events_creem_event_uq"
  on "provider_events" ("provider", "provider_event_id")
  where "provider" = 'creem';
