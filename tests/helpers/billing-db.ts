import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as schema from "@/db/schema";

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
