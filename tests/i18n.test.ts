import { describe, it, expect } from "vitest";
import { en, zh, dict } from "@/i18n/dict";

describe("i18n dictionaries", () => {
  it("has 1:1 key parity between en and zh", () => {
    const enKeys = Object.keys(en).sort();
    const zhKeys = Object.keys(zh).sort();
    expect(zhKeys).toEqual(enKeys);
  });

  it("has no empty translations", () => {
    for (const [k, v] of Object.entries(zh)) {
      expect(v.trim().length, `zh["${k}"] is empty`).toBeGreaterThan(0);
    }
  });

  it("interpolation params referenced in zh exist in en templates", () => {
    for (const [k, v] of Object.entries(en)) {
      const params = (v.match(/\{(\w+)\}/g) ?? []).sort();
      const zhParams = (zh[k as keyof typeof en].match(/\{(\w+)\}/g) ?? []).sort();
      expect(zhParams, `zh["${k}"] param mismatch`).toEqual(params);
    }
  });

  it("exposes both languages via dict", () => {
    expect(dict.en).toBe(en);
    expect(dict.zh).toBe(zh);
  });
});
