import { describe, expect, it } from "vitest";
import { abuseKeyForEmail } from "@/lib/security/identity";

describe("abuseKeyForEmail", () => {
  it("strips +tags", () => {
    expect(abuseKeyForEmail("alice+signup@example.com")).toBe("alice@example.com");
  });

  it("folds Gmail dots and googlemail", () => {
    expect(abuseKeyForEmail("a.b+1@gmail.com")).toBe("ab@gmail.com");
    expect(abuseKeyForEmail("a.b@googlemail.com")).toBe("ab@gmail.com");
    expect(abuseKeyForEmail("ab@gmail.com")).toBe("ab@gmail.com");
  });

  it("does not fold dots outside Gmail", () => {
    expect(abuseKeyForEmail("a.b@example.com")).toBe("a.b@example.com");
  });

  it("lowercases and normalizes", () => {
    expect(abuseKeyForEmail("  Alice+Tag@Example.COM ")).toBe("alice@example.com");
  });

  it("returns the normalized value for malformed input", () => {
    expect(abuseKeyForEmail("not-an-email")).toBe("not-an-email");
  });
});
