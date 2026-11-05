import { describe, expect, it } from "vitest";
import {
  connectionSyncState,
  hasActiveConnection,
  primaryConnection,
  stripeAccountMatches,
} from "@/lib/stripe/account";

describe("stripeAccountMatches", () => {
  it("accepts only the exact connected account", () => {
    expect(stripeAccountMatches("acct_123", "acct_123")).toBe(true);
  });

  it("rejects missing or different accounts", () => {
    expect(stripeAccountMatches(undefined, "acct_123")).toBe(false);
    expect(stripeAccountMatches("acct_123", undefined)).toBe(false);
    expect(stripeAccountMatches("acct_other", "acct_123")).toBe(false);
  });
});

describe("primaryConnection", () => {
  it("prefers an active connection over an older disconnected placeholder", () => {
    const placeholder = {
      id: "placeholder",
      status: "disconnected",
      stripeAccountId: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    };
    const active = {
      id: "active",
      status: "active",
      stripeAccountId: "acct_active",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    };

    expect(primaryConnection([placeholder, active])).toEqual(active);
  });

  it("prefers the newest valid active connection when several are active", () => {
    const older = {
      id: "older",
      status: "active",
      stripeAccountId: "acct_older",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    };
    const newer = {
      id: "newer",
      status: "active",
      stripeAccountId: "acct_newer",
      createdAt: new Date("2026-01-03T00:00:00Z"),
    };

    expect(primaryConnection([older, newer])).toEqual(newer);
  });

  it("falls back to the newest row when no usable active connection exists", () => {
    const older = {
      id: "older",
      status: "disconnected",
      stripeAccountId: null,
      createdAt: new Date("2026-01-02T00:00:00Z"),
    };
    const newer = {
      id: "newer",
      status: "active",
      stripeAccountId: null,
      createdAt: new Date("2026-01-03T00:00:00Z"),
    };

    expect(primaryConnection([older, newer])).toEqual(newer);
  });

  it("treats an active row without an account id as unusable", () => {
    expect(
      hasActiveConnection([
        {
          status: "active",
          stripeAccountId: null,
        },
      ]),
    ).toBe(false);
  });
});

describe("connectionSyncState", () => {
  it("distinguishes a completed sync with no invoices from an unsynced connection", () => {
    expect(
      connectionSyncState({
        hasActiveConnection: true,
        lastSyncAt: null,
        invoiceCount: 0,
      }),
    ).toBe("awaiting_sync");

    expect(
      connectionSyncState({
        hasActiveConnection: true,
        lastSyncAt: new Date("2026-11-01T13:12:27Z"),
        invoiceCount: 0,
      }),
    ).toBe("synced_empty");
  });

  it("does not imply a sync when the workspace has no active connection", () => {
    expect(
      connectionSyncState({
        hasActiveConnection: false,
        lastSyncAt: new Date("2026-11-01T13:12:27Z"),
        invoiceCount: 0,
      }),
    ).toBe("not_connected");
  });
});
