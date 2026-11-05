import crypto from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(crypto.scrypt);

function getKey(): Buffer {
  const configured = process.env.ENCRYPTION_KEY;
  const productionRuntime =
    process.env.STRIPE_MODE === "live" ||
    (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build");
  if (productionRuntime && (!configured || Buffer.byteLength(configured) < 32)) {
    throw new Error("ENCRYPTION_KEY must be configured with at least 32 bytes outside local development");
  }
  const secret = configured ?? "charget-dev-insecure-key-change-me";
  return crypto.createHash("sha256").update(secret).digest();
}

/** AES-256-GCM encrypt. Output: base64(iv).base64(tag).base64(ciphertext) */
export function encrypt(plaintext: string, aad?: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  if (aad) cipher.setAAD(Buffer.from(aad, "utf8"));
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("base64"), tag.toString("base64"), enc.toString("base64")].join(".");
}

export function decrypt(payload: string, aad?: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !dataB64) throw new Error("Invalid encrypted payload");
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), Buffer.from(ivB64, "base64"));
  if (aad) decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}

/** HMAC-signed unsubscribe token: base64url(payload).sig */
function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function hmac(data: string): string {
  return crypto.createHmac("sha256", getKey()).update(data).digest("base64url");
}

export function signToken(payload: object, expiresInMs?: number): string {
  const value = expiresInMs
    ? { ...payload, exp: Date.now() + expiresInMs }
    : payload;
  const body = b64url(Buffer.from(JSON.stringify(value), "utf8"));
  return `${body}.${hmac(body)}`;
}

export function verifyToken<T>(token: string): T | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = hmac(body);
  if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp?: number };
    if (typeof payload.exp === "number" && payload.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/** scrypt password hashing for signup. Format: base64(salt):base64(hash). */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt.toString("base64")}:${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltB64, hashB64] = stored.split(":");
  if (!saltB64 || !hashB64) return false;
  const hash = (await scryptAsync(password, Buffer.from(saltB64, "base64"), 64)) as Buffer;
  const expected = Buffer.from(hashB64, "base64");
  return hash.length === expected.length && crypto.timingSafeEqual(hash, expected);
}

/** Store only a digest for bearer-like tokens. */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Deterministic, keyed identifier hash for logs and rate-limit fields. */
export function hashIdentifier(value: string): string {
  return crypto.createHmac("sha256", getKey()).update(value).digest("hex");
}
