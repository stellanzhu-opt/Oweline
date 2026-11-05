#!/usr/bin/env node
/**
 * Authenticated encryption for database dumps.
 *
 * Container format (binary):
 *   magic "OWBK1" | version | salt (16) | iv (12) | auth tag (16) | ciphertext
 *
 * The key file holds a passphrase. The AES-256-GCM key is derived with
 * scrypt and the per-file salt. GCM provides integrity: a truncated or
 * tampered container fails to decrypt, so file size alone never proves that
 * a backup is complete.
 *
 * A sidecar manifest records the ciphertext digest, the plaintext digest and
 * the key id (a non-secret fingerprint). Restores verify the manifest, the
 * ciphertext digest, the GCM tag and the plaintext digest.
 *
 * Every payload is processed as a stream. The peak memory cost is the
 * scrypt working set (about 32 MiB) plus a fixed number of 64 KiB buffers,
 * independent of the dump size. A 2 GiB host that also runs the web app and
 * PostgreSQL cannot afford to hold a whole dump in memory.
 *
 * Usage:
 *   backup-crypto.mjs encrypt --key-file K --in FILE --out FILE.enc --manifest FILE.json [--source NAME]
 *   backup-crypto.mjs decrypt --key-file K --in FILE.enc --out FILE [--manifest FILE.json]
 *   backup-crypto.mjs verify  --key-file K --in FILE.enc --manifest FILE.json
 *   backup-crypto.mjs keyid   --key-file K
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform, Writable } from "node:stream";

const MAGIC = Buffer.from("OWBK1");
const VERSION = 1;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + SALT_BYTES + IV_BYTES + TAG_BYTES;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

function fail(message) {
  console.error(JSON.stringify({ ok: false, error: message }));
  process.exit(1);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) fail(`missing value for --${key}`);
      args[key] = next;
      i++;
    } else {
      args._.push(token);
    }
  }
  return args;
}

function readKey(keyFile) {
  if (!keyFile) fail("--key-file is required");
  let raw;
  try {
    raw = fs.readFileSync(keyFile, "utf8").trim();
  } catch {
    fail(`cannot read key file: ${keyFile}`);
  }
  if (raw.length < 32) fail("key file content must be at least 32 characters");
  return raw;
}

function deriveKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32, SCRYPT);
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function keyId(passphrase) {
  return sha256(passphrase).slice(0, 16);
}

/** Streams a file through SHA-256 without holding it in memory. */
async function sha256File(path) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(path), hash);
  return hash.digest("hex");
}

/** A pass-through that digests and counts the bytes it forwards. */
function countingTap(hash) {
  const state = { bytes: 0 };
  const tap = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      state.bytes += chunk.length;
      callback(null, chunk);
    },
  });
  tap.state = state;
  return tap;
}

async function readHeader(path) {
  const handle = await fs.promises.open(path, "r");
  const buffer = Buffer.alloc(HEADER_BYTES);
  const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0);
  await handle.close();
  if (bytesRead < HEADER_BYTES) fail("container is truncated");
  if (!buffer.subarray(0, MAGIC.length).equals(MAGIC)) fail("container magic does not match");
  const version = buffer[MAGIC.length];
  if (version !== VERSION) fail(`unsupported container version: ${version}`);
  let offset = MAGIC.length + 1;
  const salt = buffer.subarray(offset, offset + SALT_BYTES); offset += SALT_BYTES;
  const iv = buffer.subarray(offset, offset + IV_BYTES); offset += IV_BYTES;
  const tag = buffer.subarray(offset, offset + TAG_BYTES); offset += TAG_BYTES;
  return { salt, iv, tag };
}
async function encrypt(args) {
  const passphrase = readKey(args["key-file"]);
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  // The authentication tag is only known once the payload is encrypted, but
  // the header precedes the payload. Reserve the header space first and
  // patch the tag into it afterwards.
  const handle = fs.openSync(args.out, "w", 0o600);
  fs.writeSync(handle, Buffer.alloc(HEADER_BYTES), 0, HEADER_BYTES, 0);
  fs.closeSync(handle);

  const plainHash = crypto.createHash("sha256");
  const plainTap = countingTap(plainHash);
  const output = fs.createWriteStream(args.out, { flags: "r+", start: HEADER_BYTES, mode: 0o600 });
  await pipeline(fs.createReadStream(args.in), plainTap, cipher, output);

  const tag = cipher.getAuthTag();
  const header = Buffer.concat([MAGIC, Buffer.from([VERSION]), salt, iv, tag]);
  const patch = fs.openSync(args.out, "r+");
  fs.writeSync(patch, header, 0, header.length, 0);
  fs.closeSync(patch);

  const fileSize = (await fs.promises.stat(args.out)).size;
  const containerSha = await sha256File(args.out);
  const manifest = {
    format: "oweline-backup",
    version: VERSION,
    algorithm: "aes-256-gcm",
    kdf: "scrypt",
    createdAt: new Date().toISOString(),
    source: args.source ?? null,
    keyId: keyId(passphrase),
    plaintextBytes: plainTap.state.bytes,
    plaintextSha256: plainHash.digest("hex"),
    ciphertextBytes: fileSize - HEADER_BYTES,
    ciphertextSha256: containerSha,
  };
  if (args.manifest) fs.writeFileSync(args.manifest, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  console.log(JSON.stringify({ ok: true, action: "encrypt", out: args.out, manifest: manifest.ciphertextSha256 }));
}

function loadManifest(path) {
  if (!path) return null;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(path, "utf8"));
  } catch {
    fail(`cannot parse manifest: ${path}`);
  }
  if (parsed.format !== "oweline-backup") fail("unexpected manifest format");
  return parsed;
}

async function verify(args) {
  const passphrase = readKey(args["key-file"]);
  const manifest = loadManifest(args.manifest);
  const { salt, iv, tag } = await readHeader(args.in);
  const fileSize = (await fs.promises.stat(args.in)).size;

  const actualCiphertextSha = await sha256File(args.in);
  if (manifest?.ciphertextSha256 && manifest.ciphertextSha256 !== actualCiphertextSha) {
    fail(`ciphertext digest mismatch: expected ${manifest.ciphertextSha256}, got ${actualCiphertextSha}`);
  }
  if (manifest?.ciphertextBytes !== undefined && manifest.ciphertextBytes !== fileSize - HEADER_BYTES) {
    fail(`ciphertext size mismatch: expected ${manifest.ciphertextBytes}, got ${fileSize - HEADER_BYTES}`);
  }
  if (manifest?.keyId && manifest.keyId !== keyId(passphrase)) {
    fail(`manifest was produced with a different key (keyId ${manifest.keyId})`);
  }

  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  // The plaintext is produced by the decipher, so the digest tap has to run
  // after it. The sink always consumes the stream: a transform without a
  // consumer would stall the pipeline.
  const plainHash = crypto.createHash("sha256");
  const plainTap = countingTap(plainHash);
  const sink = args.out
    ? fs.createWriteStream(args.out, { mode: 0o600 })
    : new Writable({ write(_chunk, _encoding, callback) { callback(); } });
  const input = fs.createReadStream(args.in, { start: HEADER_BYTES });
  try {
    await pipeline(input, decipher, plainTap, sink);
  } catch {
    fail("authenticated decryption failed: the container is corrupted or the key is wrong");
  }

  const actualPlaintextSha = plainHash.digest("hex");
  if (manifest?.plaintextSha256 && manifest.plaintextSha256 !== actualPlaintextSha) {
    fail(`plaintext digest mismatch: expected ${manifest.plaintextSha256}, got ${actualPlaintextSha}`);
  }
  console.log(JSON.stringify({
    ok: true,
    action: args.out ? "decrypt" : "verify",
    plaintextBytes: plainTap.state.bytes,
    plaintextSha256: actualPlaintextSha,
    ciphertextSha256: actualCiphertextSha,
    keyId: keyId(passphrase),
  }));
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (command === "encrypt") await encrypt(args);
else if (command === "decrypt" || command === "verify") await verify(args);
else if (command === "keyid") {
  console.log(JSON.stringify({ ok: true, keyId: keyId(readKey(args["key-file"])) }));
} else {
  fail("unknown command: expected encrypt, decrypt, verify or keyid");
}