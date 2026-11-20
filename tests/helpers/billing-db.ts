import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as schema from "@/db/schema";
import postgres from "postgres";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { randomUUID } from "node:crypto";

/**
 * A throwaway PostgreSQL database for the billing lifecycle tests.
 *
 * The billing rules are database rules: one open change request per account,
 * an idempotency key that cannot be reused, entitlement windows that are
 * append-only. Asserting those against a mock would assert nothing. Each test
 * file gets its own temporary PGlite instance with the real migration chain
 * applied, and injects it into the application database module so the
 * production code paths run unchanged.
 */
export interface BillingTestDb {
  db: PgliteDatabase<typeof schema>;
  cleanup: () => Promise<void>;
}

export async function createBillingTestDb(): Promise<BillingTestDb> {
  // PG concurrency runs use only an explicitly named, loopback test database.
  // Every suite owns a random schema; never migrate or drop the public schema.
  if (process.env.TEST_DATABASE_URL) return createPostgresTestDb(process.env.TEST_DATABASE_URL);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "oweline-billing-"));
  const client = new PGlite(dataDir);
  const migrationDir = path.join(process.cwd(), "drizzle");
  const files = fs
    .readdirSync(migrationDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await client.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
  }
  const testDb = drizzle(client, { schema });
  const holder = globalThis as unknown as { __chargetDb?: unknown };
  holder.__chargetDb = testDb;
  return {
    db: testDb,
    cleanup: async () => {
      holder.__chargetDb = undefined;
      await client.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export function validateTestDatabaseUrl(raw: string): string {
  const url = new URL(raw);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || !/^[a-z0-9_]+_test$/.test(url.pathname.slice(1))) {
    throw new Error('TEST_DATABASE_URL must target a loopback database whose name ends in _test.');
  }
  if (process.env.DATABASE_URL) {
    const production = new URL(process.env.DATABASE_URL);
    if (url.host === production.host && url.pathname === production.pathname) {
      throw new Error('TEST_DATABASE_URL must not target DATABASE_URL.');
    }
  }
  return raw;
}

async function createPostgresTestDb(raw: string): Promise<BillingTestDb> {
  const url = validateTestDatabaseUrl(raw);
  const namespace = `billing_test_${randomUUID().replaceAll('-', '')}`;
  const admin = postgres(url, { prepare: false, max: 1 });
  const client = postgres(url, { prepare: false, max: 6, connection: { search_path: namespace } });
  const holder = globalThis as unknown as { __chargetDb?: unknown };
  try {
    await admin.unsafe(`create schema "${namespace}"`);
    const files = fs.readdirSync(path.join(process.cwd(), 'drizzle')).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      // Historical migrations explicitly qualify public; redirect those exact
      // identifiers to this suite's schema without touching the source files.
      const migration = fs.readFileSync(path.join(process.cwd(), 'drizzle', file), 'utf8')
        .replaceAll('"public".', `"${namespace}".`).replaceAll('public.', `${namespace}.`);
      for (const statement of migration.split('--> statement-breakpoint')) {
        if (statement.trim()) await client.unsafe(statement);
      }
    }
    const testDb = drizzlePostgres(client, { schema }) as unknown as BillingTestDb['db'];
    holder.__chargetDb = testDb;
    return { db: testDb, cleanup: async () => {
      holder.__chargetDb = undefined;
      await client.end();
      await admin.unsafe(`drop schema "${namespace}" cascade`);
      await admin.end();
    } };
  } catch (error) {
    await client.end();
    await admin.unsafe(`drop schema if exists "${namespace}" cascade`);
    await admin.end();
    throw error;
  }
}

export const TEST_USER_ID = "00000000-0000-4000-8000-00000000aa01";
export const TEST_ORG_ID = "00000000-0000-4000-8000-00000000aa02";

export const CREEM_PRODUCTS = {
  "starter:month": "prod_starter_month",
  "starter:quarter": "prod_starter_quarter",
  "starter:year": "prod_starter_year",
  "growth:month": "prod_growth_month",
  "growth:quarter": "prod_growth_quarter",
  "growth:year": "prod_growth_year",
} as const;

export function withCreemProducts(): void {
  process.env.CREEM_API_KEY = process.env.CREEM_API_KEY ?? "creem_test_key";
  process.env.CREEM_PRODUCT_STARTER_MONTH = CREEM_PRODUCTS["starter:month"];
  process.env.CREEM_PRODUCT_STARTER_QUARTER = CREEM_PRODUCTS["starter:quarter"];
  process.env.CREEM_PRODUCT_STARTER_YEAR = CREEM_PRODUCTS["starter:year"];
  process.env.CREEM_PRODUCT_GROWTH_MONTH = CREEM_PRODUCTS["growth:month"];
  process.env.CREEM_PRODUCT_GROWTH_QUARTER = CREEM_PRODUCTS["growth:quarter"];
  process.env.CREEM_PRODUCT_GROWTH_YEAR = CREEM_PRODUCTS["growth:year"];
}
