import { eq } from "drizzle-orm";
import { db } from "@/db";
import { systemMailLog } from "@/db/schema";
import { hashIdentifier } from "@/lib/crypto";
import type { CreateEmailResponse } from "resend";

interface SystemMailInput {
  userId?: string;
  /** "auth" uses the dedicated authentication sender/key when configured. */
  channel?: "system" | "auth";
  to: string;
  subject: string;
  html: string;
  text?: string;
  template: string;
}

interface DevMail {
  id: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  template: string;
  sensitive: boolean;
  createdAt: Date;
}

type MailTransport =
  | { mode: "mock" }
  | { mode: "live"; apiKey: string; from: string };

export type AuthMailMode = "mock" | "live";

export type MailProviderFailureCode =
  | "provider_rejected"
  | "provider_missing_message_id"
  | "provider_unavailable";

export class MailProviderError extends Error {
  constructor(readonly code: MailProviderFailureCode) {
    super(code);
    this.name = "MailProviderError";
  }
}

const globalMail = globalThis as unknown as { __chargetDevMail?: DevMail[] };

export function getDevSystemMail(): DevMail[] {
  return globalMail.__chargetDevMail ?? [];
}

function rememberDevMail(mail: Omit<DevMail, "id" | "createdAt">) {
  const list = globalMail.__chargetDevMail ?? [];
  list.unshift({ ...mail, id: crypto.randomUUID(), createdAt: new Date() });
  globalMail.__chargetDevMail = list.slice(0, 50);
}

function envValue(
  env: Record<string, string | undefined>,
  key: string,
): string | undefined {
  return env[key]?.trim() || undefined;
}

/**
 * Authentication mail has its own mode and credentials. Setting both auth
 * credentials opts into live delivery even when AUTH_MAIL_MODE is omitted;
 * partial credentials fail closed rather than silently falling back to mock.
 */
export function resolveAuthMailTransport(
  env: Record<string, string | undefined> = process.env,
): MailTransport {
  const configured = envValue(env, "AUTH_MAIL_MODE")?.toLowerCase();
  if (configured && configured !== "mock" && configured !== "live") {
    throw new Error("AUTH_MAIL_MODE must be mock or live");
  }
  if (configured === "mock") return { mode: "mock" };

  const apiKey = envValue(env, "AUTH_RESEND_API_KEY");
  const from = envValue(env, "AUTH_FROM");
  const hasAnyCredential = Boolean(apiKey || from);
  if (configured === "live" || hasAnyCredential) {
    if (!apiKey) {
      throw new Error("AUTH_MAIL_MODE=live requires AUTH_RESEND_API_KEY");
    }
    if (!from) {
      throw new Error("AUTH_MAIL_MODE=live requires AUTH_FROM");
    }
    return { mode: "live", apiKey, from };
  }
  return { mode: "mock" };
}

/**
 * The general system-mail channel keeps its existing RESEND_MODE contract.
 * AUTH_MAIL_MODE never changes this branch.
 */
function resolveSystemMailTransport(
  env: Record<string, string | undefined> = process.env,
): MailTransport {
  if (envValue(env, "RESEND_MODE") !== "live") {
    if (env.NODE_ENV === "production") {
      throw new Error("Production requires RESEND_MODE=live for system email");
    }
    return { mode: "mock" };
  }
  const apiKey = envValue(env, "RESEND_API_KEY");
  if (!apiKey) throw new Error("RESEND_MODE=live requires RESEND_API_KEY");
  const from = envValue(env, "RESEND_FROM");
  if (!from || /onboarding@resend\.dev/i.test(from)) {
    throw new Error("RESEND_MODE=live requires an explicit production RESEND_FROM");
  }
  return { mode: "live", apiKey, from };
}

/**
 * Resend resolves with an error union instead of always rejecting. A message
 * is provider-accepted only when the SDK returns a non-empty message id.
 */
export function acceptedProviderMessageId(result: CreateEmailResponse): string {
  if (result.error) throw new MailProviderError("provider_rejected");
  const id = result.data?.id?.trim();
  if (!id || id.length > 256 || /\s/.test(id)) {
    throw new MailProviderError("provider_missing_message_id");
  }
  return id;
}

/** Authentication email never enters the tenant-visible dunning outbox. */
export async function sendSystemEmail(input: SystemMailInput): Promise<void> {
  const recipientHash = hashIdentifier(`system-mail:${input.to.trim().toLowerCase()}`);
  const normalized = input.to.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized) || normalized.length > 254) {
    throw new Error("Invalid system email recipient");
  }
  const subject = input.subject.replace(/[\r\n]+/g, " ").slice(0, 998);
  const isAuth = input.channel === "auth";
  const transport = isAuth
    ? resolveAuthMailTransport()
    : resolveSystemMailTransport();

  if (transport.mode === "mock") {
    rememberDevMail({
      to: normalized,
      subject,
      html: input.html,
      text: input.text ?? input.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      template: input.template,
      sensitive: isAuth,
    });
    await db.insert(systemMailLog).values({
      userId: input.userId ?? null,
      template: input.template,
      recipientHash,
      status: "dev_preview",
    });
    return;
  }

  const [log] = await db.insert(systemMailLog).values({
    userId: input.userId ?? null,
    template: input.template,
    recipientHash,
    status: "sending",
  }).returning({ id: systemMailLog.id });

  try {
    const { Resend } = await import("resend");
    const resend = new Resend(transport.apiKey);
    const result = await resend.emails.send({
      from: transport.from,
      to: normalized,
      subject,
      html: input.html,
      text: input.text,
    });
    const providerMessageId = acceptedProviderMessageId(result);
    await db.update(systemMailLog).set({
      status: "accepted",
      providerMessageId,
      error: null,
    }).where(eq(systemMailLog.id, log.id));
  } catch (error) {
    const failure = error instanceof MailProviderError
      ? error
      : new MailProviderError("provider_unavailable");
    await db.update(systemMailLog).set({
      status: "failed",
      error: failure.code,
    }).where(eq(systemMailLog.id, log.id));
    throw failure;
  }
}

export function isDevSystemMailAvailable(): boolean {
  return process.env.NODE_ENV !== "production";
}

export function escapeMailHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

