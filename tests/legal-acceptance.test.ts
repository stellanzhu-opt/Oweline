import { describe, expect, it } from "vitest";
import {
  buildAutoSendSnapshot,
  snapshotCoversRule,
  snapshotSha256,
  templateHashForTone,
  type AutoSendSnapshot,
} from "@/lib/dunning/automation-auth";
import { LEGAL_DOCS, LEGAL_KINDS } from "@/content/legal";
import { DUNNING_TEMPLATE_VERSION } from "@/lib/email/templates";
import {
  LEGAL_DOC_VERSION,
  LEGAL_SET_VERSION,
  currentLegalSetValues,
} from "@/lib/legal/version";

const org = { brandName: "Acme", replyToEmail: "billing@acme.com" };

const baseSnapshot: AutoSendSnapshot = {
  category: "invoice_unpaid",
  templateVersion: DUNNING_TEMPLATE_VERSION,
  allowedActions: ["pay_invoice"],
  instruction: null,
  steps: [
    { offsetDays: 3, tone: "friendly" },
    { offsetDays: 10, tone: "firm" },
  ],
  recipientKinds: ["billing", "owner", "custom"],
  maxRecipients: 10,
  amountBounds: { min: 1000, max: null },
  sender: { brandName: "Acme", replyToEmail: "billing@acme.com" },
  templateHashes: {
    friendly: templateHashForTone("friendly", "Acme"),
    firm: templateHashForTone("firm", "Acme"),
  },
};

const baseRule = {
  category: "invoice_unpaid",
  offsetDays: 3,
  tone: "friendly",
  recipients: ["billing"],
  minAmountCents: 2000,
  maxAmountCents: null,
};

describe("automatic-sending authorization snapshots", () => {
  it("builds a deterministic snapshot and hash", () => {
    const rules = [
      { category: "invoice_unpaid", offsetDays: 10, tone: "firm", recipients: ["billing"], minAmountCents: null, maxAmountCents: 5000 },
      { category: "invoice_unpaid", offsetDays: 3, tone: "friendly", recipients: ["billing", "owner"], minAmountCents: 1000, maxAmountCents: null },
    ];
    const a = buildAutoSendSnapshot(org, "invoice_unpaid", rules);
    const b = buildAutoSendSnapshot(org, "invoice_unpaid", [...rules].reverse());
    expect(a).toEqual(b);
    expect(snapshotSha256(a)).toBe(snapshotSha256(b));
    expect(a.steps).toEqual([
      { offsetDays: 3, tone: "friendly" },
      { offsetDays: 10, tone: "firm" },
    ]);
    expect(a.amountBounds).toEqual({ min: 1000, max: 5000 });
  });

  it("covers a rule within the granted scope", () => {
    expect(snapshotCoversRule(baseSnapshot, baseRule, org)).toBe(true);
  });

  it("fails closed on a new step (offset not in snapshot)", () => {
    expect(snapshotCoversRule(baseSnapshot, { ...baseRule, offsetDays: 5 }, org)).toBe(false);
  });

  it("fails closed on an earlier offset", () => {
    expect(snapshotCoversRule(baseSnapshot, { ...baseRule, offsetDays: 1 }, org)).toBe(false);
  });

  it("fails closed on a higher tone", () => {
    expect(snapshotCoversRule(baseSnapshot, { ...baseRule, tone: "final" }, org)).toBe(false);
  });

  it("fails closed when the sender identity changes", () => {
    expect(snapshotCoversRule(baseSnapshot, baseRule, { ...org, brandName: "Acme Renamed" })).toBe(false);
    expect(snapshotCoversRule(baseSnapshot, baseRule, { ...org, replyToEmail: "ar@acme.com" })).toBe(false);
  });

  it("fails closed when the template changes", () => {
    const tampered = { ...baseSnapshot, templateHashes: { ...baseSnapshot.templateHashes, friendly: "deadbeef" } };
    expect(snapshotCoversRule(tampered, baseRule, org)).toBe(false);
  });

  it("requires a current version and covers only the approved action and instruction", () => {
    const fresh = buildAutoSendSnapshot(org, "invoice_unpaid", [baseRule]);
    expect(snapshotCoversRule(fresh, baseRule, org, "pay_invoice")).toBe(true);
    expect(snapshotCoversRule(fresh, baseRule, org, "wait_retry")).toBe(false);
    expect(snapshotCoversRule(fresh, baseRule, { ...org, dunningInstruction: "include_po" }, "pay_invoice")).toBe(false);
    expect(snapshotCoversRule({ ...fresh, templateVersion: undefined }, baseRule, org, "pay_invoice")).toBe(false);
  });

  it("fails closed when the amount scope widens, allows narrowing", () => {
    expect(snapshotCoversRule(baseSnapshot, { ...baseRule, minAmountCents: 500 }, org)).toBe(false);
    expect(snapshotCoversRule(baseSnapshot, { ...baseRule, minAmountCents: 5000 }, org)).toBe(true);
    expect(snapshotCoversRule(baseSnapshot, { ...baseRule, maxAmountCents: 9000 }, org)).toBe(true);
    // widening to "no lower bound" when the snapshot had one:
    expect(snapshotCoversRule(baseSnapshot, { ...baseRule, minAmountCents: null }, org)).toBe(false);
  });

  it("fails closed on category mismatch", () => {
    expect(snapshotCoversRule(baseSnapshot, { ...baseRule, category: "soft" }, org)).toBe(false);
  });

  it("template hashes are deterministic and tone-sensitive", () => {
    expect(templateHashForTone("friendly", "Acme")).toBe(templateHashForTone("friendly", "Acme"));
    expect(templateHashForTone("friendly", "Acme")).not.toBe(templateHashForTone("firm", "Acme"));
  });
});

describe("legal acceptance terminology (T28)", () => {
  it("runtime legal-set initialization uses the current versions", () => {
    expect(currentLegalSetValues()).toEqual({
      version: LEGAL_SET_VERSION,
      termsVersion: LEGAL_DOC_VERSION,
      privacyVersion: LEGAL_DOC_VERSION,
      dpaVersion: LEGAL_DOC_VERSION,
      aupVersion: LEGAL_DOC_VERSION,
      refundVersion: LEGAL_DOC_VERSION,
      requiresReacceptance: false,
    });
  });

  const texts: string[] = [];
  for (const kind of LEGAL_KINDS) {
    for (const lang of ["en", "zh"] as const) {
      const doc = LEGAL_DOCS[kind][lang];
      texts.push(doc.title, doc.updated, doc.intro);
      for (const section of doc.sections) texts.push(section.title, ...section.clauses);
    }
  }

  it("acceptance records are versioned in both languages", () => {
    expect(texts.join("\n")).toContain("Acceptance records are versioned");
    expect(texts.join("\n")).toContain("接受记录");
  });

  it("uses consent only for optional processing (ToS 18 / Privacy opt-in)", () => {
    const sentences = texts.join("\n").split(/(?<=[.。])\s*/).filter((s) => /consent/i.test(s));
    for (const sentence of sentences) {
      expect(
        /optional|可选|marketing|constitute consent|settle a claim|prior written consent|withdraw/i.test(sentence),
        `Unexpected consent usage: ${sentence.slice(0, 120)}`,
      ).toBe(true);
    }
  });
});
