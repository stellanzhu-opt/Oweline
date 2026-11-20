import { describe, expect, it } from "vitest";
import { parseDisplayName } from "@/lib/security/profile";

describe("account display names", () => {
  it("stores an empty trimmed name as null", () => {
    expect(parseDisplayName("   ")).toEqual({ ok: true, name: null });
    expect(parseDisplayName("  欧维灵  ")).toEqual({ ok: true, name: "欧维灵" });
  });
  it("counts Unicode code points instead of UTF-16 code units", () => {
    expect(parseDisplayName("😀".repeat(80))).toEqual({ ok: true, name: "😀".repeat(80) });
    expect(parseDisplayName("😀".repeat(81))).toEqual({ ok: false });
  });
  it("rejects control characters before trimming", () => {
    for (const value of ["Jane\nDoe", "\tJane", "Jane\u0000", "Jane\u0085"]) {
      expect(parseDisplayName(value)).toEqual({ ok: false });
    }
  });
});
