/**
 * One-off admin account setup. Password is read from env at runtime and never
 * stored in code, git, or logs.
 *   $env:ADMIN_EMAIL="..."; $env:ADMIN_PASSWORD="..."; node scripts/setup-admin.cjs
 * Local embedded store only (.pgdata). Production admin is provisioned with the
 * same SQL against DATABASE_URL by the operator.
 */
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { PGlite } = require("@electric-sql/pglite");

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString("base64")}:${hash.toString("base64")}`;
}

async function main() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!email || !password) { console.error("Missing ADMIN_EMAIL or ADMIN_PASSWORD"); process.exit(1); }
  if (password.length < 12) { console.error("Password too short"); process.exit(1); }

  const db = new PGlite(path.join(process.cwd(), ".pgdata"));

  // Apply 0013 if not present (same idempotent check as seed.ts).
  const role = await db.query(`select 1 from information_schema.columns where table_schema='public' and table_name='users' and column_name='role' limit 1`);
  if (role.rows.length === 0) {
    const stmts = fs.readFileSync(path.join(process.cwd(), "drizzle", "0013_admin_analytics.sql"), "utf8");
    await db.exec(stmts);
    console.log("migration 0013 applied");
  }

  const passwordHash = hashPassword(password);
  const upsertUser = await db.query(
    `insert into users (email, email_normalized, name, password_hash, email_verified_at, role, status)
     values ($1, $1, 'Oweline Operator', $2, now(), 'admin', 'active')
     on conflict (email_normalized) do update
       set password_hash = excluded.password_hash,
           email_verified_at = now(),
           role = 'admin',
           status = 'active',
           session_version = users.session_version + 1
     returning id`,
    [email, passwordHash],
  );
  const userId = upsertUser.rows[0].id;

  const org = await db.query(
    `insert into orgs (owner_user_id, name, brand_name, reply_to_email, reply_to_verified_at, sending_status)
     values ($1, 'Oweline Operator', 'Oweline', $2, now(), 'active')
     on conflict (owner_user_id) do update set brand_name = 'Oweline'
     returning id`,
    [userId, email],
  );
  const orgId = org.rows[0].id;

  await db.query(
    `insert into plans_billing (user_id, plan, status, current_period_end)
     values ($1, 'scale', 'active', '2099-12-31T00:00:00Z')
     on conflict (user_id) do update
       set plan = 'scale', status = 'active', trial_ends_at = null,
           current_period_end = '2099-12-31T00:00:00Z',
           billing_hold = false, cancel_at_period_end = false`,
    [userId],
  );

  const existingConn = await db.query(`select 1 from stripe_connections where org_id = $1 limit 1`, [orgId]);
  if (existingConn.rows.length === 0) {
    await db.query(`insert into stripe_connections (org_id, status) values ($1, 'disconnected')`, [orgId]);
  }

  // Default dunning rules (same as ensureDefaultRules), idempotent on (org, category, offset_days).
  const templates = [
    ["invoice_unpaid", 0, "friendly"], ["invoice_unpaid", 7, "friendly"], ["invoice_unpaid", 14, "firm"], ["invoice_unpaid", 30, "final"],
    ["soft", 0, "friendly"], ["soft", 3, "friendly"], ["soft", 7, "firm"],
    ["expired", 0, "friendly"], ["expired", 3, "friendly"], ["expired", 7, "firm"],
    ["hard", 0, "friendly"],
  ];
  for (const [category, offsetDays, tone] of templates) {
    await db.query(
      `insert into dunning_rules (org_id, category, offset_days, tone, require_approval)
       values ($1, $2, $3, $4, true)
       on conflict do nothing`,
      [orgId, category, offsetDays, tone],
    );
  }

  await db.close();
  console.log(`admin ready: ${email} (user=${userId.slice(0, 8)}..., org=${orgId.slice(0, 8)}...)`);
}

main().catch((e) => { console.error(e); process.exit(1); });