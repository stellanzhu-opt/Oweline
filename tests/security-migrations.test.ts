import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const migrationDir = path.join(process.cwd(), "drizzle");
const stripeProjectionMigration = "0022_stripe_merchant_event_projection.sql";
const casesMigration = "0025_receivable_cases.sql";
const taskMigration = "0028_receivables_tasks_alerts.sql";
let dataDir: string;
let client: PGlite;

describe("security migrations on a fresh PostgreSQL database", () => {
  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "charget-migrations-"));
    client = new PGlite(dataDir);
    const files = fs.readdirSync(migrationDir).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files) {
      if (file === stripeProjectionMigration) {
        await client.exec(`insert into stripe_events (event_id, type, processed_at)
          values ('evt_legacy_paid', 'invoice.paid', now())`);
      }
      if (file === casesMigration) {
        await client.exec(`
          with new_user as (
            insert into users (email, email_normalized) values ('legacy-case@example.com', 'legacy-case@example.com') returning id
          ), new_org as (
            insert into orgs (name, brand_name, reply_to_email, owner_user_id)
            select 'Legacy case', 'Legacy case', 'legacy-case@example.com', id from new_user returning id
          ), new_connection as (
            insert into stripe_connections (org_id, status)
            select id, 'active' from new_org returning id
          ), new_customer as (
            insert into customers (connection_id, email)
            select id, 'legacy-customer@example.com' from new_connection returning id, connection_id
          ), new_invoice as (
            insert into invoices (connection_id, customer_id, stripe_invoice_id, amount_due, amount_remaining, due_date, promised_payment_date)
            select connection_id, id, 'in_legacy_case', 500, 500, now(), now() + interval '2 days'
            from new_customer returning id, promised_payment_date
          )
          insert into call_outcomes (invoice_id, outcome, promised_date, note)
          select id, 'promised', promised_payment_date, 'Existing telephone record' from new_invoice
        `);
      }
      if (file === taskMigration) {
        await client.exec(`insert into receivable_tasks (org_id, connection_id, invoice_id, case_id, task_type, status, due_at)
          select c.org_id, c.connection_id, c.invoice_id, c.id, 'promise_followup', 'open', c.due_at
          from receivable_cases c join invoices i on i.id = c.invoice_id where i.stripe_invoice_id = 'in_legacy_case'`);
      }
      await client.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
    }
  }, 30_000);

  afterAll(async () => {
    await client?.close();
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("retains legacy phone evidence without treating it as verified payment", async () => {
    const result = await client.query(`
      select c.kind, c.status, c.source, c.amount, c.baseline_paid, e.source as event_source
      from receivable_cases c join receivable_case_events e on e.case_id = c.id
      join invoices i on i.id = c.invoice_id where i.stripe_invoice_id = 'in_legacy_case'
    `);
    expect(result.rows).toEqual([
      { kind: "promise", status: "active", source: "phone", amount: null, baseline_paid: null, event_source: "import" },
    ]);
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

  it("keeps existing case tasks available after the task and alert migration", async () => {
    const result = await client.query(`
      select t.task_type, t.status, t.version, t.assigned_to, t.completed_at
      from receivable_tasks t join invoices i on i.id = t.invoice_id
      where i.stripe_invoice_id = 'in_legacy_case'
    `);
    expect(result.rows).toEqual([{ task_type: "promise_followup", status: "open", version: 0, assigned_to: null, completed_at: null }]);
  });

  it("creates the workbench registries with idempotent telemetry", async () => {
    const tables = await client.query<{ table_name: string }>(`
      select table_name from information_schema.tables
      where table_schema = 'public'
        and table_name in ('receivable_reviews', 'receivables_product_events', 'recovery_links')
      order by table_name
    `);
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      "receivable_reviews", "receivables_product_events", "recovery_links",
    ]);
    const insert = `
      insert into receivables_product_events (event, dedupe_key)
      values ('demo_viewed', 'migration-test')
      on conflict (dedupe_key) do nothing returning id
    `;
    expect((await client.query(insert)).rows).toHaveLength(1);
    expect((await client.query(insert)).rows).toHaveLength(0);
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

  it("upgrades existing Stripe ledger entries and keeps them outside the new queue", async () => {
    await client.exec(fs.readFileSync(path.join(migrationDir, stripeProjectionMigration), "utf8"));
    const { rows } = await client.query(`select connection_id, next_attempt_at, processed_at is not null as processed
      from stripe_events where event_id = 'evt_legacy_paid'`);
    expect(rows).toEqual([{ connection_id: null, next_attempt_at: null, processed: true }]);
    const indexes = await client.query<{ indexname: string }>(`select indexname from pg_indexes
      where schemaname = 'public' and indexname in ('stripe_events_connection_idx', 'stripe_events_due_idx')
      order by indexname`);
    expect(indexes.rows.map(({ indexname }) => indexname)).toEqual(["stripe_events_connection_idx", "stripe_events_due_idx"]);
  });

  it("accepts the new reminder states and leaves legacy provider approvals unscoped", async () => {
    const migration = "0023_receivables_reminder_safety.sql";
    await client.exec(fs.readFileSync(path.join(migrationDir, migration), "utf8"));
    const states = await client.query(`select 'unknown'::failure_category as failure, 'manual_sent'::dunning_status as status`);
    expect(states.rows).toEqual([{ failure: "unknown", status: "manual_sent" }]);
    const provider = await client.query(`select count(*)::int as scoped from email_provider_accounts where receivables_approval is not null`);
    expect(provider.rows).toEqual([{ scoped: 0 }]);
  });
});

