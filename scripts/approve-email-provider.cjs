#!/usr/bin/env node
"use strict";

const path = require("node:path");
const { createRequire } = require("node:module");

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  const provider = argument("--provider") || "resend";
  const role = argument("--role") || "merchant";
  const reference = argument("--reference");
  const orgId = argument("--org");
  const transport = argument("--transport");
  const maxConnections = Number(argument("--max-connections") || "1");
  if (!reference?.trim()) {
    throw new Error("--reference is required and must identify the written approval");
  }

  const nextRequire = createRequire(require.resolve("next/package.json"));
  const { loadEnvConfig } = nextRequire("@next/env");
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

  const databaseUrl = process.env.DATABASE_URL?.trim();
  let client;
  if (databaseUrl) {
    const postgres = require("postgres");
    client = postgres(databaseUrl, { prepare: false, max: 1 });
    const updated = await client`
      update email_provider_accounts
      set policy_status = 'approved',
          approval_reference = ${reference.trim()},
          approved_at = now(),
          reviewed_at = now(),
          enabled = true,
          updated_at = now()
      where provider = ${provider} and role = ${role}
      returning id
    `;
    if (updated.length !== 1) {
      throw new Error(`No provider account found for ${provider}/${role}`);
    }
    if (orgId && transport) {
      await client`
        insert into org_email_transport_entitlements
          (org_id, transport_kind, provider, status, contract_reference, max_connections)
        values
          (${orgId}, ${transport}, ${provider}, 'active', ${reference.trim()}, ${maxConnections})
        on conflict (org_id, transport_kind, provider) do update
        set status = 'active', contract_reference = excluded.contract_reference,
            max_connections = excluded.max_connections, updated_at = now()
      `;
    }
    await client.end();
  } else {
    const { PGlite } = require("@electric-sql/pglite");
    client = new PGlite(path.join(process.cwd(), ".pgdata"));
    const updated = await client.query(
      `update email_provider_accounts
       set policy_status = 'approved', approval_reference = $1,
           approved_at = now(), reviewed_at = now(), enabled = true, updated_at = now()
       where provider = $2 and role = $3
       returning id`,
      [reference.trim(), provider, role],
    );
    if (updated.rows.length !== 1) {
      throw new Error(`No provider account found for ${provider}/${role}`);
    }
    if (orgId && transport) {
      await client.query(
        `insert into org_email_transport_entitlements
           (org_id, transport_kind, provider, status, contract_reference, max_connections)
         values ($1, $2, $3, 'active', $4, $5)
         on conflict (org_id, transport_kind, provider) do update
         set status = 'active', contract_reference = excluded.contract_reference,
             max_connections = excluded.max_connections, updated_at = now()`,
        [orgId, transport, provider, reference.trim(), maxConnections],
      );
    }
    await client.close();
  }
  console.log(`Approved mail provider: ${provider}/${role}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "provider approval failed");
  process.exitCode = 1;
});
