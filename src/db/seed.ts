import type { PgliteDatabase } from "drizzle-orm/pglite";
import type { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import * as schema from "./schema";

export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
export const DEMO_ORG_ID = "00000000-0000-4000-8000-000000000002";
export const DEMO_CONN_ID = "00000000-0000-4000-8000-000000000003";

type DB = PgliteDatabase<typeof schema> & { $client: PGlite };

const globalForSeed = globalThis as unknown as { __chargetReady?: Promise<void> };

export function ensureDb(db: DB): Promise<void> {
  globalForSeed.__chargetReady ??= prepare(db);
  return globalForSeed.__chargetReady;
}

async function prepare(db: DB) {
  await ensureSchema(db);
  await runIncrementalMigrations(db);
  await seedDemoData(db);
  await ensureDemoPlanRow(db);
}

/**
 * The demo account must never resolve to the read-only tier (it powers the
 * local review build). Idempotent: runs on every boot and repairs existing DBs
 * that predate the plan state machine.
 */
async function ensureDemoPlanRow(db: DB) {
  const [row] = await db
    .select({ id: schema.plansBilling.id })
    .from(schema.plansBilling)
    .where(eq(schema.plansBilling.userId, DEMO_USER_ID))
    .limit(1);
  if (row) return;
  await db
    .insert(schema.plansBilling)
    .values({ userId: DEMO_USER_ID, plan: "free", status: "active" })
    .onConflictDoNothing();
}

/** Idempotent incremental migrations for existing databases (phase C onward). */
async function runIncrementalMigrations(db: DB) {
  const nc = await db.execute(sql`select to_regclass('public.notification_channels') as t`);
  const ncExists = (nc.rows?.[0] as { t: string | null } | undefined)?.t;
  if (!ncExists) {
    const stmts = fs.readFileSync(path.join(process.cwd(), "drizzle", "0001_phase_c.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts);
  }
  const co = await db.execute(sql`select to_regclass('public.call_outcomes') as t`);
  const coExists = (co.rows?.[0] as { t: string | null } | undefined)?.t;
  if (!coExists) {
    const stmts2 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0002_v1_2.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts2);
  }
}

async function ensureSchema(db: DB) {
  const res = await db.execute(sql`select to_regclass('public.orgs') as t`);
  const exists = (res.rows?.[0] as { t: string | null } | undefined)?.t;
  if (exists) return;
  const dir = path.join(process.cwd(), "drizzle");
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  if (files.length === 0) throw new Error("No migration SQL found. Run: pnpm db:generate");
  for (const f of files) {
    const stmts = fs.readFileSync(path.join(dir, f), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts);
  }
  return;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function seedDemoData(db: DB) {
  const orgs = await db.select({ id: schema.orgs.id }).from(schema.orgs).limit(1);
  if (orgs.length > 0) return;

  const rand = mulberry32(42);
  const day = 86_400_000;
  const now = Date.now();

  await db.insert(schema.users).values({ id: DEMO_USER_ID, email: "demo@charget.app", name: "Demo Founder" }).onConflictDoNothing();
  await db.insert(schema.orgs).values({
    id: DEMO_ORG_ID,
    ownerUserId: DEMO_USER_ID,
    name: "Demo Co",
    brandName: "Demo Co",
    replyToEmail: "billing@democo.com",
  });
  await db.insert(schema.stripeConnections).values({
    id: DEMO_CONN_ID,
    orgId: DEMO_ORG_ID,
    stripeAccountId: "acct_1DemoMerchant",
    scope: "read_only",
    status: "active",
    lastSyncAt: new Date(now - 2 * 3600_000),
  }).onConflictDoNothing();

  const customerSeed = [
    ["Acme Robotics", "ap@acmerobotics.com"], ["Brightline Studio", "finance@brightline.studio"],
    ["Cedar & Pine LLC", "ap@cedarpine.com"], ["Delta Analytics", "accounts@deltaanalytics.io"],
    ["Evergreen Consulting", "billing@evergreen.co"], ["Foxglove Media", "ap@foxglove.media"],
    ["Granite Works", "finance@graniteworks.com"], ["Halcyon Labs", "ap@halcyonlabs.ai"],
    ["Ironbark Software", "ar@ironbark.dev"], ["Juniper Freight", "ap@juniperfreight.com"],
  ] as const;

  const customers = await db
    .insert(schema.customers)
    .values(customerSeed.map(([name, email], i) => ({
      connectionId: DEMO_CONN_ID,
      stripeCustomerId: `cus_demo_${String(i + 1).padStart(3, "0")}`,
      email,
      name,
      billingContacts: i % 3 === 0 ? ["cfo@" + email.split("@")[1]] : [],
    })))
    .returning({ id: schema.customers.id });

  const declineCodes = ["generic_decline", "insufficient_funds", "expired_card", "do_not_honor", "card_lost"];
  const invoiceRows: (typeof schema.invoices.$inferInsert)[] = [];
  for (let i = 0; i < 40; i++) {
    const createdAgo = 5 + Math.floor(rand() * 95); // 5..100 days ago
    const createdAt = new Date(now - createdAgo * day);
    const dueDate = new Date(createdAt.getTime() + 14 * day);
    const customer = customers[i % customers.length];
    const amount = (150 + Math.floor(rand() * 20) * 125) * 100; // $150..$2,525
    // ~55% paid; open invoices skew older so all aging buckets are populated
    const paid = rand() < 0.55 || createdAgo < 12;
    invoiceRows.push({
      connectionId: DEMO_CONN_ID,
      stripeInvoiceId: `in_demo_${String(i + 1).padStart(4, "0")}`,
      customerId: customer.id,
      amountDue: amount,
      amountPaid: paid ? amount : 0,
      status: paid ? "paid" : "open",
      dueDate,
      hostedUrl: `https://invoice.stripe.com/i/acct_demo/test_${i + 1}`,
      paidAt: paid ? new Date(dueDate.getTime() - Math.floor(rand() * 5) * day) : null,
      createdAtStripe: createdAt,
    });
  }
  const invoices = await db.insert(schema.invoices).values(invoiceRows).returning({ id: schema.invoices.id, status: schema.invoices.status, createdAtStripe: schema.invoices.createdAtStripe });

  const open = invoices.filter((i) => i.status === "open");
  const failureTargets = open.slice(0, Math.min(10, open.length));
  const failures: (typeof schema.paymentFailures.$inferInsert)[] = [];
  failureTargets.forEach((inv, idx) => {
    const stripeAuto = idx % 3 === 0; // ~1/3 already recovered by Stripe
    failures.push({
      connectionId: DEMO_CONN_ID,
      invoiceId: inv.id,
      declineCode: declineCodes[idx % declineCodes.length],
      failureCategory: "soft", // corrected below via classify at event time; seed uses mapping
      occurredAt: new Date(inv.createdAtStripe.getTime() + 1 * day),
      resolvedAt: stripeAuto ? new Date(inv.createdAtStripe.getTime() + 2 * day) : null,
      resolution: stripeAuto ? "stripe_auto" : null,
    });
  });
  if (failures.length) await db.insert(schema.paymentFailures).values(failures);

  // Fix seeded categories using the real classifier
  const { classifyDecline } = await import("@/lib/stripe/classify");
  for (const f of failures) {
    await db
      .update(schema.paymentFailures)
      .set({ failureCategory: classifyDecline(f.declineCode) })
      .where(sql`${schema.paymentFailures.invoiceId} = ${f.invoiceId} and ${schema.paymentFailures.resolution} is not distinct from ${f.resolution ?? null} and ${schema.paymentFailures.occurredAt} = ${f.occurredAt}`);
  }

  const { ensureDefaultRules } = await import("@/lib/dunning/rules");
  await ensureDefaultRules(DEMO_ORG_ID);
}



