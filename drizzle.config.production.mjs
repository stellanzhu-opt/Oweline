/**
 * Production migration config.
 *
 * `drizzle-kit migrate` reads the existing SQL migrations in ./drizzle and does
 * not need the TypeScript schema source, which is intentionally not shipped in
 * the standalone runtime artifact.
 *
 * dbCredentials is required by drizzle-kit: without it the CLI aborts with
 * "Please specify a 'dbCredentials' param in config". The URL is taken from
 * MIGRATION_DATABASE_URL (set by deploy/scripts/migrate.sh, which attaches the
 * password from PGPASSWORD) and falls back to DATABASE_URL.
 */
const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;

const config = {
  dialect: "postgresql",
  out: "./drizzle",
  ...(url ? { dbCredentials: { url } } : {}),
};

export default config;