import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const migrationDir = path.join(process.cwd(), "drizzle");
let dataDir: string;
let client: PGlite;

describe("security migrations on a fresh PostgreSQL database", () => {
  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "charget-migrations-"));
    client = new PGlite(dataDir);
    const files = fs.readdirSync(migrationDir).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files) {
      await client.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
    }
  }, 30_000);

  afterAll(async () => {
    await client?.close();
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("retains trial eligibility after account deletion", async () => {
    const column = await client.query<{ is_nullable: string }>(`
      select is_nullable
      from information_schema.columns
      where table_schema = 'public' and table_name = 'trial_ledger' and column_name = 'user_id'
    `);
    expect(column.rows[0]?.is_nullable).toBe("YES");
    const constraint = await client.query<{ confdeltype: string }>(`
      select confdeltype
      from pg_constraint
      where conname = 'trial_ledger_user_id_users_id_fk'
    `);
    expect(constraint.rows[0]?.confdeltype).toBe("n");
  });

  it("creates concurrency guards for auth tokens and checkout sessions", async () => {
    const indexes = await client.query<{ indexname: string }>(`
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and indexname in ('auth_tokens_user_purpose_active_uq', 'checkout_sessions_org_open_uq')
      order by indexname
    `);
    expect(indexes.rows.map((row) => row.indexname)).toEqual([
      "auth_tokens_user_purpose_active_uq",
      "checkout_sessions_org_open_uq",
    ]);
  });

  it("binds external accounts to users and enforces one provider subject", async () => {
    const constraint = await client.query<{ confdeltype: string }>(`
      select confdeltype
      from pg_constraint
      where conname = 'accounts_user_id_users_id_fk'
    `);
    expect(constraint.rows[0]?.confdeltype).toBe("c");
    const indexes = await client.query<{ indexname: string }>(`
      select indexname
      from pg_indexes
      where schemaname = 'public'
        and indexname = 'accounts_provider_account_uq'
    `);
    expect(indexes.rows.map((row) => row.indexname)).toEqual(["accounts_provider_account_uq"]);
  });

  it("creates P2 transport tables and account-scoped provider events", async () => {
    const tables = await client.query<{ table_name: string }>(`
      select table_name
      from information_schema.tables
      where table_schema = 'public'
        and table_name in (
          'mailbox_smtp_credentials',
          'org_email_transport_entitlements',
          'byo_esp_contracts',
          'byo_esp_connections'
        )
      order by table_name
    `);
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      "byo_esp_connections",
      "byo_esp_contracts",
      "mailbox_smtp_credentials",
      "org_email_transport_entitlements",
    ]);
    const columns = await client.query<{ column_name: string }>(`
      select column_name
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'provider_events'
        and column_name in ('status', 'attempts', 'next_attempt_at')
      order by column_name
    `);
    expect(columns.rows.map((row) => row.column_name)).toEqual([
      "attempts",
      "next_attempt_at",
      "status",
    ]);
  });
  it("keeps the repair migrations idempotent", async () => {
    await client.exec(fs.readFileSync(path.join(migrationDir, "0004_retain_trial_ledger.sql"), "utf8"));
    await client.exec(fs.readFileSync(path.join(migrationDir, "0005_security_concurrency_indexes.sql"), "utf8"));
    const constraint = await client.query<{ confdeltype: string }>(`
      select confdeltype
      from pg_constraint
      where conname = 'trial_ledger_user_id_users_id_fk'
    `);
    expect(constraint.rows[0]?.confdeltype).toBe("n");
  });
});

