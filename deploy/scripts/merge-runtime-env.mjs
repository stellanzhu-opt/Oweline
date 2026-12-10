#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";

const ALLOWED_KEYS = new Set([
  "AUTH_GOOGLE_ID",
  "AUTH_GOOGLE_SECRET",
  "CREEM_WEBHOOK_SECRET",
  "RESEND_WEBHOOK_SECRET",
]);

function fail(message) {
  console.error(message);
  process.exit(1);
}

const [overlayPath, envPath] = process.argv.slice(2);
if (!overlayPath || !envPath) {
  fail("usage: merge-runtime-env.mjs <overlay-json> <env-file>");
}

let overlay;
try {
  overlay = JSON.parse(fs.readFileSync(overlayPath, "utf8"));
} catch {
  fail("runtime environment overlay is not valid JSON");
}

if (!overlay || Array.isArray(overlay) || typeof overlay !== "object") {
  fail("runtime environment overlay must be a JSON object");
}

const entries = Object.entries(overlay);
if (entries.length === 0) {
  fail("runtime environment overlay is empty");
}

for (const [key, value] of entries) {
  if (!ALLOWED_KEYS.has(key)) {
    fail(`runtime environment key is not allowed: ${key}`);
  }
  if (typeof value !== "string" || value.length === 0) {
    fail(`runtime environment value must be a non-empty string: ${key}`);
  }
  if (/[\u0000\r\n]/.test(value)) {
    fail(`runtime environment value contains an invalid control character: ${key}`);
  }
}

let current = "";
if (fs.existsSync(envPath)) {
  current = fs.readFileSync(envPath, "utf8");
}

let lines = current.replace(/\r\n/g, "\n").split("\n");
if (lines.at(-1) === "") lines.pop();

for (const [key, value] of entries) {
  const prefix = `${key}=`;
  const next = [];
  let written = false;
  for (const line of lines) {
    if (!line.startsWith(prefix)) {
      next.push(line);
      continue;
    }
    if (!written) {
      next.push(`${prefix}${value}`);
      written = true;
    }
  }
  if (!written) next.push(`${prefix}${value}`);
  lines = next;
}

fs.mkdirSync(path.dirname(envPath), { recursive: true, mode: 0o750 });
const temporary = `${envPath}.${process.pid}.tmp`;
fs.writeFileSync(temporary, `${lines.join("\n")}\n`, { mode: 0o600, flag: "wx" });
fs.renameSync(temporary, envPath);
fs.chmodSync(envPath, 0o600);

console.log(`runtime environment updated: ${entries.map(([key]) => key).join(", ")}`);
