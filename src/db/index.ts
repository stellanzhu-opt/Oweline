import { PGlite } from "@electric-sql/pglite";
import path from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema";
import { ensureDb } from "./seed";

const globalForDb = globalThis as unknown as { __chargetDb?: ReturnType<typeof createDb> };

function createDb() {
  const client = new PGlite(path.join(process.cwd(), ".pgdata"));
  return drizzle(client, { schema });
}

export const db = globalForDb.__chargetDb ?? createDb();
globalForDb.__chargetDb = db;

/** Ensure schema + demo data exist (no-op after first call in this process). */
export async function getReadyDb() {
  await ensureDb(db);
  return db;
}

