import fs from "node:fs";
import path from "node:path";
import type { CreateEmailResponse } from "resend";
import { describe, expect, it } from "vitest";
import {
  MailProviderError,
  acceptedProviderMessageId,
  resolveAuthMailTransport,
} from "@/lib/email/system-mail";

describe("resolveAuthMailTransport", () => {
  it("defaults to mock when no auth credentials or mode are configured", () => {
    expect(resolveAuthMailTransport({ NODE_ENV: "development" })).toEqual({ mode: "mock" });
  });

  it("opts into live delivery when both dedicated auth credentials exist", () => {
    expect(resolveAuthMailTransport({
      AUTH_RESEND_API_KEY: "auth-test-key",
      AUTH_FROM: "Oweline <no-reply@auth.example.com>",
      RESEND_API_KEY: "collection-test-key",
      RESEND_MODE: "mock",
    })).toEqual({
      mode: "live",
      apiKey: "auth-test-key",
      from: "Oweline <no-reply@auth.example.com>",
    });
  });

  it("honors an explicit mock mode even when auth credentials exist", () => {
    expect(resolveAuthMailTransport({
      AUTH_MAIL_MODE: "mock",
      AUTH_RESEND_API_KEY: "auth-test-key",
      AUTH_FROM: "Oweline <no-reply@auth.example.com>",
    })).toEqual({ mode: "mock" });
  });

  it("rejects live mode without the dedicated auth key", () => {
    expect(() => resolveAuthMailTransport({
      AUTH_MAIL_MODE: "live",
      AUTH_FROM: "Oweline <no-reply@auth.example.com>",
    })).toThrow("AUTH_RESEND_API_KEY");
  });

  it("rejects live mode without AUTH_FROM", () => {
    expect(() => resolveAuthMailTransport({
      AUTH_MAIL_MODE: "live",
      AUTH_RESEND_API_KEY: "auth-test-key",
    })).toThrow("AUTH_FROM");
  });

  it("fails closed for partial implicit credentials instead of falling back to mock", () => {
    expect(() => resolveAuthMailTransport({
      AUTH_RESEND_API_KEY: "auth-test-key",
    })).toThrow("AUTH_FROM");
  });

  it("rejects unknown mode values", () => {
    expect(() => resolveAuthMailTransport({ AUTH_MAIL_MODE: "preview" })).toThrow(
      "AUTH_MAIL_MODE must be mock or live",
    );
  });
});

describe("acceptedProviderMessageId", () => {
  it("returns the provider message id only for an accepted response", () => {
    const result = {
      data: { id: "email_123456789" },
      error: null,
      headers: null,
    } as unknown as CreateEmailResponse;
    expect(acceptedProviderMessageId(result)).toBe("email_123456789");
  });

  it("treats a returned SDK error as a failed send", () => {
    const result = {
      data: null,
      error: {
        message: "provider detail is not persisted",
        statusCode: 429,
        name: "rate_limit_exceeded",
      },
      headers: null,
    } as unknown as CreateEmailResponse;
    expect(() => acceptedProviderMessageId(result)).toThrow(MailProviderError);
  });

  it("rejects missing or malformed provider message ids", () => {
    for (const id of [undefined, "", "invalid id"]) {
      const result = {
        data: { id },
        error: null,
        headers: null,
      } as unknown as CreateEmailResponse;
      expect(() => acceptedProviderMessageId(result)).toThrow(MailProviderError);
    }
  });
});

describe("authentication mail isolation guards", () => {
  const mailSource = fs.readFileSync(
    path.join(process.cwd(), "src/lib/email/system-mail.ts"),
    "utf8",
  );
  const devRouteSource = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/dev/system-mail/route.ts"),
    "utf8",
  );

  it("uses the dedicated system-mail ledger and never the tenant outbox", () => {
    expect(mailSource).toContain("systemMailLog");
    expect(mailSource).not.toContain("emailOutbox");
  });

  it("records provider acceptance and generic failure codes only", () => {
    expect(mailSource).toContain('status: "accepted"');
    expect(mailSource).toContain("error: failure.code");
    expect(mailSource).not.toContain("res.error.message");
  });

  it("does not return auth bodies, subjects, codes, tokens, or links from dev mail API", () => {
    expect(devRouteSource).not.toMatch(/\b(html|text|subject|links)\b/);
    expect(devRouteSource).not.toContain("matchAll");
  });
});
