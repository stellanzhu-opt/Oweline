#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const TARGET_VARIABLES = Object.freeze([
  "AUTH_MAIL_MODE",
  "AUTH_FROM",
  "AUTH_RESEND_API_KEY",
  "AUTH_MAIL_DAILY_BUDGET",
  "TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET",
]);
const ENV_FILES = Object.freeze([
  ".env",
  ".env.local",
  ".env.development",
  ".env.development.local",
  ".env.local.txt",
]);
const EXPECTED_AUTH_DOMAIN = "auth.oweline.com";

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function textValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

function parseAuthFrom(value) {
  const raw = textValue(value);
  const angleMatch = raw.match(/<([^<>]+)>\s*$/);
  const address = (angleMatch ? angleMatch[1] : raw).trim();
  const match = address.match(/^([^\s@<>]+)@([^\s@<>]+)$/);
  if (!match) return { valid: false, reason: "invalid_address" };
  const domain = match[2].toLowerCase();
  if (domain !== EXPECTED_AUTH_DOMAIN) {
    return { valid: false, reason: "unexpected_domain", domain };
  }
  return { valid: true, reason: "ok", domain };
}

function scanEnvText(text, key) {
  const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/);
  const result = {
    count: 0,
    exactLineStart: 0,
    leadingWhitespace: 0,
    exportPrefix: 0,
    spaceBeforeEquals: 0,
  };
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tolerant = new RegExp(`^\\s*(?:export\\s+)?(${escapedKey})\\s*=`);
  const exact = new RegExp(`^${escapedKey}=`);
  for (const line of lines) {
    if (!tolerant.test(line)) continue;
    result.count += 1;
    if (exact.test(line)) result.exactLineStart += 1;
    if (/^\s+/.test(line)) result.leadingWhitespace += 1;
    if (/^\s*export\s+/.test(line)) result.exportPrefix += 1;
    if (new RegExp(`^\\s*(?:export\\s+)?${escapedKey}\\s+=`).test(line)) {
      result.spaceBeforeEquals += 1;
    }
  }
  return result;
}

function inspectAuthEnv({ combinedEnv = {}, processEnv = {}, loadedEnvFiles = [] }) {
  const files = loadedEnvFiles.map((entry, priority) => ({
    path: String(entry.path || "unknown"),
    env: entry.env || {},
    priority,
  }));

  const rows = TARGET_VARIABLES.map((name) => {
    const processPresent = hasOwn(processEnv, name);
    const fileMatches = files.filter((file) => hasOwn(file.env, name));
    const present = hasOwn(combinedEnv, name) && combinedEnv[name] !== undefined;
    const value = present ? combinedEnv[name] : undefined;
    const nonEmpty = Boolean(textValue(value));
    const source = processPresent
      ? "process environment"
      : fileMatches[0]?.path || "missing";
    const overridden = processPresent
      ? fileMatches.length > 0
      : fileMatches.length > 1;

    let formatValid = false;
    let note = "missing";
    if (name === "AUTH_MAIL_MODE") {
      const mode = textValue(value).toLowerCase();
      formatValid = !present || mode === "mock" || mode === "live";
      note = present ? mode || "empty" : "unset; auto mode";
    } else if (name === "AUTH_FROM") {
      const parsed = parseAuthFrom(value);
      formatValid = parsed.valid;
      note = parsed.valid ? `domain=${parsed.domain}` : parsed.reason;
    } else if (name === "AUTH_MAIL_DAILY_BUDGET") {
      formatValid = nonEmpty && /^\d+$/.test(textValue(value)) && Number(value) > 0;
      note = formatValid ? "positive_integer" : present ? "not_positive_integer" : "missing";
    } else {
      formatValid = nonEmpty && !/\s/.test(textValue(value));
      note = formatValid ? "present_no_whitespace" : present ? "invalid_format" : "missing";
    }

    return {
      name,
      source,
      present,
      nonEmpty,
      formatValid,
      overridden,
      note,
    };
  });

  const envValue = (name) => textValue(combinedEnv[name]);
  const configuredMode = envValue("AUTH_MAIL_MODE").toLowerCase();
  const fromParsed = parseAuthFrom(envValue("AUTH_FROM"));
  const keyPresent = Boolean(envValue("AUTH_RESEND_API_KEY"));
  const budgetValid = /^\d+$/.test(envValue("AUTH_MAIL_DAILY_BUDGET")) && Number(envValue("AUTH_MAIL_DAILY_BUDGET")) > 0;
  const effectiveMode = configuredMode === "mock" || configuredMode === "live"
    ? configuredMode
    : !configuredMode && fromParsed.valid && keyPresent
      ? "live"
      : configuredMode
        ? "invalid"
        : "mock";

  const authMailReady =
    effectiveMode === "live" && fromParsed.valid && keyPresent && budgetValid;
  const overallPass = rows.every((row) => row.formatValid) && authMailReady;

  return { rows, effectiveMode, authMailReady, overallPass };
}

function encodingLabel(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return "UTF-8 BOM";
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return "UTF-16 LE BOM";
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) return "UTF-16 BE BOM";
  return "UTF-8/ANSI no BOM";
}

function readDiagnostics(projectDir, relativePath) {
  const fullPath = path.resolve(projectDir, relativePath);
  if (!fs.existsSync(fullPath)) return null;
  const buffer = fs.readFileSync(fullPath);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let utf8Valid = true;
  let text = "";
  try {
    text = decoder.decode(buffer);
  } catch {
    utf8Valid = false;
    text = buffer.toString("utf8");
  }
  return {
    path: relativePath,
    bytes: buffer.length,
    encoding: encodingLabel(buffer),
    utf8Valid,
    variables: Object.fromEntries(
      TARGET_VARIABLES.map((name) => [name, scanEnvText(text, name)]),
    ),
  };
}

function loadDevelopmentEnv(projectDir) {
  const nextRequire = createRequire(require.resolve("next/package.json"));
  const { loadEnvConfig } = nextRequire("@next/env");
  const processSnapshot = Object.fromEntries(
    TARGET_VARIABLES.map((name) => [name, hasOwn(process.env, name) ? process.env[name] : undefined]),
  );
  const processPresence = Object.fromEntries(
    TARGET_VARIABLES.filter((name) => hasOwn(process.env, name)).map((name) => [name, processSnapshot[name]]),
  );
  const result = loadEnvConfig(
    projectDir,
    true,
    { info() {}, error() {} },
    true,
  );
  return { result, processPresence };
}

function printTable(rows) {
  const header = [
    "Variable",
    "Source",
    "Present",
    "NonEmpty",
    "Format",
    "Overridden",
    "Note",
  ];
  console.log(header.join("\t"));
  for (const row of rows) {
    console.log([
      row.name,
      row.source,
      row.present ? "yes" : "no",
      row.nonEmpty ? "yes" : "no",
      row.formatValid ? "pass" : "fail",
      row.overridden ? "yes" : "no",
      row.note,
    ].join("\t"));
  }
}

function main() {
  const projectDir = process.cwd();
  const packagePath = path.join(projectDir, "package.json");
  if (!fs.existsSync(packagePath)) {
    console.error("FAIL: package.json not found in the current directory.");
    process.exitCode = 1;
    return;
  }

  console.log(`Next.js project root: ${projectDir}`);
  console.log("File inventory (existence only; contents are not printed):");
  for (const file of ENV_FILES) {
    const fullPath = path.join(projectDir, file);
    const exists = fs.existsSync(fullPath);
    const size = exists ? fs.statSync(fullPath).size : 0;
    console.log(`${file}: ${exists ? `exists (${size} bytes)` : "missing"}`);
  }

  const { result, processPresence } = loadDevelopmentEnv(projectDir);
  const loadedEnvFiles = result.loadedEnvFiles || [];
  const inspection = inspectAuthEnv({
    combinedEnv: result.combinedEnv || {},
    processEnv: processPresence,
    loadedEnvFiles,
  });

  console.log("\nLoaded environment files in Next.js precedence order:");
  if (loadedEnvFiles.length === 0) {
    console.log("- none");
  } else {
    for (const file of loadedEnvFiles) console.log(`- ${file.path}`);
  }

  console.log("\nFinal development environment snapshot:");
  printTable(inspection.rows);
  console.log(`Effective AUTH_MAIL_MODE: ${inspection.effectiveMode}`);
  console.log(`Authentication mail ready: ${inspection.authMailReady ? "yes" : "no"}`);

  console.log("\nRestricted syntax diagnostics:");
  for (const file of loadedEnvFiles) {
    const diagnostics = readDiagnostics(projectDir, file.path);
    if (!diagnostics) continue;
    const found = TARGET_VARIABLES.filter((name) => diagnostics.variables[name].count > 0);
    console.log(`${diagnostics.path}: encoding=${diagnostics.encoding}; utf8=${diagnostics.utf8Valid ? "pass" : "fail"}; target_variables=${found.length}`);
    for (const name of found) {
      const d = diagnostics.variables[name];
      console.log(`${name}: count=${d.count}; exact_line_start=${d.exactLineStart}; leading_whitespace=${d.leadingWhitespace}; export_prefix=${d.exportPrefix}; space_before_equals=${d.spaceBeforeEquals}; duplicate=${d.count > 1 ? "yes" : "no"}`);
    }
  }

  const liveMode = inspection.effectiveMode === "live";
  const liveComplete = liveMode && inspection.rows.find((row) => row.name === "AUTH_FROM")?.formatValid
    && inspection.rows.find((row) => row.name === "AUTH_RESEND_API_KEY")?.formatValid;
  console.log(`Live-mode credential completeness: ${liveMode ? (liveComplete ? "pass" : "fail") : "not applicable"}`);
  console.log("Runtime note: this is a fresh Next.js development environment snapshot. It does not inspect or reload an already-running dev server.");

  if (!inspection.overallPass) {
    console.log("Result: FAIL");
    process.exitCode = 1;
  } else {
    console.log("Result: PASS");
  }
}

if (require.main === module) main();

module.exports = {
  EXPECTED_AUTH_DOMAIN,
  TARGET_VARIABLES,
  inspectAuthEnv,
  parseAuthFrom,
  scanEnvText,
};