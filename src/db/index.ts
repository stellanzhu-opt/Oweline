import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import path from "node:path";
import * as schema from "./schema";
import { ensureDb } from "./seed";

/**
 * Local-review databases use the embedded PgliteDatabase. When DATABASE_URL
 * is configured, a postgres-js driver is used instead; the query-builder
 * surface this app relies on is structurally compatible, so call sites keep
 * the local type and no query code changes between modes.
 */
type ChargetDb = PgliteDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __chargetDb?: ChargetDb };

/** "pglite" = embedded local store, "postgres" = managed Postgres via DATABASE_URL. */
export function databaseMode(
  env: Record<string, string | undefined> = process.env,
): "pglite" | "postgres" {
  const hasUrl = Boolean(env.DATABASE_URL?.trim());
  // Production must never fall back to the embedded database: it would boot
  // with an empty local store instead of the real PostgreSQL data. The build
  // phase is exempt because `next build` runs with NODE_ENV=production and no
  // database, and the instrumentation guard already covers server boot.
  if (!hasUrl && env.NODE_ENV === "production" && env.NEXT_PHASE !== "phase-production-build") {
    throw new Error(
      "DATABASE_URL is required in production; refusing to fall back to the embedded PGlite database.",
    );
  }
  return hasUrl ? "postgres" : "pglite";
}

/**
 * Pooled connection count for the Postgres driver.
 *
 * Every pooled connection is a separate PostgreSQL backend with its own
 * per-backend memory (work_mem based). The default of 10 is safe on a
 * managed instance, but a self-hosted PostgreSQL on the same 2vCPU/2GiB host
 * must stay well below the server's max_connections, so DB_POOL_MAX lets the
 * operator lower it per deployment without a code change.
 */
export function poolSize(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DB_POOL_MAX?.trim();
  if (!raw) return 10;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 10;
  return Math.min(parsed, 20);
}

/**
 * Connection string with the password attached.
 *
 * The password is read from PGPASSWORD and injected only when the URL carries
 * no credentials, so the secret never has to be part of DATABASE_URL, a
 * command line argument or a log line.
 */
export function connectionUrl(env: Record<string, string | undefined> = process.env): string {
  const url = env.DATABASE_URL?.trim() ?? "";
  const password = env.PGPASSWORD?.trim();
  if (!url || !password) return url;
  const credentials = /^(postgres(?:ql)?:\/\/[^:@/?#]+)(@)/.exec(url);
  if (!credentials) return url;
  return url.replace(credentials[0], `${credentials[1]}:${encodeURIComponent(password)}${credentials[2]}`);
}

/** Explicit local stores let E2E runs avoid the developer's working database. */
export function embeddedDataDirectory(env: Record<string, string | undefined> = process.env): string {
  if (env.PGLITE_DATA_DIR?.trim()) {
    if (env.NODE_ENV === "production") throw new Error("PGLITE_DATA_DIR is restricted to local tests.");
    return path.resolve(env.PGLITE_DATA_DIR.trim());
  }
  return path.join(process.cwd(), ".pgdata");
}

function createDb(): ChargetDb {
  if (databaseMode() === "postgres") {
    const url = connectionUrl() as string;
    // prepare:false is required on pooled serverless Postgres (e.g. Neon);
    // max keeps serverless connection counts predictable.
    const client = postgres(url, { prepare: false, max: poolSize() });
    return drizzlePostgres(client, { schema }) as unknown as ChargetDb;
  }
  const client = new PGlite(embeddedDataDirectory());
  return drizzlePglite(client, { schema });
}

function getDb() {
  if (!globalForDb.__chargetDb) globalForDb.__chargetDb = createDb();
  return globalForDb.__chargetDb;
}

/**
 * Lazy proxy so importing the database module never starts PGlite during
 * Next.js static analysis, unit-test collection, or build-time page evaluation.
 * The first real query opens the embedded database.
 */
export const db = new Proxy({} as ReturnType<typeof createDb>, {
  get(_target, property) {
    const instance = getDb();
    const value = Reflect.get(instance as object, property, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

/**
 * Ensure schema + demo data exist (no-op after first call in this process).
 * Bootstrap and demo fixtures are local-review concerns only; production
 * databases are provisioned through drizzle migrations and must never be
 * seeded, because the demo account is a security boundary.
 */
export async function getReadyDb() {
  const instance = getDb();
  if (databaseMode() === "pglite") {
    await ensureDb(instance as Parameters<typeof ensureDb>[0]);
  }
  return instance;
}
