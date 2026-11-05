import { describe, it, expect } from "vitest";
import { en, zh, dict } from "@/i18n/dict";
import { LANG_COOKIE, normalizeLang } from "@/i18n/config";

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

  it("defaults unknown or missing language values to English", () => {
    expect(normalizeLang(undefined)).toBe("en");
    expect(normalizeLang("en")).toBe("en");
    expect(normalizeLang("fr")).toBe("en");
    expect(normalizeLang("zh")).toBe("zh");
  });

  it("uses a project-scoped cookie instead of generic localhost lang", () => {
    expect(LANG_COOKIE).toBe("cr_lang");
  });
});
