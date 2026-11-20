import { describe, expect, it } from "vitest";
import { isForbiddenIp, validateWebhookUrl } from "@/lib/webhooks/url-guard";

const publicDns = async () => [{ address: "93.184.216.34" }];
const privateDns = async () => [{ address: "10.0.0.5" }];

describe("isForbiddenIp", () => {
  it("blocks loopback, private, link-local and carrier-grade NAT", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0"]) {
      expect(isForbiddenIp(ip), ip).toBe(true);
    }
  });

  it("blocks IPv6 loopback and unique-local", () => {
    expect(isForbiddenIp("::1")).toBe(true);
    expect(isForbiddenIp("fd00::1")).toBe(true);
    expect(isForbiddenIp("fe80::1")).toBe(true);
    expect(isForbiddenIp("::ffff:10.0.0.1")).toBe(true);
  });

  it("fails closed for scoped IPv6 addresses instead of throwing", () => {
    expect(isForbiddenIp("fe80::1%lo")).toBe(true);
  });

  it("allows public addresses", () => {
    expect(isForbiddenIp("93.184.216.34")).toBe(false);
    expect(isForbiddenIp("2606:2800:220:1::1")).toBe(false);
  });
});

describe("validateWebhookUrl", () => {
  it("accepts a public https endpoint", async () => {
    expect(await validateWebhookUrl("https://hooks.example.com/path", publicDns)).toEqual({
      ok: true,
      url: "https://hooks.example.com/path",
      address: "93.184.216.34",
      family: 4,
    });
  });

  it("requires https", async () => {
    expect(await validateWebhookUrl("http://hooks.example.com/path", publicDns)).toEqual({ ok: false, reason: "https_required" });
  });

  it("rejects credentials in the URL", async () => {
    expect(await validateWebhookUrl("https://user:pass@hooks.example.com/x", publicDns)).toEqual({
      ok: false,
      reason: "credentials_not_allowed",
    });
  });

  it("rejects localhost and internal names", async () => {
    expect(await validateWebhookUrl("https://localhost/x", publicDns)).toMatchObject({ ok: false });
    expect(await validateWebhookUrl("https://api.local/x", publicDns)).toMatchObject({ ok: false });
    expect(await validateWebhookUrl("https://metadata.google.internal/x", publicDns)).toMatchObject({ ok: false });
  });

  it("rejects IP literals in private ranges", async () => {
    expect(await validateWebhookUrl("https://127.0.0.1/x", publicDns)).toEqual({ ok: false, reason: "private_address" });
    expect(await validateWebhookUrl("https://169.254.169.254/latest", publicDns)).toEqual({ ok: false, reason: "private_address" });
  });

  it("rejects a hostname that resolves to a private address", async () => {
    expect(await validateWebhookUrl("https://rebind.example.com/x", privateDns)).toEqual({ ok: false, reason: "private_address" });
  });

  it("rejects a hostname that cannot be resolved", async () => {
    const failing = async () => { throw new Error("ENOTFOUND"); };
    expect(await validateWebhookUrl("https://nope.example.com/x", failing)).toEqual({ ok: false, reason: "dns_failed" });
  });

  it("rejects malformed input", async () => {
    expect(await validateWebhookUrl("not a url", publicDns)).toEqual({ ok: false, reason: "invalid_url" });
  });

  it("normalizes bracketed IPv6 literals and rejects mapped private IPv4", async () => {
    expect(await validateWebhookUrl("https://[::ffff:127.0.0.1]/x", publicDns)).toEqual({ ok: false, reason: "private_address" });
    expect(await validateWebhookUrl("https://[2606:2800:220:1::1]/x", privateDns)).toMatchObject({
      ok: true,
      address: "2606:2800:220:1::1",
      family: 6,
    });
  });

  it("rejects mixed public/private DNS answers", async () => {
    expect(await validateWebhookUrl("https://mixed.example.com/x", async () => [
      { address: "93.184.216.34" }, { address: "127.0.0.1" },
    ])).toEqual({ ok: false, reason: "private_address" });
  });

  it("prefers a validated IPv4 address when a dual-stack host lists IPv6 first", async () => {
    expect(await validateWebhookUrl("https://dual.example.com/x", async () => [
      { address: "2606:2800:220:1::1" }, { address: "93.184.216.34" },
    ])).toMatchObject({ ok: true, address: "93.184.216.34", family: 4 });
  });
});
