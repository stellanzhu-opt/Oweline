import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  updates: [] as Record<string, unknown>[],
  status: 307,
  lookup: vi.fn(),
  request: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ orderBy: () => ({ limit: async () => [{
      delivery: { id: "delivery", orgId: "org", eventType: "webhook.test", payload: { test: true }, attempts: 0, nextAttemptAt: new Date() },
      endpoint: { id: "endpoint", orgId: "org", url: "https://hooks.example.com/hook?x=1", secretEncrypted: "fixture" },
    }] }) }) }) }) }),
    update: () => ({ set: (value: Record<string, unknown>) => { state.updates.push(value); return { where: async () => undefined }; } }),
  },
}));
vi.mock("@/lib/plans/plan", () => ({ getOrgTier: async () => ({ tier: { outboundWebhooks: true } }) }));
vi.mock("@/lib/ops-switches", () => ({ businessSendEnabled: () => true, BUSINESS_SENDING_DISABLED: "disabled" }));
vi.mock("@/lib/stripe/byo-key", () => ({ decryptCredential: () => "fixture-secret", encryptCredential: () => "fixture" }));
vi.mock("node:dns/promises", () => ({ lookup: state.lookup }));
vi.mock("node:https", () => ({ request: state.request }));

import { deliverPendingWebhooks } from "@/lib/webhooks/dispatch";

beforeEach(() => {
  state.updates.length = 0;
  state.status = 307;
  state.lookup.mockReset().mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  state.request.mockReset().mockImplementation((_options, onResponse) => {
    const request = new EventEmitter() as EventEmitter & { end: (body: string) => void };
    request.end = () => {
      const response = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string>; destroy: () => void };
      response.statusCode = state.status;
      response.headers = { location: "http://127.0.0.1/internal" };
      response.destroy = () => undefined;
      onResponse(response);
    };
    return request;
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200 }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("webhook delivery network boundary", () => {
  it("does not follow a public endpoint redirect into the internal network", async () => {
    const result = await deliverPendingWebhooks();
    expect(fetch).not.toHaveBeenCalled();
    expect(state.request).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ delivered: 0, retried: 1 });
    expect(state.updates).toContainEqual(expect.objectContaining({ lastError: "http_307" }));
  });

  it("pins the checked DNS address while preserving the HTTPS identity and Host header", async () => {
    state.status = 204;
    state.lookup.mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }])
      .mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    expect(await deliverPendingWebhooks()).toMatchObject({ delivered: 1 });
    expect(state.lookup).toHaveBeenCalledTimes(1);
    expect(state.request).toHaveBeenCalledWith(expect.objectContaining({
      hostname: "93.184.216.34",
      family: 4,
      servername: "hooks.example.com",
      path: "/hook?x=1",
      headers: expect.objectContaining({ host: "hooks.example.com" }),
      agent: false,
    }), expect.any(Function));
  });

  it("rejects a private DNS result before opening a connection", async () => {
    state.lookup.mockResolvedValue([{ address: "10.0.0.1", family: 4 }]);
    expect(await deliverPendingWebhooks()).toMatchObject({ delivered: 0, failed: 1 });
    expect(state.request).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a TLS certificate failure retryable without accepting delivery", async () => {
    state.request.mockImplementationOnce(() => {
      const outgoing = new EventEmitter() as EventEmitter & { end: () => void };
      outgoing.end = () => outgoing.emit("error", new Error("certificate hostname mismatch"));
      return outgoing;
    });
    expect(await deliverPendingWebhooks()).toMatchObject({ delivered: 0, retried: 1 });
    expect(state.updates).toContainEqual(expect.objectContaining({ lastError: "certificate hostname mismatch" }));
  });

  it("aborts a stalled request after its five-second deadline and keeps it retryable", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    state.request.mockImplementationOnce((options) => {
      const outgoing = new EventEmitter() as EventEmitter & { end: () => void };
      outgoing.end = () => {
        options.signal.addEventListener("abort", () => outgoing.emit("error", new Error("request timed out")), { once: true });
        controller.abort();
      };
      return outgoing;
    });
    expect(await deliverPendingWebhooks()).toMatchObject({ delivered: 0, retried: 1 });
    expect(timeout).toHaveBeenCalledWith(5000);
    expect(state.updates).toContainEqual(expect.objectContaining({ lastError: "request timed out" }));
  });
});
