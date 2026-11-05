#!/usr/bin/env node
/**
 * Print the migration connection string with the password attached.
 *
 * The password is read from PGPASSWORD and injected into the URL only when the
 * URL carries no credentials, so it never appears in a command line argument
 * or in a shell history entry. The result is written to stdout and captured
 * into an environment variable by the calling script.
 */
const url = process.env.DATABASE_URL?.trim() ?? "";
const password = process.env.PGPASSWORD?.trim();

if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
if (!password) {
  console.log(url);
  process.exit(0);
}
const credentials = /^(postgres(?:ql)?:\/\/[^:@/?#]+)(@)/.exec(url);
if (!credentials) {
  console.log(url);
  process.exit(0);
}
console.log(url.replace(credentials[0], `${credentials[1]}:${encodeURIComponent(password)}${credentials[2]}`));