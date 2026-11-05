import crypto from "node:crypto";
import fs from "node:fs";
import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL?.trim();
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const passwordFile = process.env.ADMIN_PASSWORD_FILE?.trim();

/**
 * The password is read from a protected file or the environment. It is never
 * accepted as a command line argument, so it cannot leak through the process
 * list or a shell history entry.
 */
function resolvePassword() {
  if (passwordFile) {
    try {
      return fs.readFileSync(passwordFile, "utf8").trim();
    } catch {
      console.error(`cannot read ADMIN_PASSWORD_FILE: ${passwordFile}`);
      process.exit(1);
    }
  }
  return process.env.ADMIN_PASSWORD ?? "";
}

const password = resolvePassword();

if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
if (!email || password.length < 12) {
  console.error("ADMIN_EMAIL and ADMIN_PASSWORD (or ADMIN_PASSWORD_FILE) with 12+ chars are required");
  process.exit(1);
}

const salt = crypto.randomBytes(16);
const passwordHash = `${salt.toString("base64")}:${crypto.scryptSync(password, salt, 64).toString("base64")}`;

const sql = postgres(databaseUrl, { prepare: false, max: 1 });

try {
  await sql.begin(async (tx) => {
    const [user] = await tx`
      insert into users
        (email, email_normalized, name, password_hash, email_verified_at, role, status)
      values
        (${email}, ${email}, 'Oweline Operator', ${passwordHash}, now(), 'admin', 'active')
      on conflict (email_normalized) do update set
        password_hash = excluded.password_hash,
        email_verified_at = now(),
        role = 'admin',
        status = 'active',
        session_version = users.session_version + 1
      returning id
    `;

    const [org] = await tx`
      insert into orgs
        (owner_user_id, name, brand_name, reply_to_email, reply_to_verified_at, sending_status)
      values
        (${user.id}, 'Oweline Operator', 'Oweline', ${email}, now(), 'active')
      on conflict (owner_user_id) do update set
        brand_name = 'Oweline',
        sending_status = 'active'
      returning id
    `;

    await tx`
      insert into plans_billing
        (user_id, plan, status, current_period_end, trial_ends_at, billing_source)
      values
        (${user.id}, 'scale', 'active', '2099-12-31T00:00:00Z', null, 'platform_admin')
      on conflict (user_id) do update set
        plan = 'scale',
        status = 'active',
        current_period_end = '2099-12-31T00:00:00Z',
        trial_ends_at = null,
        billing_hold = false,
        cancel_at_period_end = false,
        billing_source = 'platform_admin'
    `;

    console.log(`admin ready: ${email} (user=${user.id}, org=${org.id})`);
  });
} finally {
  await sql.end();
}
